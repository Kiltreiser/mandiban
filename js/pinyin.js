// Pinyin / zhuyin utilities.
// parse() accepts tone marks (kǒngbù), tone numbers (kong3bu4), spaces or none,
// "v" or "u:" for ü, and zhuyin (ㄎㄨㄥˇ ㄅㄨˋ). Returns syllables {s, t}
// where s is toneless pinyin using "v" for ü and t is 1-5 (5 = neutral).

const SYLLABLES = (
  'a ai an ang ao ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu ca cai can cang cao ce cen ceng ' +
  'cha chai chan chang chao che chen cheng chi chong chou chu chua chuai chuan chuang chui chun chuo ci cong cou cu cuan ' +
  'cui cun cuo da dai dan dang dao de dei den deng di dia dian diao die ding diu dong dou du duan dui dun duo e ei en ' +
  'eng er fa fan fang fei fen feng fo fou fu ga gai gan gang gao ge gei gen geng gong gou gu gua guai guan guang gui gun ' +
  'guo ha hai han hang hao he hei hen heng hong hou hu hua huai huan huang hui hun huo ji jia jian jiang jiao jie jin ' +
  'jing jiong jiu ju juan jue jun ka kai kan kang kao ke kei ken keng kong kou ku kua kuai kuan kuang kui kun kuo la lai ' +
  'lan lang lao le lei leng li lia lian liang liao lie lin ling liu lo long lou lu luan lun luo lv lve ma mai man mang ' +
  'mao me mei men meng mi mian miao mie min ming miu mo mou mu na nai nan nang nao ne nei nen neng ni nian niang niao ' +
  'nie nin ning niu nong nou nu nuan nun nuo nv nve o ou pa pai pan pang pao pei pen peng pi pian piao pie pin ping po ' +
  'pou pu qi qia qian qiang qiao qie qin qing qiong qiu qu quan que qun ran rang rao re ren reng ri rong rou ru rua ruan ' +
  'rui run ruo sa sai san sang sao se sen seng sha shai shan shang shao she shei shen sheng shi shou shu shua shuai shuan ' +
  'shuang shui shun shuo si song sou su suan sui sun suo ta tai tan tang tao te teng ti tian tiao tie ting tong tou tu ' +
  'tuan tui tun tuo wa wai wan wang wei wen weng wo wu xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun ya ' +
  'yai yan yang yao ye yi yin ying yo yong you yu yuan yue yun za zai zan zang zao ze zei zen zeng zha zhai zhan zhang ' +
  'zhao zhe zhei zhen zheng zhi zhong zhou zhu zhua zhuai zhuan zhuang zhui zhun zhuo zi zong zou zu zuan zui zun zuo'
).split(' ');
const SYL_SET = new Set(SYLLABLES);
const MAX_LEN = 6;

const INITIALS = { b:'ㄅ', p:'ㄆ', m:'ㄇ', f:'ㄈ', d:'ㄉ', t:'ㄊ', n:'ㄋ', l:'ㄌ', g:'ㄍ', k:'ㄎ', h:'ㄏ',
  j:'ㄐ', q:'ㄑ', x:'ㄒ', zh:'ㄓ', ch:'ㄔ', sh:'ㄕ', r:'ㄖ', z:'ㄗ', c:'ㄘ', s:'ㄙ' };
const FINALS = { a:'ㄚ', o:'ㄛ', e:'ㄜ', ai:'ㄞ', ei:'ㄟ', ao:'ㄠ', ou:'ㄡ', an:'ㄢ', en:'ㄣ', ang:'ㄤ', eng:'ㄥ',
  er:'ㄦ', ong:'ㄨㄥ', i:'ㄧ', ia:'ㄧㄚ', io:'ㄧㄛ', ie:'ㄧㄝ', iai:'ㄧㄞ', iao:'ㄧㄠ', iou:'ㄧㄡ', ian:'ㄧㄢ', in:'ㄧㄣ',
  iang:'ㄧㄤ', ing:'ㄧㄥ', iong:'ㄩㄥ', u:'ㄨ', ua:'ㄨㄚ', uo:'ㄨㄛ', uai:'ㄨㄞ', uei:'ㄨㄟ', uan:'ㄨㄢ', uen:'ㄨㄣ',
  uang:'ㄨㄤ', ueng:'ㄨㄥ', v:'ㄩ', ve:'ㄩㄝ', van:'ㄩㄢ', vn:'ㄩㄣ' };
