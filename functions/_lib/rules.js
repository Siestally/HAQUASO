// =====================================================================
// 日常星航｜伺服器端的資料檢查（data.js 用）
// 遊戲在瀏覽器裡跑，玩家可以用開發者工具改 localStorage 或主控台的數值。
// 所以存檔送上來時，伺服器會重新檢查一遍，不合理的地方直接修正，好友排行看到的數字由伺服器自己算。
//
// 檢查的東西：
//   回報紀錄：分類、分鐘數（5～600）、時間不能是未來或很久以前、行動點由伺服器重算、
//             每天最多 1440 分鐘、30 筆（另外任何 24 小時內最多 2880 分鐘、60 筆）
//   遊戲存檔：地圖種子要對、數值不能超過「強化次數」能達到的上限、技能要存在、技能欄最多 5 格、
//             行動點只能靠回報增加（遊戲內寶箱、事件、商店的加成每天最多 80 點）
//   破關次數：伺服器自己記，一次最多 +1，要真的走到第三層打贏、走過至少 21 步，兩次破關至少隔 5 分鐘
//   星源技能（彩蛋）：第一次出現在存檔時檢查取得條件，通過才記在 meta.eggs，之後每一輪都承認
//             「星誓爆裂」= 回報紀錄裡最近 30 天有連續 3 天做了有生產力的事（學習・工作、家事、運動）
//             「我即是暗影」= 星域第 2 層以後、至少打贏過 2 場戰鬥（傳送門守衛 + 怠惰）
//   好友摘要：完全由伺服器根據上面檢查過的資料計算，前端送來的摘要不採用
//
// ⚠️ 下面的數字要跟前端的規則一致：
//   分類係數 / 上限 → prototype/hex/logic/report.js 的 CATEGORIES
//   stepFactor、startSteps、技能欄 → prototype/hex/logic/core.js 的 BAL
//   強化上限 → prototype/hex/logic/skills.js 的 UPGRADES；技能代號 → 同檔案的 SKILLS；技能等級上限 → 同檔案的 MAX_SKILL_LV
// 這個檔案沒有 onRequest，所以不會變成網址。
// =====================================================================
export const RULES = {
  startSteps: 6, stepFactor: 2.25, startSlots: 3, maxSlots: 5, floors: 3, ddaMax: 0.15,
  minMinutes: 5, maxMinutes: 600,
  dayMinutes: 1440, dayReports: 30,            // 每天（玩家當地時間）
  rollMinutes: 2880, rollReports: 60,          // 任何 24 小時內（防止改時區鑽漏洞）
  newRecordPast: 48 * 3600e3, newRecordFuture: 10 * 60e3,
  maxRecords: 3000, bonusPerDay: 80, minMovesForClear: 21, minClearGap: 5 * 60e3,
  adminBonusPerDay: 2000, // 管理員的「⚡ Demo +10 步」：每個存檔每天最多再多 2000 步（好友排行會標 🛠️）
};
// 分類：[係數, 上限]；phone 是耍廢，固定 +1 步
const CATS = {
  study: ["學習・工作", 1.0, 10], chores: ["家事", 0.9, 8], exercise: ["運動", 1.1, 10],
  social: ["社交", 0.6, 6], rest: ["休息・吃飯", 0.4, 3], phone: ["滑手機・耍廢", 0, 1], other: ["其他", 0.5, 5],
};
const SKILL_IDS = new Set(("bash,pierce,execute,combo,assassinate,drain,sunder,venom,smite,fireball,chain,toxic,quake,meteor," +
  "whirlwind,shield,fortress,parry,evade,cleanse,heal,meditate,regen,freeze,weaken,timestop,rage,focus,burnlife,familiar," +
  "phantom,starsigil,frostbreath,rend,enchant,thousand,dragonfire,genesis,umbra,oath," +
  "sparks,lavaburst,icicle,permafrost,detonate,plague,shadowstrike,shadowdance,shieldbash,sanctuary,stardust,starfall,firewall,phoenix,glacier,snakebite,bonetide,shuriken,thornwall,starcharm").split(","));  // 超凡、神話、星源
