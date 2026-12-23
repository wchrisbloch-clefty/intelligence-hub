#!/usr/bin/env node
// Batch AA-0 — /api/health honesty, against the REAL api/_providers.js.
// Fixture 1 is CB's production health from 21 Dec 2026 (verbatim shape):
//   Groq + Gemini configured but FAILED, Grok + Perplexity missing, Claude ok.
// The old rollup read "configured/ok" on that payload. Run: node scripts/health-fixtures.mjs
import { rollupAI, emptyDetail, JOB_ORDER, JOB_CAPABILITIES } from '../api/_providers.js';

let fails = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`); if (!ok) fails++; };

const dec21 = {
  Groq:       { key: 'configured', test: 'failed', status: 200, detail: 'empty response body', durationMs: 111 },
  Gemini:     { key: 'configured', test: 'failed', status: 200, detail: 'empty response body', durationMs: 506 },
  Grok:       { key: 'missing', test: 'skipped' },
  Perplexity: { key: 'missing', test: 'skipped' },
  Claude:     { key: 'configured', test: 'ok', model: 'claude-sonnet-4-6', durationMs: 939 },
};
const r = rollupAI(dec21, JOB_ORDER);
console.log(JSON.stringify(r, null, 2));
check('21 Dec payload → degraded (was "configured/ok")', r.status === 'degraded');
check('failed providers named', r.failedProviders.join(',') === 'Groq,Gemini');
check('missing keys are "not configured", not failures', r.notConfigured.join(',') === 'Grok,Perplexity');
check('every chain still intact (Claude answers)', r.intactChains.length === 5 && !r.brokenChains.length);
check('fast falls past groq70, groq8, gemini → claude', r.chains.fast.answeredBy === 'claude' && r.chains.fast.fallsPast.join(',') === 'groq70,groq8,gemini');
check('cost flag on every volume chain that lands on Claude', ['fast', 'web', 'contrast', 'default'].every((j) => /Claude/.test(r.chains[j].costFlag || '')));
check('no cost flag on reason (Claude-first by design)', !r.chains.reason.costFlag && r.chains.reason.fallsPast.length === 0);

const allOk = rollupAI({ ...dec21, Groq: { key: 'configured', test: 'ok' }, Gemini: { key: 'configured', test: 'ok' } });
check('all configured pass (missing keys ignored) → ok', allOk.status === 'ok' && allOk.chains.fast.answeredBy === 'groq70');
const claudeDown = rollupAI({ ...dec21, Claude: { key: 'configured', test: 'failed', status: 401 } });
check('Groq+Gemini+Claude down → failed, every chain broken', claudeDown.status === 'failed' && claudeDown.brokenChains.length === 5);
const keyOnly = rollupAI({ Groq: 'configured', Gemini: 'configured', Grok: 'missing', Perplexity: 'missing', Claude: 'configured' });
check('?deep=0 (presence only) never claims a failure', keyOnly.status === 'ok' && keyOnly.failedProviders.length === 0);

// 0c — what a reasoning model returns when its budget is eaten by reasoning.
const groqEmpty = { choices: [{ index: 0, message: { role: 'assistant', content: '', reasoning: 'The user says ping' }, finish_reason: 'length' }], usage: { prompt_tokens: 72, completion_tokens: 8, completion_tokens_details: { reasoning_tokens: 8 } } };
const d = emptyDetail(groqEmpty, { finish: 'length', usage: groqEmpty.usage });
console.log('\n0c detail now reads:\n  ' + d);
check('empty 200 reports finish_reason verbatim', /finish_reason=length/.test(d));
check('empty 200 reports reasoning-token usage', /reasoning_tokens/.test(d));
check('empty 200 carries the raw upstream body', /upstream=\{"choices"/.test(d));

check('health declares web is a routing label, not retrieval', /routing label only/.test(JOB_CAPABILITIES.web));

// ── Storage failure evidence (credentialShape) — the value never appears ──────
process.env.SUPABASE_URL ||= ''; // _lib.js reads env lazily; import is side-effect free
const { credentialShape } = await import('../api/_lib.js');
const URL_OK = 'https://ujywrlbuwecitwkvzohb.supabase.co';
// The project's PUBLIC anon key (already in the repo) — the classic wrong-key paste.
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVqeXdybGJ1d2VjaXR3a3Z6b2hiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQyNzAwMjUsImV4cCI6MjEwOTg0NjAyNX0.89-ZeBmzPUDc0rbX5GrynsJBSEOBRjB36IfbqZC4E-g';
const a1 = credentialShape(URL_OK, ANON);
console.log('\nanon key pasted as service role →', JSON.stringify(a1));
check('legacy JWT: role decoded — anon pasted where service_role belongs is visible', a1.keyClass.startsWith('eyJ') && a1.jwtRole === 'anon');
check('legacy JWT: project ref matches the URL', a1.keyMatchesProject === true && a1.urlProjectRef === 'ujywrlbuwecitwkvzohb');
const a2 = credentialShape(URL_OK + ' ', 'sb_secret_abcdefghijklmnop\n');
console.log('secret key with a pasted newline →', JSON.stringify(a2));
check('trailing whitespace on the key is flagged', a2.keyWhitespace.trailing === true && a2.keyClass === 'sb_secret_' && a2.keyLength === 27);
check('whitespace on the URL is flagged', a2.urlWhitespace === true);
check('publishable key flagged as the wrong class', /WRONG/.test(credentialShape(URL_OK, 'sb_publishable_xyz').keyClass));
check('unrecognized + missing classes', credentialShape(URL_OK, 'abc123').keyClass === 'unrecognized' && credentialShape(URL_OK, undefined).keyClass === 'missing');
const other = credentialShape('https://hmblakpkglbkyhaghltz.supabase.co', ANON);
check('a key from a DIFFERENT project is flagged (keyMatchesProject false)', other.keyMatchesProject === false);
const dump = JSON.stringify([a1, a2, other]);
check('no diagnostic ever contains the key value', !dump.includes(ANON.split('.')[2]) && !dump.includes('abcdefghijklmnop') && !dump.includes(ANON.split('.')[1]));

console.log(`\n${fails ? `${fails} FAILED` : 'ALL PASS'}`);
process.exit(fails ? 1 : 0);
