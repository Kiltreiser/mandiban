import * as store from './store.js';
import { parse, toZhuyin, toPinyin, isHan } from './pinyin.js';
import { parseDeckText, assignKeys, deckToTSV, hashText, cardIssues, FIELDS, PATTERN_FIELDS, isPattern, patternParts, clozeSegments, stripPunct, deckTrack } from './deckio.js';
import * as srs from './srs.js';
import { speak as ttsSpeak, chineseVoices, voiceStatus } from './tts.js';
import { isLegacyBackup, convertLegacy } from './legacy.js';

// ---------------------------------------------------------------- state
const DEFAULT_SETTINGS = {
  reading: 'zhuyin', autoSpeak: true, voiceURI: '', rate: 0.9, newPerDay: 8, sessionSize: 10,
  listening: true, bossTimer: true, font: 'sans', autoAdvance: true, seenHelp: false,
};
const S = {
  decks: [], progress: new Map(), cards: new Map(),
  profile: srs.newProfile(), settings: { ...DEFAULT_SETTINGS },
  meta: { deletedBuiltins: [], newByDay: {} },
};
const GHOST_MSG = ['回來了……', '又現身了。', '你以為它走了嗎？', '半夜敲你的窗。', '在垃圾桶後面等你。', '跟著垃圾車來的。', '在黑板上寫你的名字。'];
const BOSS_NAMES = ['冥王', '怨靈之主', '千年老師傅', '第四節的女學生', '躲在你句子裡的那個字'];

const READ_LABEL = { zhuyin: '注', pinyin: 'pīn', none: '—' };
const $ = q => document.querySelector(q);
const app = () => $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function indexCards() {
  S.cards.clear();
  for (const d of S.decks) for (const c of d.cards) { c.deckId = d.id; S.cards.set(c.id, c); }
}
const deckById = id => S.decks.find(d => d.id === id);
const trackOf = d => d.track || deckTrack(null, d.cards);
const activeDecks = () => S.decks.filter(d => d.active !== false);
const prog = id => S.progress.get(id);
const saveProfile = () => store.put('kv', S.profile, 'profile');
const saveSettings = () => store.put('kv', S.settings, 'settings');
const saveMeta = () => store.put('kv', S.meta, 'meta');
const saveProgress = p => store.put('progress', p);
const saveDeck = d => { const { ...copy } = d; copy.cards = d.cards.map(({ deckId, ...c }) => c); return store.put('decks', copy); };
const speak = text => ttsSpeak(text, { uri: S.settings.voiceURI, rate: S.settings.rate });
const newToday = () => S.meta.newByDay[srs.dayKey()] || 0;

// ---------------------------------------------------------------- rendering helpers
// Readings are rendered in both systems; CSS shows the one picked by html[data-reading].
const dual = (zy, py) => `<span class="r-zy">${esc(zy)}</span><span class="r-py">${esc(py)}</span>`;
function ruby(hanzi, pinyin, cls = '') {
  const chars = [...(hanzi || '')];
  let inner;
  const syl = pinyin ? parse(pinyin) : null;
  if (!pinyin) inner = esc(hanzi);
  else if (syl && syl.length === chars.filter(isHan).length) {
    const zy = toZhuyin(syl), py = toPinyin(syl);
    let k = 0;
    inner = chars.map(ch => { if (!isHan(ch)) return esc(ch); const r = `<ruby>${esc(ch)}<rt>${dual(zy[k], py[k])}</rt></ruby>`; k++; return r; }).join('');
  } else {
    inner = `${esc(hanzi)}<span class="reading-line">${syl ? dual(toZhuyin(syl).join(' '), pinyin) : esc(pinyin)}</span>`;
  }
  return `<span class="zh ${cls}" lang="zh-Hant-TW">${inner}</span>`;
}
function readingText(pinyin) {
  const syl = parse(pinyin);
  if (!syl) return esc(pinyin || '');
  return dual(toZhuyin(syl).join(' '), /\d/.test(pinyin) ? toPinyin(syl).join(' ') : pinyin);
}
function toast(msg) {
  const d = document.createElement('div');
  d.className = 'toast'; d.innerHTML = msg;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 2600);
}
function overlay(title, body, opts = {}) {
  closeOverlay();
  const o = document.createElement('div');
  o.className = 'overlay'; o.id = 'ovl';
  o.innerHTML = `<div class="panelbig ${opts.wide ? 'wide' : ''}">${title ? `<h2>${title}</h2>` : ''}${body}</div>`;
  o.addEventListener('click', e => { if (e.target === o && !opts.modal) closeOverlay(); });
  document.body.appendChild(o);
  return o;
}
function closeOverlay() { const o = $('#ovl'); if (o) o.remove(); }

function deckStats(d) {
  let seen = 0, mastered = 0, ghosts = 0, due = 0;
  const now = Date.now();
  for (const c of d.cards) {
    const p = prog(c.id);
    if (!p) continue;
    seen++;
    if (p.i >= srs.MASTERED_RUNG) mastered++;
    if (p.ghost) ghosts++;
    if (p.due <= now) due++;
  }
  return { total: d.cards.length, seen, mastered, ghosts, due, unseen: d.cards.length - seen };
}
const ghostIds = (deckId) => [...S.progress.values()].filter(p => p.ghost && S.cards.has(p.id) && (!deckId || S.cards.get(p.id).deckId === deckId)).map(p => p.id);

function hud() {
  const P = S.profile;
  const pct = Math.min(100, Math.round(P.xp / srs.xpNeed(P.lvl) * 100));
  const rlabel = READ_LABEL[S.settings.reading];
  return `<div class="hud"><div class="hud-row">
    <a class="logo" href="#/">鬼話<small>GUIHUA · GHOST TALK</small></a>
    <div class="hud-stats">
      <span class="stat" title="${esc(srs.titleEn(P.lvl))}">Lv<b>${P.lvl}</b> <span class="ttl">${esc(srs.title(P.lvl))}</span></span>
      <span class="stat" title="Streak">🔥<b>${P.streak}</b></span>
      <span class="stat" title="Streak shields">🛡️<b>${P.shields}</b></span>
      <a class="stat" href="#/graveyard" title="Ghosts">👻<b>${ghostIds().length}</b></a>
      <button class="readtoggle" data-act="toggleReading" title="Reading aid: zhuyin / pinyin / off">${rlabel}</button>
    </div></div>
    <div class="xpbar"><div class="xpfill" style="width:${pct}%"></div></div></div>`;
}
function nav(active) {
  const item = (h, icon, label) => `<a href="${h}" class="${active === h ? 'on' : ''}"><span>${icon}</span>${label}</a>`;
  return `<nav class="bottomnav">${item('#/', '🏠', 'Home')}${item('#/graveyard', '🪦', 'Graveyard')}${item('#/import', '➕', 'Add decks')}${item('#/settings', '⚙️', 'Settings')}</nav>`;
}

// ---------------------------------------------------------------- home
function viewHome() {
  const now = Date.now();
  const act = activeDecks();
  let due = 0, unseen = 0;
  for (const d of act) for (const c of d.cards) { const p = prog(c.id); if (!p) unseen++; else if (p.due <= now) due++; }
  const newLeft = Math.max(0, S.settings.newPerDay - newToday());
  const newAvail = Math.min(newLeft, unseen);
  const ghosts = ghostIds().length;
  let h = hud();
  if (ghosts) h += `<button class="btn boss wide" data-act="boss">⚔️ BOSS FIGHT · ${esc(BOSS_NAMES[S.profile.bosses % BOSS_NAMES.length])} (${ghosts} 👻)</button>`;
  h += `<div class="mut center summary">${due} due · ${newAvail} new today${ghosts ? ` · <a href="#/graveyard">${ghosts} ghosts</a>` : ''} · ${srs.daysPractised(S.profile)} of the last 30 days</div>`;
  if (due || newAvail) {
    h += `<button class="btn primary wide" data-act="study">開始驅魔 · EXORCISE (${S.settings.sessionSize})</button>
      <button class="btn wide" data-act="study" data-arg="5">🕯️ Quick 5 · low-energy day</button>`;
  } else {
    h += `<div class="cardbox calm"><div class="bigmsg">全部超渡了</div><p class="mut">Nothing due and today's new words are done. Anything more is a bonus.</p></div>
      <button class="btn primary wide" data-act="hunt">自由狩獵 · FREE HUNT (practice, no pressure)</button>
      ${unseen ? `<button class="btn wide" data-act="study" data-arg="extra">👁️ Meet 5 more new words</button>` : ''}`;
  }
  // decks grouped by category
  const cats = new Map();
  for (const d of S.decks) { const k = d.category || 'Other'; if (!cats.has(k)) cats.set(k, []); cats.get(k).push(d); }
  for (const [cat, decks] of cats) {
    h += `<h3 class="cat">${esc(cat)}</h3>`;
    for (const d of decks) {
      const st = deckStats(d);
      h += `<a class="pack ${d.active === false ? 'paused' : ''}" href="#/deck/${encodeURIComponent(d.id)}">
        <div class="emoji">${esc(d.emoji || '📘')}</div>
        <div class="pbody"><div class="pname">${esc(d.name)}</div>
        <div class="pmeta">
          <span class="pill">${st.seen}/${st.total} met</span>
          ${st.mastered ? `<span class="pill">${st.mastered} mastered</span>` : ''}
          ${st.due ? `<span class="pill due">${st.due} due</span>` : ''}
          ${st.ghosts ? `<span class="pill ghost">👻 ${st.ghosts}</span>` : ''}
          ${d.active === false ? '<span class="pill">paused</span>' : ''}
        </div></div></a>`;
    }
  }
  if (!S.decks.length) h += `<p class="mut center">No decks yet. <a href="#/import">Add one</a>.</p>`;
  h += `<div class="center mut foot"><button class="btn small" data-act="help">說明 Help</button></div>`;
  return h + nav('#/');
}

