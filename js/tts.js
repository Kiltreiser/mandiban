// Text-to-speech via the browser's built-in voices. Prefers Taiwan Mandarin (zh-TW).
let voices = [];
const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;

function load() {
  if (!synth) return;
  voices = synth.getVoices();
}
if (synth) {
  load();
  synth.addEventListener?.('voiceschanged', load);
}

const isTW = v => /zh[-_](TW|Hant)/i.test(v.lang) || /臺灣|台灣|Taiwan/i.test(v.name);
const isZh = v => /^(zh|cmn)/i.test(v.lang);

export function chineseVoices() {
  load();
  return voices.filter(isZh).sort((a, b) => isTW(b) - isTW(a));
}

export function pickVoice(uri) {
  const list = chineseVoices();
  return list.find(v => v.voiceURI === uri) || list.find(isTW) || list[0] || null;
}

export function voiceStatus(uri) {
  if (!synth) return 'none';
  const v = pickVoice(uri);
  if (!v) return 'none';
  return isTW(v) ? 'tw' : 'other';
}

export function speak(text, { uri, rate = 0.9 } = {}) {
  if (!synth || !text) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'zh-TW';
    const v = pickVoice(uri);
    if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = rate;
    synth.cancel();
    synth.speak(u);
  } catch (e) { /* ignore */ }
}

export const ttsAvailable = () => !!synth;
