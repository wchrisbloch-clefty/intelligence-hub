// ReadAloud — browser speechSynthesis reader for any markdown artifact (Batch AA2).
// Ported out of PodcastHub (voice pick + play/stop) and extended:
//   • reads the RENDERED meaning (lib/speakable.js strips tier markers, mermaid,
//     code; tables become spoken rows) — never "[reported colon Chip War]"
//   • follows the `## ` structure ArtifactSections parses: play / pause / previous
//     / next section, and names the section being read
//   • remembers position per artifact (aether_readaloud_v1) so it resumes later,
//     on any device
//   • iOS Safari: speech starts ONLY inside the Play tap handler (first speak()
//     is synchronous in the gesture); getVoices() fills asynchronously, so voices
//     are read on `voiceschanged` and re-read at play time. Pause is implemented
//     as cancel-and-remember (speechSynthesis.pause() is unreliable on iOS/Chrome),
//     and resume re-speaks from the current chunk — also from a tap.
// Browser speech only: no vendor, no key, no serverless function.
import { useEffect, useMemo, useRef, useState } from 'react';
import { readLocal, writeThrough } from '../../lib/storage.js';
import { speakableSections, chunk } from '../../lib/speakable.js';
import Icon from './Icon.jsx';
import './read-aloud.css';

const POS_KEY = 'aether_readaloud_v1';
const VOICE_KEY = 'aether_readaloud_voice';
const OWNER_EVT = 'readaloud:owner';
const supported = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';

// Same preference order PodcastHub used, plus a remembered choice.
export function pickVoice(voices, savedName) {
  const en = voices.filter((v) => /^en/i.test(v.lang));
  return voices.find((v) => v.name === savedName)
    || en.find((v) => /natural|premium|enhanced|siri/i.test(v.name))
    || en.find((v) => !v.localService)
    || en.find((v) => v.default) || en[0] || voices[0] || null;
}