// ---------------------------------------------------------------- sessions
let sess = null;
let timers = [];
const clearTimers = () => { timers.forEach(clearTimeout); timers.forEach(clearInterval); timers = []; };

function buildStudyQueue({ deckId = null, size = S.settings.sessionSize, extraNew = 0 } = {}) {
  const now = Date.now();
  const decks = deckId ? [deckById(deckId)].filter(Boolean) : activeDecks();
  const due = [], freshV = [], freshG = [];
  for (const d of decks) {
    const g = trackOf(d) === 'grammar';
    for (const c of d.cards) {
      const p = prog(c.id);
      if (!p) (g ? freshG : freshV).push(c); else if (p.due <= now) due.push(c);
    }
  }
  // new material alternates: a word, a pattern, a word…
  const fresh = [];
  while (freshV.length || freshG.length) {
    if (freshV.length) fresh.push(freshV.shift());
    if (freshG.length) fresh.push(freshG.shift());
  }
  due.sort((a, b) => (prog(b.id).ghost - prog(a.id).ghost) || (prog(a.id).due - prog(b.id).due));
  const reviews = srs.shuffle(due.slice(0, size));
  const newLeft = extraNew || Math.max(0, S.settings.newPerDay - newToday());
  const news = fresh.slice(0, Math.min(newLeft, extraNew ? extraNew : Math.max(0, size - reviews.length)));
  const out = [], pending = [];
  while (reviews.length || news.length || pending.length) {
    const ready = pending.findIndex(p => p.readyAt <= out.length);
    if (ready >= 0) { out.push(pending.splice(ready, 1)[0].item); continue; }
    if (news.length && (out.length % 3 === 0 || !reviews.length)) {
      const c = news.shift();
      out.push({ id: c.id, kind: 'intro' });
      pending.push({ item: { id: c.id, kind: 'quiz', fresh: true }, readyAt: out.length + 2 });
      continue;
    }
    if (reviews.length) { out.push({ id: reviews.shift().id, kind: 'quiz' }); continue; }
    pending.sort((a, b) => a.readyAt - b.readyAt);
    out.push(pending.shift().item);
  }
  return out;
}

function startStudy(arg, deckId = null) {
  clearTimers();
  let q;
  if (arg === 'extra') q = buildStudyQueue({ deckId, size: 0, extraNew: 5 });
  else q = buildStudyQueue({ deckId, size: arg ? +arg : S.settings.sessionSize });
  if (!q.length) { startHunt(deckId); return; }
  sess = { mode: 'study', queue: q, pos: 0, deckId, st: { correct: 0, wrong: 0, xp: 0, exorcised: 0, haunted: 0, met: 0 }, ups: [] };
  location.hash = '#/session';
  renderSession();
}

function startHunt(deckId = null) {
  clearTimers();
  const seen = [...S.cards.values()].filter(c => prog(c.id) && (!deckId || c.deckId === deckId));
  if (!seen.length) { toast('No words met yet. Start an exorcism first.'); return; }
  seen.sort((a, b) => (prog(a.id).i - prog(b.id).i) || (prog(b.id).w - prog(a.id).w) || Math.random() - 0.5);
  const q = srs.shuffle(seen.slice(0, 12)).map(c => ({ id: c.id, kind: 'quiz' }));
  sess = { mode: 'hunt', queue: q, pos: 0, deckId, st: { correct: 0, wrong: 0, xp: 0, exorcised: 0, haunted: 0, met: 0 }, ups: [] };
  location.hash = '#/session';
  renderSession();
}

function startBoss() {
  clearTimers();
  const ids = srs.shuffle(ghostIds());
  if (!ids.length) { toast('No ghosts. 你清白得很可疑。'); return; }
  S.profile.bosses++; saveProfile();
  sess = { mode: 'boss', queue: ids.map(id => ({ id, kind: 'quiz' })), pos: 0, total: ids.length,
    name: BOSS_NAMES[(S.profile.bosses - 1) % BOSS_NAMES.length], st: { correct: 0, wrong: 0, xp: 0, exorcised: 0, haunted: 0, met: 0 }, ups: [] };
  location.hash = '#/session';
  renderSession();
}

function pickDistractors(card, n, sameLength, filter = () => true) {
  const deck = deckById(card.deckId);
  const ok = c => c.id !== card.id && c.hanzi !== card.hanzi && c.english && c.english !== card.english && isPattern(c) === isPattern(card) && filter(c);
  let pool = srs.shuffle(deck.cards.filter(ok));
  if (pool.length < n) pool = pool.concat(srs.shuffle([...S.cards.values()].filter(c => ok(c) && c.deckId !== card.deckId)));
  if (sameLength) {
    const len = [...card.hanzi].length;
    pool.sort((a, b) => Math.abs([...a.hanzi].length - len) - Math.abs([...b.hanzi].length - len));
  }
  const out = [], seenEn = new Set([card.english]), seenHz = new Set([card.hanzi]);
  for (const c of pool) {
    if (seenEn.has(c.english) || seenHz.has(c.hanzi)) continue;
    seenEn.add(c.english); seenHz.add(c.hanzi); out.push(c);
    if (out.length >= n) break;
  }
  return out;
}

const canListen = () => S.settings.listening && voiceStatus(S.settings.voiceURI) !== 'none';
const pickOne = a => a[Math.floor(Math.random() * a.length)];
const exampleGap = card => card.example && !isPattern(card) ? clozeSegments(card.example, card.hanzi) : null;

function chooseKind(item, card) {
  if (isPattern(card)) {
    const pp = patternParts(card);
    if (item.fresh || sess.mode === 'boss') return pp.segments ? 'cloze' : 'meaning';
    const kinds = ['meaning'];
    if (pp.segments) kinds.push('cloze', 'cloze');
    if (pp.chunks.length >= 3) kinds.push('order', 'order');
    if (canListen()) kinds.push('listen');
    return pickOne(kinds);
  }
  if (sess.mode === 'boss') return Math.random() < 0.5 || !canListen() ? 'hanzi' : 'listenHanzi';
  if (item.fresh) return 'meaning';
  const p = prog(card.id);
  const r = Math.random();
  if (!p || p.i < 2) return r < 0.7 ? 'meaning' : 'hanzi';
  if (exampleGap(card) && r < 0.3) return 'wordCloze';
  if (canListen() && r < 0.5) return 'listen';
  return r < 0.75 ? 'meaning' : 'hanzi';
}

// Sentence with gaps (mode 'gap') or with the pattern part highlighted (mode 'mark').
function clozeHTML(text, pinyin, segments, cls = '', mode = 'gap') {
  const chars = [...(text || '')];
  const syl = pinyin ? parse(pinyin) : null;
  const ok = syl && syl.length === chars.filter(isHan).length;
  const zy = ok && toZhuyin(syl), py = ok && toPinyin(syl);
  const inSeg = i => (segments || []).some(s => i >= s.start && i < s.end);
  let out = '', k = 0, i = 0;
  while (i < chars.length) {
    if (inSeg(i) && mode === 'gap') {
      let n = 0;
      while (i < chars.length && inSeg(i)) { if (isHan(chars[i])) k++; i++; n++; }
      out += `<span class="gap">${'＿'.repeat(Math.max(2, n))}</span>`;
      continue;
    }
    const ch = chars[i];
    let piece;
    if (isHan(ch) && ok) piece = `<ruby>${esc(ch)}<rt>${dual(zy[k], py[k])}</rt></ruby>`;
    else piece = esc(ch);
    if (isHan(ch)) k++;
    out += inSeg(i) ? `<mark>${piece}</mark>` : piece;
    i++;
  }
  if (!ok && pinyin) out += `<span class="reading-line">${esc(pinyin)}</span>`;
  return `<span class="zh ${cls}" lang="zh-Hant-TW">${out}</span>`;
}

// The sentence's chunks, each with its own slice of the reading.
function chunkHTML(card) {
  const { chunks } = patternParts(card);
  const syl = parse(card.pinyin);
  const total = [...card.hanzi].filter(isHan).length;
  const ok = syl && syl.length === total;
  let k = 0;
  return chunks.map(ch => {
    const n = [...ch].filter(isHan).length;
    const part = ok ? syl.slice(k, k + n).map(x => x.s + x.t).join(' ') : '';
    k += n;
    return ruby(ch, part, 'chunk-zh');
  });
}

