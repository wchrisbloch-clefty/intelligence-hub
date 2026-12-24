// src/lib/rigor.js — the shared epistemic layer.
//
// Provenance applies to claims about the EXTERNAL WORLD the user will act on —
// not to the user's own thinking. So this is opt-in per surface, composed from
// fragments, never applied globally: a library every surface is forced to use
// becomes a tax; one they choose from stays useful. See CLAUDE.md for the scope
// tiers (which surfaces get full rigor, tier chips only, or nothing).
//
// Rigor binds to the EXISTING depth protocol (surface / standard / deep / expert)
// rather than adding a parallel system.

import { LENS } from '../../prompts/prompts.generated.js';
export const DEPTHS = ['surface', 'standard', 'deep', 'expert'];

// One prompt fragment per epistemic move. Each is an instruction appended to a
// generation prompt; the surface picks which by depth.
export const RIGOR_FRAGMENTS = {
  evidence:
    '## Evidence Quality\nFor each substantive claim, name the evidence and its strength (a study, a named practitioner, a dataset — with how strong it is). Replace unsourced authority ("research confirms", "studies show") with the actual source, or mark it plainly as an **assertion**, not a finding.',
  sources:
    '## Sources\nList the primary anchors with location — author, work, and chapter / section / page (or timestamp for a talk). When a primary source is unavailable, say so explicitly; never paraphrase a source invisibly.',
  lineage:
    '## Intellectual Lineage\nWhat tradition this descends from, what in it is genuinely novel, and who said it first. Distinguish the author\'s original contribution from inherited ideas.',
  breakdown:
    '## Where This Breaks Down\nSteelman the single strongest objection — the best version a serious critic would make, not a token caveat — and name who makes it (a school of thought or a named critic). Where they apply, address survivorship bias, unfalsifiability, and circumstance-dependence.',
  disconfirming:
    '## Disconfirming Test\nWhat CB would OBSERVE if this were wrong for him specifically: a concrete signal to watch for and a review horizon (a date or a metric threshold). Make it falsifiable.',
  consensus:
    '## Confidence / Consensus Split\nSeparate what is ESTABLISHED (broad agreement, strong evidence) from what is CONTESTED or open, and state your overall confidence in one line.',
  friction:
    '## Friction\nWhere CB\'s actual context resists this material — the place it does NOT fit his constraints — surfaced honestly rather than resolved cheaply.',
};

// Cumulative section sets per depth — the binding the whole layer runs on.
//   surface  → tier chips only (no rigor sections)
//   standard → + evidence quality, sources
//   deep     → + lineage, where this breaks down
//   expert   → + consensus split, disconfirming test, friction, primary-source anchors
// This is the SINGLE section skeleton for every surface (Batch AA / phase 4):
// utils.depthProtocol() carries research behaviour only, never sections.
export const DEPTH_SECTIONS = {
  surface: [],
  standard: ['evidence', 'sources'],
  deep: ['evidence', 'sources', 'lineage', 'breakdown'],
  expert: ['evidence', 'sources', 'lineage', 'breakdown', 'consensus', 'disconfirming', 'friction'],
};

export function normalizeDepth(depth) {
  return DEPTHS.includes(depth) ? depth : 'standard';
}

// The tier discipline every claim-making surface shares. Tier is SOURCE TRUST,
// never engagement — same rule as WhatsHappening. The three tiers are defined by
// WHAT the claim is traceable to, and the definitions are strict so a badge can't
// overstate its grounding:
//   verified — traceable to RETRIEVED PRIMARY SOURCE TEXT, with a location
//              (chapter / page / timestamp).
//   reported — from secondary material: a publisher description, the author's
//              other work, or public talks / articles (name the source).
//   inferred — model synthesis.
// STRICT (Batch AA citation check): `reported` means the named secondary source
// was RETRIEVED for this answer — search results, or the description / catalog
// record / TOC supplied in the prompt. Model memory of a real source (the author's
// other books, a talk) is NOT reported: the founding bug — Way of Excellence
// frameworks lifted from Stulberg's EARLIER books — was a legitimate
// "[reported: the author's other work]" under the old rule. verifyCitations()
// enforces this after generation; the instruction asks for it up front.
export const TIER_INSTRUCTION =
  'Tag each substantive claim/section with exactly one tier marker at the end of its line, by SOURCE TRUST: `[verified]` ONLY if traceable to retrieved primary source text with a location (chapter/page/timestamp); `[reported: <source>]` ONLY if it rests on secondary material that was RETRIEVED or SUPPLIED for this answer — search results, or the description / catalog record / table of contents given to you — and name that source exactly as it appears there; `[inferred]` for your own synthesis AND for anything you recall from memory, even about a real, named source (the author\'s other books, a talk, an article) — say "recalled from <source>" in the sentence and tag it `[inferred]`. If you number citations [n], every [n] must be one of the retrieved results. Every claim carries a tier; never present inference, memory or an unretrieved source as reported or verified.';