const YW = { yi:'i', ya:'ia', yo:'io', ye:'ie', yai:'iai', yao:'iao', you:'iou', yan:'ian', yin:'in', yang:'iang',
  ying:'ing', yong:'iong', yu:'v', yue:'ve', yuan:'van', yun:'vn', wu:'u', wa:'ua', wo:'uo', wai:'uai', wei:'uei',
  wan:'uan', wen:'uen', wang:'uang', weng:'ueng' };
const ZT = ['', '', 'ˊ', 'ˇ', 'ˋ', ''];

export function sylToZhuyin(s, t) {
  let z;
  if (/^(zh|ch|sh|r|z|c|s)i$/.test(s)) z = INITIALS[s.slice(0, -1)];
  else if (YW[s]) z = FINALS[YW[s]];
  else {
    const m = s.match(/^(zh|ch|sh|[bpmfdtnlgkhjqxrzcs])?(.*)$/);
    const ini = m[1] || '';
    let fin = m[2];
    if (/^[jqx]$/.test(ini) && fin[0] === 'u') fin = 'v' + fin.slice(1);
    if (fin === 'iu') fin = 'iou'; else if (fin === 'ui') fin = 'uei'; else if (fin === 'un') fin = 'uen';
    if (!(fin in FINALS)) return null;
    z = (INITIALS[ini] || '') + FINALS[fin];
  }
  return t === 5 ? '˙' + z : z + ZT[t];
}

const MARKS = { 'ā':['a',1],'á':['a',2],'ǎ':['a',3],'à':['a',4],'ē':['e',1],'é':['e',2],'ě':['e',3],'è':['e',4],
  'ī':['i',1],'í':['i',2],'ǐ':['i',3],'ì':['i',4],'ō':['o',1],'ó':['o',2],'ǒ':['o',3],'ò':['o',4],
  'ū':['u',1],'ú':['u',2],'ǔ':['u',3],'ù':['u',4],'ǖ':['v',1],'ǘ':['v',2],'ǚ':['v',3],'ǜ':['v',4],'ü':['v',0],
  'ń':['n',2],'ň':['n',3],'ǹ':['n',4],'ḿ':['m',2] };
const TONED = { a:'āáǎà', e:'ēéěè', i:'īíǐì', o:'ōóǒò', u:'ūúǔù', v:'ǖǘǚǜ' };

export function sylToPinyin(s, t) {
  let out = s;
  if (t >= 1 && t <= 4) {
    let i;
    if (s.includes('a')) i = s.indexOf('a');
    else if (s.includes('e')) i = s.indexOf('e');
    else if (s.includes('ou')) i = s.indexOf('o');
    else { i = -1; for (let k = s.length - 1; k >= 0; k--) if ('iouv'.includes(s[k])) { i = k; break; } }
    if (i >= 0) out = s.slice(0, i) + TONED[s[i]][t - 1] + s.slice(i + 1);
  }
  return out.replace(/v/g, 'ü');
}

// Reverse lookup for zhuyin input.
let ZHUYIN_REV = null;
function zhuyinRev() {
  if (!ZHUYIN_REV) {
    ZHUYIN_REV = new Map();
    for (const s of SYLLABLES) {
      const z = sylToZhuyin(s, 1);
      if (z && !ZHUYIN_REV.has(z)) ZHUYIN_REV.set(z, s);
    }
  }
  return ZHUYIN_REV;
}
const ZHUYIN_RE = /[\u3105-\u312F]/;