const ORIGIN_IDS = new Set(["umbra", "oath"]);            // 星源技能：只能從彩蛋拿到
const ORIGIN_NAME = { umbra: "我即是暗影", oath: "星誓爆裂" };
const PRODUCTIVE = new Set(["study", "chores", "exercise"]);
const MAX_SKILL_LV = 3; // 技能等級上限 → skills.js 的 MAX_SKILL_LV
const MAX_ECLIPSE = 5;  // 星蝕等級上限 → game.js 的 MAX_ECLIPSE
const RELIC_IDS = new Set("pomodoro,coffee,headphones,todo,icepack,handwarmer,lemon,pocketmirror,cutter,charm,bento,sticker,candle".split(",")); // 遺物代號 → skills.js 的 RELICS
const SCHOOL_IDS = new Set(["fire", "frost", "venom", "shadow", "guard", "star"]); // 流派代號 → skills.js 的 SCHOOLS
const RESO_N = 6; // 流派共鳴記住幾次回報 → report.js 的 RESO_N
const UPG_MAX = { atk: 9, crit: 5, critdmg: 5, hp: 9, mpregen: 3, mp: 4, poison: 3, stun: 3, shield: 4, res: 3, fire: 4, leech: 3, cdr: 1 };
export const SLOTS = { dualWorld: "world", dualDaily: "daily" };

const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
const num = (x, d = 0) => (Number.isFinite(+x) ? +x : d);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const int = (x, lo, hi, d = lo) => clamp(Math.round(num(x, d)), lo, hi);
const str = (x, n) => String(x == null ? "" : x).slice(0, n);

// 跟前端 logic/report.js 的 calcSteps 一樣的公式
export function calcSteps(cat, minutes) {
  const c = CATS[cat] || CATS.other;
  const m = int(minutes, RULES.minMinutes, RULES.maxMinutes, 30);
  if (cat === "phone") return { steps: 1, minutes: m, detail: `滑手機・耍廢固定 +1 步，旁邊會生出${m >= 90 ? "菁英" : "怪物"}` };
  const raw = 1 + c[1] * RULES.stepFactor * Math.sqrt(m / 15);
  const steps = Math.max(1, Math.min(c[2], Math.round(raw)));
  return { steps, minutes: m,
    detail: `1 + 係數 ${c[1]} × ${RULES.stepFactor} × √(${m}÷15) = ${raw.toFixed(1)} → ${steps} 步${Math.round(raw) > c[2] ? `（${c[0]}上限 ${c[2]}）` : ""}` };
}

// 玩家當地的日期（tz = 瀏覽器的 getTimezoneOffset()，台灣是 -480）
export const dayKey = (ts, tz) => new Date(ts - tz * 60e3).toISOString().slice(0, 10);
export const cleanTz = (tz) => int(tz, -840, 840, -480);

// ---------------- 回報紀錄 ----------------
// 已經在伺服器上的紀錄不能被改（只能刪除），新的紀錄要通過檢查
export function cleanRecords(oldList, incoming, meta, now, tz, notes) {
  const old = Array.isArray(oldList) ? oldList : [];
  if (!Array.isArray(incoming)) return { records: old, added: [] };
  const byId = new Map(old.map((r) => [r.id, r]));
  meta.days = isObj(meta.days) ? meta.days : {};
  meta.recent = (Array.isArray(meta.recent) ? meta.recent : []).filter((x) => now - x[0] < 24 * 3600e3);
  const out = [], added = [], seen = new Set();
  let dropped = 0, moved = 0;
  for (const r of incoming) {
    if (!isObj(r)) continue;
    const id = str(r.id, 40);
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    if (byId.has(id)) { out.push(byId.get(id)); continue; }
    const cat = CATS[r.cat] ? r.cat : "other";
    const c = calcSteps(cat, r.minutes);
    let ts = num(r.ts, now);
    if (ts > now + RULES.newRecordFuture || ts < now - RULES.newRecordPast) { ts = now; moved++; } // 不能補登很久以前或未來的紀錄
    const day = dayKey(ts, tz);
    const d = meta.days[day] || [0, 0];
    const roll = meta.recent.reduce((a, x) => [a[0] + 1, a[1] + x[1]], [0, 0]);
    if (d[0] + 1 > RULES.dayReports || d[1] + c.minutes > RULES.dayMinutes ||
        roll[0] + 1 > RULES.rollReports || roll[1] + c.minutes > RULES.rollMinutes) { dropped++; continue; }
    meta.days[day] = [d[0] + 1, d[1] + c.minutes];
    meta.recent.push([now, c.minutes]);
    const rec = { id, ts, text: str(r.text, 200), cat, minutes: c.minutes, steps: c.steps, story: str(r.story, 300), detail: c.detail };
    out.push(rec); added.push(rec);
  }
  // 只保留最近 4 天的每日計數
  for (const k of Object.keys(meta.days)) if (k < dayKey(now - 4 * 864e5, tz)) delete meta.days[k];
  if (dropped) notes.push(`有 ${dropped} 筆回報超過每天上限（${RULES.dayMinutes} 分鐘 / ${RULES.dayReports} 筆），沒有存進去`);
  if (moved) notes.push(`有 ${moved} 筆回報的時間不合理，已改成現在的時間`);
  return { records: out.slice(-RULES.maxRecords), added };
}

