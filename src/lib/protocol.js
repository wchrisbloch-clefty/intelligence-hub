// src/lib/protocol.js — the learning protocol as a LOOP (Batch AA1).
//
// Same shape as rigor.js: one module, composed by every generating surface,
// never seven steps bolted onto eight modules separately.
//
//   1 ASSESS     pretest (2–3 Qs, wrong answers welcome) → PROPOSED depth, plus an
//                INVENTORY: grounding retrieved, what the graph holds, and — on a
//                repeat visit — the learner's real retrieval record (phase 6/7).
//   2 RESEARCH   anchor on what the subject IS; real web retrieval (searchEnabled —
//                `job:'web'` alone never touches the web), NOT FOUND over invention,
//                degrade to ungrounded-but-tiered.
//   3 MAP THE TERRITORY  (deep/expert) adjacent concepts, schools, who disagrees,
//                what changed — SCAFFOLDING the learner navigates, tiered.
//   4 STRUCTURE  DEPTH_SECTIONS (rigor.js) is the single section skeleton.
//   5 WRITE      unchanged — each surface composes LENS + SUBJECT_FIDELITY.
//   6 TEST       every artifact emits retrieval items; attempted INLINE; attempts
//                write SM-2 cards and log confidence FROM PERFORMANCE.
//   7 SPACE      due items surface on Home; attempts move Skills' trajectory.
//
// THE LOOP: assess() reads the record recordAttempt() writes. That wiring is the
// point of the module — without it this is a pipeline.
//
// Why phases 6/7 are not optional: of ten study techniques reviewed by Dunlosky
// et al. only practice testing and distributed practice earned high utility;
// rereading (which reading a polished guide IS) rated low. An artifact the
// learner never tested is unfinished, and every surface shows it that way.

import { readLocal, writeThrough } from './storage.js';
import { allConcepts, getConcept, relatedConcepts, isJunkConcept, conceptKey, logConcept } from './graph.js';
import { recordCardAttempt } from './reviews.js';
import { buildSkills } from './skills.js';
import { rigorPrompt, normalizeDepth, DEPTHS } from './rigor.js';

export const RETRIEVAL_KEY = 'aether_retrieval_v1';     // { [conceptKey]: { topic, attempts:[…] } }
export const GROUNDING_KEY = 'aether_subject_grounding_v1'; // per-subject web-pass cache
const DAY = 86_400_000;
const GROUNDING_TTL = 7 * DAY;
const MAX_ATTEMPTS = 20;

// ═══ PHASE 1a — PRETEST ═════════════════════════════════════════════════════
// Short, cheap, MC so it auto-grades. Wrong answers are fine: the pretest effect
// (attempting before studying) improves retention even when the guess is wrong.
export function buildPretestPrompt(subject) {
  return `Write a 3-question PRETEST on "${subject}" — asked BEFORE the learner studies it, to calibrate depth. Range from basic to advanced: Q1 a foundational fact any newcomer should know, Q2 an intermediate concept, Q3 something only someone already fluent would get. Each is multiple choice with 4 short options. Test the subject on its own terms.
Return ONLY JSON, no fences: {"questions":[{"q":"…","options":["A. …","B. …","C. …","D. …"],"answer":"A"}]}`;
}

export function parsePretest(raw) {
  try {
    let t = String(raw || '').replace(/```json|```/gi, '').trim();
    const s = t.indexOf('{'), e = t.lastIndexOf('}');
    if (s !== -1 && e > s) t = t.slice(s, e + 1);
    const qs = JSON.parse(t)?.questions;
    if (!Array.isArray(qs)) return [];
    return qs.slice(0, 3).map((q) => ({
      type: 'mc', q: String(q.q || '').trim(),
      options: (q.options || []).slice(0, 4).map(String),
      answer: String(q.answer || '').trim().charAt(0).toUpperCase(),
    })).filter((q) => q.q && q.options.length >= 2 && q.answer);
  } catch { return []; }
}

