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

console.log(`\n${fails ? `${fails} FAILED` : 'ALL PASS'}`);
process.exit(fails ? 1 : 0);
