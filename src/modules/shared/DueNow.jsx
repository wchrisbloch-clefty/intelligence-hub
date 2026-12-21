// Phase 7 — SPACE (Batch AA1). What the SM-2 scheduler says is due, surfaced on
// Home and in the Skills container — not behind a Vault tab nobody opens.
// Reads the deck that phase 6 (RetrievalCheck → recordCardAttempt) writes.
import { useEffect, useState } from 'react';
import { useApp } from '../../App.jsx';
import { dueSummary, hydrateCards, hydrateIndex } from '../../lib/reviews.js';
import './protocol.css';

export default function DueNow({ compact = false }) {
  const { setActiveModule } = useApp();
  const [sum, setSum] = useState(() => dueSummary());
  useEffect(() => {
    let live = true;
    Promise.all([hydrateCards(), hydrateIndex()]).then(() => { if (live) setSum(dueSummary()); });
    const t = setInterval(() => setSum(dueSummary()), 60_000);
    return () => { live = false; clearInterval(t); };
  }, []);

  const n = sum.cards + sum.reviews.length;
  if (!sum.total && !sum.reviews.length) {
    return (
      <div className="pt-due">
        <div className="pt-due-empty">Nothing in your review deck yet. Every study guide, dive and lesson now ends with a short self-test — what you attempt lands here, scheduled by how you did.</div>
      </div>
    );
  }
  return (
    <div className="pt-due">
      <div className="pt-due-top">
        <span className="pt-due-n">{n}</span>
        <span className="pt-due-label">{n === 1 ? 'item' : 'items'} due now{!n && sum.nextDueAt ? ` · next ${new Date(sum.nextDueAt).toLocaleDateString()}` : ''}</span>
      </div>
      {n > 0 && (
        <ul className="pt-due-topics">
          {sum.topics.slice(0, compact ? 3 : 6).map((t) => (
            <li key={t.topic} className="pt-due-topic"><span>{t.topic}</span><span>{t.n} card{t.n === 1 ? '' : 's'}</span></li>
          ))}
          {sum.reviews.slice(0, compact ? 2 : 4).map((r) => (
            <li key={r.topicId} className="pt-due-topic"><span>{r.topicLabel}</span><span>review · {r.lastResult}</span></li>
          ))}
        </ul>
      )}
      <div className="pt-actions">
        <button type="button" className={`btn ${n ? 'btn-primary' : ''} pt-btn tap`} onClick={() => setActiveModule('vault')}>
          {n ? 'Review now' : 'Open review deck'}
        </button>
      </div>
      {sum.total > 0 && <div className="pt-due-empty">{sum.total} cards in the deck{sum.nextDueAt && n ? ` · next after these ${new Date(sum.nextDueAt).toLocaleDateString()}` : ''}.</div>}
    </div>
  );
}