// Pretest result + record → a PROPOSED depth (the manual override stays). The
// rule is deliberately simple and is stated back to the learner as `reason`.
//   strong pretest (≥ 2/3, or a record of recalling this subject) → go deep
//   middling (1/3)                                                  → standard
//   cold (0/3) or skipped with no history                           → standard foundations
// A surface passes `allowed` (DeepDive only offers deep/expert) and the proposal
// is clamped into it.
export function proposeDepth({ pretest = null, record = null, allowed = DEPTHS, fallback = 'standard' } = {}) {
  const clamp = (d) => {
    if (allowed.includes(d)) return d;
    const i = DEPTHS.indexOf(d);
    const ranked = [...allowed].sort((a, b) => Math.abs(DEPTHS.indexOf(a) - i) - Math.abs(DEPTHS.indexOf(b) - i));
    return ranked[0] || fallback;
  };
  const recPct = record?.attempts?.length ? record.lastPct : null;
  if (pretest && pretest.total) {
    const pct = Math.round((pretest.correct / pretest.total) * 100);
    if (pretest.correct === pretest.total && (recPct == null || recPct >= 70)) {
      return { depth: clamp('expert'), reason: `Pretest ${pretest.correct}/${pretest.total}${recPct != null ? ` and your last retrieval was ${recPct}%` : ''} — you know the basics; going to the frontier.` };
    }
    if (pct >= 60) return { depth: clamp('deep'), reason: `Pretest ${pretest.correct}/${pretest.total} — past the foundations; going deep.` };
    if (pretest.correct >= 1) return { depth: clamp('standard'), reason: `Pretest ${pretest.correct}/${pretest.total} — some footing; building the core first.` };
    return { depth: clamp('standard'), reason: `Pretest 0/${pretest.total} — new ground; starting with the foundations (the misses still help retention).` };
  }
  if (recPct != null) {
    return recPct >= 80
      ? { depth: clamp('deep'), reason: `No pretest — your last retrieval on this was ${recPct}%; going deep.` }
      : { depth: clamp('standard'), reason: `No pretest — your last retrieval on this was ${recPct}%; consolidating the core.` };
  }
  return { depth: clamp(fallback), reason: `Pretest skipped and no history — ${clamp(fallback)} depth by default.` };
}

// ═══ PHASE 6/7 RECORD — what assess() reads (the loop) ══════════════════════
export function loadRecords() { return readLocal(RETRIEVAL_KEY, {}) || {}; }

// The learner's retrieval record for a subject: attempts, last score, the items
// they MISSED (the most useful thing to feed back), and decaying skills nearby.
export function retrievalRecord(subject, records = loadRecords()) {
  const key = conceptKey(subject);
  const rec = records[key];
  const attempts = rec?.attempts || [];
  const last = attempts[0] || null;
  // Attempts are newest-first. A miss stays "missed" only until a LATER attempt
  // recalls it — otherwise the inventory would keep re-testing a learned item.
  const missed = []; const recalledSince = new Set();
  for (const a of attempts) {
    for (const m of a.missed || []) if (!recalledSince.has(m) && !missed.includes(m) && missed.length < 6) missed.push(m);
    for (const r of a.recalled || []) recalledSince.add(r);
  }
  return {
    topic: rec?.topic || subject,
    attempts,
    lastPct: last ? last.pct : null,
    lastAt: last ? last.at : null,
    missed,
  };
}

