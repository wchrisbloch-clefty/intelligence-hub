// src/lib/guideAssembly.js — study-guide generation that can't lose its honesty
// layer to truncation (Batch AA-2). Pure functions; BookClub orchestrates the calls.
//
// What failed (24 Dec 2026, K1):
//   • Chip War (54 chapters) ran past the 6k ceiling mid-sentence inside its first
//     framework — and because Sources / Evidence Quality sat LAST, truncation
//     deleted the sections that say what we do and don't know while keeping every
//     claim. A guide that runs out of tokens was maximally confident and
//     minimally sourced.
//   • Excellence (19 chapters) ran out right after its last section: the trailing
//     retrieval-card block was cut, silently — no cards, no "Unfinished" state.
//   • 0 of 19 / 0 of 10 chapter entries carried a tier marker, so the TOC's
//     provenance silently covered chapter analysis the TOC never supported (the
//     founding Way of Excellence bug in a new costume).
//
// The fix has three parts, all here:
//   1. CHUNK — the frame (thesis, frameworks, scenarios, prompts, field summary,
//      the depth's rigor sections, the retrieval items) is one call; the chapter
//      walk is separate calls of ≤ CHUNK_MAX chapters, grouped by the TOC's own
//      Parts. Measured on K1: a chapter entry costs 536–756 chars; the frame costs
//      13–16k. One 6k-token call holds ~9–12 chapters PLUS the frame (NSD's 10
//      fit, Excellence's 19 overflowed). A chunk call alone holds ~20 at the
//      heaviest measured rate; 12 keeps a ~1.7× margin.
//   2. HONESTY FIRST — the frame (with Sources / Evidence Quality / cards) is
//      generated BEFORE the chapter walk, and "what this guide is built on" is
//      written by code from the grounding record, never by the model.
//   3. DETECT — a guide with a 'max_tokens' stop, a missing required section,
//      missing chapters, missing retrieval items, or a last line that ends
//      mid-sentence is INCOMPLETE: persisted with that flag and shown as such,
//      never rendered as finished.

import { DEPTH_SECTIONS, RIGOR_FRAGMENTS, normalizeDepth, capTierMarkers } from './rigor.js';

export const CHUNK_MAX = 12;

// ── 1. chunking ──────────────────────────────────────────────────────────────
// entries: typed TOC entries (tocTypes.typeTOC). Returns [{ part, chapters:[e] }]
// where a Part with more than CHUNK_MAX chapters is split in order.
export function chunkChapters(entries, max = CHUNK_MAX) {
  const out = [];
  let cur = null;
  for (const e of entries || []) {
    if (e.type === 'part') { cur = { part: e, chapters: [] }; out.push(cur); continue; }
    if (e.type !== 'chapter') continue;
    if (!cur || cur.chapters.length >= max) { cur = { part: cur?.part || null, chapters: [], continued: !!cur?.part && cur.chapters.length >= max }; out.push(cur); }
    cur.chapters.push(e);
  }
  // Merge small part-less runs and drop empty parts.
  return out.filter((c) => c.chapters.length);
}

// ── 2. completeness ──────────────────────────────────────────────────────────
// Last non-empty line ends a sentence (or is a structural line / table row).
export function endsCleanly(text) {
  const lines = String(text || '').trim().split('\n').map((l) => l.trim()).filter((l) => l && !/^-{3,}$/.test(l));
  const last = lines[lines.length - 1] || '';
  if (!last) return false;
  if (/^#{1,6}\s/.test(last) || /^\|.*\|$/.test(last)) return true;
  // A trailing tier marker is not the sentence end — look at the text before it.
  const core = last.replace(/(\s*\[(?:verified|inferred|reported[^\]]*)\])+\s*$/i, '').trim();
  return /[.!?:)"'”’*_`]$/.test(core);
}

