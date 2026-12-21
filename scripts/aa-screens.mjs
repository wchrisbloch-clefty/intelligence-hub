#!/usr/bin/env node
// Batch AA — screenshots of the INTERACTIVE protocol states the responsive audit
// can't reach (it renders landing states only). Serves dist/ via serve-local.mjs
// and answers /api/chat from canned replies so each state is reproducible.
// Output: docs/verification/aa-*.png. Run after `npm run build`.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'docs/verification');
fs.mkdirSync(OUT, { recursive: true });
const port = 4700 + Math.floor(Math.random() * 200);
const server = spawn(process.execPath, [path.join(ROOT, 'scripts/serve-local.mjs'), String(port)], { cwd: ROOT, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const base = `http://localhost:${port}`;

const PRETEST = { questions: [
  { q: 'What does a "label" name in a negotiation?', options: ['A. The counterpart’s emotion', 'B. Your price', 'C. The deadline', 'D. The venue'], answer: 'A' },
  { q: 'What is an accusation audit?', options: ['A. Listing the worst things they might think of you, up front', 'B. A legal review', 'C. A price anchor', 'D. A closing tactic'], answer: 'A' },
  { q: 'Why aim for "that’s right" over "you’re right"?', options: ['A. It signals they feel understood', 'B. It is shorter', 'C. It ends the call', 'D. It concedes price'], answer: 'A' },
] };
const QUIZ = { questions: [
  { type: 'mc', q: 'Tactical empathy is best described as…', options: ['A. Agreeing with the counterpart', 'B. Understanding and voicing their perspective', 'C. Sympathy', 'D. Mirroring body language'], answer: 'B', explanation: 'Voss: recognising and verbalising the other side’s feelings.' },
  { type: 'open', q: 'Write one label you could use with a vendor who just raised prices.', answer: '“It seems like your costs moved faster than you expected.”' },
] };

async function cannedChat(route) {
  const body = JSON.parse(route.request().postData() || '{}');
  const sys = typeof body.system === 'string' ? body.system : JSON.stringify(body.system || '');
  const user = JSON.stringify(body.messages || '');
  const searching = Array.isArray(body.tools) && body.tools.length > 0;
  let text = '{}';
  if (/calibration pretests/.test(sys)) text = JSON.stringify(PRETEST);
  else if (searching) text = /Zorblax/.test(user) ? 'NOT FOUND' : 'ANCHOR: Tactical empathy is understanding a counterpart’s feelings and mindset and saying them back (Chris Voss, Never Split the Difference — HarperBusiness, 2016; Harvard PON).\nTERRITORY: (a) labeling, mirroring, calibrated questions (b) Harvard principled negotiation vs. FBI hostage school (c) PON scholars vs. Voss on "splitting the difference" (d) 2024–26 AI negotiation agents adopt labeling.';
  else if (/Map a field/.test(sys)) text = '(a) uncertain adjacent concepts (b) no established schools found (c) uncertain (d) uncertain';
  else if (/self-assessment quiz/.test(user)) text = JSON.stringify(QUIZ);
  if (!body.stream) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text, provider: 'stub' }) });
  // Search calls stream (the real /api/chat tools path is always SSE) and carry
  // web_search evidence — results only when the stub "found" something.
  const ev = [];
  if (searching) {
    ev.push({ type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', id: 's1', name: 'web_search', input: {} } });
    ev.push({ type: 'content_block_start', index: 1, content_block: { type: 'web_search_tool_result', tool_use_id: 's1', content: text === 'NOT FOUND' ? [] : [{ type: 'web_search_result', url: 'https://www.pon.harvard.edu/tactical-empathy', title: 'PON' }, { type: 'web_search_result', url: 'https://www.harpercollins.com/never-split', title: 'HarperCollins' }] } });
  }
  ev.push({ type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text } });
  ev.push({ type: 'provider', provider: 'stub' });
  return route.fulfill({ status: 200, contentType: 'text/event-stream', body: ev.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') });
}

const browser = await chromium.launch();
async function open(viewport, theme, mode, seed = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: viewport.width < 800, isMobile: viewport.width < 800 });
  await ctx.addInitScript(({ t, seed }) => { try { localStorage.setItem('fr-theme', t); for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, JSON.stringify(v)); } catch {} }, { t: theme, seed });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.route('**/api/chat', cannedChat);
  await page.goto(`${base}/?mode=${mode}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  return { page, ctx, errs };
}
const shot = async (page, name, el) => { const f = path.join(OUT, `aa-${name}.png`); await (el ? page.locator(el).first().screenshot({ path: f }) : page.screenshot({ path: f, fullPage: false })); console.log('wrote', path.relative(ROOT, f)); };
const PHONE = { width: 390, height: 844 }, DESK = { width: 1280, height: 900 };
const log = [];

if (!process.env.ONLY || process.env.ONLY.includes('gate')) {
// 1 — Ladder gate: pretest, then the proposed depth (all right vs all wrong).
for (const [answer, tag] of [['A', 'right'], ['D', 'wrong']]) {
  const { page, ctx } = await open(DESK, 'light', 'ladder');
  await page.fill('input[aria-label="Subject to master"]', 'Tactical empathy');
  await page.click('text=Build my ladder');
  await page.waitForSelector('.pt-q');
  if (tag === 'right') await shot(page, 'gate-pretest-1280-light', '.pt-gate');
  for (let i = 0; i < 3; i++) await page.locator('.pt-q').nth(i).locator(`.pt-opt:has-text("${answer}.")`).click();
  await page.click('text=Check my answers');
  await page.waitForSelector('.pt-proposal');
  const proposal = await page.locator('.pt-proposal-text').innerText();
  log.push(`pretest all ${tag}: ${proposal}`);
  await shot(page, `gate-assess-${tag}-1280-light`, '.pt-gate');
  await ctx.close();
}
{ const { page, ctx } = await open(PHONE, 'dark', 'ladder');
  await page.fill('input[aria-label="Subject to master"]', 'Tactical empathy');
  await page.click('text=Build my ladder'); await page.waitForSelector('.pt-q');
  await shot(page, 'gate-pretest-390-dark'); await ctx.close(); }

}
if (!process.env.ONLY || process.env.ONLY.includes('quiz')) {
// 2 — QuizCenter on a bare topic: grounding attempted + tier (found vs thin).
for (const [topic, tag] of [['Tactical empathy', 'grounded'], ['Zorblax method', 'thin']]) {
  for (const [vp, th, sz] of [[DESK, 'light', '1280-light'], [PHONE, 'dark', '390-dark']]) {
    const { page, ctx } = await open(vp, th, 'quiz');
    await page.fill('input[aria-label="Custom quiz topic"]', topic);
    await page.click('text=Quiz Me');
    await page.waitForSelector('.pt-assess');
    await page.click('.qm-opt, .qm button >> nth=1').catch(() => {});
    await page.waitForTimeout(400);
    const lines = await page.locator('.pt-line').allInnerTexts();
    if (sz === '1280-light') log.push(`quiz ${tag}: ${lines.map((l) => l.replace(/\n/g, ': ')).join(' | ')}`);
    await shot(page, `quiz-${tag}-${sz}`);
    await ctx.close();
  }
}

}
// 3 — Academy level: ReadAloud + inline retrieval (untested → reveal), 390/1280 × both themes.
for (const [vp, w] of [[PHONE, 390], [DESK, 1280]]) for (const th of ['light', 'dark']) {
  const { page, ctx, errs } = await open(vp, th, 'academy');
  await page.locator('.fm-card').filter({ hasText: /Never Split|Negotiation/ }).first().getByRole('button', { name: 'Open', exact: true }).click();
  await page.waitForTimeout(300);
  await page.locator('.fm-level').first().click();
  await page.waitForSelector('.ra');
  await page.locator('.ra').scrollIntoViewIfNeeded();
  await shot(page, `readaloud-${w}-${th}`);
  if (w === 390 && th === 'light') {
    await page.locator('.pt-check').scrollIntoViewIfNeeded();
    await shot(page, `retrieval-untested-${w}-${th}`, '.pt-check');
    await page.click('text=Reveal answer');
    await shot(page, `retrieval-reveal-${w}-${th}`, '.pt-check');
  }
  if (errs.length) log.push(`page errors (${w}/${th}): ${errs.join(' | ')}`);
  await ctx.close();
}

// 4 — Phase 7: what's due on Home (seeded deck: 2 due, 1 later).
const now = Date.now();
const deck = [
  { id: 'c1', front: 'What does an accusation audit do?', back: '…', topic: 'Tactical empathy', interval: 1, easeFactor: 2.3, dueDate: now - 1000, reviews: 1 },
  { id: 'c2', front: 'What is a calibrated question?', back: '…', topic: 'Tactical empathy', interval: 1, easeFactor: 2.3, dueDate: now - 1000, reviews: 1 },
  { id: 'c3', front: 'Chip War: who founded Intel?', back: '…', topic: 'Chip War', interval: 6, easeFactor: 2.6, dueDate: now + 5 * 86400000, reviews: 2 },
];
for (const [vp, th, sz] of [[DESK, 'dark', '1280-dark'], [PHONE, 'light', '390-light']]) {
  const { page, ctx } = await open(vp, th, 'home', { aether_flashcards: deck });
  const due = page.locator('.pt-due').first();
  await due.waitFor({ timeout: 8000 });
  await due.scrollIntoViewIfNeeded();
  log.push(`home due (${sz}): ${(await due.innerText()).replace(/\n+/g, ' / ')}`);
  await shot(page, `home-due-${sz}`);
  await ctx.close();
}

// 5 — Citation check line: a board synthesis citing one real card and one recalled source.
{
  const board = [{ id: 'c1', content: 'https://www.pon.harvard.edu/tactical-empathy', type: 'url', column: 'collecting', createdAt: now }];
  for (const [vp, th, sz] of [[PHONE, 'dark', '390-dark'], [DESK, 'light', '1280-light']]) {
    const { page, ctx } = await open(vp, th, 'research', { aether_board: board });
    await page.route('**/api/chat', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: '## Brief\nLabels defuse objections [reported: pon.harvard.edu]. Calibrated questions beat demands [reported: Getting to Yes (Fisher & Ury)].', provider: 'stub' }) }));
    await page.getByRole('button', { name: /Board/i }).first().click().catch(() => {});
    await page.click('text=AI Synthesize All');
    await page.waitForSelector('.pt-cite');
    await page.click('.pt-cite-toggle');
    log.push(`citation line (${sz}): ${(await page.locator('.pt-cite').innerText()).replace(/\n+/g, ' / ')}`);
    await shot(page, `citation-line-${sz}`, '.rh-synth');
    await ctx.close();
  }
}

await browser.close(); server.kill();
console.log('\n' + log.join('\n'));
