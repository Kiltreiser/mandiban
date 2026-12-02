// Deck parsing and export. Accepts:
//  - TSV / CSV / pipe-separated text, with or without a header row
//  - "# name: ...", "# category: ...", "# emoji: ...", "# description: ..." metadata lines
//  - Pleco flashcard exports (hanzi<TAB>pinyin<TAB>definition, "//" category lines, simp[trad] headwords)
//  - JSON: {name, category, cards:[{hanzi, pinyin, english, ...}]} or an array of cards
//  - GuiHua-style rows: ["安靜","ānjìng","quiet"],
import { parse, isHan } from './pinyin.js';

export const FIELDS = ['hanzi', 'pinyin', 'english', 'example', 'example_pinyin', 'example_english', 'notes', 'level',
  'type', 'pattern', 'pattern_english', 'cloze', 'distractors', 'chunks', 'alt_order'];
// Grammar/pattern cards (type = pattern): hanzi is a whole sentence. Optional extras:
//   cloze        the part to blank out; "因為…所以" blanks two places
//   distractors  wrong answers for the gap, separated by /
//   chunks       the sentence split for word-order practice, separated by /
//   alt_order    other correct orders (chunks joined, no punctuation), separated by /
export const PATTERN_FIELDS = FIELDS.slice(8);

const ALIASES = {
  hanzi: ['hanzi', 'chinese', 'traditional', 'word', 'character', 'characters', 'front', 'term', '漢字', '汉字', '詞', '詞彙', '中文', '字'],
  pinyin: ['pinyin', 'reading', 'pronunciation', 'zhuyin', 'bopomofo', '拼音', '注音', 'romanization'],
  english: ['english', 'meaning', 'definition', 'translation', 'gloss', 'back', 'en', '英文', '意思'],
  example: ['example', 'sentence', 'example sentence', '例句'],
  example_pinyin: ['example_pinyin', 'example pinyin', 'sentence pinyin', 'example reading'],
  example_english: ['example_english', 'example english', 'sentence english', 'example translation', 'sentence translation'],
  notes: ['notes', 'note', 'comment', 'comments', '備註'],
  level: ['level', 'band', 'tocfl', 'cefr', '等級'],
  type: ['type', 'card type', 'kind'],
  pattern: ['pattern', 'structure', 'grammar', '句型', '語法'],
  pattern_english: ['pattern_english', 'pattern english', 'pattern meaning', 'grammar meaning'],
  cloze: ['cloze', 'gap', 'blank', 'answer'],
  distractors: ['distractors', 'wrong answers', 'wrong', 'options'],
  chunks: ['chunks', 'word order', 'order', 'parts'],
  alt_order: ['alt_order', 'alt order', 'alternative order', 'alternatives'],
};
const ALIAS_MAP = new Map();
for (const [f, list] of Object.entries(ALIASES)) for (const a of list) ALIAS_MAP.set(a.toLowerCase(), f);

const hanRatio = s => { const ch = [...(s || '')]; return ch.length ? ch.filter(isHan).length / ch.length : 0; };
const hanCount = s => [...(s || '')].filter(isHan).length;

function parseDelimited(text, delim) {
  // RFC 4180-ish: quotes, doubled quotes, newlines inside quotes
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && cell.trim() === '') { q = true; cell = ''; }
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(c => c.trim())).filter(r => r.some(c => c));
}

// Split a single line: try tab, pipe, comma, ideographic comma, semicolon, then whitespace.
function splitLine(line) {
  for (const d of ['\t', '|', ',', '，', ';']) {
    if (!line.includes(d)) continue;
    const cells = d === ',' ? parseDelimited(line, ',')[0] || [] : line.split(d).map(c => c.trim());
    if (cells.length >= 2 && hanRatio(cells[0]) > 0.5 && !/\s/.test(cells[0])) return cells;
  }
  const m = line.trim().match(/^(\S+)\s+(.*)$/);
  return m ? [m[1], m[2]] : [line.trim()];
}

function pickDelimiter(lines) {
  const sample = lines.slice(0, 30);
  const count = d => sample.filter(l => l.includes(d)).length;
  if (count('\t')) return '\t';
  if (count('|') >= sample.length * 0.6) return '|';
  if (count(',') >= sample.length * 0.6) return ',';
  if (count(';') >= sample.length * 0.6) return ';';
  return null;
}

