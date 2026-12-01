// Import a backup exported from the original single-file GuiHua page (guihua_v1).
// Its card ids were "<pack>_<index>", so we keep its pack word order here to map them to words.
import { dayStart } from './srs.js';

const PACKS = {
  school: '安靜 坐下 站起來 舉手 打開課本 合起來 跟我唸 唸課文 生字 寫生字 擦黑板 排隊 回去坐好 不要說話 下課 上課 聽寫 考試 作業 交作業 功課 再說一次 翻到第幾頁 貼紙',
  home: '趴下 過來 不可以 吃飯了 散步 牽繩 指甲 洗澡 睡覺 狗毛 冰箱 冷氣 遙控器 客廳 廚房 陽台 洗碗 倒垃圾 垃圾車 曬衣服 收衣服 熱水 颱風 停電',
  horror: '鬼 屍體 血 邪靈 符咒 廟 燒香 中邪 附身 詛咒 失蹤 死掉 怪物 黑暗 靈異 驅魔 墓地 樓梯 地下室 廢墟 午夜 影子 慘叫 嚇一跳 禁止進入 紙錢 鬼故事',
  ttrpg: '骰子 檢定 豁免檢定 法術 施法 牧師 戰士 法師 盜賊 敵人 不死生物 半獸人 地下城 寶藏 地圖 角色 升級 隊伍 攻擊 防禦 技能 武器 護甲 冒險 桌遊 主持人',
  writing: '寫作 小說 短篇故事 草稿 重寫 修改 大綱 情節 場景 開頭 主角 反派 配角 對話 描述 高潮 結局 靈感 讀者 出版 退稿 截稿日 字數 恐怖小說',
};
// which current deck(s) each old pack's words now live in
const DECK_HINT = { school: ['school'], home: ['home'], horror: ['horror-1', 'horror-2', 'horror-3'], ttrpg: ['pathfinder'], writing: ['writing'] };

export function isLegacyBackup(data) {
  return data && data.v === 1 && data.cards && typeof data.cards === 'object' && 'xp' in data && 'lvl' in data;
}

// decks: array of deck objects. Returns { progress: [...], profile: {...}, mapped, skipped }
export function convertLegacy(data, decks) {
  const progress = [];
  let mapped = 0, skipped = 0;
  const now = Date.now();
  const todayNum = Math.floor(now / 86400000);
  for (const [oldId, st] of Object.entries(data.cards)) {
    const m = oldId.match(/^(\w+)_(\d+)$/);
    if (!m || !st || st.i < 0) continue;
    const hanzi = (PACKS[m[1]] || '').split(' ')[+m[2]];
    if (!hanzi) { skipped++; continue; }
    const prefer = DECK_HINT[m[1]] || [];
    let card = null;
    for (const d of [...decks].sort((a, b) => prefer.includes(b.id) - prefer.includes(a.id))) {
      card = d.cards.find(c => c.hanzi === hanzi);
      if (card) break;
    }
    if (!card) { skipped++; continue; }
    const i = Math.max(0, Math.min(8, st.i));
    progress.push({
      id: card.id, i, due: dayStart(Math.max(0, (st.d ?? todayNum) - todayNum)),
      ghost: !!st.g, n: st.n || 0, w: st.w || 0, seen: now, last: now,
    });
    mapped++;
  }
  const profile = {
    xp: data.xp || 0, lvl: data.lvl || 1, streak: data.streak || 0, best: data.best || 0,
    shields: data.shields ?? 1, lastDay: null, bossWins: data.bossWins || 0, bosses: data.bosses || 0, days: {},
  };
  if (data.lastDay != null) {
    const d = new Date(data.lastDay * 86400000);
    profile.lastDay = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }
  return { progress, profile, mapped, skipped };
}