// ---------------- 每日摘要（年度星圖用） ----------------
// days = { "2026-12-07": { study: 分鐘, exercise: 分鐘, ... } }，伺服器自己從回報紀錄算，不採用前端送來的數字。
// 詳細紀錄最多留 maxRecords 筆，比最舊那筆還早的日子沿用舊的摘要，所以整年都看得到。
// 前端 main.js 的 mergeDays 是同一套算法（訪客、本機帳號用）。
export const DAYS_KEEP = 400;
export function mergeDays(oldDays, records, tz) {
  const fresh = {};
  let first = null;
  for (const r of Array.isArray(records) ? records : []) {
    if (!isObj(r) || !CATS[r.cat]) continue;
    const d = dayKey(num(r.ts), tz);
    if (first === null || d < first) first = d;
    const o = (fresh[d] = fresh[d] || {});
    o[r.cat] = (o[r.cat] || 0) + int(r.minutes, 0, RULES.maxMinutes, 0);
  }
  const out = {};
  if (isObj(oldDays)) {
    for (const [d, v] of Object.entries(oldDays)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !isObj(v) || (first !== null && d > first)) continue; // 紀錄還在的日子用重算的
      const o = {};
      for (const c of Object.keys(CATS)) { const m = int(v[c], 0, RULES.dayMinutes, 0); if (m) o[c] = m; }
      if (Object.keys(o).length) out[d] = o;
    }
  }
  for (const [d, o] of Object.entries(fresh)) {
    if (d === first && out[d]) { for (const c of Object.keys(o)) out[d][c] = Math.max(out[d][c] || 0, o[c]); } // 最舊那天的紀錄可能被截掉一部分
    else out[d] = o;
  }
  const keys = Object.keys(out).sort();
  for (const d of keys.slice(0, Math.max(0, keys.length - DAYS_KEEP))) delete out[d];
  return out;
}

// ---------------- 遊戲存檔 ----------------
// 數值上限 = 初始值 + 強化次數 × 每次加多少 + 事件可能給的加成
function cleanPlayer(p, eggs = {}) {
  const up = {};
  for (const [id, max] of Object.entries(UPG_MAX)) { const n = int(p.upgrades && p.upgrades[id], 0, max, 0); if (n) up[id] = n; }
  const u = (id) => up[id] || 0;
  const q = { ...p, upgrades: up };
  const cap = (k, lo, hi, d) => { q[k] = clamp(num(p[k], d), lo, hi); };
  cap("maxHp", 1, 60 + 15 * u("hp"), 60);
  cap("hp", 0, q.maxHp, q.maxHp);
  cap("maxMp", 0, 8 + 4 * u("mp"), 8);
  cap("mp", 0, q.maxMp, q.maxMp);
  cap("mpRegen", 0, 2 + u("mpregen"), 2);
  cap("atk", 0, 8 + 3 * u("atk") + 20, 8);              // 事件：販賣機 +2、交易者 +4
  cap("crit", 0, 0.1 + 0.08 * u("crit") + 0.25, 0.1);   // 事件：沙發 +4%
  cap("critDmg", 1, 1.5 + 0.35 * u("critdmg") + 0.001, 1.5);
  cap("effHit", 0, 0.25 * u("stun") + 0.001, 0);
  cap("effRes", 0, Math.min(1, 0.25 * u("res") + 0.45), 0); // 事件：通知風暴 +15%
  cap("shieldPow", 0, 8 + 6 * u("shield"), 8);
  cap("lifesteal", 0, 0.12 * u("leech") + 0.001, 0);
  cap("poisonStrike", 0, 2 * u("poison"), 0);
  cap("fireMul", 1, 1 + 0.35 * u("fire") + 0.001, 1);
  cap("cdr", 0, u("cdr"), 0);
  q.potions = int(p.potions, 0, 30, 1);
  q.gold = int(p.gold, 0, 5000, 0);
  q.slots = int(p.slots, RULES.startSlots, RULES.maxSlots, RULES.startSlots);
  const skills = [...new Set((Array.isArray(p.skills) ? p.skills : []).filter((s) => SKILL_IDS.has(s) && (!ORIGIN_IDS.has(s) || eggs[s])))];
  q.skills = skills.length ? skills : ["bash", "fireball", "shield"];
  q.loadout = [...new Set((Array.isArray(p.loadout) ? p.loadout : []).filter((s) => q.skills.includes(s)))].slice(0, q.slots);
  q.umbraCharge = int(p.umbraCharge, 0, 3, 3);
  // 技能等級（Lv1～3）：只有學會的、不是星源的技能能升級；Lv1 不用記
  const lv = {};
  for (const s of q.skills) { if (ORIGIN_IDS.has(s)) continue; const n = int(p.skillLv && p.skillLv[s], 1, MAX_SKILL_LV, 1); if (n > 1) lv[s] = n; }
  q.skillLv = lv;
  // 遺物：代號要存在、不能重複
  q.relics = [...new Set((Array.isArray(p.relics) ? p.relics : []).filter((r) => RELIC_IDS.has(r)))];
  // 星源技能不是三選一拿到的，不算在「強化和技能數量」裡；每升一級也算一次三選一
  const picks = Object.values(up).reduce((a, b) => a + b, 0) + Math.max(0, q.skills.filter((s) => !ORIGIN_IDS.has(s)).length - 3)
    + Object.values(lv).reduce((a, n) => a + n - 1, 0) + q.relics.length; // 每件遺物也算一次選擇
  return { p: q, picks };
}