// ═══ PHASE 1b — INVENTORY ═══════════════════════════════════════════════════
// grounding: { kind:'catalog'|'publisher'|'web'|'user'|'none', label, detail, tier }
// Returns { lines:[{k,text,tone}], thin, graph, record, decaying, grounding }.
// Every line is something the learner can CHECK — no telemetry dressed as insight.
export function assess({ subject, grounding = null, depth = null } = {}) {
  const s = String(subject || '').trim();
  const concept = s ? getConcept(s) : null;
  const related = s ? relatedConcepts(s, 8).map((r) => r.concept).filter((c) => c && !isJunkConcept(c.topic)) : [];
  // A subject with no concept yet can still have graph neighbours by name.
  const lower = s.toLowerCase();
  const byName = !concept && s
    ? allConcepts().filter((c) => !isJunkConcept(c.topic) && c.topic.toLowerCase() !== lower
      && (c.topic.toLowerCase().includes(lower) || lower.includes(c.topic.toLowerCase())) && c.topic.length > 3).slice(0, 5)
    : [];
  const neighbours = [...related, ...byName].slice(0, 6);
  const record = retrievalRecord(s);
  let decaying = [];
  try {
    const names = new Set([lower, ...neighbours.map((c) => c.topic.toLowerCase())]);
    decaying = buildSkills().filter((k) => k.decaying && (names.has(k.name.toLowerCase()) || (k.conceptNames || []).some((n) => names.has(String(n).toLowerCase())))).map((k) => k.name).slice(0, 4);
  } catch { /* skills are best-effort context */ }

  const lines = [];
  const g = grounding || { kind: 'none' };
  const GLABEL = { catalog: 'Catalog record', publisher: 'Publisher description', web: 'Web retrieval', user: 'Your own copy', none: 'No grounding retrieved' };
  lines.push({
    k: 'grounding', tone: g.kind === 'none' || g.kind === 'pending' ? 'thin' : g.tier || 'reported',
    text: g.kind === 'pending'
      ? 'Retrieving sources now (running alongside your pretest) — the result is recorded on the artifact.'
      : g.kind === 'none'
      ? (g.detail || 'No catalog record or web source found — generating from general knowledge, tiered [inferred].')
      : `${GLABEL[g.kind] || g.label || 'Grounding'}${g.label && GLABEL[g.kind] ? ` — ${g.label}` : ''}${g.detail ? ` · ${g.detail}` : ''}`,
  });
  lines.push({
    k: 'graph', tone: concept || neighbours.length ? 'ok' : 'thin',
    text: concept
      ? `Already in your graph, touched in ${(concept.modules || []).length} place${(concept.modules || []).length === 1 ? '' : 's'}${neighbours.length ? `; connects to ${neighbours.slice(0, 4).map((c) => c.topic).join(', ')}` : ''}.`
      : neighbours.length
        ? `Not in your graph yet; nearby: ${neighbours.slice(0, 4).map((c) => c.topic).join(', ')}.`
        : 'Nothing in your graph on this yet.',
  });
  if (record.attempts.length) {
    lines.push({
      k: 'record', tone: record.lastPct >= 70 ? 'ok' : 'warn',
      text: `Your retrieval record: ${record.attempts.length} attempt${record.attempts.length === 1 ? '' : 's'}, last ${record.lastPct}% (${new Date(record.lastAt).toLocaleDateString()})${record.missed.length ? `. Missed before: ${record.missed.slice(0, 3).map((m) => `“${m}”`).join('; ')}` : ''}.`,
    });
  } else {
    lines.push({ k: 'record', tone: 'thin', text: 'No retrieval attempts on this yet — this artifact ends with your first.' });
  }
  if (decaying.length) lines.push({ k: 'decay', tone: 'warn', text: `Decaying nearby (no practice in 3+ weeks): ${decaying.join(', ')}.` });
  if (depth) lines.push({ k: 'depth', tone: 'ok', text: `Depth: ${depth}.` });

  const thin = (g.kind === 'none' || g.kind === 'pending') && !concept && !neighbours.length && !record.attempts.length;
  return { subject: s, at: Date.now(), lines, thin, grounding: g, record, decaying, neighbours: neighbours.map((c) => c.topic) };
}

// The inventory as a prompt fragment. Reads the RECORD (missed items) so a
// repeat visit targets what the learner actually got wrong. Never passes
// telemetry (counts, confidence numbers) — those are instrumentation, not content.
export function inventoryPrompt(a) {
  if (!a) return '';
  const parts = [];
  if (a.neighbours?.length) parts.push(`The learner has already studied nearby: ${a.neighbours.join(', ')}. Connect to these where the material genuinely invites it; do not re-teach them.`);
  if (a.record?.missed?.length) parts.push(`On earlier retrieval attempts the learner MISSED these — make sure the material makes them clear, and make at least one retrieval item test each again:\n${a.record.missed.map((m) => `- ${m}`).join('\n')}`);
  if (a.decaying?.length) parts.push(`Skills decaying nearby (reinforce in passing if relevant): ${a.decaying.join(', ')}.`);
  return parts.length ? `LEARNER INVENTORY (context, not subject matter):\n${parts.join('\n')}` : '';
}

// ═══ PHASE 2 + 3 — RESEARCH and MAP THE TERRITORY ═══════════════════════════
// Grounding is the floor at standard and above (surface = model knowledge by
// design). Only `searchEnabled` actually retrieves; a reply without it is model
// recall and is tiered [inferred], never [reported].
export const needsGrounding = (depth) => normalizeDepth(depth) !== 'surface';
export const needsTerritory = (depth) => ['deep', 'expert'].includes(normalizeDepth(depth));

