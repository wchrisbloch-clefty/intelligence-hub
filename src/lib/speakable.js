// src/lib/speakable.js — markdown → what a listener should hear (Batch AA2).
//
// ReadAloud reads the RENDERED meaning, not the source: "[reported: Chip War]"
// must never be read as "bracket reported colon Chip War". Sections follow the
// same `## ` split ArtifactSections uses, so the player's section list matches
// the page's outline. Pure + dependency-free.

const TIER_RE = /\[(?:verified|inferred|reported(?::[^\]]*)?)\]/gi;

// A markdown table → one spoken line per row: "Header: value; Header: value."
function speakTable(rows) {
  const cells = (r) => r.replace(/^\s*\||\|\s*$/g, '').split('|').map((c) => c.trim());
  const isSep = (r) => /^\s*\|?\s*:?-{2,}/.test(r);
  const head = cells(rows[0]);
  const body = rows.slice(1).filter((r) => !isSep(r)).map(cells);
  if (!body.length) return head.join(', ') + '.';
  return body.map((row) => row.map((v, i) => (head[i] && v ? `${head[i]}: ${v}` : v)).filter(Boolean).join('; ') + '.').join('\n');
}

export function cleanInline(t) {
  return String(t || '')
    .replace(TIER_RE, '')
    .replace(/<[^>]+>/g, ' ')                       // html
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')            // images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')         // links → text
    .replace(/\[(\d+)\]/g, '')                       // [n] citation markers
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(\S(?:.*?\S)?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/https?:\/\/\S+/g, '')                  // bare URLs are noise aloud
    .replace(/[→⟶]/g, ' to ').replace(/[←]/g, ' from ').replace(/[·•]/g, ', ')
    .replace(/[✓✔]/g, '').replace(/[✗✘]/g, '')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

// Markdown body → plain speakable paragraphs.
export function toSpeech(md) {
  const lines = String(md || '').replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (/^\s*(```|~~~)/.test(l)) {                   // fenced block (mermaid, code, json) — skipped
      i++; while (i < lines.length && !/^\s*(```|~~~)/.test(lines[i])) i++; i++; continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l)) {                  // table run
      const rows = []; while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      out.push(cleanInline(speakTable(rows))); continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) { i++; continue; } // rules
    const h = /^\s*#{1,6}\s+(.*)$/.exec(l);
    if (h) { const t = cleanInline(h[1]); if (t) out.push(/[.!?:]$/.test(t) ? t : `${t}.`); i++; continue; }
    const t = cleanInline(l.replace(/^\s*>\s?/, '').replace(/^\s*([-*+]|\d+[.)])\s+/, ''));
    if (t) out.push(/[.!?:;,]$/.test(t) ? t : `${t}.`);
    i++;
  }
  return out.join('\n').replace(/\n{2,}/g, '\n').trim();
}

// Split on `## ` (same rule as ArtifactSections). Text before the first heading
// is an untitled intro section.
export function speakableSections(md) {
  const secs = []; let cur = { title: 'Introduction', lines: [] };
  for (const l of String(md || '').split('\n')) {
    const m = /^##\s+(.+)$/.exec(l);
    if (m) { if (cur.lines.join('').trim()) secs.push(cur); cur = { title: cleanInline(m[1]).replace(/[*_#]/g, '').trim(), lines: [l] }; }
    else cur.lines.push(l);
  }
  if (cur.lines.join('').trim()) secs.push(cur);
  return secs.map((s) => ({ title: s.title || 'Section', text: toSpeech(s.lines.join('\n')) })).filter((s) => s.text);
}

// Utterance-sized chunks. Long utterances stall or get cut (Chrome ~15s, iOS),
// so speak sentence groups of ≤ ~220 chars.
export function chunk(text, max = 220) {
  const sentences = String(text || '').split(/(?<=[.!?;:])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
  const out = []; let buf = '';
  for (const s of sentences) {
    if (s.length > max) { if (buf) { out.push(buf); buf = ''; } for (let i = 0; i < s.length; i += max) out.push(s.slice(i, i + max)); continue; }
    if ((buf + ' ' + s).trim().length > max) { out.push(buf); buf = s; } else buf = (buf + ' ' + s).trim();
  }
  if (buf) out.push(buf);
  return out;
}