function sessionHeader() {
  if (sess.mode === 'boss') {
    const left = ghostIds().length;
    const hp = Math.round(left / Math.max(1, sess.total) * 100);
    return `<div class="center bigmsg boss-name">⚔️ ${esc(sess.name)}</div>
      <div class="hpbar"><div class="hpfill" style="width:${hp}%"></div></div>
      <div class="mut center">${sess.pos + 1} / ${sess.queue.length} · ${left} 👻 left</div>`;
  }
  const pct = Math.round(sess.pos / sess.queue.length * 100);
  return `<div class="sesshead"><a href="#/" class="quit" data-act="quit">✕</a>
    <div class="progbar"><div class="progfill" style="width:${pct}%"></div></div>
    <span class="mut">${sess.pos + 1}/${sess.queue.length}${sess.mode === 'hunt' ? ' · 自由狩獵' : ''}</span></div>`;
}

function speakBtn(text, cls = '') { return `<button class="speakbtn ${cls}" data-act="say" data-arg="${esc(text)}">🔊</button>`; }
const sentenceSize = t => [...t].length > 9 ? 'sent' : [...t].length > 5 ? 'hz mid' : 'hz';

function buildQuestion(item, card, kind) {
  const q = { prompt: '', opts: [], grid: false, speak: null };
  const hzOpt = c => ({ html: `<span class="zh" lang="zh-Hant-TW">${esc(c.hanzi)}</span>`, correct: c.id === card.id });
  const enOpt = c => ({ html: esc(c.english), correct: c.id === card.id });
  if (kind === 'meaning') {
    q.prompt = `<div class="cardbox prompt">${ruby(card.hanzi, card.pinyin, sentenceSize(card.hanzi))}<div>${speakBtn(card.hanzi)}</div></div>`;
    q.opts = srs.shuffle([card, ...pickDistractors(card, 3, false)]).map(enOpt);
    if (S.settings.autoSpeak) q.speak = card.hanzi;
  } else if (kind === 'listen') {
    q.prompt = `<div class="cardbox prompt"><button class="bigspeak" data-act="say" data-arg="${esc(card.hanzi)}">🔊</button><div class="mut">What did you hear?</div></div>`;
    q.opts = srs.shuffle([card, ...pickDistractors(card, 3, false)]).map(enOpt);
    q.speak = card.hanzi;
  } else if (kind === 'listenHanzi') {
    q.prompt = `<div class="cardbox prompt"><button class="bigspeak" data-act="say" data-arg="${esc(card.hanzi)}">🔊</button><div class="mut">Which word is it?</div></div>`;
    q.opts = srs.shuffle([card, ...pickDistractors(card, 3, true)]).map(hzOpt); q.grid = true;
    q.speak = card.hanzi;
  } else if (kind === 'hanzi') {
    q.prompt = `<div class="cardbox prompt"><div class="en big">${esc(card.english)}</div><div class="mut">Which word is this?</div></div>`;
    q.opts = srs.shuffle([card, ...pickDistractors(card, 3, true)]).map(hzOpt); q.grid = true;
  } else if (kind === 'wordCloze') {
    q.prompt = `<div class="cardbox prompt">${clozeHTML(card.example, card.example_pinyin, exampleGap(card), 'ex')}
      <div class="mut">${esc(card.example_english)}</div><div class="mut small">Which word fills the gap?</div></div>`;
    q.opts = srs.shuffle([card, ...pickDistractors(card, 3, true)]).map(hzOpt); q.grid = true;
  } else if (kind === 'cloze') {
    const pp = patternParts(card);
    const wrong = [...new Set(pp.distractors.filter(d => d !== card.cloze))];
    if (wrong.length < 3) {
      // top up with other gaps from the same deck
      const others = srs.shuffle(deckById(card.deckId).cards.filter(c => isPattern(c) && c.cloze && c.cloze !== card.cloze).map(c => c.cloze));
      for (const o of others) { if (wrong.length >= 3) break; if (!wrong.includes(o)) wrong.push(o); }
    }
    const show = t => `<span class="zh" lang="zh-Hant-TW">${esc(t.replace(/…|\.\.\./g, ' … '))}</span>`;
    q.prompt = `<div class="cardbox prompt">${clozeHTML(card.hanzi, card.pinyin, pp.segments, 'sent')}
      <div class="en">${esc(card.english)}</div><div class="mut small">Fill the gap to match the English</div></div>`;
    q.opts = srs.shuffle([{ html: show(card.cloze), correct: true }, ...srs.shuffle(wrong).slice(0, 3).map(w => ({ html: show(w), correct: false }))]);
    q.grid = true;
  }
  return q;
}

function renderOrder() {
  const item = sess.queue[sess.pos];
  const card = S.cards.get(item.id);
  const chunks = chunkHTML(card);
  $('#orderline').innerHTML = item.picked.length
    ? item.picked.map((ci, pos) => `<button class="chunk placed" data-act="unpick" data-arg="${pos}">${chunks[ci]}</button>`).join('')
    : '<span class="mut small">Tap the pieces below in order</span>';
  $('#chunkpool').innerHTML = item.order.filter(ci => !item.picked.includes(ci))
    .map(ci => `<button class="chunk" data-act="pick" data-arg="${ci}">${chunks[ci]}</button>`).join('');
  $('#orderCheck').disabled = item.picked.length !== item.order.length;
}

function renderSession() {
  clearTimers();
  if (!sess) { location.hash = '#/'; return; }
  if (sess.pos >= sess.queue.length) { endSession(); return; }
  const item = sess.queue[sess.pos];
  const card = S.cards.get(item.id);
  if (!card) { sess.pos++; renderSession(); return; }
  let h = hud() + sessionHeader();
  if (item.kind === 'intro') {
    if (!prog(card.id)) {
      const p = srs.newProgress(card.id);
      S.progress.set(card.id, p); saveProgress(p);
      S.meta.newByDay[srs.dayKey()] = newToday() + 1; saveMeta();
      sess.st.met++;
    }
    h += `<div class="mut center tag">${isPattern(card) ? '新句型 · NEW PATTERN' : '新的字 · NEW WORD'}</div>` + cardDetail(card, { big: true }) +
      `<button class="btn primary wide" data-act="next">記住了 · Got it</button>`;
    app().innerHTML = h;
    if (S.settings.autoSpeak) timers.push(setTimeout(() => speak(card.hanzi), 300));
    return;
  }
  const kind = item.qkind || chooseKind(item, card);
  item.qkind = kind;
  if (kind === 'order') {
    const { chunks } = patternParts(card);
    if (!item.order) {
      let order = chunks.map((_, i) => i);
      for (let t = 0; t < 6 && order.every((v, i) => v === i); t++) order = srs.shuffle(order);
      item.order = order; item.picked = [];
    }
    h += `<div class="cardbox prompt"><div class="en big">${esc(card.english)}</div>
      <div class="mut small">Build the sentence${card.pattern ? ` · <span class="zh">${esc(card.pattern)}</span>` : ''}</div></div>
      <div class="orderline" id="orderline"></div><div class="chunkpool" id="chunkpool"></div>
      <div class="btnrow" id="orderBtns"><button class="btn small" data-act="orderClear">Clear</button>
      <button class="btn primary" data-act="orderCheck" id="orderCheck" disabled>Check</button></div><div id="feedback"></div>`;
    app().innerHTML = h;
    renderOrder();
    return;
  }
  const q = buildQuestion(item, card, kind);
  item.opts = q.opts;
  h += q.prompt;
  const btns = q.opts.map((o, i) => `<button class="opt ${q.grid ? 'hzopt' : ''}" data-act="answer" data-arg="${i}">${o.html}</button>`).join('');
  h += q.grid ? `<div class="optgrid">${btns}</div>` : btns;
  if (sess.mode === 'boss' && S.settings.bossTimer) h += `<div class="timerbar"><div class="timerfill" id="tf"></div></div>`;
  h += `<div id="feedback"></div>`;
  app().innerHTML = h;
  if (q.speak) timers.push(setTimeout(() => speak(q.speak), 300));
  if (sess.mode === 'boss' && S.settings.bossTimer) {
    const limit = isPattern(card) ? 15 : 10;
    let t = limit; const tf = $('#tf');
    const iv = setInterval(() => {
      t -= 0.1; if (tf) tf.style.width = Math.max(0, t / limit * 100) + '%';
      if (t <= 0) { clearInterval(iv); answer(-1); }
    }, 100);
    timers.push(iv);
  }
}

