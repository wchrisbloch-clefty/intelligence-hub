// Shared surfaces of the learning protocol (src/lib/protocol.js) — Batch AA1.
//
//   <ProtocolGate>   phase 1: a 3-question pretest (skippable), then the visible
//                    inventory + a PROPOSED depth with manual override, then the
//                    surface's own generation runs. Grounding (phase 2/3) starts
//                    the moment the gate opens, so the web pass runs WHILE the
//                    learner answers — the pretest hides the research latency.
//   <AssessBlock>    the ASSESS record, rendered ON the artifact (an assessment
//                    the learner can't see is one they can't check).
//   <RetrievalCheck> phase 6: the artifact's retrieval items, attempted inline.
//                    Until attempted, the artifact reads as UNFINISHED.
// Tokens only (protocol.css, pt-). Every control ≥ 44px on touch.
import { useEffect, useRef, useState } from 'react';
import { callClaude } from '../../utils.js';
import {
  buildPretestPrompt, parsePretest, proposeDepth, assess, retrievalRecord,
  groundSubject, groundingFrom, recordAttempt, GRADE_SCORE,
} from '../../lib/protocol.js';
import { DEPTHS, DEPTH_LABELS } from '../../lib/rigor.js';
import TierChip from './TierChip.jsx';
import Icon from './Icon.jsx';
import './protocol.css';

