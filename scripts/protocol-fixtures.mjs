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
const RESULTS = [{ url: 'https://www.harpercollins.com/products/never-split-the-difference-chris-voss', title: 'Never Split the Difference' }, { url: 'https://www.pon.harvard.edu/daily/negotiation-skills-daily/tactical-empathy/', title: 'Tactical empathy — PON' }];
const foundAI = async (req) => { asked.push(req); req.onSearch?.({ searches: 1, results: RESULTS, errors: [] }); return 'ANCHOR: Tactical empathy is understanding a counterpart\'s feelings and saying them back (Voss, Never Split the Difference — HarperBusiness).\nTERRITORY: (a) labeling, mirroring … (b) … (c) … (d) …'; };
const g1 = await P.groundSubject({ subject: SUBJ, depth: 'deep', callAI: foundAI, force: true });
check('web pass sends searchEnabled:true (real retrieval, not job:web recall)', asked[0]?.searchEnabled === true);
check('found → tier reported + anchor + territory', g1.tier === 'reported' && /Voss/.test(g1.anchor) && /labeling/.test(g1.territory));
check('territory dropped below deep (phase 3 only at deep/expert)', P.groundingForDepth(g1, 'standard').territory === '' && P.groundingForDepth(g1, 'deep').territory !== '');
const nfCalls = [];
const nfAI = async (req) => { nfCalls.push(req); if (req.searchEnabled) req.onSearch?.({ searches: 1, results: [], errors: [] }); return req.searchEnabled ? 'NOT FOUND' : '(a) adjacent … (b) schools … (c) uncertain … (d) uncertain'; };
const g2 = await P.groundSubject({ subject: 'Zorblax method', depth: 'expert', callAI: nfAI, force: true });
check('NOT FOUND → kind none, tier inferred, NO invented anchor', g2.kind === 'none' && g2.tier === 'inferred' && g2.anchor === '');
check('territory still mapped from model knowledge, labelled inferred', g2.territoryTier === 'inferred' && /adjacent/.test(g2.territory) && nfCalls[1]?.searchEnabled !== true);
check('grounding prompt says none retrieved when not found', /none retrieved/i.test(P.groundingPrompt(g2)));
// The retrieval check: a confident, source-citing reply with ZERO search results
// is model recall — it must not become [reported] (the Chip War / Coffee Bean /
// TOC-web-pass failure mode, now caught at the boundary).
const liarAI = async (req) => { if (req.searchEnabled) { req.onSearch?.({ searches: 0, results: [], errors: [] }); return 'ANCHOR: The Zorblax method is a 1987 framework (Smith, Harvard Business Review).'; } return '(a) uncertain'; };
const g3 = await P.groundSubject({ subject: 'Zorblax framework', depth: 'standard', callAI: liarAI, force: true });
check('reply that CLAIMS sources but retrieved none → not-retrieved, [inferred], no anchor', g3.status === 'not-retrieved' && g3.tier === 'inferred' && g3.anchor === '');
check('found grounding records the retrieved sources + hosts', g1.sources?.length === 2 && /harpercollins\.com/.test(g1.detail));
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