// ctx = { now, tz, meta, records, grantedBefore }
// 回傳 { game } 或 { reject: "原因" }（拒絕時保留伺服器上原本的存檔）
export function cleanGame(slot, g, old, ctx, notes) {
  const kind = SLOTS[slot];
  if (!kind) return { reject: "不認得的存檔欄位" };
  if (!isObj(g) || !isObj(g.p) || !isObj(g.map) || !isObj(g.map.cells) || typeof g.seed !== "string") return { reject: "存檔格式不對" };
  if (Object.keys(g.map.cells).length > 80) return { reject: "地圖太大了" };
  const { now, meta } = ctx;
  const out = { ...g, kind };
  if (old && old.kind !== kind) old = null;

  // 地圖種子：星域 = world-run-<輪>，今日星域 = daily-<日期>（日期只能是今天前後一天）
  if (kind === "world") {
    out.run = int(g.run, 1, 1e6, 1);
    if (g.seed !== `world-run-${out.run}`) return { reject: "地圖種子不對" };
  } else {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(g.date || "") || Math.abs(Date.parse(g.date + "T12:00:00Z") - now) > 1.6 * 864e5) return { reject: "今日星域的日期不對" };
    if (g.seed !== `daily-${g.date}`) return { reject: "地圖種子不對" };
  }
  out.floor = int(g.floor, 0, RULES.floors - 1, 0);
  out.dda = clamp(num(g.dda, 0), -RULES.ddaMax, RULES.ddaMax);
  out.stepsUsed = int(g.stepsUsed, 0, 1e7, 0);
  out.battlesWon = int(g.battlesWon, 0, out.stepsUsed + 3, 0);   // 每場戰鬥都要先走到那一格
  out.battlesLost = int(g.battlesLost, 0, 1e6, 0);
  out.kills = int(g.kills, 0, out.battlesWon * 6 + 6, 0);
  out.reports = int(g.reports, 0, 1e6, 0);
  out.steps = int(g.steps, 0, 1e6, 0);
  out.log = (Array.isArray(g.log) ? g.log : []).slice(-80).map((e) => (isObj(e) ? { text: str(e.text, 400), kind: str(e.kind, 12), tags: str(e.tags, 200) } : { text: str(e, 400) }));
  out.recent = (Array.isArray(g.recent) ? g.recent : []).slice(-5).map((x) => str(x, 200));
  out.reso = (Array.isArray(g.reso) ? g.reso : []).slice(-RESO_N).map((x) => (SCHOOL_IDS.has(x) ? x : "")); // 流派共鳴 → report.js 的 RESO_N
  // ---------- 星源技能（彩蛋） ----------
  meta.eggs = isObj(meta.eggs) ? meta.eggs : {};
  if (kind === "world") {
    const claimed = new Set([...(Array.isArray(g.legacy) ? g.legacy : []), ...(Array.isArray(g.p.skills) ? g.p.skills : [])].filter((s) => ORIGIN_IDS.has(s)));
    for (const id of claimed) {
      if (meta.eggs[id]) continue;
      const ok = id === "oath" ? bestProductiveRun(ctx.records, now, ctx.tz) >= 3 : out.floor >= 1 && out.battlesWon >= 2;
      if (ok) meta.eggs[id] = now;
      else notes.push(`「${ORIGIN_NAME[id]}」的取得條件不符合，已從存檔移除`);
    }
    out.legacy = [...claimed].filter((s) => meta.eggs[s]);
    out.oath = isObj(g.oath) && /^\d{4}-\d{2}-\d{2}$/.test(g.oath.accepted || "") ? { accepted: g.oath.accepted, lastStreak: int(g.oath.lastStreak, 0, 1000, 0) } : null;
  } else { delete out.legacy; delete out.oath; }
  if (out.oathDay != null && !/^\d{4}-\d{2}-\d{2}$/.test(String(out.oathDay))) delete out.oathDay;
  if (out.egg != null && (!isObj(out.egg) || JSON.stringify(out.egg).length > 8000)) out.egg = {}; // 彩蛋的進度（謎題、門的位置）
  const cp = cleanPlayer(g.p, meta.eggs);
  out.p = cp.p;
  if (cp.picks > out.battlesWon + 20) return { reject: "強化和技能數量超過能取得的數量" };

  // ---------- 行動點帳本：行動點只能靠回報增加（加上遊戲內的小加成） ----------
  meta.slots = isObj(meta.slots) ? meta.slots : {};
  const ls = (meta.slots[slot] = isObj(meta.slots[slot]) ? meta.slots[slot] : { grantAt: ctx.grantedBefore });
  const sameRun = old && old.seed === out.seed && old.startedAt === out.startedAt;
  if (sameRun && out.stepsUsed < old.stepsUsed) out.stepsUsed = old.stepsUsed; // 走過的步數不能倒退
  const dGrant = Math.max(0, meta.granted - num(ls.grantAt, meta.granted));
  let base;
  if (sameRun) base = num(old.steps) + num(old.stepsUsed) + dGrant;
  else if (kind === "world") base = (old ? num(old.steps) : RULES.startSteps) + dGrant; // 新的一輪：帶著剩下的行動點
  else base = RULES.startSteps + ctx.records.filter((r) => r.ts >= now - 30 * 3600e3).reduce((a, r) => a + r.steps, 0);
  const today = new Date(now).toISOString().slice(0, 10);
  if (ls.bonusDay !== today) { ls.bonusDay = today; ls.bonusUsed = 0; }
  const over = out.steps + out.stepsUsed - base;
  if (over > 0) {
    const cap = RULES.bonusPerDay + (ctx.admin ? RULES.adminBonusPerDay : 0);
    const room = Math.max(0, cap - num(ls.bonusUsed));
    if (over <= room) ls.bonusUsed = num(ls.bonusUsed) + over;
    else {
      ls.bonusUsed = cap;
      out.steps = Math.max(0, base + room - out.stepsUsed);
      notes.push(`${kind === "world" ? "星域" : "今日星域"}的行動點超過回報能拿到的數量，已修正為 ${out.steps}`);
    }
  }
  ls.grantAt = meta.granted;

  // ---------- 破關 ----------
  const canWin = (s) => s && (s.won || s.floor === RULES.floors - 1) && num(s.stepsUsed) >= RULES.minMovesForClear;
  if (out.won && !(out.floor === RULES.floors - 1 && out.stepsUsed >= RULES.minMovesForClear)) {
    out.won = false; notes.push("破關狀態不合理，已取消");
  }
  if (kind === "world") {
    if (meta.clears === undefined) { // 第一次檢查：沿用原本存檔裡的破關次數
      meta.clears = old ? int(old.clears, 0, 1e6, 0) : 0;
      meta.lastClearRun = old ? (old.won ? int(old.run, 1, 1e6, 1) : int(old.run, 1, 1e6, 1) - 1) : 0;
      meta.lastClearAt = 0;
    }
    const want = int(g.clears, 0, 1e6, 0);
    if (want > meta.clears) {
      const cand = out.won ? out.run : out.run - 1;               // 這次破的是第幾輪
      const proof = out.won ? out : old && old.seed === `world-run-${cand}` ? old : null;
      if (cand >= 1 && cand > num(meta.lastClearRun) && canWin(proof) && now - num(meta.lastClearAt) >= RULES.minClearGap) {
        meta.clears++; meta.lastClearRun = cand; meta.lastClearAt = now;
        meta.eclipseBest = Math.max(num(meta.eclipseBest, -1), int(proof.eclipse, 0, MAX_ECLIPSE, 0)); // 這次破關的星蝕等級
        if (want > meta.clears) notes.push("破關次數一次只能 +1，已修正");
      } else notes.push("破關次數不合理，已修正");
    }
    // 換到新的一輪：只能是「重新開始同一輪」或「破關後進入下一輪」
    if (old && out.run !== old.run && !(out.run === old.run + 1 && num(meta.lastClearRun) >= old.run)) return { reject: "輪數不對" };
    out.clears = meta.clears;
    // ---------- 挑戰模式：星蝕等級 ----------
    // 最高只能選「破過的最高等級 + 1」；同一輪中途不能換等級
    if (meta.eclipseBest === undefined) meta.eclipseBest = meta.clears > 0 ? 0 : -1; // 以前破過關的人：視為破過無星蝕
    out.eclipseBest = meta.eclipseBest;
    const sameRunNow = old && old.seed === out.seed && old.startedAt === out.startedAt;
    const wantEc = int(sameRunNow ? old.eclipse : g.eclipse, 0, MAX_ECLIPSE, 0);
    out.eclipse = Math.min(wantEc, meta.eclipseBest + 1);
    if (out.eclipse !== int(g.eclipse, 0, MAX_ECLIPSE, 0) && g.eclipse) notes.push("星蝕等級不合理，已修正");
  } else { delete out.eclipse; delete out.eclipseBest; }
  return { game: out };
}