function cardDetail(card, { big = false } = {}) {
  const p = prog(card.id);
  const tail = `${card.example ? `<div class="example">${ruby(card.example, card.example_pinyin, 'ex')}
      ${speakBtn(card.example, 'small')}
      ${card.example_english ? `<div class="mut">${esc(card.example_english)}</div>` : ''}</div>` : ''}
    ${card.notes ? `<div class="notes">💡 ${esc(card.notes)}</div>` : ''}
    ${p && p.ghost ? `<div class="pill ghost">👻 ghost: missed after learning</div>` : ''}`;
  if (isPattern(card)) {
    const pp = patternParts(card);
    return `<div class="cardbox detail">
      ${card.pattern ? `<div class="patbox"><div class="pat zh" lang="zh-Hant-TW">${esc(card.pattern)}</div>${card.pattern_english ? `<div class="mut">${esc(card.pattern_english)}</div>` : ''}</div>` : ''}
      <div>${clozeHTML(card.hanzi, card.pinyin, pp.segments, 'sent', 'mark')} ${speakBtn(card.hanzi, 'small')}</div>
      <div class="readrow small"><span class="pinyin">${esc(card.pinyin)}</span></div>
      <div class="en">${esc(card.english)}</div>${tail}</div>`;
  }
  return `<div class="cardbox detail">
    ${ruby(card.hanzi, card.pinyin, big ? ([...card.hanzi].length > 5 ? 'hz mid' : 'hz') : 'hz mid')}
    <div class="readrow"><span class="pinyin">${esc(card.pinyin)}</span>${parse(card.pinyin) ? ` <span class="mut">· ${esc(toZhuyin(parse(card.pinyin)).join(' '))}</span>` : ''}
      ${speakBtn(card.hanzi)}</div>
    <div class="en">${esc(card.english)}</div>${tail}</div>`;
}

const cardLabel = card => isPattern(card) && card.pattern ? card.pattern : card.hanzi;

function answer(idx) {
  const item = sess.queue[sess.pos];
  if (item.answered || !item.opts) return;
  document.querySelectorAll('.opt').forEach((b, i) => {
    b.disabled = true;
    if (item.opts[i].correct) b.classList.add('right');
    else if (i === idx) b.classList.add('wrong');
  });
  finish(idx >= 0 && item.opts[idx].correct, idx < 0);
}

function checkOrder() {
  const item = sess.queue[sess.pos];
  if (item.answered) return;
  const card = S.cards.get(item.id);
  const pp = patternParts(card);
  const built = item.picked.map(i => pp.chunks[i]).join('');
  const correct = built === stripPunct(card.hanzi) || pp.alts.includes(built);
  document.querySelectorAll('#orderline .chunk, #chunkpool .chunk').forEach(b => { b.disabled = true; });
  $('#orderline').classList.add(correct ? 'right' : 'wrong');
  $('#orderBtns')?.remove(); $('#chunkpool')?.remove();
  finish(correct, false);
}

function finish(correct, timedOut) {
  clearTimers();
  const item = sess.queue[sess.pos];
  item.answered = true;
  const card = S.cards.get(item.id);
  const label = esc(cardLabel(card));
  const p = prog(card.id);
  let gain = 0, line = '';
  if (sess.mode === 'study') {
    if (!item.retry) {
      const r = srs.grade(p, correct); saveProgress(p);
      if (r.exorcised) { sess.st.exorcised++; gain += 15; line = `✨「${label}」exorcised!`; }
      if (r.haunted) { sess.st.haunted++; line = `👻「${label}」${GHOST_MSG[Math.floor(Math.random() * GHOST_MSG.length)]}`; }
    }
    if (correct) gain += item.retry ? 2 : 10;
    if (!correct && (item.retries || 0) < 2) {
      // bring it back a few cards later, ungraded
      const again = { id: card.id, kind: 'quiz', retry: true, retries: (item.retries || 0) + 1 };
      sess.queue.splice(Math.min(sess.queue.length, sess.pos + 4), 0, again);
    }
  } else if (sess.mode === 'hunt') {
    if (correct) gain += 5;
  } else if (sess.mode === 'boss') {
    if (correct) { p.ghost = false; saveProgress(p); sess.st.exorcised++; gain += 15; line = `✨「${label}」exorcised!`; }
    else line = timedOut ? `⏰ 太慢了！「${label}」cackles and dodges.` : `「${label}」resists your talisman!`;
  }
  if (correct) sess.st.correct++; else sess.st.wrong++;
  if (gain) { sess.st.xp += gain; sess.ups.push(...srs.addXP(S.profile, gain)); saveProfile(); }
  if (correct && !['meaning', 'listen'].includes(item.qkind) && S.settings.autoSpeak) speak(card.hanzi);
  const fb = $('#feedback');
  const mini = isPattern(card)
    ? `<div class="mini">${clozeHTML(card.hanzi, card.pinyin, patternParts(card).segments, 'sent small', 'mark')}<div class="mut">${esc(card.english)}</div></div>`
    : `<div class="mini">${ruby(card.hanzi, card.pinyin, 'hz small')} <span class="mut">${esc(card.english)}</span></div>`;
  fb.innerHTML = `${line ? `<div class="fbline">${line}</div>` : ''}${correct ? mini : cardDetail(card)}
    <button class="btn primary wide" data-act="next">${correct ? '下一個 · Next' : '知道了 · Next'}</button>
    ${correct && S.settings.autoAdvance ? '<div class="autobar"><div class="autofill"></div></div>' : ''}`;
  fb.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  if (correct && S.settings.autoAdvance) {
    timers.push(setTimeout(() => next(), sess.mode === 'boss' ? 700 : isPattern(card) ? 2400 : 1600));
    fb.addEventListener('pointerdown', e => { if (!e.target.closest('[data-act="next"]')) { clearTimers(); fb.querySelector('.autobar')?.remove(); } }, { once: true });
  }
}

function next() {
  clearTimers();
  if (!sess) return;
  sess.pos++;
  renderSession();
}

function endSession() {
  clearTimers();
  const st = sess.st;
  const streakResult = sess.mode === 'boss' ? null : srs.bumpStreak(S.profile);
  if (sess.mode === 'boss' && !ghostIds().length) { S.profile.bossWins++; sess.ups.push(...srs.addXP(S.profile, 50)); st.xp += 50; }
  let h = hud();
  let streakMsg = '';
  if (sess.mode === 'boss') {
    const left = ghostIds().length;
    h += `<div class="cardbox">${left
      ? `<div class="bigmsg bad">THE HORDE SURVIVES</div><p class="mut">${left} ghost${left > 1 ? 's' : ''} escaped into the halls. They'll be back in your next session. So will you.</p>`
      : `<div class="bigmsg good">BOSS EXORCISED!</div><p class="mut">+${st.xp} XP including the +50 clean-kill bonus. The hallways are quiet… for now.</p>`}`;
  } else {
    const r = streakResult;
    streakMsg = {
      started: '🔥 Streak started: day 1.',
      continued: `🔥 Streak: ${S.profile.streak} days.`,
      shielded: `🛡️ A shield absorbed the missed day. Streak: ${S.profile.streak}.`,
      restarted: '🕯️ New streak, day 1. The words waited for you.',
      same: `🔥 Streak: ${S.profile.streak} days.`,
    }[r];
    h += `<div class="cardbox"><div class="bigmsg">${sess.mode === 'hunt' ? '自由狩獵完成' : '驅魔儀式完成'}</div>
      <p class="mut">${st.correct} right · ${st.wrong} missed · +${st.xp} XP${st.met ? ` · ${st.met} new word${st.met > 1 ? 's' : ''} met` : ''}</p>
      ${st.exorcised ? `<p class="mut">✨ ${st.exorcised} ghost${st.exorcised > 1 ? 's' : ''} exorcised</p>` : ''}
      <p class="mut">${st.haunted ? `👻 ${st.haunted} word${st.haunted > 1 ? 's' : ''} came back as ghosts` : 'No new ghosts. Suspiciously quiet.'}</p>
      <p class="mut">${streakMsg}</p>`;
  }
  saveProfile();
  const ghosts = ghostIds().length;
  h += `${ghosts && sess.mode !== 'boss' ? `<button class="btn boss wide" data-act="boss">⚔️ FACE THE HORDE · ${ghosts} 👻</button>` : ''}
    <button class="btn primary wide" data-act="home">回家 · Home</button></div>`;
  app().innerHTML = h;
  const ups = sess.ups;
  sess = null;
  if (ups.length) {
    const l = ups[ups.length - 1];
    setTimeout(() => overlay('✨ 升級！', `<p>You reached Level ${l}</p><div class="lvtitle">${esc(srs.title(l))}</div><p class="mut">${esc(srs.titleEn(l))}</p>
      <p>+1 streak shield 🛡️ (max 3)</p><button class="btn primary" data-act="closeOverlay">太好了！</button>`), 500);
  }
}

// ---------------------------------------------------------------- graveyard
function viewGraveyard() {
  const ids = ghostIds();
  let h = hud() + `<div class="bigmsg">義莊 · Graveyard</div>
    <p class="mut center">Words you'd learned and then missed. They come back in your sessions, or you can hunt them all at once in a boss fight.</p>`;
  if (ids.length) h += `<button class="btn boss wide" data-act="boss">⚔️ BOSS FIGHT (${ids.length} 👻)</button>`;
  else h += `<p class="mut center">Empty. Either you're diligent or the hauntings haven't started.</p>`;
  for (const id of ids) {
    const c = S.cards.get(id), p = prog(id);
    h += `<div class="grave" data-act="word" data-arg="${esc(id)}"><div><div class="gh">👻 <span class="zh" lang="zh-Hant-TW">${esc(c.hanzi)}</span></div>
      <div class="gp">${readingText(c.pinyin)} · ${esc(c.english)}</div></div><div class="gp">${p.w} miss${p.w === 1 ? '' : 'es'}</div></div>`;
  }
  return h + nav('#/graveyard');
}

