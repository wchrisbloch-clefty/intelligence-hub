#!/usr/bin/env node
// AA-2 — study-guide assembly, against the REAL modules (vite SSR loader).
// Covers the 24 Dec K1 failures: Chip War truncated mid-framework (54 chapters),
// Excellence lost its cards at the cap, 0 chapter entries tiered, a model-written
// provenance note claiming more than the grounding supplied.
// Run: node scripts/guide-fixtures.mjs
const { createServer } = await import('vite');
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
const A = await vite.ssrLoadModule('/src/lib/guideAssembly.js');
const T = await vite.ssrLoadModule('/src/lib/tocTypes.js');
const P = await vite.ssrLoadModule('/src/lib/protocol.js');
const R = await vite.ssrLoadModule('/src/lib/rigor.js');
const BC = await vite.ssrLoadModule('/src/modules/BookClub.jsx');
let fails = 0;
const check = (n, ok, d = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? `  — ${d}` : ''}`); if (!ok) fails++; };

// 54 chapters in 8 parts — Chip War's real shape.
const lines = [];
const parts = [7, 8, 7, 7, 6, 7, 6, 6]; let n = 0;
parts.forEach((k, pi) => { lines.push(`Part ${['I','II','III','IV','V','VI','VII','VIII'][pi]}: Part ${pi + 1} title`); for (let i = 0; i < k; i++) lines.push(`Chapter title ${++n}`); });
const entries = T.typeTOC(lines);
const chunks = A.chunkChapters(entries);
console.log('Chip War chunks:', chunks.map((c) => `${c.part?.label || '-'}:${c.chapters.length}`).join(' '));
check('54 chapters → every chunk ≤ CHUNK_MAX (12)', chunks.every((c) => c.chapters.length <= A.CHUNK_MAX));
check('every chapter lands in exactly one chunk, in order', chunks.flatMap((c) => c.chapters.map((e) => e.n)).join(',') === Array.from({ length: 54 }, (_, i) => i + 1).join(','));
check('chunks follow the TOC\'s own Parts', chunks.every((c) => c.part && /^Part/.test(c.part.label)));
const big = T.typeTOC(['Part I: One', ...Array.from({ length: 30 }, (_, i) => `Ch ${i + 1}`)]);
check('a Part larger than 12 is split (30 → 12/12/6)', A.chunkChapters(big).map((c) => c.chapters.length).join('/') === '12/12/6');

// The truncated Chip War frame: cut mid-sentence inside the first framework's
// disconfirming signal, no Sources, no Evidence, no cards.
const truncated = `## Core Thesis\nChips run the world [reported: Chip War].\n## Key Frameworks\n**Choke points** — control the narrowest step. **Disconfirming signal:** if a rival fab reaches parity within`;
let threw = null;
try { P.splitRetrieval(truncated); R.capTierMarkers(truncated, 'reported'); R.verifyCitations(truncated, []); BC.extractFrameworks(truncated); } catch (e) { threw = e; }
check('CB\'s hypothesis tested: no parse step THROWS on a truncated guide (so a throw did not drop Chip War)', threw === null, threw?.message);
const c1 = A.assessCompleteness({ body: truncated, depth: 'deep', hasTOC: true, expectedChapters: ['Chapter title 1'], stops: [{ part: 'frame', stop: 'max_tokens' }], items: [] });
console.log('  incomplete reasons:', c1.reasons);
check('truncated guide is INCOMPLETE (limit hit, sections missing, chapters missing, no items, mid-sentence)', !c1.complete && c1.reasons.length === 5);
check('missing honesty sections are named', ['Evidence Quality', 'Sources'].every((x) => c1.missingSections.includes(x)));
// Excellence: every section present, cards cut at the cap.
const excellence = ['## Core Thesis', 'x.', '## Chapter Guide', '### Ch. 1. The Biology of Excellence [reported: catalog]', 'y [inferred].', '## Key Frameworks', 'a.', '## Applied Scenarios', 'b.', '## Application Prompts', 'c.', '## Field Summary', 'd.', '## Evidence Quality', 'e.', '## Sources', '- f.', '## Intellectual Lineage', 'g.', '## Where This Breaks Down', 'h.'].join('\n');
const c2 = A.assessCompleteness({ body: excellence, depth: 'deep', hasTOC: true, expectedChapters: ['The Biology of Excellence'], stops: [{ part: 'frame', stop: 'end_turn' }], items: [] });
check('Excellence (all sections, cards lost) is still flagged: "no retrieval items"', !c2.complete && c2.reasons.length === 1 && /retrieval items/.test(c2.reasons[0]));
const c3 = A.assessCompleteness({ body: excellence, depth: 'deep', hasTOC: true, expectedChapters: ['The Biology of Excellence'], stops: [], items: [{ q: 'q', a: 'a' }] });
check('a complete guide passes', c3.complete, c3.reasons.join('; '));
check('NSD at STANDARD depth does not require Lineage / Breaks Down', !A.requiredSections('standard', { hasTOC: true }).includes('Intellectual Lineage'));