const groundKey = (subject, territory) => `${conceptKey(subject)}|${territory ? 't' : 'a'}`;
function cachedGrounding(subject, territory) {
  const all = readLocal(GROUNDING_KEY, {}) || {};
  const fresh = (c) => (c && Date.now() - (c.at || 0) < GROUNDING_TTL ? c : null);
  // A territory pass also carries the anchor, so it satisfies an anchor-only ask.
  return fresh(all[groundKey(subject, territory)]) || (!territory ? fresh(all[groundKey(subject, true)]) : null);
}

// A grounding fetched at deep (anchor + territory) used at a shallower depth:
// phase 3 only runs at deep/expert, so drop the territory below that.
export function groundingForDepth(g, depth) {
  if (!g) return g;
  if (normalizeDepth(depth) === 'surface') return { ...g, kind: 'none', status: 'skipped', tier: 'inferred', anchor: '', territory: '', detail: 'Surface depth — model knowledge only, by design.' };
  return needsTerritory(depth) ? g : { ...g, territory: '' };
}
async function cacheGrounding(subject, territory, g) {
  const all = readLocal(GROUNDING_KEY, {}) || {};
  // Keep the cache small: newest 40 subjects.
  const entries = Object.entries({ ...all, [groundKey(subject, territory)]: g }).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 40);
  await writeThrough(GROUNDING_KEY, Object.fromEntries(entries));
}

const NOT_FOUND = /^\s*NOT FOUND\b/i;

// callAI is utils.callClaude (injected so this module stays testable).
// Returns { kind, status, tier, anchor, territory, territoryTier, detail, attempts }.
export async function groundSubject({ subject, depth = 'standard', kind = 'topic', callAI, force = false } = {}) {
  const s = String(subject || '').trim();
  const territory = needsTerritory(depth);
  const attempts = [];
  if (!s || !needsGrounding(depth)) {
    return { kind: 'none', status: 'skipped', tier: 'inferred', anchor: '', territory: '', territoryTier: 'inferred', detail: 'Surface depth — model knowledge only, by design.', attempts };
  }
  if (!force) { const c = cachedGrounding(s, territory); if (c) return { ...c, cached: true }; }

  const ask = `Using web search, find current, reliable sources about the ${kind} "${s}".
Report, from what you RETRIEVED (not memory):
ANCHOR: what "${s}" actually is — a 2–4 sentence factual definition/scope, naming the 1–3 most authoritative sources you found (title — publisher/author).${territory ? `
TERRITORY: a map of the surrounding subject matter — (a) 4–6 adjacent concepts the learner should know exist, (b) the main schools of thought or approaches, (c) who disagrees with whom and why (named), (d) what has changed recently (with dates). One line each, terse.` : ''}
If you cannot find reliable sources about THIS specific subject, reply exactly NOT FOUND. Never fill gaps from memory.`;

  let reply = '';
  let evidence = null; // what web_search ACTUALLY returned (callClaude onSearch)
  try {
    reply = await callAI({ system: 'You are a research librarian. Retrieve; do not recall. Report only what sources say about THIS subject.', messages: [{ role: 'user', content: ask }], searchEnabled: true, job: 'web', maxTokens: territory ? 1400 : 700, onSearch: (e) => { evidence = e; } });
    const n = evidence?.results?.length || 0;
    attempts.push({ source: 'web retrieval', detail: NOT_FOUND.test(reply) ? 'NOT FOUND' : `${evidence?.searches || 0} search(es), ${n} result(s)${evidence?.errors?.length ? `, errors: ${evidence.errors.join(', ')}` : ''}` });
  } catch (e) {
    attempts.push({ source: 'web retrieval', detail: `failed — ${e?.message || 'unavailable'}` });
  }
  // THE RETRIEVAL CHECK: a reply counts as retrieved only if web_search returned
  // results. Text that merely SAYS it found sources is model recall — the same
  // failure that surfaced three times (Chip War publisher block, Coffee Bean for
  // Kids page, the pre-AA TOC web pass).
  const retrieved = (evidence?.results?.length || 0) > 0;
  const found = reply && !NOT_FOUND.test(reply) && retrieved;
  const pick = (label) => {
    const m = new RegExp(`${label}:\\s*([\\s\\S]*?)(?=\\n[A-Z]{4,}:|$)`).exec(reply || '');
    return m ? m[1].trim() : '';
  };
  let out;
  if (found) {
    const hosts = [...new Set(evidence.results.map((r) => { try { return new URL(r.url).hostname.replace(/^www\./, ''); } catch { return ''; } }).filter(Boolean))];
    out = { kind: 'web', status: 'found', tier: 'reported', anchor: pick('ANCHOR') || reply.trim().slice(0, 1200), territory: territory ? pick('TERRITORY') : '', territoryTier: 'reported', detail: `retrieved ${evidence.results.length} result(s) — ${hosts.slice(0, 3).join(', ')}`, sources: evidence.results.slice(0, 8), attempts, at: Date.now() };
  } else {
    // Phase 3 still runs at deep/expert — from model knowledge, tiered [inferred],
    // and labelled so. The anchor stays empty: we never invent one.
    let terr = '';
    if (territory) {
      try {
        terr = await callAI({ system: 'Map a field from general knowledge. Be terse. Never invent names or dates you are unsure of — say "uncertain" instead.', messages: [{ role: 'user', content: `Map the territory around "${s}": (a) 4–6 adjacent concepts, (b) main schools of thought, (c) who disagrees and why, (d) what has plausibly changed recently (mark uncertain). One line each.` }], job: 'fast', maxTokens: 700 });
        attempts.push({ source: 'territory (model knowledge)', detail: 'ok' });
      } catch (e) { attempts.push({ source: 'territory (model knowledge)', detail: `failed — ${e?.message || 'unavailable'}` }); }
    }
    const status = !reply ? 'failed' : NOT_FOUND.test(reply) ? 'not-found' : 'not-retrieved';
    const detail = status === 'failed' ? 'web retrieval unavailable'
      : status === 'not-found' ? 'web search found no reliable source for this subject'
      : 'the reply cited sources but web search returned none — treated as model knowledge';
    out = { kind: 'none', status, tier: 'inferred', anchor: '', territory: terr.trim(), territoryTier: 'inferred', detail, attempts, at: Date.now() };
  }
  // Cache hits AND honest misses; never cache a transport failure (retryable).
  if (out.status !== 'failed') cacheGrounding(s, territory, out).catch(() => {});
  return out;
}

