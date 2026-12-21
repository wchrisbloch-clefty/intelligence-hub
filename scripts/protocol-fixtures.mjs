#!/usr/bin/env node
// Batch AA — the learning protocol, end to end, against the REAL modules
// (storage → graph → reviews → skills → protocol) with only the network stubbed:
//   localStorage = in-memory; fetch(/api/storage) = 503 no_storage (local-only);
//   callAI = a mock that records what it was asked (so we can assert searchEnabled).
// Run: node scripts/protocol-fixtures.mjs   (exit 1 on any failed check)

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  key: (i) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
};
globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({ error: 'no_storage' }) });

// The app's imports are extensionless (Vite resolution) — load through Vite's SSR
// module loader so this exercises the exact modules the app ships.
const { createServer } = await import('vite');
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
const load = (p) => vite.ssrLoadModule(p);
const P = await load('/src/lib/protocol.js');
const R = await load('/src/lib/reviews.js');
const G = await load('/src/lib/graph.js');
const S = await load('/src/lib/skills.js');
const SP = await load('/src/lib/speakable.js');

let fails = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`); if (!ok) fails++; };
const SUBJ = 'Tactical empathy';

// ── Phase 1b on a FIRST visit: honest when thin ──────────────────────────────
const a1 = P.assess({ subject: SUBJ, grounding: P.groundingFrom({ kind: 'none', status: 'not-found', detail: 'web search found no reliable source for this subject' }) });
console.log('\nASSESS, first visit:'); a1.lines.forEach((l) => console.log(`   [${l.k}] ${l.text}`));
check('first visit is flagged thin', a1.thin === true);
check('grounding line says nothing found + inferred', /No catalog record; .*no reliable source.*\[inferred\]/i.test(a1.lines[0].text));
check('graph line says nothing in graph', /Nothing in your graph/.test(a1.lines[1].text));
check('record line says no attempts yet', /No retrieval attempts/.test(a1.lines[2].text));

// ── Phase 1a: the pretest CHANGES the proposed depth ─────────────────────────
const cold = P.proposeDepth({ pretest: { correct: 0, total: 3 } });
const mid = P.proposeDepth({ pretest: { correct: 2, total: 3 } });
const hot = P.proposeDepth({ pretest: { correct: 3, total: 3 } });
const diveHot = P.proposeDepth({ pretest: { correct: 0, total: 3 }, allowed: ['deep', 'expert'] });
console.log('\nPROPOSED DEPTH by pretest:'); [cold, mid, hot].forEach((p) => console.log(`   ${p.depth.padEnd(8)} ${p.reason}`));
check('0/3 → standard', cold.depth === 'standard');
check('2/3 → deep', mid.depth === 'deep');
check('3/3 → expert', hot.depth === 'expert');
check('clamped into a surface\'s allowed set (DeepDive: deep/expert only)', diveHot.depth === 'deep');
check('pretest parser grades MC letters', P.parsePretest('```json\n{"questions":[{"q":"Q?","options":["A. x","B. y"],"answer":"B. y"}]}\n```')[0]?.answer === 'B');

// ── Phase 2/3: real retrieval only via searchEnabled; NOT FOUND degrades ─────
const asked = [];
const foundAI = async (req) => { asked.push(req); return 'ANCHOR: Tactical empathy is understanding a counterpart\'s feelings and saying them back (Voss, Never Split the Difference — HarperBusiness).\nTERRITORY: (a) labeling, mirroring … (b) … (c) … (d) …'; };
const g1 = await P.groundSubject({ subject: SUBJ, depth: 'deep', callAI: foundAI, force: true });
check('web pass sends searchEnabled:true (real retrieval, not job:web recall)', asked[0]?.searchEnabled === true);
check('found → tier reported + anchor + territory', g1.tier === 'reported' && /Voss/.test(g1.anchor) && /labeling/.test(g1.territory));
check('territory dropped below deep (phase 3 only at deep/expert)', P.groundingForDepth(g1, 'standard').territory === '' && P.groundingForDepth(g1, 'deep').territory !== '');
const nfCalls = [];
const nfAI = async (req) => { nfCalls.push(req); return req.searchEnabled ? 'NOT FOUND' : '(a) adjacent … (b) schools … (c) uncertain … (d) uncertain'; };
const g2 = await P.groundSubject({ subject: 'Zorblax method', depth: 'expert', callAI: nfAI, force: true });
check('NOT FOUND → kind none, tier inferred, NO invented anchor', g2.kind === 'none' && g2.tier === 'inferred' && g2.anchor === '');
check('territory still mapped from model knowledge, labelled inferred', g2.territoryTier === 'inferred' && /adjacent/.test(g2.territory) && nfCalls[1]?.searchEnabled !== true);
check('grounding prompt says none retrieved when not found', /none retrieved/i.test(P.groundingPrompt(g2)));
const cachedCall = [];
await P.groundSubject({ subject: SUBJ, depth: 'standard', callAI: async (r) => { cachedCall.push(r); return 'x'; } });
check('anchor-only ask is served from the cached territory pass (no second web call)', cachedCall.length === 0);

// ── Phase 4: DEPTH_SECTIONS is the skeleton ──────────────────────────────────
check('structurePrompt(deep) carries lineage + breakdown', /Intellectual Lineage/.test(P.structurePrompt('deep')) && /Where This Breaks Down/.test(P.structurePrompt('deep')));
check('tiers-only scope carries the tier rule but no sections', /\[verified\]/.test(P.structurePrompt('deep', { scope: 'tiers' })) && !/Lineage/.test(P.structurePrompt('deep', { scope: 'tiers' })));

// ── Phase 6: items generated, attempted, written by PERFORMANCE ──────────────
const reply = `## Core\nBody text [reported: Voss].\n${P.RETRIEVAL_SEP}\n[{"q":"What is a label?","a":"A sentence naming the counterpart's feeling."},{"q":"What does an accusation audit do?","a":"Lists the worst things they could think of you, first."},{"q":"Why prefer 'that's right' over 'you're right'?","a":"It signals they feel understood, not dismissed."}]`;
const { body, items } = P.splitRetrieval(reply);
check('splitRetrieval: body without the JSON tail', !body.includes(P.RETRIEVAL_SEP) && body.startsWith('## Core'));
check('splitRetrieval: 3 items', items.length === 3);
check('legacy ---CARDS--- (front/back) also parses', P.splitRetrieval('x\n---CARDS---\n[{"front":"F","back":"B"}]').items[0]?.q === 'F');