// ---------------------------------------------------------------- deck view
let deckFilter = '';
function viewDeck(id) {
  const d = deckById(id);
  if (!d) return hud() + `<p class="mut center">Deck not found.</p>` + nav('');
  const st = deckStats(d);
  const unit = trackOf(d) === 'grammar' ? 'sentences' : 'words';
  let h = hud() + `<div class="deckhead"><a href="#/" class="back">←</a><span class="emoji">${esc(d.emoji || '📘')}</span>
    <div><div class="pname">${esc(d.name)}</div><div class="mut">${esc(d.category || '')}</div></div></div>
    ${d.description ? `<p class="mut">${esc(d.description)}</p>` : ''}
    <div class="pmeta"><span class="pill">${st.total} ${unit}</span><span class="pill">${st.seen} met</span><span class="pill">${st.mastered} mastered</span>
    ${st.due ? `<span class="pill due">${st.due} due</span>` : ''}${st.ghosts ? `<span class="pill ghost">👻 ${st.ghosts}</span>` : ''}</div>
    <div class="btnrow">
      <button class="btn primary" data-act="studyDeck" data-arg="${esc(d.id)}">Study this deck</button>
      <button class="btn" data-act="toggleDeck" data-arg="${esc(d.id)}">${d.active === false ? '▶ Resume' : '⏸ Pause'}</button>
    </div>
    <p class="mut small">${d.active === false ? 'Paused: this deck stays out of your daily sessions.' : 'Active: this deck feeds your daily sessions.'}</p>
    <div class="btnrow">
      <button class="btn small" data-act="addWord" data-arg="${esc(d.id)}">＋ Add word</button>
      <button class="btn small" data-act="exportDeck" data-arg="${esc(d.id)}">⬇ Export</button>
      ${d.source?.type === 'url' ? `<button class="btn small" data-act="updateDeck" data-arg="${esc(d.id)}">⟳ Update from link</button>` : ''}
      <button class="btn small" data-act="resetDeck" data-arg="${esc(d.id)}">Reset progress</button>
      <button class="btn small danger" data-act="deleteDeck" data-arg="${esc(d.id)}">Delete</button>
    </div>
    <input class="search" id="deckSearch" placeholder="Search words…" value="${esc(deckFilter)}">
    <div id="wordlist">${wordList(d)}</div>`;
  return h + nav('');
}
function wordList(d) {
  const f = deckFilter.trim().toLowerCase();
  const now = Date.now();
  return d.cards.filter(c => !f || c.hanzi.includes(f) || c.english.toLowerCase().includes(f) || c.pinyin.toLowerCase().includes(f) || (c.pattern || '').toLowerCase().includes(f))
    .map(c => {
      const p = prog(c.id);
      const status = !p ? '<span class="st new">new</span>' : p.ghost ? '<span class="st ghost">👻</span>'
        : p.i >= srs.MASTERED_RUNG ? '<span class="st master">★</span>' : p.due <= now ? '<span class="st due">due</span>' : `<span class="st">${p.i}</span>`;
      const warn = cardIssues(c).length ? '<span class="warn" title="Check this card">⚠</span>' : '';
      if (isPattern(c)) return `<div class="wrow pat" data-act="word" data-arg="${esc(c.id)}"><span class="zh wz" lang="zh-Hant-TW">${esc(c.hanzi)}</span>
        <span class="wr zh">${esc(c.pattern || '')}</span><span class="we">${esc(c.english)}</span>${warn}${status}</div>`;
      return `<div class="wrow" data-act="word" data-arg="${esc(c.id)}"><span class="zh wz" lang="zh-Hant-TW">${esc(c.hanzi)}</span>
        <span class="wr">${readingText(c.pinyin)}</span><span class="we">${esc(c.english)}</span>${warn}${status}</div>`;
    }).join('') || '<p class="mut center">No matches.</p>';
}

function showWord(id) {
  const c = S.cards.get(id);
  if (!c) return;
  const p = prog(id);
  const nextTxt = !p ? 'Not met yet' : p.due <= Date.now() ? 'Due now' : `Next review ${new Date(p.due).toLocaleDateString()}`;
  overlay('', cardDetail(c, { big: true }) + `<p class="mut small">${esc(deckById(c.deckId)?.name || '')}${c.level ? ' · ' + esc(c.level) : ''} · ${nextTxt}${p ? ` · ${p.n}✓ ${p.w}✗` : ''}</p>
    <div class="btnrow"><button class="btn small" data-act="editWord" data-arg="${esc(id)}">✎ Edit</button>
    <button class="btn small primary" data-act="closeOverlay">Close</button></div>`, { wide: true });
}

function wordForm(deckId, card = null) {
  const v = f => esc(card ? card[f] : '');
  const labels = { hanzi: 'Chinese (traditional)', pinyin: 'Pinyin or zhuyin', english: 'English', example: 'Example sentence',
    example_pinyin: 'Example pinyin', example_english: 'Example translation', notes: 'Notes', level: 'Level (e.g. A1, B1)',
    type: 'Card type (blank for a word, "pattern" for a grammar sentence)', pattern: 'Pattern, e.g. S + 還沒 + V', pattern_english: 'Pattern meaning',
    cloze: 'Gap: the part to blank out (use … for two gaps)', distractors: 'Wrong answers for the gap, separated by /',
    chunks: 'Word-order pieces, separated by /', alt_order: 'Other correct orders, separated by /' };
  const field = f => `<label>${labels[f]}<input name="${f}" value="${v(f)}" ${f === 'hanzi' || f === 'english' ? 'required' : ''} autocomplete="off"></label>
      ${f === 'pinyin' ? '<div class="mut small" id="pyPreview"></div>' : ''}`;
  overlay(card ? 'Edit word' : 'Add word', `<form id="wordform" class="form" data-deck="${esc(deckId)}" data-card="${esc(card?.id || '')}">
    ${FIELDS.filter(f => !PATTERN_FIELDS.includes(f)).map(field).join('')}
    <details ${card && isPattern(card) ? 'open' : ''}><summary class="mut">Grammar card fields</summary>${PATTERN_FIELDS.map(field).join('')}</details>
    <div class="btnrow"><button class="btn primary" type="submit">Save</button><button class="btn" type="button" data-act="closeOverlay">Cancel</button>
    ${card ? `<button class="btn small danger" type="button" data-act="deleteWord" data-arg="${esc(card.id)}">Delete word</button>` : ''}</div></form>`, { wide: true, modal: true });
  const form = $('#wordform');
  const upd = () => {
    const py = form.pinyin.value, hz = form.hanzi.value;
    const p = parse(py);
    const n = [...hz].filter(isHan).length;
    $('#pyPreview').textContent = !py ? '' : !p ? "⚠ Can't read that pinyin" :
      `${toZhuyin(p).join(' ')} · ${toPinyin(p).join(' ')}${n && p.length !== n ? ` · ⚠ ${p.length} syllables for ${n} characters` : ''}`;
  };
  form.pinyin.addEventListener('input', upd); form.hanzi.addEventListener('input', upd); upd();
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const d = deckById(form.dataset.deck);
    const data = {}; for (const f of FIELDS) data[f] = form[f].value.trim();
    if (form.dataset.card) {
      const c = d.cards.find(x => x.id === form.dataset.card);
      Object.assign(c, data, { edited: true });
    } else {
      const [k] = assignKeys([...d.cards.map(c => ({ hanzi: c.hanzi, pinyin: c.pinyin })), data]).slice(-1);
      let key = k.key; let n = 2;
      while (d.cards.some(c => c.key === key)) key = k.key + '#' + n++;
      d.cards.push({ ...data, key, id: `${d.id}::${key}`, edited: true });
    }
    indexCards(); await saveDeck(d);
    closeOverlay(); toast('Saved ✅'); render();
  });
}