// ── Phase 1: pretest → inventory → proposed depth ───────────────────────────
export function ProtocolGate({
  subject, kind = 'topic', allowed = DEPTHS, fallback = 'standard', ground = true,
  groundingHint = null, onConfirm, onCancel, confirmLabel = 'Generate',
}) {
  const [stage, setStage] = useState('pretest'); // pretest | assess
  const [qs, setQs] = useState(null);             // null = loading, [] = unavailable
  const [answers, setAnswers] = useState({});
  const [pretest, setPretest] = useState(null);
  const [proposal, setProposal] = useState(null);
  const [depth, setDepth] = useState(fallback);
  const groundingRef = useRef(null);
  const [grounded, setGrounded] = useState(null); // the parallel grounding, once it resolves

  useEffect(() => {
    let live = true;
    setStage('pretest'); setQs(null); setAnswers({}); setPretest(null); setProposal(null);
    // Phase 2/3 start NOW, in parallel with the pretest (cached per subject).
    setGrounded(null);
    groundingRef.current = ground ? groundSubject({ subject, depth: 'deep', kind, callAI: callClaude }).catch(() => null) : Promise.resolve(null);
    if (ground) groundingRef.current.then((g) => { if (live) setGrounded(g || { kind: 'none', status: 'failed', detail: 'web retrieval unavailable' }); });
    callClaude({ system: 'You write short calibration pretests. JSON only.', messages: [{ role: 'user', content: buildPretestPrompt(subject) }], job: 'fast', maxTokens: 700 })
      .then((raw) => { if (live) setQs(parsePretest(raw)); })
      .catch(() => { if (live) setQs([]); });
    return () => { live = false; };
  }, [subject, kind, ground]);

  const finishPretest = (skip) => {
    const graded = skip || !qs?.length ? null : { correct: qs.filter((q, i) => answers[i] === q.answer).length, total: qs.length, answered: Object.keys(answers).length };
    const p = proposeDepth({ pretest: graded, record: retrievalRecord(subject), allowed, fallback });
    setPretest(graded); setProposal(p); setDepth(p.depth); setStage('assess');
  };

  // Never state a grounding result before it exists: while the parallel pass is
  // still running the line says so; once it resolves it shows what came back.
  const gNow = groundingHint || (ground ? (grounded ? groundingFrom(grounded) : { kind: 'pending' }) : null);
  const inventory = stage === 'assess' ? assess({ subject, grounding: gNow }) : null;

  return (
    <div className="pt-gate" role="group" aria-label={`Before generating: ${subject}`}>
      <div className="pt-kicker"><Icon name="ListChecks" size={14} /> Before we write — {stage === 'pretest' ? 'warm-up' : 'assess'}</div>
      <div className="pt-subject">{subject}</div>

      {stage === 'pretest' && (
        <>
          <p className="pt-note">Three quick questions first. Guessing wrong is fine — attempting before you study improves retention, and your answers set the depth.</p>
          {qs === null && <div className="pt-loading" aria-live="polite">Writing 3 warm-up questions…</div>}
          {qs && qs.length === 0 && <div className="pt-note" data-tone="thin">Couldn't write a pretest right now — skip to choose a depth.</div>}
          {qs && qs.map((q, i) => (
            <fieldset key={i} className="pt-q">
              <legend className="pt-q-text">{i + 1}. {q.q}</legend>
              <div className="pt-opts">
                {q.options.map((o) => {
                  const letter = o.trim().charAt(0).toUpperCase();
                  return (
                    <button type="button" key={o} className="pt-opt tap" aria-pressed={answers[i] === letter}
                      onClick={() => setAnswers((a) => ({ ...a, [i]: letter }))}>{o}</button>
                  );
                })}
              </div>
            </fieldset>
          ))}
          <div className="pt-actions">
            <button type="button" className="btn btn-primary pt-btn tap" disabled={!qs?.length || Object.keys(answers).length < qs.length} onClick={() => finishPretest(false)}>Check my answers</button>
            <button type="button" className="pt-btn pt-ghost tap" onClick={() => finishPretest(true)}>Skip pretest</button>
            {onCancel && <button type="button" className="pt-btn pt-ghost tap" onClick={onCancel}>Cancel</button>}
          </div>
        </>
      )}

      {stage === 'assess' && (
        <>
          {pretest && qs && (
            <ol className="pt-review">
              {qs.map((q, i) => (
                <li key={i} data-ok={answers[i] === q.answer ? '' : undefined}>
                  <span className="pt-review-mark">{answers[i] === q.answer ? '✓' : '✗'}</span> {q.q} <span className="pt-review-ans">— {q.answer}</span>
                </li>
              ))}
            </ol>
          )}
          <AssessLines lines={inventory.lines} />
          <div className="pt-proposal">
            <div className="pt-proposal-text"><b>Proposed depth: {DEPTH_LABELS[proposal.depth]}.</b> {proposal.reason}</div>
            <div className="pt-depths" role="radiogroup" aria-label="Depth">
              {allowed.map((d) => (
                <button type="button" key={d} role="radio" aria-checked={depth === d} className="pt-depth tap" onClick={() => setDepth(d)}>
                  {DEPTH_LABELS[d]}{d === proposal.depth ? ' · proposed' : ''}
                </button>
              ))}
            </div>
          </div>
          <div className="pt-actions">
            <button type="button" className="btn btn-primary pt-btn tap"
              onClick={() => onConfirm({ depth, pretest, proposal, overridden: depth !== proposal.depth, inventory, groundingPromise: groundingRef.current })}>
              {confirmLabel} at {DEPTH_LABELS[depth]}
            </button>
            {onCancel && <button type="button" className="pt-btn pt-ghost tap" onClick={onCancel}>Cancel</button>}
          </div>
        </>
      )}
    </div>
  );
}

function AssessLines({ lines }) {
  return (
    <ul className="pt-lines">
      {(lines || []).map((l) => (
        <li key={l.k} className="pt-line" data-tone={l.tone}>
          <span className="pt-line-k">{{ grounding: 'Grounding', graph: 'Your graph', record: 'Your record', decay: 'Decay', depth: 'Depth' }[l.k] || l.k}</span>
          <span className="pt-line-text">{l.text}</span>
        </li>
      ))}
    </ul>
  );
}

// ── The ASSESS record, rendered on the artifact ─────────────────────────────
// `assessment` is what the surface stored at generation: { lines, pretest,
// proposal, depth, overridden, grounding:{tier}, at }.
export function AssessBlock({ assessment }) {
  const [open, setOpen] = useState(true);
  if (!assessment?.lines?.length) return null;
  const a = assessment;
  return (
    <section className="pt-assess" aria-label="Assessment">
      <button type="button" className="pt-assess-head tap" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="pt-kicker"><Icon name="ListChecks" size={14} /> Assess</span>
        <span className="pt-assess-sum">
          {a.pretest ? `pretest ${a.pretest.correct}/${a.pretest.total}` : 'no pretest'} · {DEPTH_LABELS[a.depth] || a.depth}{a.overridden ? ' (your override)' : a.proposal ? ' (proposed)' : ''}
          {a.grounding?.tier && <> · <TierChip tier={a.grounding.tier} size={8} /></>}
        </span>
        <Icon name={open ? 'ChevronUp' : 'ChevronDown'} size={16} />
      </button>
      {open && (
        <>
          <AssessLines lines={a.lines} />
          {a.proposal && <div className="pt-assess-reason">{a.proposal.reason}{a.overridden ? ` You chose ${DEPTH_LABELS[a.depth]} instead.` : ''}</div>}
          {a.thin && <div className="pt-assess-reason" data-tone="thin">Thin inventory — treat this artifact as a first pass from general knowledge.</div>}
        </>
      )}
    </section>
  );
}

// Assemble the stored assessment after grounding resolves (the inventory is
// recomputed WITH the grounding that was actually retrieved).
export function buildAssessment({ subject, gate, grounding }) {
  const inv = assess({ subject, grounding, depth: null });
  return {
    at: Date.now(), subject, lines: inv.lines, thin: inv.thin, grounding: inv.grounding,
    pretest: gate?.pretest || null, proposal: gate?.proposal || null,
    depth: gate?.depth || null, overridden: !!gate?.overridden,
    recordSeen: { attempts: inv.record.attempts.length, lastPct: inv.record.lastPct, missed: inv.record.missed },
  };
}

// ── Phase 6: inline retrieval ───────────────────────────────────────────────
// attempt: the stored attempt ({at,pct,got,total}) or null. onAttempt(attempt)
// lets the surface persist it onto the artifact.
export function RetrievalCheck({ items, subject, surface, artifactId, source, attempt, onAttempt, onGraph }) {
  const [idx, setIdx] = useState(0);
  const [response, setResponse] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [results, setResults] = useState([]);
  const [saving, setSaving] = useState(false);
  const [retesting, setRetesting] = useState(false);
  if (!items?.length) return null;

  const tested = attempt && !retesting;
  if (tested) {
    return (
      <section className="pt-check" data-state="tested" aria-label="Retrieval check">
        <div className="pt-check-head">
          <span className="pt-kicker"><Icon name="Check" size={14} /> Tested</span>
          <span className="pt-check-sum">{attempt.got}/{attempt.total} recalled · {attempt.pct}% · {new Date(attempt.at).toLocaleDateString()}</span>
        </div>
        <p className="pt-note">Every item is in your review deck, scheduled by how you did — misses come back first.</p>
        <button type="button" className="pt-btn pt-ghost tap" onClick={() => { setRetesting(true); setIdx(0); setResults([]); setRevealed(false); setResponse(''); }}>
          <Icon name="Repeat" size={14} /> Test again
        </button>
      </section>
    );
  }

  const item = items[idx];
  const grade = async (g) => {
    const next = [...results, { q: item.q, a: item.a, grade: g, response }];
    setResults(next); setResponse(''); setRevealed(false);
    if (idx < items.length - 1) { setIdx(idx + 1); return; }
    setSaving(true);
    const r = await recordAttempt({ subject, surface, artifactId, results: next, source });
    setSaving(false); setRetesting(false);
    if (r.graph) onGraph?.(r.graph);
    onAttempt?.(r.attempt || { at: Date.now(), pct: Math.round(next.reduce((n, x) => n + GRADE_SCORE[x.grade], 0) / next.length * 100), got: next.filter((x) => x.grade === 'got').length, total: next.length });
  };

  return (
    <section className="pt-check" data-state="untested" aria-label="Retrieval check">
      <div className="pt-check-head">
        <span className="pt-kicker" data-tone="warn"><Icon name="AlertTriangle" size={14} /> Unfinished — test yourself</span>
        <span className="pt-check-sum">{idx + 1} of {items.length}</span>
      </div>
      <p className="pt-note">Answer from memory before you look. This is the step that makes it stick; the artifact isn't done until you have tried.</p>
      <div className="pt-check-q">{item.q}</div>
      {!revealed ? (
        <>
          <textarea className="pt-input" rows={2} value={response} onChange={(e) => setResponse(e.target.value)}
            placeholder="Your answer (or answer in your head)…" aria-label="Your answer" />
          <button type="button" className="btn btn-primary pt-btn tap" onClick={() => setRevealed(true)}>Reveal answer</button>
        </>
      ) : (
        <>
          <div className="pt-check-a">{item.a}{item.tier && <> <TierChip tier={item.tier} size={8} /></>}</div>
          <div className="pt-grades" role="group" aria-label="How did you do?">
            <button type="button" className="pt-grade tap" data-g="missed" disabled={saving} onClick={() => grade('missed')}>Missed</button>
            <button type="button" className="pt-grade tap" data-g="partial" disabled={saving} onClick={() => grade('partial')}>Partly</button>
            <button type="button" className="pt-grade tap" data-g="got" disabled={saving} onClick={() => grade('got')}>Got it</button>
          </div>
        </>
      )}
      {saving && <div className="pt-loading">Scheduling your reviews…</div>}
    </section>
  );
}

// Small header chip for an artifact: Unfinished / Tested.
export function TestStateChip({ attempt, hasItems }) {
  if (!hasItems) return null;
  return attempt
    ? <span className="pt-state" data-state="tested">Tested {attempt.pct}%</span>
    : <span className="pt-state" data-state="untested">Unfinished — not tested</span>;
}

// The citation check's visible line (Batch AA). Shows what was confirmed against
// retrieval and WHY anything was downgraded ("model recall of X, not retrieved"),
// so a bare [inferred] badge still carries its reason.
export function CitationLine({ report }) {
  const [open, setOpen] = useState(false);
  if (!report?.checked) return null;
  const d = report.downgraded || [];
  return (
    <div className="pt-cite" data-clean={d.length ? undefined : ''}>
      <span className="pt-cite-head">
        <Icon name={d.length ? 'AlertTriangle' : 'Check'} size={13} />
        {report.confirmed} of {report.checked} citation{report.checked === 1 ? '' : 's'} confirmed against what was retrieved
        {d.length > 0 && <>; {d.length} downgraded to inferred</>}
      </span>
      {d.length > 0 && (
        <button type="button" className="pt-cite-toggle tap" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? 'Hide reasons' : 'Why'}
        </button>
      )}
      {open && (
        <ul className="pt-cite-list">
          {d.map((x, i) => <li key={i}><b>{x.label}</b> — {x.reason}</li>)}
        </ul>
      )}
    </div>
  );
}