// The shared VOICE fragment — composed by every generating surface (signals,
// study guides, chapter dives) so the writing lands instead of reading like a
// database row. The failure it fixes: over-fitting to exact user details ("your
// Real Estate Cash Flow System at 40% milestone, 2/5 done") — fake precision that
// looks personal but doesn't carry meaning.
export const VOICE = `${LENS}
- Never cite graph telemetry — observation counts, trend labels, confidence percentages — as if it were insight; that is instrumentation leaking into the content.
- Keep framing human and plain; keep the next action specific and concrete.`;

// Tier ordering, low → high trust. Used to cap the maximum tier a generated
// artifact may claim, based on what grounding actually returned.
export const TIER_RANK = { inferred: 0, reported: 1, verified: 2 };

// Downgrade any tier marker in `text` that exceeds `maxTier`. This is the
// enforcement half of the tier discipline: the model is TOLD the cap in the
// prompt, but a model will still over-claim, so we rewrite the output too — a
// `[verified]` badge can never render on a guide whose grounding never included
// primary text. `[verified]`/`[reported: X]`/`[reported]`/`[inferred]` all match.
// When capping to `reported`, a downgraded marker names `reportedSource` if given.
export function capTierMarkers(text, maxTier = 'verified', { reportedSource } = {}) {
  const cap = TIER_RANK[maxTier] ?? 2;
  if (cap >= 2) return String(text || '');
  return String(text || '').replace(/\[(verified|reported(?::[^\]]*)?|inferred)\]/gi, (full, inner) => {
    const kind = /^reported/i.test(inner) ? 'reported' : inner.toLowerCase();
    const rank = TIER_RANK[kind] ?? 0;
    if (rank <= cap) return full; // already within the cap — leave as written
    if (maxTier === 'reported') return reportedSource ? `[reported: ${reportedSource}]` : '[reported]';
    return '[inferred]';
  });
}

// ── Citation check: claim TRUTH, not just claim shape ───────────────────────
// capTierMarkers checks a marker's LEVEL. verifyCitations checks its REFERENT:
// every `[reported: X]` and every `[n]` must point at something that was actually
// retrieved or supplied. STRICT: a referent that isn't in the evidence is model
// recall — the badge drops to `[inferred]` (no fourth tier) and the REASON is kept
// in the report ("model recall of X, not retrieved"), which the surface shows on
// its visible citations line.
//
// referents: [{ url?, title?, label? }] — from callClaude's onSearch evidence
// (results + API citations), groundSubject sources, and non-web grounding the
// surface actually supplied (catalog record, publisher description, TOC source,
// the reader's own copy, a pasted transcript).
const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'by', 'on', 'in', 'to', 'for', 'from', 'with', 'at', 'is', 'its', 'via', 'page', 'site', 'com', 'www', 'org', 'net', 'reported', 'source']);
const toks = (s) => String(s || '').toLowerCase().replace(/https?:\/\//g, ' ').replace(/[^a-z0-9]+/g, ' ').split(' ').filter((t) => t.length > 1 && !STOP.has(t));
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };

export function referentsFrom({ evidence = null, sources = [], labels = [] } = {}) {
  const out = [];
  for (const r of [...(evidence?.results || []), ...(evidence?.citations || []), ...(sources || [])]) if (r?.url || r?.title) out.push({ url: r.url || '', title: r.title || '' });
  for (const l of labels) if (l && String(l).trim()) out.push({ label: String(l).trim() });
  return out;
}

// Does a cited name/line point at one of the referents?
export function matchesReferent(cite, referents) {
  const c = String(cite || '').trim();
  if (!c) return false;
  const cl = c.toLowerCase();
  const ct = toks(c);
  const urlInCite = (c.match(/https?:\/\/\S+/) || [])[0];
  for (const r of referents || []) {
    const host = hostOf(r.url);
    if (host) {
      if (urlInCite && hostOf(urlInCite) === host) return true;
      const stem = host.split('.').slice(-2, -1)[0];
      if (cl.includes(host) || (stem && stem.length > 3 && ct.includes(stem))) return true;
    }
    const rt = toks(`${r.title || ''} ${r.label || ''}`);
    if (!rt.length || !ct.length) continue;
    const name = (r.title || r.label || '').toLowerCase().trim();
    if (name.length > 3 && (cl.includes(name) || name.includes(cl))) return true;
    const hit = ct.filter((t) => rt.includes(t)).length;
    if (hit / ct.length >= 0.6 && hit >= Math.min(2, ct.length)) return true;
  }
  return false;
}