// ---------------------------------------------------------------- import
let importState = null;
function viewImport() {
  const cats = [...new Set(S.decks.map(d => d.category).filter(Boolean))];
  let h = hud() + `<div class="bigmsg">➕ Add decks</div>
    <div class="cardbox left">
      <h4>1. Bring in a word list</h4>
      <div class="btnrow"><label class="btn small filebtn">📄 Choose file<input type="file" id="impFile" accept=".tsv,.csv,.txt,.json,text/*"></label>
      <button class="btn small" data-act="impUrlShow">🔗 From a link</button>
      <button class="btn small" data-act="aiPrompt">🤖 AI formatting prompt</button></div>
      <div id="impUrlBox" class="hidden"><input id="impUrl" class="search" placeholder="https://… (raw GitHub, Gist, published Google Sheet CSV)"><button class="btn small" data-act="impUrlGo">Fetch</button></div>
      <textarea id="impText" class="io" placeholder="…or paste here. One word per line, e.g.&#10;鬼	guǐ	ghost&#10;詛咒, zǔzhòu, curse&#10;Spreadsheet columns, Pleco exports and GuiHua [&quot;鬼&quot;,&quot;guǐ&quot;,&quot;ghost&quot;] rows all work."></textarea>
      <button class="btn primary" data-act="impParse">Preview</button>
    </div><div id="impPreview"></div>
    <div class="cardbox left mut small"><h4>Deck file format</h4>
      <p>Tab- or comma-separated, one word per line. Columns (header row optional):<br><code>hanzi · pinyin · english · example · example_pinyin · example_english · notes · level</code></p>
      <p>Only <b>hanzi</b> is required; pinyin can be tone marks (<code>kǒngbù</code>), numbers (<code>kong3bu4</code>) or zhuyin (<code>ㄎㄨㄥˇ ㄅㄨˋ</code>). Optional first lines: <code># name:</code>, <code># category:</code>, <code># emoji:</code>, <code># description:</code>.</p>
      <p>Re-importing a deck with the same name updates it and keeps your progress.</p>
      <button class="btn small" data-act="template">⬇ Download a template</button></div>
    <datalist id="catlist">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist>`;
  return h + nav('#/import');
}