// The ## sections a frame must contain at a depth (TOC mode adds Chapter Guide,
// assembled from the chunks).
export function requiredSections(depth, { hasTOC } = {}) {
  const core = ['Core Thesis', ...(hasTOC ? ['Chapter Guide'] : []), 'Key Frameworks', 'Applied Scenarios', 'Application Prompts', 'Field Summary'];
  const rigor = (DEPTH_SECTIONS[normalizeDepth(depth)] || []).map((k) => (RIGOR_FRAGMENTS[k] || '').match(/^##\s+(.+)$/m)?.[1]).filter(Boolean);
  return [...core, ...rigor];
}

const headings = (text) => [...String(text || '').matchAll(/^##\s+(.+?)\s*$/gm)].map((m) => m[1].replace(/\[[^\]]*\]/g, '').trim().toLowerCase());

// → { complete, reasons:[…], missingSections:[…], missingChapters:[titles] }
export function assessCompleteness({ body, depth, hasTOC, expectedChapters = [], stops = [], items = [] }) {
  const have = headings(body);
  const missingSections = requiredSections(depth, { hasTOC }).filter((s) => !have.some((h) => h.startsWith(s.toLowerCase())));
  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const bodyN = norm(body);
  const missingChapters = hasTOC ? expectedChapters.filter((t) => !bodyN.includes(norm(t).slice(0, 40))) : [];
  const reasons = [];
  const cut = stops.filter((s) => s.stop === 'max_tokens');
  if (cut.length) reasons.push(`${cut.length} generation call${cut.length === 1 ? '' : 's'} hit the output limit (${cut.map((s) => s.part).join(', ')})`);
  if (missingSections.length) reasons.push(`${missingSections.length} section${missingSections.length === 1 ? '' : 's'} missing: ${missingSections.join(', ')}`);
  if (missingChapters.length) reasons.push(`${missingChapters.length} of ${expectedChapters.length} chapters missing`);
  if (!items.length) reasons.push('no retrieval items — the self-test was not produced');
  if (!endsCleanly(body)) reasons.push('the text ends mid-sentence');
  return { complete: reasons.length === 0, reasons, missingSections, missingChapters };
}

// ── 3. per-chapter tiers ─────────────────────────────────────────────────────
// Chapter STRUCTURE (title + order) carries the TOC's tier; chapter SUBSTANCE is
// model recall unless the reader supplied the text → [inferred]. Enforced on the
// chunk text, not trusted from the model: every chapter heading gets the
// structure marker, every chapter body is capped (inferred, or verified only
// when the reader's own text was supplied) and gets an [inferred] marker if it
// carries none — no chapter paragraph renders untiered.
export function enforceChapterTiers(text, { structureTier = 'reported', structureSource = 'table of contents', substanceCeiling = 'inferred' } = {}) {
  const marker = structureTier === 'verified' ? '[verified]' : structureTier === 'reported' ? `[reported: ${structureSource}]` : '[inferred]';
  const blocks = String(text || '').split(/\n(?=#{3,4}\s)/);
  return blocks.map((blk) => {
    const m = /^(#{3,4})\s+(.+)$/m.exec(blk);
    if (!m || /^#{3}\s+part\b/i.test(m[0])) return blk; // part headings carry no claim
    const head = m[0];
    const cleanHead = `${m[1]} ${m[2].replace(/\s*\[(?:verified|inferred|reported[^\]]*)\]/gi, '').trim()} ${marker}`;
    let rest = blk.slice(blk.indexOf(head) + head.length);
    rest = capTierMarkers(rest, substanceCeiling);
    if (rest.trim() && !/\[(?:verified|inferred|reported[^\]]*)\]/i.test(rest)) {
      rest = rest.replace(/(\S)(\s*)$/, `$1 [inferred]$2`);
    }
    return blk.slice(0, blk.indexOf(head)) + cleanHead + rest;
  }).join('\n');
}

// ── 4. what this guide is built on — written by CODE from the grounding record ─
// The model never writes the provenance sentence: K1's NSD note claimed "all
// chapter-level content is drawn from the catalog grounding" when the grounding
// was a list of chapter titles.
export function availabilityNote(g) {
  const lines = [];
  if (g.userMaterial || g.tocIsUser) lines.push(`- **Your own copy** (${g.userMaterialLabel || 'table of contents'}) — first-hand; cited by chapter where used.`);
  if (g.tocChapters?.length && !g.tocIsUser) lines.push(`- **Table of contents** — ${g.tocChapters.length} chapters from ${g.tocSourceLabel || 'a retrieved catalog record'}. It supplies chapter TITLES AND ORDER only — not what any chapter says.`);
  if (g.description) lines.push('- **Publisher description** — a short secondary summary of the book.');
  if (g.webThesis) lines.push(`- **Web retrieval** — the book's thesis and structure from ${g.webSourceCount || 'retrieved'} web result${g.webSourceCount === 1 ? '' : 's'}.`);
  if (!lines.length) lines.push(g.verified ? '- **Catalog record only** — the book is confirmed to exist; none of its contents were retrieved.' : '- **Nothing retrieved** — this title could not be verified or retrieved.');
  const substance = g.userMaterial || g.tocIsUser
    ? 'Where a claim rests on your copy it is cited; everything else is model knowledge, tagged [inferred].'
    : 'What each chapter ARGUES, its examples and the frameworks are model knowledge of the book — not retrieved text — and are tagged [inferred]. Anything presented as a source but not listed above was recalled, not retrieved.';
  return `## What This Guide Is Built On\n${lines.join('\n')}\n\n${substance}`;
}

// Model-written provenance paragraphs are removed — the code-written section above
// is the only statement of what grounding supplied.
const MODEL_NOTE = /^\s*(?:\*\*|\*|_)?\s*(transparency note|note on source integrity|source integrity|availability(?: note)?|grounding note|primary anchor|note on sources?)\s*:?\s*(?:\*\*|\*|_)?\s*:?/i;
export function stripModelProvenanceNotes(text) {
  return String(text || '').split(/\n{2,}/).filter((para) => !MODEL_NOTE.test(para)).join('\n\n');
}

// Splice the chapter walk in after Core Thesis and put the provenance section first.
export function assembleGuide({ frame, chapterGuide, note }) {
  const f = stripModelProvenanceNotes(frame);
  let body;
  if (chapterGuide) {
    const i = f.search(/^##\s+Key Frameworks/m);
    const walk = `## Chapter Guide\n${chapterGuide.trim()}\n`;
    body = i === -1 ? `${f.trim()}\n\n${walk}` : `${f.slice(0, i).trim()}\n\n${walk}\n${f.slice(i)}`;
  } else body = f;
  // Title line (if any) stays first; the provenance note goes right after it.
  const m = /^#\s.+\n/.exec(body);
  return m ? `${m[0]}\n${note}\n\n${body.slice(m[0].length).trim()}` : `${note}\n\n${body.trim()}`;
}