const before = Date.now();
const res = await P.recordAttempt({
  subject: SUBJ, surface: 'books', artifactId: 'guide:nsd', source: 'Never Split the Difference',
  results: [{ ...items[0], grade: 'got' }, { ...items[1], grade: 'missed' }, { ...items[2], grade: 'partial' }],
});
console.log('\nATTEMPT:', JSON.stringify(res.attempt));
check('attempt pct = (1 + 0 + 0.5)/3 = 50%', res.attempt.pct === 50);
const cards = R.loadCards();
const byQ = Object.fromEntries(cards.map((c) => [c.front, c]));
check('SM-2 deck received all 3 items', cards.length === 3);
check('miss is due NOW', byQ[items[1].q].dueDate <= Date.now());
check('partial is due in ~1 day', byQ[items[2].q].dueDate - before >= 0.9 * 86_400_000);
check('got is scheduled out (≥1 day), ease up', byQ[items[0].q].dueDate - before >= 0.9 * 86_400_000 && byQ[items[0].q].easeFactor > 2.5);
const concept = G.getConcept(SUBJ);
check('graph confidence comes FROM THE ATTEMPT (5/10), module retrieval', concept?.confidence === 5 && concept.sources[0].module === 'retrieval');
// Exposure (generation/reading) logs carry no confidence — they can't move it.
await G.logConcept({ topic: SUBJ, source: 'Never Split the Difference', module: 'books' });
check('an exposure log afterwards leaves confidence unchanged', G.getConcept(SUBJ).confidence === 5);
const sk = S.buildSkills([]).find((k) => k.name === SUBJ);
check('Skills shows the retrieval trajectory (1 attempt, last 5/10)', sk?.retrieval?.attempts === 1 && sk.retrieval.last.confidence === 5 && sk.confidence === 5);
// Re-attempt reschedules the SAME card (no duplicate)
await P.recordAttempt({ subject: SUBJ, surface: 'books', artifactId: 'guide:nsd', results: [{ ...items[1], grade: 'got' }] });
check('a second attempt reschedules the existing card, never duplicates', R.loadCards().length === 3 && R.loadCards().find((c) => c.front === items[1].q).dueDate > Date.now());

