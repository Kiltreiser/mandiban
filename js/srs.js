// Scheduling, days, XP and streaks.
// A card's progress: { id, i (rung on the interval ladder), due (ms), ghost, n (correct), w (wrong), seen, last }
// No progress record = a word you haven't met yet.

export const LADDER = [0, 1, 3, 7, 14, 30, 60, 120, 240]; // days
export const MASTERED_RUNG = 4; // 14+ day interval
const DAY_MS = 86400000;
const ROLLOVER_HOUR = 4; // a "day" runs 4am to 4am, so late-night study counts for the evening

export function dayKey(ts = Date.now()) {
  const d = new Date(ts - ROLLOVER_HOUR * 3600000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// Timestamp of the start of the study day `days` from today.
export function dayStart(days = 0, ts = Date.now()) {
  const d = new Date(ts - ROLLOVER_HOUR * 3600000);
  d.setHours(ROLLOVER_HOUR, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d.getTime();
}
export function daysBetween(a, b) {
  // calendar-day difference between two dayKeys
  const pa = Date.UTC(...a.split('-').map((x, i) => i === 1 ? x - 1 : +x));
  const pb = Date.UTC(...b.split('-').map((x, i) => i === 1 ? x - 1 : +x));
  return Math.round((pb - pa) / DAY_MS);
}

export function isDue(p, now = Date.now()) { return p && p.due <= now; }

// First meeting a word: it is introduced, then quizzed later in the same session.
export function newProgress(id) {
  return { id, i: 0, due: dayStart(1), ghost: false, n: 0, w: 0, seen: Date.now(), last: Date.now() };
}

// Apply an answer. Only the first answer to a card in a session should be graded.
export function grade(p, correct) {
  const was = { ...p };
  p.last = Date.now();
  if (correct) {
    p.n++;
    p.i = Math.min(LADDER.length - 1, p.i + 1);
    p.due = dayStart(LADDER[p.i]);
    if (p.ghost) p.ghost = false;
  } else {
    p.w++;
    if (p.i >= 1) p.ghost = true; // only words you'd already learned come back as ghosts
    p.i = Math.max(0, p.i - 2);
    p.due = dayStart(1);
  }
  return { exorcised: was.ghost && !p.ghost, haunted: !was.ghost && p.ghost };
}

// ---- XP, levels, streak ----
export const LEVEL_TITLES = ['門外漢', '新來的老外', '半仙', '捉鬼實習生', '符咒收藏家', '通靈者', '驅魔老手', '黑符道長',
  '黑熊學院榮譽教官', '鬼話大師', '陰陽眼', '鬼王剋星'];
export const LEVEL_TITLES_EN = ['Outsider', 'The New Foreigner', 'Half-Immortal', 'Ghost-Catcher Intern', 'Talisman Collector',
  'Medium', 'Veteran Exorcist', 'Black Talisman Priest', 'Kuma Academy Honorary Instructor', 'Master of Ghost Talk',
  'The Ghost-Seeing Eye', 'Bane of the Ghost King'];
export const xpNeed = lvl => lvl * 140;
export const title = lvl => LEVEL_TITLES[Math.min(lvl - 1, LEVEL_TITLES.length - 1)];
export const titleEn = lvl => LEVEL_TITLES_EN[Math.min(lvl - 1, LEVEL_TITLES_EN.length - 1)];

export function newProfile() {
  return { xp: 0, lvl: 1, streak: 0, best: 0, shields: 1, lastDay: null, bossWins: 0, bosses: 0, days: {} };
}

// returns list of level-ups gained
export function addXP(profile, n) {
  const ups = [];
  profile.xp += n;
  while (profile.xp >= xpNeed(profile.lvl)) {
    profile.xp -= xpNeed(profile.lvl);
    profile.lvl++;
    profile.shields = Math.min(3, profile.shields + 1);
    ups.push(profile.lvl);
  }
  return ups;
}

// Call when a session finishes. Returns 'same' | 'continued' | 'shielded' | 'restarted' | 'started'.
export function bumpStreak(profile) {
  const today = dayKey();
  profile.days[today] = (profile.days[today] || 0) + 1;
  if (profile.lastDay === today) return 'same';
  let result;
  if (!profile.lastDay) { profile.streak = 1; result = 'started'; }
  else {
    const gap = daysBetween(profile.lastDay, today);
    if (gap === 1) { profile.streak++; result = 'continued'; }
    else if (gap > 1 && profile.shields >= gap - 1) { profile.shields -= gap - 1; profile.streak++; result = 'shielded'; }
    else { profile.streak = 1; result = 'restarted'; }
  }
  profile.lastDay = today;
  profile.best = Math.max(profile.best, profile.streak);
  return result;
}

export function daysPractised(profile, window = 30) {
  let n = 0;
  for (let k = 0; k < window; k++) if (profile.days[dayKey(Date.now() - k * DAY_MS)]) n++;
  return n;
}

export function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