// The grounding as a prompt block. Territory is framed as SCAFFOLDING: the risk
// in phase 3 is the MODEL becoming expert instead of the learner.
export function groundingPrompt(g) {
  if (!g) return '';
  const parts = [];
  if (g.anchor) parts.push(`GROUNDING — what the subject IS (retrieved from web sources; tier [reported] — match this, do not contradict it):\n${g.anchor}`);
  else parts.push('GROUNDING: none retrieved. Write from general knowledge and tag those claims [inferred]. Never claim a source you did not retrieve.');
  if (g.territory) parts.push(`TERRITORY MAP (${g.territoryTier === 'reported' ? 'retrieved, [reported]' : 'model knowledge, [inferred]'}) — scaffolding for the learner to navigate, NOT a substitute: point to these neighbours and disagreements where relevant; do not summarize them all away.\n${g.territory}`);
  return parts.join('\n\n');
}

// Assessment grounding descriptor from a groundSubject() result.
export function groundingFrom(g) {
  if (!g || g.kind === 'none') return { kind: 'none', tier: 'inferred', detail: g?.status === 'skipped' ? g.detail : g?.detail ? `No catalog record; ${g.detail}. Generating from general knowledge, tiered [inferred].` : undefined };
  return { kind: g.kind, tier: g.tier, detail: g.detail };
}

// ═══ PHASE 4 — STRUCTURE ════════════════════════════════════════════════════
// DEPTH_SECTIONS is the single source of every surface's section skeleton.
// scope 'full' = the depth's rigor sections; 'tiers' = the tier-chips-only
// surfaces (Ladder, Quiz) — they still read the skeleton, at its `surface` row.
export function structurePrompt(depth = 'standard', { scope = 'full' } = {}) {
  return scope === 'tiers' ? rigorPrompt('surface') : rigorPrompt(normalizeDepth(depth));
}

// ═══ PHASE 6 — TEST ═════════════════════════════════════════════════════════
// Every generating surface appends this and splits the reply with splitRetrieval.
// BookClub's legacy `---CARDS---` separator is accepted too.
export const RETRIEVAL_SEP = '---RETRIEVAL---';
export function retrievalInstruction(n = 4) {
  return `After the content, output a line containing exactly ${RETRIEVAL_SEP} then a JSON array of ${n} retrieval-practice items testing the MOST important ideas above: [{"q":"a question answerable from memory — recall or application, not yes/no","a":"the answer, 1–2 sentences"}]. Questions must require producing the answer, not recognising it.`;
}