// Locate the model-written SOURCES / References section: [start, end) of the
// section (end = the next ## heading or end of text) and its numbered map.
function sourcesSection(text) {
  const t = String(text || '');
  const m = /(^|\n)(\s*#{1,3}\s*(?:sources|references)\b[^\n]*)\n/i.exec(t);
  if (!m) return { start: -1, end: -1, map: {} };
  const start = m.index + m[1].length;
  const afterHead = start + m[2].length + 1;
  const next = t.slice(afterHead).search(/\n#{1,3}\s/);
  const end = next === -1 ? t.length : afterHead + next + 1;
  const map = {};
  for (const line of t.slice(afterHead, end).split('\n')) {
    const n = (line.match(/^\s*\[?(\d{1,2})[\].):]/) || [])[1];
    if (n) map[n] = line;
  }
  return { start, end, afterHead, map };
}

const ENTRY = /^\s*(?:[-*•]|\[?\d{1,2}[\].):])\s+/;
const entryText = (line) => line.replace(ENTRY, '').replace(/\*\*?|__?/g, '').trim();

export function verifyCitations(text, referents = []) {
  const src = String(text || '');
  const report = { checked: 0, confirmed: 0, downgraded: [], at: Date.now() };
  const sec = sourcesSection(src);
  // Three regions: before Sources, the Sources section, after it (deep guides put
  // Lineage / Where This Breaks Down AFTER Sources — those were once unchecked).
  let before = sec.start === -1 ? src : src.slice(0, sec.start);
  let sources = sec.start === -1 ? '' : src.slice(sec.start, sec.end);
  let after = sec.start === -1 ? '' : src.slice(sec.end);

  // 1. [reported: X] / bare [reported]  — in every region but the Sources list.
  const checkReported = (t) => t.replace(/\[reported(?::\s*([^\]]*))?\]/gi, (full, x) => {
    report.checked += 1;
    const name = (x || '').trim();
    if (name && matchesReferent(name, referents)) { report.confirmed += 1; return full; }
    report.downgraded.push({ kind: 'reported', label: name || '(no source named)', reason: name ? `model recall of "${name}", not retrieved` : 'reported with no named source' });
    return '[inferred]';
  });
  before = checkReported(before); after = checkReported(after);

  // 2. [n] citations → the model's own numbered Sources entry → the evidence.
  const verdict = {};
  const checkCites = (t) => t.replace(/\[(\d{1,2})\](?!\()/g, (full, n) => {
    if (!(n in verdict)) {
      report.checked += 1;
      const line = sec.map[n];
      const ok = !!line && matchesReferent(entryText(line), referents);
      verdict[n] = ok;
      if (ok) report.confirmed += 1;
      else report.downgraded.push({ kind: 'cite', label: `[${n}]${line ? ` ${entryText(line).slice(0, 80)}` : ''}`, reason: line ? 'cited source not among the retrieved results' : 'citation number with no source behind it' });
    }
    return verdict[n] ? full : '';
  });
  before = checkCites(before); after = checkCites(after);

  // 3. Every Sources ENTRY (numbered or bulleted) against the evidence. A
  //    formatted bibliography reads as verified scholarship; an entry that was
  //    not retrieved is marked so in the rendered list. Numbered entries already
  //    judged by step 2 reuse that verdict (counted once).
  if (sources) {
    sources = sources.split('\n').map((line) => {
      if (!ENTRY.test(line)) return line;
      const n = (line.match(/^\s*\[?(\d{1,2})[\].):]/) || [])[1];
      let ok;
      if (n && n in verdict) ok = verdict[n];
      else {
        report.checked += 1;
        ok = matchesReferent(entryText(line), referents);
        if (ok) report.confirmed += 1;
        else report.downgraded.push({ kind: 'source', label: entryText(line).slice(0, 90), reason: 'Sources entry not among what was retrieved or supplied — model recall' });
      }
      return ok ? line : `${line} — *not retrieved (model recall)*`;
    }).join('\n');
  }
  return { text: (before + sources + after).replace(/ {2,}/g, ' '), report };
}

// One line for the artifact: "6 of 9 citations confirmed against retrieval; 3 downgraded — …"
export function citationLine(report) {
  if (!report || !report.checked) return '';
  const d = report.downgraded || [];
  const head = `${report.confirmed} of ${report.checked} citation${report.checked === 1 ? '' : 's'} confirmed against what was retrieved`;
  if (!d.length) return `${head}.`;
  return `${head}; ${d.length} downgraded to inferred — ${d.slice(0, 4).map((x) => `${x.label}: ${x.reason}`).join('; ')}${d.length > 4 ? `; +${d.length - 4} more` : ''}.`;
}

// Compose the rigor block for a depth. `only` overrides the depth mapping when a
// surface wants a specific subset. Returns '' for surface depth (tier chips only).
export function rigorPrompt(depth = 'standard', { only, tiers = true } = {}) {
  const keys = only || DEPTH_SECTIONS[normalizeDepth(depth)] || [];
  const sections = keys.map((k) => RIGOR_FRAGMENTS[k]).filter(Boolean);
  const parts = [];
  if (tiers) parts.push(TIER_INSTRUCTION);
  if (sections.length) parts.push(`Include these epistemic sections, each as its own ## heading, AFTER the main content:\n\n${sections.join('\n\n')}`);
  return parts.join('\n\n');
}

// Human labels for a depth control.
export const DEPTH_LABELS = { surface: 'Surface', standard: 'Standard', deep: 'Deep', expert: 'Expert' };