// Per-chapter tiers: structure keeps the TOC tier; substance can never inherit it.
const chunkText = `### Part II — The circuitry\n#### Ch. 22. ARM\nARM Holdings pioneered the reduced instruction set (RISC) architecture [reported: Chip War].\n#### Ch. 23. Next\nPlain prose with no marker at all.`;
const tiered = A.enforceChapterTiers(chunkText, { structureTier: 'reported', structureSource: 'Library catalog (MARC 505)' });
console.log('  tiered chunk:\n' + tiered.split('\n').map((l) => '    ' + l).join('\n'));
check('every chapter heading carries the TOC structure tier', (tiered.match(/^#### .*\[reported: Library catalog \(MARC 505\)\]$/gm) || []).length === 2);
check('chapter SUBSTANCE claiming [reported] is capped to [inferred] (the ARM/RISC sentence)', /RISC\) architecture \[inferred\]/.test(tiered) && !/RISC\) architecture \[reported/.test(tiered));
check('an untiered chapter paragraph gets [inferred] — no chapter renders untiered', /no marker at all\. \[inferred\]/.test(tiered));
check('Part headings carry no claim marker', /^### Part II — The circuitry$/m.test(tiered));
const userTiered = A.enforceChapterTiers(`### Ch. 1. One\nFrom her copy [verified].`, { structureTier: 'verified', substanceCeiling: 'verified' });
check('with the reader\'s own text, substance may keep [verified]', /copy \[verified\]/.test(userTiered) && /Ch\. 1\. One \[verified\]/.test(userTiered));

// Provenance is written by code from the grounding record.
const note = A.availabilityNote({ tocChapters: ['a', 'b', 'c'], tocSourceLabel: 'Library catalog (libcat.library.tamu.edu, MARC 505)' });
console.log('  note:\n' + note.split('\n').map((l) => '    ' + l).join('\n'));
check('a TOC-only grounding says the TOC gives TITLES AND ORDER only', /TITLES AND ORDER only/.test(note) && /model knowledge/.test(note));
const frame = `# Study Guide\n## Core Thesis\nT.\n## Key Frameworks\nK.\n## Sources\n- Voss (2016).\n\n**Note on source integrity:** All chapter-level content is drawn from the catalog grounding provided.\n\n**Transparency note:** derived from the chapter structure.`;
const asm = A.assembleGuide({ frame, chapterGuide: '### Ch. 1. One [reported: x]\nBody [inferred].', note });
check('model-written provenance notes are removed', !/Note on source integrity|Transparency note|drawn from the catalog grounding/.test(asm));
check('the code-written section comes first; Chapter Guide sits after Core Thesis, before Key Frameworks', asm.indexOf('What This Guide Is Built On') < asm.indexOf('Core Thesis') && asm.indexOf('Core Thesis') < asm.indexOf('Chapter Guide') && asm.indexOf('Chapter Guide') < asm.indexOf('Key Frameworks'));
check('endsCleanly: trailing tier marker after a full stop is clean; a cut sentence is not', A.endsCleanly('A claim. [inferred]') && !A.endsCleanly('if a rival fab reaches parity within'));

console.log(`\n${fails ? `${fails} FAILED` : 'ALL PASS'}`);
await vite.close();
process.exit(fails ? 1 : 0);