function parseZhuyin(str) {
  const out = [];
  for (const tok of str.split(/[\s,，、。.!?！？;；:：'’\-]+/).filter(Boolean)) {
    // a token may hold several syllables: split before each tone/neutral mark boundary
    const parts = tok.match(/˙?[\u3105-\u312F]+[ˊˇˋ]?/g);
    if (!parts) return null;
    for (const p of parts) {
      let t = 1, core = p;
      if (core.startsWith('˙')) { t = 5; core = core.slice(1); }
      const last = core.slice(-1);
      if ('ˊˇˋ'.includes(last)) { t = ' ˊˇˋ'.indexOf(last) + 1; core = core.slice(0, -1); }
      const s = zhuyinRev().get(core);
      if (!s) return null;
      out.push({ s, t });
    }
  }
  return out;
}

// Split one run of letters (with per-letter tone info) into syllables.
// Pinyin orthography puts an apostrophe before a non-initial syllable starting
// with a, e or o, so splits that need one are penalised (jìnéng = ji+neng, not jin+eng).
function segment(letters) {
  const n = letters.length;
  const memo = new Map();
  const worse = (a, b) => a.pen !== b.pen ? a.pen > b.pen : a.syls.length > b.syls.length;
  function best(i) {
    if (i === n) return { pen: 0, syls: [] };
    if (memo.has(i)) return memo.get(i);
    let result = null;
    for (let L = Math.min(MAX_LEN, n - i); L >= 1; L--) {
      const chunk = letters.slice(i, i + L);
      const s = chunk.map(c => c.ch).join('');
      if (!SYL_SET.has(s)) continue;
      const tones = chunk.filter(c => c.tone).map(c => c.tone);
      if (tones.length > 1) continue;
      const rest = best(i + L);
      if (rest === null) continue;
      const cand = { pen: rest.pen + (i > 0 && 'aeo'.includes(s[0]) ? 1 : 0), syls: [{ s, t: tones[0] || 0 }, ...rest.syls] };
      if (!result || worse(result, cand)) result = cand;
    }
    memo.set(i, result);
    return result;
  }
  const r = best(0);
  return r ? r.syls : null;
}

export function parse(input) {
  if (!input) return [];
  let str = String(input).normalize('NFC').trim();
  if (ZHUYIN_RE.test(str)) return parseZhuyin(str);
  str = str.toLowerCase().replace(/u:/g, 'v').replace(/ü/g, 'v');
  const out = [];
  // tokens separated by anything that is not a letter, digit or tone-marked vowel
  const tokens = str.split(/[^a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜńňǹḿv0-9]+/).filter(Boolean);
  for (const tok of tokens) {
    // digits terminate syllables: split into runs of letters each optionally followed by a digit
    const runs = tok.match(/[^0-9]+[0-9]?|[0-9]/g) || [];
    for (const run of runs) {
      let digit = 0, body = run;
      if (/[0-9]$/.test(body)) { digit = +body.slice(-1); body = body.slice(0, -1); }
      if (!body) continue;
      const letters = [...body].map(ch => MARKS[ch] ? { ch: MARKS[ch][0], tone: MARKS[ch][1] } : { ch, tone: 0 });
      const seg = segment(letters);
      if (!seg) return null;
      if (digit) {
        if (seg.length !== 1 && seg.some(x => x.t)) return null;
        seg[seg.length - 1].t = digit === 0 ? 5 : digit;
      }
      for (const x of seg) out.push({ s: x.s, t: x.t || 5 });
    }
  }
  return out;
}

export const toZhuyin = syls => syls.map(x => sylToZhuyin(x.s, x.t));
export const toPinyin = syls => syls.map(x => sylToPinyin(x.s, x.t));
// Canonical numbered form, used for card identity: "kong3 bu4"
export const toNumbered = syls => syls.map(x => x.s + x.t).join(' ');

// Characters that should carry one syllable each.
export const isHan = ch => /\p{Script=Han}/u.test(ch);