// ── callClaude + search: the SSE the tools path always returns ───────────────
const sse = [
  { type: 'message_start', message: { id: 'm' } },
  { type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', id: 's1', name: 'web_search', input: {} } },
  { type: 'content_block_start', index: 1, content_block: { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', url: 'https://example.org/a', title: 'A' }, { type: 'web_search_result', url: 'https://example.org/b', title: 'B' }] } },
  { type: 'content_block_start', index: 2, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: 'ANCHOR: grounded ' } },
  { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: 'answer.' } },
  { type: 'message_stop' },
].map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const sseErr = `data: ${JSON.stringify({ type: 'content_block_start', index: 0, content_block: { type: 'web_search_tool_result', content: { type: 'web_search_tool_result_error', error_code: 'max_uses_exceeded' } } })}\n\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'From memory.' } })}\n\n`;
const realFetch = globalThis.fetch;
let sentBody = null; let sseBody = sse;
globalThis.fetch = async (url, init) => { if (String(url).includes('/api/chat')) { sentBody = JSON.parse(init.body); return new Response(sseBody, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }); } return realFetch(url, init); };
const U = await load('/src/utils.js');
let ev = null;
const txt = await U.callClaude({ system: 's', messages: [{ role: 'user', content: 'q' }], searchEnabled: true, job: 'web', onSearch: (e) => { ev = e; } });
check('non-streaming search call no longer throws on the SSE reply', txt === 'ANCHOR: grounded answer.');
check('search call is sent as a stream with the web_search tool', sentBody.stream === true && sentBody.tools?.[0]?.name === 'web_search');
check('evidence: 1 search, 2 result URLs', ev?.searches === 1 && ev.results.length === 2 && ev.results[0].url === 'https://example.org/a');
sseBody = sseErr; ev = null;
await U.callClaude({ system: 's', messages: [{ role: 'user', content: 'q' }], searchEnabled: true, onSearch: (e) => { ev = e; } });
check('server-tool error (HTTP 200, error object) is reported, zero results', ev?.results.length === 0 && ev.errors[0] === 'max_uses_exceeded');
globalThis.fetch = realFetch;

// ── Step 0: no [verified] chip renders without proof of primary text ────────
const { createElement: h } = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server');
const MD = (await load('/src/modules/shared/MD.jsx')).default;
const AS = (await load('/src/modules/shared/ArtifactSections.jsx')).default;
const forged = 'Claim one [verified]. Claim two [reported: Voss]. Claim three [inferred].';
const html0 = renderToStaticMarkup(h(MD, { text: forged }));
check('MD default-denies: a model-emitted [verified] renders as reported', !/data-tier="verified"/.test(html0) && /data-tier="reported"/.test(html0));
const html1 = renderToStaticMarkup(h(MD, { text: forged, maxTier: 'verified' }));
check('MD shows [verified] only when the caller passes proof (maxTier=verified)', /data-tier="verified"/.test(html1));
const html2 = renderToStaticMarkup(h(MD, { text: forged, maxTier: 'inferred' }));
check('MD caps everything at inferred when grounding earned nothing', !/data-tier="(verified|reported)"/.test(html2));
const html3 = renderToStaticMarkup(h(AS, { text: `## A\n${forged}\n## B\nMore [verified].`, isMobile: false }));
check('ArtifactSections (long artifacts) default-denies too', !/data-tier="verified"/.test(html3));

// ── Citation check: strict referents (claim TRUTH, not just shape) ─────────
const RG = await load('/src/lib/rigor.js');
const evid = { searches: 1, results: [{ url: 'https://www.harpercollins.com/products/the-way-of-excellence', title: 'The Way of Excellence — HarperOne' }], errors: [], citations: [{ url: 'https://www.bradstulberg.com/book', title: 'Brad Stulberg — The Way of Excellence', citedText: '…' }] };
const refs = RG.referentsFrom({ evidence: evid, labels: ['The Way of Excellence', 'HarperOne', 'publisher description'] });
const guide = `## Core Thesis
Excellence is a way of being [reported: HarperOne publisher description].
## Key Frameworks
**Groundedness** — stability before striving [reported: The Practice of Groundedness].
**Master of Change** — rugged flexibility [reported: Master of Change (Stulberg, 2023)].
**Pseudo-excellence** — the trap [reported: The Way of Excellence].
Consistency beats intensity [reported].
Evidence from the publisher [1] and the author's site [2], plus a study [3].
## Sources
[1] HarperOne — https://www.harpercollins.com/products/the-way-of-excellence
[2] bradstulberg.com — the book page
[3] Smith et al., Journal of Performance (2019)`;
const v = RG.verifyCitations(guide, refs);
console.log('\nCITATION LINE: ' + RG.citationLine(v.report));
check('THE FOUNDING BUG: the author\'s EARLIER books ([reported: The Practice of Groundedness], [reported: Master of Change]) drop to [inferred]',
  !/reported: The Practice of Groundedness|reported: Master of Change/.test(v.text) && v.report.downgraded.some((d) => /Practice of Groundedness/.test(d.label)) && v.report.downgraded.some((d) => /Master of Change/.test(d.label)));