// 最近 30 天裡，最長連續幾天有回報有生產力的事（玩家當地日期）
export function bestProductiveRun(records, now, tz) {
  const days = new Set((records || []).filter((r) => PRODUCTIVE.has(r.cat) && r.ts >= now - 31 * 864e5).map((r) => dayKey(r.ts, tz)));
  let best = 0, run = 0;
  for (let i = 30; i >= 0; i--) { if (days.has(dayKey(now - i * 864e5, tz))) best = Math.max(best, ++run); else run = 0; }
  return best;
}

// ---------------- 好友摘要（伺服器自己算） ----------------
const visited = (g) => Object.values(g.map.cells).filter((c) => c && c.visited).length;
const explored = (g) => Math.min(visited(g), num(g.stepsUsed) + 1);
export function buildSummary(games, records, meta, now, tz) {
  const today = dayKey(now, tz);
  const local = new Date(now - tz * 60e3);
  const weekStart = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - ((local.getUTCDay() + 6) % 7)) + tz * 60e3;
  const week = records.filter((r) => r.ts >= weekStart);
  const days = new Set(records.map((r) => dayKey(r.ts, tz)));
  // 休息日不懲罰：每 7 天可以休息 1 天（前後兩天都有回報），連續不斷但不加天數（跟 main.js lifeStats 同規則）
  let streak = 0, lastRest = -99, d = days.has(today) ? now : now - 864e5;
  for (let i = 0; ; i++, d -= 864e5) {
    if (days.has(dayKey(d, tz))) streak++;
    else if (i - lastRest >= 7 && days.has(dayKey(d - 864e5, tz))) lastRest = i;
    else break;
  }
  const w = games.dualWorld, dl = games.dualDaily;
  return {
    life: {
      todayMin: records.filter((r) => dayKey(r.ts, tz) === today).reduce((a, r) => a + r.minutes, 0),
      weekMin: week.reduce((a, r) => a + r.minutes, 0), weekLayers: week.length, streak, day: today,
    },
    v2: {
      world: w ? { clears: num(meta.clears, num(w.clears)), run: w.run || 1, eclipse: Math.max(0, num(meta.eclipseBest, 0)), floor: (w.floor || 0) + 1, explored: explored(w), won: !!w.won } : null,
      daily: dl ? { date: dl.date, floor: (dl.floor || 0) + 1, explored: explored(dl), won: !!dl.won } : null,
      eggs: { umbra: !!(meta.eggs && meta.eggs.umbra), oath: !!(meta.eggs && meta.eggs.oath) }, // 星源技能徽章
    },
    updatedAt: now,
  };
}
