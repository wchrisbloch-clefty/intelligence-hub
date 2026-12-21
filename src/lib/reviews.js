// Spaced repetition (SM-2).
//   review:{topicId} = { topicId, topicLabel, ease, interval, reps, dueAt, lastResult, updatedAt }
//   reviews           = [ { topicId, topicLabel, dueAt, interval, ease, lastResult } ]  (index)
// Scheduled on quiz completion; Home surfaces whatever is due.
import { readLocal, writeThrough, hydrate, storage } from './storage.js';

const IDX = 'reviews';
const key = (topicId) => `review:${topicId}`;
const DAY = 86_400_000;

// Grade buttons → SM-2 quality (0–5).
export const GRADES = [
  { id: 'again', label: 'Again', quality: 1 },
  { id: 'hard',  label: 'Hard',  quality: 3 },
  { id: 'good',  label: 'Good',  quality: 4 },
  { id: 'easy',  label: 'Easy',  quality: 5 },
];

// Quiz percentage → SM-2 quality.
export function pctToQuality(pct) {
  if (pct >= 90) return 5;
  if (pct >= 75) return 4;
  if (pct >= 60) return 3;
  if (pct >= 40) return 2;
  if (pct >= 20) return 1;
  return 0;
}

// Core SM-2 step. `prev` may be undefined for a first schedule.
export function schedule(prev, quality) {
  let ease = prev?.ease ?? 2.5;
  let reps = prev?.reps ?? 0;
  let interval;
  if (quality < 3) {
    reps = 0;
    interval = 0; // lapse — resurface today for another pass
  } else {
    if (reps === 0) interval = 1;
    else if (reps === 1) interval = 6;
    else interval = Math.round((prev?.interval || 1) * ease);
    reps += 1;
  }
  ease = ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
  if (ease < 1.3) ease = 1.3;
  return { ease: Math.round(ease * 100) / 100, reps, interval, dueAt: Date.now() + interval * DAY };
}

export function loadIndex() { return readLocal(IDX, []); }
export async function hydrateIndex() { const r = await hydrate(IDX); return Array.isArray(r) ? r : undefined; }
export function loadReview(topicId) { return readLocal(key(topicId), null); }

function persist(review) {
  writeThrough(key(review.topicId), review);
  const meta = { topicId: review.topicId, topicLabel: review.topicLabel, dueAt: review.dueAt, interval: review.interval, ease: review.ease, lastResult: review.lastResult };
  const next = [meta, ...loadIndex().filter(s => s.topicId !== review.topicId)].sort((a, b) => a.dueAt - b.dueAt);
  writeThrough(IDX, next);
  return next;
}

// Upsert a review from a completed quiz.
export function recordQuizResult({ topicId, topicLabel, results }) {
  if (!topicId) return;
  const graded = (results || []).filter(r => r.score !== null && r.score !== undefined);
  const pct = graded.length ? Math.round((graded.filter(r => r.score > 0).length / graded.length) * 100) : 0;
  gradeTopic(topicId, pctToQuality(pct), { topicLabel, lastResult: `${pct}%` });
}

// Apply a grade (from Home buttons or a quiz) and reschedule.
export function gradeTopic(topicId, quality, { topicLabel, lastResult } = {}) {
  const prev = loadReview(topicId);
  const s = schedule(prev, quality);
  const review = {
    topicId,
    topicLabel: topicLabel || prev?.topicLabel || topicId,
    ...s,
    lastResult: lastResult ?? (quality >= 3 ? 'recalled' : 'missed'),
    updatedAt: Date.now(),
  };
  persist(review);
  return review;
}

export function removeReview(topicId) {
  storage.delete(key(topicId));
  const next = loadIndex().filter(s => s.topicId !== topicId);
  writeThrough(IDX, next);
  return next;
}

export function dueReviews(index = loadIndex(), now = Date.now()) {
  return index.filter(r => r.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt);
}

// ── Flashcards (aether_flashcards) ──────────────────────────────────────────
// MasteryVault holds the cards and studies them; nothing used to write to them,
// so the Vault was always empty. createCard is the single entry point every
// learning module pushes to — manually via an "Add to Vault" affordance and
// automatically from quiz misses and Academy confirm-ledger items. New cards
// enter SM-2 immediately (due now), matching the Vault's card schema plus
// provenance (source / module / topic) so a card traces back to where it came
// from.
const FLASH = 'aether_flashcards';
const cardId = () => 'card_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const norm = (s) => String(s || '').trim();