export function splitRetrieval(text) {
  const raw = String(text || '');
  const sep = raw.includes(RETRIEVAL_SEP) ? RETRIEVAL_SEP : raw.includes('---CARDS---') ? '---CARDS---' : null;
  if (!sep) return { body: raw.trim(), items: [] };
  const [body, tail] = raw.split(sep);
  let t = String(tail || '').replace(/```json|```/gi, '').trim();
  const s = t.indexOf('['), e = t.lastIndexOf(']');
  if (s !== -1 && e > s) t = t.slice(s, e + 1);
  let arr = [];
  try { arr = JSON.parse(t); } catch { arr = []; }
  const items = (Array.isArray(arr) ? arr : []).map((x) => ({
    q: String(x?.q || x?.front || x?.question || '').trim(),
    a: String(x?.a || x?.back || x?.answer || '').trim(),
  })).filter((x) => x.q && x.a).slice(0, 10);
  return { body: body.trim(), items };
}

// The live-streaming view: never show the JSON tail while it streams in.
export const streamBody = (acc) => String(acc || '').split(RETRIEVAL_SEP)[0].split('---CARDS---')[0].trim();

export const GRADE_SCORE = { got: 1, partial: 0.5, missed: 0 };
export const GRADE_QUALITY = { got: 5, partial: 3, missed: 1 };

// One attempt at an artifact's retrieval items. Writes, in order:
//   1. each item to the SM-2 deck, scheduled by PERFORMANCE (a miss is due now)
//   2. the attempt to the retrieval record (what assess() reads — the loop)
//   3. a graph observation whose confidence IS the score (module 'retrieval'),
//      so Skills' trajectory moves from recall, not from exposure.
// results: [{ q, a, grade:'got'|'partial'|'missed', response? }]
export async function recordAttempt({ subject, surface, artifactId = null, results = [], source = null } = {}) {
  const s = String(subject || '').trim();
  if (!s || !results.length) return { ok: false, code: 'empty' };
  const score = results.reduce((n, r) => n + (GRADE_SCORE[r.grade] ?? 0), 0);
  const pct = Math.round((score / results.length) * 100);
  for (const r of results) {
    recordCardAttempt({ front: r.q, back: r.a, quality: GRADE_QUALITY[r.grade] ?? 1, source: source || s, module: surface, topic: s });
  }
  const attempt = {
    at: Date.now(), surface, artifactId, pct, total: results.length,
    got: results.filter((r) => r.grade === 'got').length,
    missed: results.filter((r) => r.grade === 'missed').map((r) => r.q),
    recalled: results.filter((r) => r.grade === 'got').map((r) => r.q),
  };
  const all = loadRecords();
  const key = conceptKey(s);
  const prev = all[key] || { topic: s, attempts: [] };
  const next = { ...all, [key]: { topic: s, attempts: [attempt, ...(prev.attempts || [])].slice(0, MAX_ATTEMPTS) } };
  const w = await writeThrough(RETRIEVAL_KEY, next);
  const g = await logConcept({ topic: s, source: `${surface} retrieval · ${attempt.got}/${attempt.total}`, module: 'retrieval', confidence: Math.round(pct / 10), refs: source ? [source] : [] });
  return { ok: w.ok !== false, attempt, graph: g.graph };
}

// Quiz-shaped results (QuizMode / FieldManual) → recordAttempt grades.
export function quizResultsToGrades(results = []) {
  return (results || []).filter((r) => r.score !== null && r.score !== undefined).map((r) => ({
    q: r.question, a: [r.model, r.explanation].filter(Boolean).join(' — ') || '—',
    grade: r.score >= 1 || r.correct ? 'got' : r.score > 0 ? 'partial' : 'missed',
  }));
}

// ═══ PHASE 7 — SPACE ════════════════════════════════════════════════════════
// What's due across the SM-2 deck + topic reviews, grouped for Home.
export function testState(artifact) {
  if (!artifact?.retrieval?.items?.length) return 'none';
  return artifact.retrieval.attempt ? 'tested' : 'untested';
}
