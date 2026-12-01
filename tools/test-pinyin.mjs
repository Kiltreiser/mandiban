// Checks the pinyin/zhuyin engine against a reference table.
// Usage: node tools/test-pinyin.mjs [ref.json]
// ref.json: [[markedPinyin, zhuyin, numbered], ...]  (generated from pypinyin; optional)
import { parse, toZhuyin, toPinyin, sylToZhuyin } from '../js/pinyin.js';
import fs from 'node:fs';

let fail = 0;
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.log('FAIL', msg, a, '!=', b); } };

const cases = [
  ['kǒngbù', ['ㄎㄨㄥˇ', 'ㄅㄨˋ']],
  ['kong3bu4', ['ㄎㄨㄥˇ', 'ㄅㄨˋ']],
  ['kong3 bu4', ['ㄎㄨㄥˇ', 'ㄅㄨˋ']],
  ['wéixiǎn', ['ㄨㄟˊ', 'ㄒㄧㄢˇ']],
  ['lèsè', ['ㄌㄜˋ', 'ㄙㄜˋ']],
  ['hēi\'àn', ['ㄏㄟ', 'ㄢˋ']],
  ['Xī\'ān', ['ㄒㄧ', 'ㄢ']],
  ['xīān', ['ㄒㄧ', 'ㄢ']],
  ['xiān', ['ㄒㄧㄢ']],
  ['nǚháir', null],
  ['nǚhái', ['ㄋㄩˇ', 'ㄏㄞˊ']],
  ['nv3', ['ㄋㄩˇ']],
  ['lu:e4', ['ㄌㄩㄝˋ']],
  ['yǐngzi', ['ㄧㄥˇ', '˙ㄗ']],
  ['zhǐjia', ['ㄓˇ', '˙ㄐㄧㄚ']],
  ['qūmó', ['ㄑㄩ', 'ㄇㄛˊ']],
  ['xióng', ['ㄒㄩㄥˊ']],
  ['shéi', ['ㄕㄟˊ']],
  ['ㄎㄨㄥˇ ㄅㄨˋ', ['ㄎㄨㄥˇ', 'ㄅㄨˋ']],
  ['ㄧㄥˇ ˙ㄗ', ['ㄧㄥˇ', '˙ㄗ']],
  ['Zhōngyuánjié', ['ㄓㄨㄥ', 'ㄩㄢˊ', 'ㄐㄧㄝˊ']],
  ['fāng\'àn', ['ㄈㄤ', 'ㄢˋ']],
  ['dà jiā hǎo!', ['ㄉㄚˋ', 'ㄐㄧㄚ', 'ㄏㄠˇ']],
  ['érzi', ['ㄦˊ', '˙ㄗ']],
  ['jìnéng', ['ㄐㄧˋ', 'ㄋㄥˊ']],
  ['tiānān', ['ㄊㄧㄢ', 'ㄢ']],
  ['hēiàn', ['ㄏㄟ', 'ㄢˋ']],
];
for (const [inp, exp] of cases) {
  const p = parse(inp);
  eq(p ? toZhuyin(p) : null, exp, inp);
}
eq(toPinyin(parse('kong3bu4')), ['kǒng', 'bù'], 'marks');
eq(toPinyin(parse('lv4')), ['lǜ'], 'ü mark');
eq(toPinyin(parse('gui3')), ['guǐ'], 'ui mark');
eq(toPinyin(parse('liu2')), ['liú'], 'iu mark');
eq(toPinyin(parse('zhou4')), ['zhòu'], 'ou mark');

const refPath = process.argv[2];
if (refPath && fs.existsSync(refPath)) {
  const ref = JSON.parse(fs.readFileSync(refPath, 'utf8'));
  let n = 0;
  for (const [, zh, num] of ref) {
    const m = num.match(/^([a-zü]+)([1-5])$/);
    if (!m) continue;
    const s = m[1].replace(/ü/g, 'v'), t = +m[2];
    if (['hm', 'hng', 'm', 'n', 'ng', 'biang', 'bong', 'cei', 'din', 'fiao', 'len', 'nia', 'tei', 'wong', 'dia'].includes(s)) continue;
    // pypinyin writes the neutral dot after the syllable; we write it before (Taiwan convention)
    const want = zh.endsWith('˙') ? '˙' + zh.slice(0, -1) : zh;
    const got = sylToZhuyin(s, t);
    n++;
    if (got !== want) { fail++; console.log('REF FAIL', num, got, want); }
    const back = parse(want);
    if (!back || back.length !== 1 || back[0].s !== s || back[0].t !== t) { fail++; console.log('ZHUYIN PARSE FAIL', want, back); }
  }
  console.log('reference syllables checked:', n);
}
console.log(fail ? `${fail} failures` : 'all pinyin tests passed');
process.exit(fail ? 1 : 0);