check('the downgrade carries the reason "model recall of …, not retrieved"', v.report.downgraded.some((d) => /model recall of "The Practice of Groundedness", not retrieved/.test(d.reason)));
check('a [reported] naming the supplied publisher description is kept', /\[reported: HarperOne publisher description\]/.test(v.text));
check('a [reported] naming THIS book is kept', /\[reported: The Way of Excellence\]/.test(v.text));
check('a bare [reported] (no source named) drops to [inferred]', !/\[reported\]/.test(v.text) && v.report.downgraded.some((d) => d.label === '(no source named)'));
check('[1] (a retrieved result) and [2] (an API citation\'s host) are kept', /publisher \[1\]/.test(v.text) && /site \[2\]/.test(v.text));
check('[3] (never retrieved) is removed from the text and flagged in Sources', !/study \[3\]/.test(v.text) && /\[3\] Smith et al\., Journal of Performance \(2019\) — \*not retrieved \(model recall\)\*/.test(v.text));
check('report counts: 8 checked, 4 confirmed, 4 downgraded (2 recalled books, 1 bare, 1 unretrieved [3])', v.report.checked === 8 && v.report.confirmed === 4 && v.report.downgraded.length === 4);
const none = RG.verifyCitations('A [reported: Anything] claim [1].', []);
check('no referents at all → every [reported] and [n] fails (strict, no exemptions)', /\[inferred\]/.test(none.text) && !/\[1\]/.test(none.text) && none.report.confirmed === 0);
check('TIER_INSTRUCTION states the strict rule (recall of a named source → [inferred])', /recall from memory, even about a real, named source/.test(RG.TIER_INSTRUCTION));

// citations_delta is captured as evidence
{
  const sseC = [
    { type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', id: 's', name: 'web_search', input: {} } },
    { type: 'content_block_start', index: 1, content_block: { type: 'web_search_tool_result', content: [{ type: 'web_search_result', url: 'https://x.org/a', title: 'A' }] } },
    { type: 'content_block_delta', index: 2, delta: { type: 'citations_delta', citation: { type: 'web_search_result_location', url: 'https://x.org/a', title: 'A', cited_text: 'the cited span' } } },
    { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: 'Answer.' } },
  ].map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');
  const rf = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url).includes('/api/chat') ? new Response(sseC, { status: 200 }) : rf(url, init));
  let ev2 = null;
  await U.callClaude({ system: 's', messages: [{ role: 'user', content: 'q' }], searchEnabled: true, onToken: () => {}, onSearch: (e) => { ev2 = e; } });
  globalThis.fetch = rf;
  check('citations_delta captured as span-level evidence (url + cited_text)', ev2?.citations?.[0]?.url === 'https://x.org/a' && ev2.citations[0].citedText === 'the cited span');
}

// ── AA2: speakable ───────────────────────────────────────────────────────────
const sp = SP.speakableSections('Intro [reported: Chip War].\n## Thesis\n**Bold** claim [inferred].\n| A | B |\n|---|---|\n| 1 | 2 |\n```mermaid\nflowchart TD\nA-->B\n```\n## Next\n- item [verified]');
check('tier markers never reach speech', !sp.some((s) => /\[|reported|inferred|verified/.test(s.text)));
check('mermaid skipped, table spoken as rows', !sp.some((s) => /flowchart|-->/.test(s.text)) && sp.some((s) => /A: 1; B: 2/.test(s.text)));
check('sections follow ## (Introduction, Thesis, Next)', sp.map((s) => s.title).join('|') === 'Introduction|Thesis|Next');
check('chunks stay utterance-sized', SP.chunk('Word. '.repeat(400)).every((c) => c.length <= 220));

console.log(`\n${fails ? `${fails} FAILED` : 'ALL PASS'}`);
await vite.close();
process.exit(fails ? 1 : 0);