function renderImportPreview() {
  const box = $('#impPreview');
  if (!importState) { box.innerHTML = ''; return; }
  const { parsed, source } = importState;
  const m = parsed.meta;
  const existing = S.decks.find(d => d.name === m.name);
  const sample = parsed.cards.slice(0, 6);
  box.innerHTML = `<div class="cardbox left"><h4>2. Check and save</h4>
    <p><b>${parsed.cards.length}</b> words found${parsed.warnings.length ? ` · <span class="warn">${parsed.warnings.length} to check</span>` : ''}</p>
    ${sample.map(c => `<div class="wrow"><span class="zh wz" lang="zh-Hant-TW">${esc(c.hanzi)}</span><span class="wr">${readingText(c.pinyin)}</span><span class="we">${esc(c.english)}</span></div>`).join('')}
    ${parsed.cards.length > 6 ? `<p class="mut small">…and ${parsed.cards.length - 6} more</p>` : ''}
    ${parsed.warnings.length ? `<details><summary class="warn">Things to check (they'll still import)</summary><ul class="small">${parsed.warnings.slice(0, 50).map(w => `<li>${esc(w)}</li>`).join('')}</ul></details>` : ''}
    <form id="impForm" class="form">
      <label>Add to<select name="target"><option value="">A new deck</option>${S.decks.map(d => `<option value="${esc(d.id)}" ${existing && existing.id === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>
      <label>Deck name<input name="name" value="${esc(m.name || '')}" placeholder="e.g. 當代中文 Unit 3"></label>
      <label>Category<input name="category" list="catlist" value="${esc(m.category || '')}" placeholder="e.g. 恐怖 · Horror"></label>
      <label>Emoji<input name="emoji" value="${esc(m.emoji || '📘')}" maxlength="4"></label>
      <label>Description<input name="description" value="${esc(m.description || '')}"></label>
      <button class="btn primary" type="submit">Save deck</button>
    </form>${source?.url ? `<p class="mut small">Source: ${esc(source.url)}. You can re-fetch updates from the deck page.</p>` : ''}</div>`;
  $('#impForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    const meta = { name: f.name.value.trim() || 'My deck', category: f.category.value.trim() || 'My decks', emoji: f.emoji.value.trim() || '📘', description: f.description.value.trim() };
    const target = f.target.value ? deckById(f.target.value) : null;
    const d = target ? appendToDeck(target, parsed.cards) : buildDeck(null, parsed.cards, meta, importState.source || { type: 'paste' });
    if (target) Object.assign(target, { name: meta.name, category: meta.category, emoji: meta.emoji, description: meta.description || target.description });
    if (!target) S.decks.push(d);
    indexCards(); await saveDeck(d);
    importState = null;
    toast(`Saved ${d.cards.length} words ✅`);
    location.hash = '#/deck/' + encodeURIComponent(d.id);
  });
}

function slug(s) { return (s || 'deck').toLowerCase().replace(/[^a-z0-9一-鿿]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'deck'; }

// Build or refresh a deck, keeping ids (and so progress) for words whose key is unchanged.
function buildDeck(existing, cards, meta, source) {
  const id = existing ? existing.id : `${slug(meta.name)}-${Date.now().toString(36)}`;
  const old = new Map((existing?.cards || []).map(c => [c.key, c]));
  const keyed = assignKeys(cards);
  const merged = keyed.map(c => {
    const o = old.get(c.key);
    if (o && o.edited) return o;
    const { deckId, ...clean } = c;
    return { ...clean, id: `${id}::${c.key}` };
  });
  // keep the user's own additions to a built-in or linked deck
  for (const o of existing?.cards || []) if (o.edited && !merged.some(c => c.id === o.id)) merged.push(o);
  return {
    id, name: meta.name || existing?.name, category: meta.category ?? existing?.category, emoji: meta.emoji || existing?.emoji,
    description: meta.description ?? existing?.description, source, active: existing ? existing.active : true,
    track: deckTrack(meta, merged),
    cards: merged, updated: Date.now(),
  };
}
function appendToDeck(d, cards) {
  for (const c of cards) {
    const hit = d.cards.find(x => x.hanzi === c.hanzi && (!c.pinyin || !x.pinyin || x.pinyin === c.pinyin));
    if (hit) { for (const f of FIELDS) if (c[f]) hit[f] = c[f]; continue; }
    const [k] = assignKeys([c]);
    let key = k.key, n = 2;
    while (d.cards.some(x => x.key === key)) key = k.key + '#' + n++;
    d.cards.push({ ...c, key, id: `${d.id}::${key}`, edited: true });
  }
  return d;
}

async function fetchText(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

const AI_PROMPT = `Format the vocabulary below as tab-separated values for a flashcard app, using Taiwan Mandarin and traditional characters.
Columns: hanzi, pinyin, english, example, example_pinyin, example_english, notes, level
- pinyin with tone marks and Taiwan (MOE) readings, e.g. 垃圾 lèsè, 危險 wéixiǎn
- example: a short, simple sentence using the word; example_pinyin matching it syllable for syllable
- level: TOCFL-style A1, A2, B1 or B2
- first lines: "# name: <deck name>", "# category: <category>", "# emoji: <one emoji>"
- then a header row, then one word per line. Output only the TSV.

For grammar patterns instead, add these columns and set type to "pattern", with hanzi as a full example sentence:
type, pattern (e.g. "S + 還沒 + V"), pattern_english, cloze (the word(s) to blank; "因為…所以" for two gaps),
distractors (3 tempting wrong answers, separated by /), chunks (the sentence split into 3-5 pieces for word-order practice, separated by /),
alt_order (other correct orders written out without punctuation, separated by /, if any)

Vocabulary:
`;

// ---------------------------------------------------------------- settings
function viewSettings() {
  const s = S.settings;
  const voices = chineseVoices();
  const vs = voiceStatus(s.voiceURI);
  const removed = S.meta.deletedBuiltins.length;
  let h = hud() + `<div class="bigmsg">⚙️ Settings</div><form id="setForm" class="form cardbox left">
    <label>Reading aid above characters<select name="reading">
      <option value="zhuyin" ${s.reading === 'zhuyin' ? 'selected' : ''}>注音 Zhuyin</option>
      <option value="pinyin" ${s.reading === 'pinyin' ? 'selected' : ''}>Pīnyīn</option>
      <option value="none" ${s.reading === 'none' ? 'selected' : ''}>Off (characters only)</option></select></label>
    <label>New words per day <input type="number" name="newPerDay" min="0" max="50" value="${s.newPerDay}"></label>
    <label>Words per session <input type="number" name="sessionSize" min="3" max="50" value="${s.sessionSize}"></label>
    <label class="check"><input type="checkbox" name="autoSpeak" ${s.autoSpeak ? 'checked' : ''}> Read words aloud automatically</label>
    <label class="check"><input type="checkbox" name="listening" ${s.listening ? 'checked' : ''}> Include listening questions</label>
    <label class="check"><input type="checkbox" name="autoAdvance" ${s.autoAdvance ? 'checked' : ''}> Move on automatically after a right answer</label>
    <label class="check"><input type="checkbox" name="bossTimer" ${s.bossTimer ? 'checked' : ''}> Boss fight timer (10 seconds)</label>
    <label>Character style<select name="font"><option value="sans" ${s.font === 'sans' ? 'selected' : ''}>黑體 Sans</option><option value="serif" ${s.font === 'serif' ? 'selected' : ''}>明體 Serif</option></select></label>
    <label>Voice<select name="voiceURI"><option value="">Automatic (Taiwan if available)</option>
      ${voices.map(v => `<option value="${esc(v.voiceURI)}" ${s.voiceURI === v.voiceURI ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('')}</select></label>
    <p class="mut small">${vs === 'tw' ? '✅ Taiwan Mandarin voice found.' : vs === 'other' ? '⚠ No Taiwan voice found; using a mainland Chinese voice. On Android: Settings → Text-to-speech → Google → install Chinese (Taiwan). On Windows: add the Chinese (Traditional, Taiwan) speech pack.' : '⚠ No Chinese voice found on this device, so audio and listening questions are off.'}</p>
    <label>Speech speed <input type="range" name="rate" min="0.5" max="1.2" step="0.05" value="${s.rate}"></label>
    <button class="btn small" type="button" data-act="say" data-arg="這裡有鬼。小心！">🔊 Test voice</button>
  </form>
  <div class="cardbox left"><h4>Backup & moving devices</h4>
    <p class="mut small">Your progress lives in this browser only. To move it to another device (phone ↔ work computer), export here and import there. Importing replaces progress on that device.</p>
    <div class="btnrow"><button class="btn small" data-act="backupExport">⬇ Export backup file</button>
    <label class="btn small filebtn">⬆ Import backup<input type="file" id="backupFile" accept=".json,application/json,text/plain"></label>
    <button class="btn small" data-act="backupPaste">📋 Paste a backup</button></div>
    <p class="mut small">Backups from the original 鬼話 page also work (paste the text from its Export button).</p></div>
  <div class="cardbox left"><h4>Danger zone</h4><div class="btnrow">
    ${removed ? `<button class="btn small" data-act="restoreBuiltins">Restore ${removed} deleted built-in deck${removed > 1 ? 's' : ''}</button>` : ''}
    <button class="btn small danger" data-act="resetAll">Erase all progress</button></div></div>
  <p class="mut center small">鬼話 GuiHua · <a href="https://github.com/Kiltreiser/mandiban" target="_blank" rel="noopener">source</a></p>`;
  return h + nav('#/settings');
}

function backupData() {
  return { app: 'guihua', version: 2, exported: new Date().toISOString(), profile: S.profile, settings: S.settings, meta: S.meta,
    progress: [...S.progress.values()], userDecks: S.decks.filter(d => d.source?.type !== 'builtin' || d.cards.some(c => c.edited)) };
}
async function restoreBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { toast("That didn't parse. Nothing changed."); return; }
  if (isLegacyBackup(data)) {
    const r = convertLegacy(data, S.decks);
    if (!confirm(`Import the original GuiHua backup? ${r.mapped} words of progress, level ${r.profile.lvl}. This replaces progress for those words.`)) return;
    for (const p of r.progress) S.progress.set(p.id, p);
    await store.putMany('progress', r.progress);
    S.profile = { ...r.profile, days: S.profile.days }; await saveProfile();
    toast(`Restored ${r.mapped} words from GuiHua v1 ✅`); render(); return;
  }
  if (data.app !== 'guihua') { toast("That doesn't look like a GuiHua backup."); return; }
  if (!confirm('Replace all progress on this device with this backup?')) return;
  await store.clear('progress');
  S.progress = new Map(data.progress.map(p => [p.id, p]));
  await store.putMany('progress', data.progress);
  S.profile = data.profile; S.settings = { ...DEFAULT_SETTINGS, ...data.settings }; S.meta = { ...S.meta, ...data.meta };
  for (const d of data.userDecks || []) {
    const i = S.decks.findIndex(x => x.id === d.id);
    if (i >= 0) S.decks[i] = d; else S.decks.push(d);
    await saveDeck(d);
  }
  indexCards();
  await Promise.all([saveProfile(), saveSettings(), saveMeta()]);
  applyTheme(); toast('Backup restored ✅'); render();
}
function download(name, text, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ---------------------------------------------------------------- help
function showHelp() {
  overlay('鬼話 · Ghost Talk', `<p>You're a foreign teacher in a haunted Taiwanese school. Every word you learn, you <b>exorcise</b>. Learned words you later miss <b>come back as ghosts</b>.</p>
    <p class="left">🕯️ <b>Exorcise</b>: your daily session. Words that are due come first, then up to ${S.settings.newPerDay} new words a day, each shown to you before you're quizzed on it.<br>
    👻 <b>Ghosts</b>: missed words you'd already learned. They return in your sessions; get them right to exorcise them.<br>
    ⚔️ <b>Boss fight</b>: take on every ghost at once for bonus XP.<br>
    🧩 <b>Grammar</b>: new words alternate with sentence patterns. You'll fill gaps, build sentences from pieces, and read or hear them.<br>
    🔥 <b>Streak</b>: one 🛡️ shield covers one missed day. Level-ups earn shields.<br>
    ⏸ <b>Pause decks</b> you're not focusing on, so sessions stay on what matters now.<br>
    注 <b>Top-right toggle</b>: switch the reading aid between zhuyin, pinyin and off.</p>
    <p class="mut small">Review gaps grow 1 → 3 → 7 → 14 → 30 → 60 → 120 → 240 days. Low-energy day? Quick 5 still counts.</p>
    <button class="btn primary" data-act="closeOverlay">開始吧 · Let's begin</button>`, { wide: true });
}

// ---------------------------------------------------------------- router & events
function render() {
  const hash = location.hash || '#/';
  const [, route, arg] = hash.match(/^#\/?([^/]*)\/?(.*)$/) || [];
  if (route !== 'session' && sess) { clearTimers(); sess = null; }
  let html;
  switch (route) {
    case 'session': if (sess) { renderSession(); return; } html = viewHome(); break;
    case 'graveyard': html = viewGraveyard(); break;
    case 'deck': html = viewDeck(decodeURIComponent(arg)); break;
    case 'import': html = viewImport(); break;
    case 'settings': html = viewSettings(); break;
    default: html = viewHome();
  }
  app().innerHTML = html;
  window.scrollTo(0, 0);
  bindView(route);
}

function bindView(route) {
  if (route === 'deck') {
    const s = $('#deckSearch');
    s?.addEventListener('input', () => { deckFilter = s.value; const d = deckById(decodeURIComponent(location.hash.split('/')[2])); $('#wordlist').innerHTML = wordList(d); });
  }
  if (route === 'import') {
    $('#impFile')?.addEventListener('change', async e => {
      const f = e.target.files[0]; if (!f) return;
      const text = await f.text();
      if (/\.json$/i.test(f.name)) {
        try { const j = JSON.parse(text); if (j.app === 'guihua' || isLegacyBackup(j)) { toast('That is a progress backup: import it in Settings.'); return; } } catch (err) { /* deck json or not json */ }
      }
      importState = { parsed: parseDeckText(text), source: { type: 'file', name: f.name } };
      if (!importState.parsed.meta.name) importState.parsed.meta.name = f.name.replace(/\.[^.]+$/, '');
      renderImportPreview();
    });
    if (importState) renderImportPreview();
  }
  if (route === 'settings') {
    const f = $('#setForm');
    f.addEventListener('change', () => {
      const s = S.settings;
      s.reading = f.reading.value; s.newPerDay = Math.max(0, +f.newPerDay.value || 0); s.sessionSize = Math.max(3, +f.sessionSize.value || 10);
      s.autoSpeak = f.autoSpeak.checked; s.listening = f.listening.checked; s.autoAdvance = f.autoAdvance.checked; s.bossTimer = f.bossTimer.checked;
      s.font = f.font.value; s.voiceURI = f.voiceURI.value; s.rate = +f.rate.value;
      saveSettings(); applyTheme(); toast('Saved');
    });
    $('#backupFile')?.addEventListener('change', async e => { const file = e.target.files[0]; if (file) restoreBackup(await file.text()); });
  }
}

const actions = {
  study: arg => startStudy(arg),
  studyDeck: id => startStudy(null, id),
  hunt: () => startHunt(),
  boss: () => startBoss(),
  home: () => { location.hash = '#/'; },
  quit: () => { sess = null; clearTimers(); },
  next: () => next(),
  answer: i => answer(+i),
  pick: i => { const it = sess?.queue[sess.pos]; if (!it || it.answered) return; it.picked.push(+i); renderOrder(); },
  unpick: pos => { const it = sess?.queue[sess.pos]; if (!it || it.answered) return; it.picked.splice(+pos, 1); renderOrder(); },
  orderClear: () => { const it = sess?.queue[sess.pos]; if (!it || it.answered) return; it.picked = []; renderOrder(); },
  orderCheck: () => checkOrder(),
  say: t => speak(t),
  help: () => showHelp(),
  closeOverlay: () => closeOverlay(),
  word: id => showWord(id),
  editWord: id => { const c = S.cards.get(id); wordForm(c.deckId, c); },
  addWord: id => wordForm(id),
  deleteWord: async id => {
    const c = S.cards.get(id); const d = deckById(c.deckId);
    if (!confirm(`Delete ${c.hanzi} from ${d.name}?`)) return;
    d.cards = d.cards.filter(x => x.id !== id);
    S.progress.delete(id); await store.del('progress', id);
    indexCards(); await saveDeck(d); closeOverlay(); render();
  },
  toggleReading: () => {
    const order = ['zhuyin', 'pinyin', 'none'];
    S.settings.reading = order[(order.indexOf(S.settings.reading) + 1) % 3];
    saveSettings(); applyTheme();
    const b = $('.readtoggle'); if (b) b.textContent = READ_LABEL[S.settings.reading];
  },
  toggleDeck: async id => { const d = deckById(id); d.active = d.active === false; await saveDeck(d); render(); },
  exportDeck: id => { const d = deckById(id); download(`${slug(d.name)}.tsv`, deckToTSV(d), 'text/tab-separated-values'); },
  updateDeck: async id => {
    const d = deckById(id);
    try {
      const parsed = parseDeckText(await fetchText(d.source.url));
      const nd = buildDeck(d, parsed.cards, { ...parsed.meta, name: d.name, category: d.category, emoji: d.emoji, description: d.description }, d.source);
      Object.assign(d, nd); indexCards(); await saveDeck(d);
      toast(`Updated: ${d.cards.length} words ✅`); render();
    } catch (e) { toast(`Couldn't fetch the deck (${esc(e.message)}).`); }
  },
  resetDeck: async id => {
    const d = deckById(id);
    if (!confirm(`Forget all progress for ${d.name}? The words stay; they'll be new again.`)) return;
    const ids = d.cards.map(c => c.id).filter(cid => S.progress.has(cid));
    ids.forEach(cid => S.progress.delete(cid)); await store.delMany('progress', ids); render();
  },
  deleteDeck: async id => {
    const d = deckById(id);
    if (!confirm(`Delete the deck ${d.name} and its progress?`)) return;
    const ids = d.cards.map(c => c.id);
    ids.forEach(cid => S.progress.delete(cid)); await store.delMany('progress', ids);
    S.decks = S.decks.filter(x => x.id !== id); await store.del('decks', id);
    if (d.source?.type === 'builtin') { S.meta.deletedBuiltins.push(d.id); await saveMeta(); }
    indexCards(); location.hash = '#/';
  },
  restoreBuiltins: async () => { S.meta.deletedBuiltins = []; await saveMeta(); await syncBuiltins(); render(); },
  impParse: () => {
    const text = $('#impText').value;
    if (!text.trim()) { toast('Paste a word list first.'); return; }
    try { const j = JSON.parse(text); if (j.app === 'guihua' || isLegacyBackup(j)) { toast('That is a progress backup: import it in Settings.'); return; } } catch (e) { /* not JSON */ }
    importState = { parsed: parseDeckText(text), source: { type: 'paste' } };
    renderImportPreview();
  },
  impUrlShow: () => $('#impUrlBox').classList.toggle('hidden'),
  impUrlGo: async () => {
    let url = $('#impUrl').value.trim();
    if (!url) return;
    // GitHub "blob" links → raw file
    url = url.replace(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\//, 'https://raw.githubusercontent.com/$1/$2/');
    try {
      importState = { parsed: parseDeckText(await fetchText(url)), source: { type: 'url', url } };
      renderImportPreview();
    } catch (e) { toast(`Couldn't fetch that link (${esc(e.message)}). The site may block apps from reading it.`); }
  },
  aiPrompt: () => {
    overlay('🤖 Formatting prompt', `<p class="mut small">Paste this into Claude (or any AI), add your word list at the end, then paste the result into the import box.</p>
      <textarea class="io tall" readonly id="aiText">${esc(AI_PROMPT)}</textarea>
      <div class="btnrow"><button class="btn small" data-act="copyAi">Copy</button><button class="btn small primary" data-act="closeOverlay">Close</button></div>`, { wide: true });
  },
  copyAi: () => { navigator.clipboard?.writeText($('#aiText').value).then(() => toast('Copied ✅'), () => { $('#aiText').select(); }); },
  template: () => download('guihua-deck-template.tsv', `# name: My new deck\n# category: 恐怖 · Horror\n# emoji: 🕯️\n# description: What this deck is for\n${FIELDS.join('\t')}\n鬼\tguǐ\tghost\t這裡有鬼。\tzhèlǐ yǒu guǐ.\tThere's a ghost here.\t\tA1\n`, 'text/tab-separated-values'),
  backupExport: () => download(`guihua-backup-${srs.dayKey()}.json`, JSON.stringify(backupData()), 'application/json'),
  backupPaste: () => {
    overlay('📋 Paste a backup', `<p class="mut small">This replaces progress on this device.</p><textarea class="io tall" id="bkText"></textarea>
      <div class="btnrow"><button class="btn small primary" data-act="backupPasteGo">Import</button><button class="btn small" data-act="closeOverlay">Cancel</button></div>`, { wide: true });
  },
  backupPasteGo: () => { const t = $('#bkText').value; closeOverlay(); restoreBackup(t); },
  resetAll: async () => {
    if (!confirm('Erase ALL progress, XP and streaks on this device? Decks stay.')) return;
    if (!confirm('Really? Consider exporting a backup first.')) return;
    S.progress.clear(); await store.clear('progress');
    S.profile = srs.newProfile(); S.meta.newByDay = {};
    await Promise.all([saveProfile(), saveMeta()]); render();
  },
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = actions[el.dataset.act];
  if (!act) return;
  if (el.tagName === 'A' && el.dataset.act !== 'quit') e.preventDefault();
  act(el.dataset.arg);
});
document.addEventListener('keydown', e => {
  if (!sess || location.hash !== '#/session' || e.target.closest('input,textarea,select')) return;
  const item = sess.queue[sess.pos];
  if (!item) return;
  if (/^[1-4]$/.test(e.key) && item.kind !== 'intro' && !item.answered && item.opts) answer(+e.key - 1);
  else if ((e.key === 'Enter' || e.key === ' ') && (item.kind === 'intro' || item.answered)) { e.preventDefault(); next(); }
});
window.addEventListener('hashchange', render);

function applyTheme() {
  document.documentElement.dataset.font = S.settings.font;
  document.documentElement.dataset.reading = S.settings.reading;
}

// ---------------------------------------------------------------- built-in decks
async function syncBuiltins() {
  let index;
  try { index = JSON.parse(await fetchText('decks/index.json')); } catch (e) { return; }
  let changed = false;
  const order = [];
  for (const entry of index.decks) {
    order.push(entry.id);
    if (S.meta.deletedBuiltins.includes(entry.id)) continue;
    let text;
    try { text = await fetchText('decks/' + entry.file); } catch (e) { continue; }
    const hash = hashText(text);
    const existing = deckById(entry.id);
    if (existing && existing.source?.hash === hash) continue;
    const parsed = parseDeckText(text);
    const d = buildDeck(existing, parsed.cards, parsed.meta, { type: 'builtin', file: entry.file, hash });
    d.id = entry.id;
    d.cards = d.cards.map(c => c.edited ? c : { ...c, id: `${entry.id}::${c.key}` });
    if (existing) Object.assign(existing, d); else S.decks.push(d);
    await saveDeck(existing || d);
    changed = true;
  }
  // built-ins first, in index order; user decks after
  S.decks.sort((a, b) => {
    const ia = order.indexOf(a.id), ib = order.indexOf(b.id);
    return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib) || (a.updated || 0) - (b.updated || 0);
  });
  indexCards();
  return changed;
}

// ---------------------------------------------------------------- boot
async function boot() {
  try {
    const [decks, progress, kv] = await Promise.all([store.getAll('decks'), store.getAll('progress'), store.getKV()]);
    S.decks = decks; S.progress = new Map(progress.map(p => [p.id, p]));
    if (kv.profile) S.profile = { ...srs.newProfile(), ...kv.profile };
    if (kv.settings) S.settings = { ...DEFAULT_SETTINGS, ...kv.settings };
    if (kv.meta) S.meta = { ...S.meta, ...kv.meta };
  } catch (e) {
    app().innerHTML = `<div class="cardbox"><p>Couldn't open storage in this browser (${esc(e.message)}). Private/incognito windows sometimes block it.</p></div>`;
    return;
  }
  indexCards();
  applyTheme();
  const first = !S.decks.length;
  if (first) app().innerHTML = `<div class="cardbox"><div class="bigmsg">召喚中…</div><p class="mut">Summoning decks</p></div>`;
  const p = syncBuiltins().then(changed => { if (changed && !first && !sess) render(); });
  if (first) await p;
  render();
  store.requestPersistence();
  if (!S.settings.seenHelp) { S.settings.seenHelp = true; saveSettings(); setTimeout(showHelp, 400); }
}

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  let reloaded = false;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded || !hadController) return;
    reloaded = true;
    if (!sess) toast('鬼話 updated. Reload to get the new version.');
  });
}
boot();