// Guess which positional column is which when there is no header row.
function guessColumns(rows) {
  const n = Math.max(...rows.map(r => r.length));
  const sample = rows.slice(0, 40);
  const score = { han: [], py: [] };
  for (let c = 0; c < n; c++) {
    let han = 0, py = 0;
    for (const r of sample) {
      const v = r[c] || '';
      if (hanRatio(v) > 0.5) han++;
      const p = /[a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüㄅ-ㄯ]/.test(v) ? parse(v) : null;
      if (p && p.length && hanCount(r.find(x => hanRatio(x) > 0.5) || '') === p.length) py++;
    }
    score.han.push(han); score.py.push(py);
  }
  const hanCol = score.han.indexOf(Math.max(...score.han));
  let pyCol = -1, best = 0;
  score.py.forEach((v, i) => { if (i !== hanCol && v > best) { best = v; pyCol = i; } });
  const order = [];
  order[hanCol] = 'hanzi';
  if (pyCol >= 0 && best >= sample.length * 0.5) order[pyCol] = 'pinyin';
  // remaining columns follow the standard order
  const rest = FIELDS.filter(f => !order.includes(f));
  for (let c = 0; c < n; c++) if (!order[c]) order[c] = rest.shift() || null;
  return order;
}

function cleanHanzi(h) {
  // Pleco "simplified[traditional]" → traditional
  const m = h.match(/^(.+?)\[(.+)\]$/);
  return (m ? m[2] : h).trim();
}

function cardFromObject(o) {
  const c = {};
  for (const [k, v] of Object.entries(o)) {
    const f = ALIAS_MAP.get(String(k).toLowerCase().trim()) || (FIELDS.includes(k) ? k : null);
    if (f && v != null && !c[f]) c[f] = String(v).trim();
  }
  return c;
}

