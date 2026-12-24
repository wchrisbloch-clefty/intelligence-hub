// src/lib/promptVersion.js — cache invalidation for AI-generated artifacts.
//
// A cached artifact built by an OLD generation prompt must never be served as if
// it were current. After PR #29 a study guide exported byte-identical to its
// pre-#29 version — telemetry leak intact, no tier chips, no counter-argument —
// because nothing recorded which prompt produced it. Every generated artifact now
// stamps the prompt version it was built with; a surface compares that to the
// current version and flags stale (with one-tap regenerate) instead of silently
// serving old output.
//
// BUMP the number for an artifact type whenever its generation prompt changes.
export const PROMPT_VERSION = {
  studyGuide: 13, // AA-2: frame + chunked chapter walk (≤12/call), code-written provenance section, per-chapter tiers enforced, incomplete generations flagged.
  // (v12: Batch AA citation check: STRICT TIER_INSTRUCTION (reported = retrieved/supplied only; recall of a named source → inferred) + verifyCitations on guides and chapter dives.
  // (v11: Batch AA: learning protocol — retrieval items attempted inline (not auto-vaulted), learner inventory (missed items) in the prompt, real web retrieval (searchEnabled) for post-cutoff theses; chapter dives emit retrieval items.
  // (v10 was Batch Z-3 close-out: bookshelf (READER_LIBRARY in SYSTEM_LEARNING) names Grover's Winning, not Welch's.
  // (v9 was Batch Z-3 / L1: typed TOC — guide walks chapters only, grouped by Part; chapter dives only for chapters. (8: Batch Z / Order D: LENS + SUBJECT_FIDELITY replace CB_IDENTITY; examples from the book's own world; reader context only via Layer 3 (disabled))
  // (v7 was: shared VOICE fragment — meaning-level framing + sports analogies, no fake-precision telemetry)
  // (v6 was: source grounding / user copy + TOC retrieval / chapter-anchored generation + chapter dives / verified tier from a physical copy)
  // (v5 was: three-state grounding / never assert non-existence + frameworks produced even when contents unavailable)
  // (v4 was: tier ceiling / no false [verified] + grounding-constrained frameworks + per-framework disconfirming + diagram regenerates)
  // (v3 was PR B: depth-bound rigor + networked read-next + analytical diagram)
  // (v2 was #29: grounding + tier chips + "Where This Breaks Down" + no telemetry leak)
  deepDive: 4, // Batch AA citation check: strict TIER_INSTRUCTION + per-pass verifyCitations against that pass's web_search evidence. (v3: Batch AA: grounding anchor + territory map, learner inventory, DEPTH_SECTIONS skeleton, retrieval items per pass. (v2: Batch Z / Order D: system prompt is LENS + SUBJECT_FIDELITY, no reader goals)
  ladder: 6, // AA-2: SYSTEM_LEARNING bookshelf names The Snowball (Schroeder) correctly. (v5: Batch AA citation check: strict TIER_INSTRUCTION in rung sessions. (v4: Batch AA: pretest-set starting level, grounding + territory, inventory. (v3: SYSTEM_LEARNING bookshelf names Grover's Winning; v2: ladder prompt no longer bends modules toward passive income / BD)
  signals: 4, // Batch AA: strict TIER_INSTRUCTION; no search results → every signal inferred. (v3: Batch Z / Order D: VOICE composes from LENS; system prompt has no reader goals
  // (v2 was: + shared VOICE fragment)
};

// Stamp onto an artifact at generation time: { ...artifact, ...stampVersion('studyGuide') }.
export function stampVersion(type) {
  return { promptVersion: PROMPT_VERSION[type] || 0, generatedAt: Date.now() };
}

// True when the artifact was built by an older prompt than the current one.
export function isStale(artifact, type) {
  if (!artifact) return false;
  return (artifact.promptVersion || 0) < (PROMPT_VERSION[type] || 0);
}

// "generated 8/24/2026 · v2" — surfaced in the UI next to a regenerate control.
export function versionLabel(artifact) {
  const ts = artifact?.generatedAt || artifact?.createdAt;
  const date = ts ? new Date(ts).toLocaleDateString() : 'unknown date';
  return `generated ${date} · v${artifact?.promptVersion || 0}`;
}