export default function ReadAloud({ text, id, title }) {
  const sections = useMemo(() => speakableSections(text).map((s) => ({ ...s, chunks: chunk(s.text) })), [text]);
  const [ok] = useState(supported);
  const [voices, setVoices] = useState([]);
  const [voiceName, setVoiceName] = useState(() => readLocal(VOICE_KEY, ''));
  const [state, setState] = useState('idle'); // idle | playing | paused
  const [pos, setPos] = useState(() => { const p = (readLocal(POS_KEY, {}) || {})[id]; return p && p.sec != null ? p : { sec: 0, chunk: 0 }; });
  const run = useRef(0);       // invalidates stale onend after cancel()
  const posRef = useRef(pos);
  posRef.current = pos;

  // Voices arrive asynchronously (iOS, Chrome). Listen; don't assume.
  useEffect(() => {
    if (!ok) return undefined;
    const load = () => setVoices(window.speechSynthesis.getVoices() || []);
    load();
    window.speechSynthesis.addEventListener?.('voiceschanged', load);
    const t = setTimeout(load, 800);
    return () => { clearTimeout(t); window.speechSynthesis.removeEventListener?.('voiceschanged', load); };
  }, [ok]);

  // One reader at a time across the app; stop when another starts or we unmount.
  useEffect(() => {
    const onOwner = (e) => { if (e.detail !== id) { run.current++; setState((s) => (s === 'playing' ? 'paused' : s)); } };
    window.addEventListener(OWNER_EVT, onOwner);
    return () => window.removeEventListener(OWNER_EVT, onOwner);
  }, [id]);
  useEffect(() => () => { run.current++; try { if (ok) window.speechSynthesis.cancel(); } catch {} }, [ok]);

  // Reset when the artifact changes underneath us.
  useEffect(() => {
    const p = (readLocal(POS_KEY, {}) || {})[id];
    setPos(p && p.sec != null && p.sec < sections.length ? p : { sec: 0, chunk: 0 });
    setState('idle');
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ok || !sections.length) return null;

  const savePos = (p) => {
    const all = readLocal(POS_KEY, {}) || {};
    // Keep the map bounded: newest 60 artifacts.
    const next = Object.fromEntries(Object.entries({ ...all, [id]: { ...p, at: Date.now() } }).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 60));
    writeThrough(POS_KEY, next);
  };

  // Speak from (sec, chunk). MUST be reachable synchronously from a tap handler.
  const speakFrom = (sec, ci) => {
    const synth = window.speechSynthesis;
    const token = ++run.current;
    synth.cancel();
    window.dispatchEvent(new CustomEvent(OWNER_EVT, { detail: id }));
    const voice = pickVoice(voices.length ? voices : (synth.getVoices() || []), voiceName);
    const step = (s, c) => {
      if (token !== run.current) return;
      if (s >= sections.length) { setState('idle'); const p = { sec: 0, chunk: 0 }; setPos(p); savePos({ ...p, done: true }); return; }
      if (c >= sections[s].chunks.length) { step(s + 1, 0); return; }
      const p = { sec: s, chunk: c };
      setPos(p);
      if (c === 0) savePos(p);
      const u = new window.SpeechSynthesisUtterance(sections[s].chunks[c]);
      if (voice) { u.voice = voice; u.lang = voice.lang; }
      u.rate = 0.98;
      u.onend = () => step(s, c + 1);
      u.onerror = (e) => { if (token === run.current && e?.error !== 'interrupted' && e?.error !== 'canceled') setState('paused'); };
      synth.speak(u);
    };
    setState('playing');
    step(sec, ci);
  };

  const play = () => speakFrom(pos.sec, pos.chunk);
  const pause = () => { run.current++; window.speechSynthesis.cancel(); setState('paused'); savePos(posRef.current); };
  const jump = (d) => {
    const sec = Math.max(0, Math.min(sections.length - 1, pos.sec + d));
    if (state === 'playing') speakFrom(sec, 0);
    else { const p = { sec, chunk: 0 }; setPos(p); savePos(p); }
  };
  const restart = () => { if (state === 'playing') speakFrom(0, 0); else { setPos({ sec: 0, chunk: 0 }); savePos({ sec: 0, chunk: 0 }); } };
  const chooseVoice = (name) => { setVoiceName(name); writeThrough(VOICE_KEY, name); if (state === 'playing') { run.current++; window.speechSynthesis.cancel(); setState('paused'); } };

  const cur = sections[pos.sec] || sections[0];
  const resumable = state !== 'playing' && (pos.sec > 0 || pos.chunk > 0);
  const en = voices.filter((v) => /^en/i.test(v.lang));
  const active = pickVoice(voices, voiceName);

  return (
    <div className="ra" role="region" aria-label={`Read aloud${title ? `: ${title}` : ''}`} data-state={state}>
      <div className="ra-controls">
        <button type="button" className="ra-btn tap" onClick={() => jump(-1)} disabled={pos.sec === 0} aria-label="Previous section">
          <Icon name="SkipBack" size={18} />
        </button>
        {state === 'playing' ? (
          <button type="button" className="ra-btn ra-main tap" onClick={pause} aria-label="Pause reading">
            <Icon name="Pause" size={18} /> <span>Pause</span>
          </button>
        ) : (
          <button type="button" className="ra-btn ra-main tap" onClick={play} aria-label={resumable ? 'Resume reading' : 'Read aloud'}>
            <Icon name={resumable ? 'Play' : 'Volume2'} size={18} /> <span>{resumable ? 'Resume' : 'Listen'}</span>
          </button>
        )}
        <button type="button" className="ra-btn tap" onClick={() => jump(1)} disabled={pos.sec >= sections.length - 1} aria-label="Next section">
          <Icon name="SkipForward" size={18} />
        </button>
        {resumable && (
          <button type="button" className="ra-btn tap" onClick={restart} aria-label="Restart from the beginning">
            <Icon name="RefreshCw" size={16} />
          </button>
        )}
      </div>
      <div className="ra-now" aria-live="polite">
        <span className="ra-kicker">{state === 'playing' ? 'Reading' : resumable ? 'Paused at' : 'Read aloud'}</span>
        <span className="ra-sec">{cur.title}</span>
        <span className="ra-count">{pos.sec + 1}/{sections.length}</span>
      </div>
      {en.length > 1 && (
        <label className="ra-voice">
          <span className="ra-voice-label">Voice</span>
          <select className="ra-select" value={active?.name || ''} onChange={(e) => chooseVoice(e.target.value)}>
            {en.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}