export function parseDeckText(text) {
  text = String(text || '').replace(/^﻿/, '');
  const meta = {};
  const warnings = [];
  let cards = [];
  const t = text.trim();

  if (t.startsWith('{') || t.startsWith('[')) {
    let data = null;
    try { data = JSON.parse(t); } catch (e) {
      try { data = JSON.parse('[' + t.replace(/,\s*$/, '') + ']'); } catch (e2) { /* fall through to text */ }
    }
    if (data) {
      const list = Array.isArray(data) ? data : (data.cards || []);
      if (!Array.isArray(data)) for (const k of ['name', 'category', 'emoji', 'description', 'track']) if (data[k]) meta[k] = String(data[k]);
      for (const item of list) {
        if (Array.isArray(item)) { const c = {}; item.forEach((v, i) => { if (FIELDS[i]) c[FIELDS[i]] = String(v ?? '').trim(); }); cards.push(c); }
        else if (item && typeof item === 'object') cards.push(cardFromObject(item));
      }
      return finish(meta, cards, warnings);
    }
  }

  const lines = text.split(/\r?\n/);
  const body = [];
  for (const line of lines) {
    const m = line.match(/^\s*#\s*(name|category|emoji|description|track)\s*:\s*(.*)$/i);
    if (m) { meta[m[1].toLowerCase()] = m[2].trim(); continue; }
    if (/^\s*(#|\/\/)/.test(line)) continue;
    // GuiHua-style JS row: ["安靜","ānjìng","quiet"],
    const js = line.trim().match(/^\[(.*)\],?$/);
    if (js) {
      try { const arr = JSON.parse('[' + js[1] + ']'); body.push(arr.map(String).join('\t')); continue; } catch (e) { /* not JSON */ }
    }
    if (line.trim()) body.push(line);
  }
  if (!body.length) return finish(meta, [], warnings);

  // One delimiter shared by every line → parse as a real TSV/CSV (handles quoted cells).
  // Otherwise (a hand-typed or mixed paste) split each line on its own terms.
  const delim = pickDelimiter(body);
  const consistent = delim && body.every(l => l.includes(delim));
  let rows = consistent ? parseDelimited(body.join('\n'), delim) : body.map(splitLine);
  let order;
  const head = rows[0].map(c => ALIAS_MAP.get(c.toLowerCase()) || null);
  if (head.filter(Boolean).length >= 2 || head[0] === 'hanzi') { order = head; rows = rows.slice(1); }
  else order = guessColumns(rows);

  for (const r of rows) {
    const c = {};
    r.forEach((v, i) => { const f = order[i]; if (f && v && !c[f]) c[f] = v; });
    cards.push(c);
  }
  if (!consistent && cards.length) {
    // "安靜 ānjìng quiet / be quiet": split pinyin from english by trying the longest parseable prefix
    for (const c of cards) {
      if (c.pinyin && !c.english) {
        const words = c.pinyin.split(/\s+/);
        for (let k = words.length - 1; k >= 1; k--) {
          const p = parse(words.slice(0, k).join(' '));
          if (p && p.length === hanCount(c.hanzi)) { c.english = words.slice(k).join(' '); c.pinyin = words.slice(0, k).join(' '); break; }
        }
      }
    }
  }
  return finish(meta, cards, warnings);
}

function finish(meta, cards, warnings) {
  const out = [];
  cards.forEach((c, i) => {
    if (!c.hanzi) return;
    c.hanzi = cleanHanzi(c.hanzi);
    for (const f of FIELDS) c[f] = (c[f] || '').trim();
    const issues = cardIssues(c);
    if (issues.length) warnings.push(`${c.hanzi}: ${issues.join('; ')}`);
    out.push(c);
  });
  if (!out.length) warnings.push('No cards found. Each line needs at least the Chinese word.');
  return { meta, cards: out, warnings };
}

export function cardIssues(c) {
  const issues = [];
  if (!c.english) issues.push('no English meaning');
  if (!c.pinyin) issues.push('no pinyin/zhuyin');
  else {
    const p = parse(c.pinyin);
    if (!p) issues.push(`couldn't read pinyin "${c.pinyin}"`);
    else if (p.length !== hanCount(c.hanzi)) issues.push(`pinyin has ${p.length} syllables for ${hanCount(c.hanzi)} characters`);
  }
  if (isPattern(c)) {
    const p = patternParts(c);
    if (c.cloze && !p.segments) issues.push(`gap "${c.cloze}" isn't in the sentence`);
    const plain = stripPunct(c.hanzi);
    if (p.chunks.length && p.chunks.join('') !== plain) issues.push("chunks don't add up to the sentence");
    for (const a of p.alts) if ([...a].sort().join('') !== [...plain].sort().join('')) issues.push(`alt order "${a}" uses different characters`);
  }
  if (c.example && c.example_pinyin) {
    const p = parse(c.example_pinyin);
    if (!p) issues.push("couldn't read the example's pinyin");
    else if (p.length !== hanCount(c.example)) issues.push(`example pinyin has ${p.length} syllables for ${hanCount(c.example)} characters`);
  }
  return issues;
}

// Stable card keys within a deck: the hanzi, disambiguated by reading when repeated.
export function assignKeys(cards) {
  const seen = new Map();
  for (const c of cards) seen.set(c.hanzi, (seen.get(c.hanzi) || 0) + 1);
  const used = new Set();
  return cards.map(c => {
    let key = c.hanzi;
    if (seen.get(c.hanzi) > 1) {
      const p = parse(c.pinyin);
      key = c.hanzi + '|' + (p ? p.map(x => x.s + x.t).join(' ') : c.pinyin);
    }
    let k = key, n = 2;
    while (used.has(k)) k = key + '#' + n++;
    used.add(k);
    return { ...c, key: k };
  });
}

export function deckToTSV(deck) {
  const cols = FIELDS.filter((f, i) => i < 3 || deck.cards.some(c => c[f]));
  const esc = v => String(v || '').replace(/[\t\r\n]+/g, ' ');
  const lines = [
    `# name: ${deck.name}`,
    `# category: ${deck.category || ''}`,
    `# emoji: ${deck.emoji || ''}`,
    `# description: ${deck.description || ''}`,
    cols.join('\t'),
    ...deck.cards.map(c => cols.map(f => esc(c[f])).join('\t')),
  ];
  return lines.join('\n') + '\n';
}

export function hashText(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

export const isPattern = c => (c.type || '').toLowerCase() === 'pattern';
export const stripPunct = s => [...(s || '')].filter(ch => /[\p{L}\p{N}]/u.test(ch)).join('');
const splitList = s => (s || '').split('/').map(x => x.trim()).filter(Boolean);

// Where the gap(s) are: [{start, end}] character indexes into [...hanzi], or null if not found.
export function clozeSegments(hanzi, cloze) {
  if (!cloze) return null;
  const chars = [...hanzi];
  const parts = cloze.split(/…|\.\.\./).map(x => x.trim()).filter(Boolean);
  const out = [];
  let from = 0;
  for (const part of parts) {
    const pc = [...part];
    let found = -1;
    for (let i = from; i <= chars.length - pc.length; i++) {
      if (pc.every((ch, k) => chars[i + k] === ch)) { found = i; break; }
    }
    if (found < 0) return null;
    out.push({ start: found, end: found + pc.length });
    from = found + pc.length;
  }
  return out.length ? out : null;
}

export function patternParts(c) {
  return {
    segments: clozeSegments(c.hanzi || '', c.cloze),
    distractors: splitList(c.distractors),
    chunks: splitList(c.chunks),
    alts: splitList(c.alt_order).map(stripPunct),
  };
}

export function deckTrack(meta, cards) {
  if (meta && meta.track) return meta.track.toLowerCase().startsWith('g') ? 'grammar' : 'vocab';
  return cards.some(isPattern) ? 'grammar' : 'vocab';
}
