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
export const TIER_INSTRUCTION =
  'Tag each substantive claim/section with exactly one tier marker at the end of its line, by SOURCE TRUST: `[verified]` ONLY if traceable to retrieved primary source text with a location (chapter/page/timestamp), `[reported: <source>]` if it rests on secondary material — a publisher description, the author\'s other work, or public talks/articles (name the source), or `[inferred]` for your own synthesis. Every claim carries a tier; never present inference or a secondary source as verified.';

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