// ── Phase 7: due surfaced ────────────────────────────────────────────────────
R.recordCardAttempt({ front: 'Mirror — what is it?', back: 'Repeat the last 1–3 words.', quality: 1, topic: SUBJ });
const due = R.dueSummary();
console.log('\nDUE NOW:', JSON.stringify(due.topics), `${due.cards} card(s)`);
check('dueSummary counts the missed card under its topic', due.cards >= 1 && due.topics.some((t) => t.topic === SUBJ));

// ── THE LOOP: second visit — ASSESS reads the record ─────────────────────────
const a2 = P.assess({ subject: SUBJ, grounding: P.groundingFrom(g1) });
console.log('\nASSESS, second visit:'); a2.lines.forEach((l) => console.log(`   [${l.k}] ${l.text}`));
const rec = a2.lines.find((l) => l.k === 'record');
check('second visit is NOT thin', a2.thin === false);
check('record line reports the real attempts + last score', /2 attempts, last 100%/.test(rec.text) || /attempts?, last \d+%/.test(rec.text));
// items[1] was missed, then recalled on the retest → no longer "missed".
check('a miss recalled on a later attempt is no longer reported as missed', !rec.text.includes(items[1].q));
// A fresh miss that is still outstanding IS reported and fed back.
await P.recordAttempt({ subject: SUBJ, surface: 'quiz', artifactId: 'quiz:1', results: [{ q: 'What is a calibrated question?', a: 'An open how/what question.', grade: 'missed' }] });
const a3 = P.assess({ subject: SUBJ });
const rec3 = a3.lines.find((l) => l.k === 'record');
console.log(`   [record, after a quiz miss] ${rec3.text}`);
check('record line names an outstanding miss', rec3.text.includes('What is a calibrated question?'));
check('inventory prompt feeds the outstanding miss back to the writer', P.inventoryPrompt(a3).includes('What is a calibrated question?'));
check('proposal reads the record when the pretest is skipped', /last retrieval/.test(P.proposeDepth({ pretest: null, record: P.retrievalRecord(SUBJ) }).reason));

// ── AA2: speakable ───────────────────────────────────────────────────────────
const sp = SP.speakableSections('Intro [reported: Chip War].\n## Thesis\n**Bold** claim [inferred].\n| A | B |\n|---|---|\n| 1 | 2 |\n```mermaid\nflowchart TD\nA-->B\n```\n## Next\n- item [verified]');
check('tier markers never reach speech', !sp.some((s) => /\[|reported|inferred|verified/.test(s.text)));
check('mermaid skipped, table spoken as rows', !sp.some((s) => /flowchart|-->/.test(s.text)) && sp.some((s) => /A: 1; B: 2/.test(s.text)));
check('sections follow ## (Introduction, Thesis, Next)', sp.map((s) => s.title).join('|') === 'Introduction|Thesis|Next');
check('chunks stay utterance-sized', SP.chunk('Word. '.repeat(400)).every((c) => c.length <= 220));

console.log(`\n${fails ? `${fails} FAILED` : 'ALL PASS'}`);
await vite.close();
process.exit(fails ? 1 : 0);