export function loadCards() { return readLocal(FLASH, []); }
export async function hydrateCards() { const r = await hydrate(FLASH); return Array.isArray(r) ? r : undefined; }

// Returns { ok, created, card, reason } — created:false with reason:'duplicate'
// when a card with the same front already exists, so callers can say so.
export function createCard({ front, back, source = null, module = null, topic = null } = {}) {
  const f = norm(front), b = norm(back);
  if (!f || !b) return { ok: false, created: false, reason: 'empty' };
  const cards = loadCards();
  const dup = cards.find((c) => norm(c.front).toLowerCase() === f.toLowerCase());
  if (dup) return { ok: true, created: false, reason: 'duplicate', card: dup };
  const card = {
    id: cardId(), front: f, back: b,
    source, module, topic,
    interval: 1, easeFactor: 2.5, dueDate: Date.now(), reviews: 0, createdAt: Date.now(),
  };
  writeThrough(FLASH, [card, ...cards]);   // enters SM-2 immediately (due now)
  return { ok: true, created: true, card };
}

export function cardCount() { return loadCards().length; }

// Batch AA / phase 6: write a card FROM AN ATTEMPT. The schedule comes from how
// the learner actually did (SM-2 quality 0–5), not "due now" for everything:
//   miss (<3)  → due now, interval 1, ease −0.2   (relearn today)
//   partial(3) → due in 1 day, ease −0.05
//   got (≥4)   → due in max(1, interval×ease) days, ease +0.1
// Field names match MasteryVault's own SM-2 (interval / easeFactor / dueDate /
// reviews). A re-attempt of an existing card (same front) reschedules it rather
// than duplicating, so a second visit moves the same card.
export function recordCardAttempt({ front, back, quality = 1, source = null, module = null, topic = null } = {}) {
  const f = norm(front), b = norm(back);
  if (!f || !b) return { ok: false, reason: 'empty' };
  const cards = loadCards();
  const i = cards.findIndex((c) => norm(c.front).toLowerCase() === f.toLowerCase());
  const prev = i >= 0 ? cards[i] : { id: cardId(), front: f, back: b, source, module, topic, interval: 1, easeFactor: 2.5, reviews: 0, createdAt: Date.now() };
  let { interval = 1, easeFactor = 2.5 } = prev;
  let dueDate;
  if (quality < 3) { interval = 1; easeFactor = Math.max(1.3, easeFactor - 0.2); dueDate = Date.now(); }
  else if (quality === 3) { interval = 1; easeFactor = Math.max(1.3, easeFactor - 0.05); dueDate = Date.now() + DAY; }
  else { interval = Math.min(30, Math.max(1, Math.round((i >= 0 ? interval : 1) * (i >= 0 ? easeFactor : 1)))); easeFactor = Math.min(3, easeFactor + 0.1); dueDate = Date.now() + interval * DAY; }
  const card = { ...prev, interval, easeFactor: Math.round(easeFactor * 100) / 100, dueDate, reviews: (prev.reviews || 0) + 1, lastQuality: quality, lastAttemptAt: Date.now() };
  const next = i >= 0 ? cards.map((c, j) => (j === i ? card : c)) : [card, ...cards];
  writeThrough(FLASH, next);
  return { ok: true, created: i < 0, card };
}

// Phase 7: everything due now — SM-2 cards grouped by topic + topic reviews.
export function dueSummary(now = Date.now()) {
  const cards = loadCards().filter((c) => (c.dueDate || 0) <= now);
  const byTopic = {};
  for (const c of cards) { const t = c.topic || 'Unsorted'; byTopic[t] = (byTopic[t] || 0) + 1; }
  const topics = Object.entries(byTopic).map(([topic, n]) => ({ topic, n })).sort((a, b) => b.n - a.n);
  const reviews = dueReviews(loadIndex(), now);
  const nextCard = loadCards().filter((c) => (c.dueDate || 0) > now).sort((a, b) => a.dueDate - b.dueDate)[0] || null;
  return { cards: cards.length, topics, reviews, nextDueAt: nextCard?.dueDate || null, total: loadCards().length };
}
