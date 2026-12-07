// =====================================================================
// 日常星航 Daily Voyage｜logic/report.js
// 現實回報：分類、行動點演算法
// 純邏輯，不碰畫面。所有模組共用 DV 這個物件：別的模組的東西用 DV.名字 取用。
// =====================================================================
(function (root) {
"use strict";
const DV = (root.DV = root.DV || {});

// ---------------- 現實回報 → 行動點 ----------------
// 回報分類：同時也是「人生漢堡」裡的食材（顏色、形狀在 style.css 的 .ing-xxx）
const CATEGORIES = [
  { id: "study",    name: "學習・工作",   food: "起司",   icon: "🧀", w: 1.0, cap: 10, kind: "productive", school: "star",
    keys: ["寫", "讀", "念", "報告", "作業", "工作", "程式", "上課", "開會", "code", "考試", "專題"] },
  { id: "chores",   name: "家事",         food: "生菜",   icon: "🥬", w: 0.9, cap: 8,  kind: "productive", school: "guard",
    keys: ["洗", "掃", "整理", "煮", "垃圾", "拖地", "收衣", "晾", "打掃"] },
  { id: "exercise", name: "運動",         food: "番茄",   icon: "🍅", w: 1.1, cap: 10, kind: "productive", school: "fire",
    keys: ["運動", "跑步", "健身", "游泳", "散步", "騎車", "打球", "瑜珈", "爬山"] },
  { id: "social",   name: "社交",         food: "煎蛋",   icon: "🍳", w: 0.6, cap: 6,  kind: "other", school: "shadow",
    keys: ["朋友", "聊天", "聚餐", "家人", "約會", "電話", "社團"] },
  { id: "rest",     name: "休息・吃飯",   food: "洋蔥",   icon: "🧅", w: 0.4, cap: 3,  kind: "rest", school: "frost",
    keys: ["休息", "吃", "睡", "喝水", "喝了", "午睡", "洗澡"] },
  { id: "phone",    name: "滑手機・耍廢", food: "肉排",   icon: "🥩", w: 0,   cap: 1,  kind: "procrastinate",
    keys: ["手機", "滑", "追劇", "耍廢", "發呆", "不想", "拖延", "躺", "遊戲", "YouTube", "IG", "抖音", "短影音"] },
  { id: "other",    name: "其他",         food: "酸黃瓜", icon: "🥒", w: 0.5, cap: 5,  kind: "other", school: "venom", keys: [] },
];
const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

// ---------------- 流派共鳴 ----------------
// 每個回報分類對應一個技能流派（school），滑手機不對應任何流派。
// S.reso 記住最近 RESO_N 次回報的流派（滑手機記成 ""），某流派出現越多次，
// 三選一抽到該流派技能卡的機率越高（logic/game.js 的 offerUpgrades）：1 次 ×1.33、2 次 ×1.67、3 次以上 ×2。
// 只影響「抽到什麼」，不直接讓角色變強。伺服器 rules.js 的 cleanGame 會檢查 reso。
const RESO_N = 6;
const resoCount = (S, school) => (school && Array.isArray(S.reso) ? S.reso.filter((x) => x === school).length : 0);
const resoMul = (S, school) => 1 + Math.min(3, resoCount(S, school)) / 3;

// 沒選分類時，用關鍵字猜。拖延的關鍵字優先（「滑手機不想寫報告」算耍廢，不算學習）
function guessCategory(text) {
  const t = String(text || "");
  if (CAT.phone.keys.some((k) => t.includes(k))) return "phone";
  for (const c of CATEGORIES) if (c.id !== "phone" && c.keys.some((k) => t.includes(k))) return c.id;
  return "other";
}

// 行動點演算法（以花費時間為基準）
//   步數 = 1（基礎）+ 分類係數 × 時間係數(BAL.stepFactor) × √(分鐘 ÷ 15)，四捨五入，再套上該分類的上限
//   √ 讓時間「越久效益越遞減」：15 分鐘 = 1 倍、60 分鐘 = 2 倍、135 分鐘 = 3 倍，避免掛機灌時間
//   滑手機・耍廢固定只給 1 步，而且會在旁邊生出怪物（90 分鐘以上生出菁英）
function calcSteps(catId, minutes) {
  const c = CAT[catId] || CAT.other;
  const m = Math.max(5, Math.min(600, Math.round(minutes || 30)));
  if (c.kind === "procrastinate") {
    return { steps: 1, minutes: m, monster: m >= 90 ? "elite" : "combat",
      detail: `滑手機・耍廢固定 +1 步，旁邊會生出${m >= 90 ? "菁英" : "怪物"}` };
  }
  const t = Math.sqrt(m / 15);
  const raw = 1 + c.w * DV.BAL.stepFactor * t;
  const steps = Math.max(1, Math.min(c.cap, Math.round(raw)));
  return { steps, minutes: m, monster: null,
    detail: `1 + 係數 ${c.w} × ${DV.BAL.stepFactor} × √(${m}÷15) = ${raw.toFixed(1)} → ${steps} 步${Math.round(raw) > c.cap ? `（${c.name}上限 ${c.cap}）` : ""}` };
}

// r = { category, minutes, hp_change? }（AI 說書的結果只拿來當故事，步數由演算法決定）
function applyReport(S, r) {
  S.reports++;
  const catId = r.category || (r.mood === "procrastinate" ? "phone" : "study");
  const c = CAT[catId] || CAT.other;
  const calc = calcSteps(catId, r.minutes);
  S.steps += calc.steps;
  S.reso = (Array.isArray(S.reso) ? S.reso : []).concat(c.school || "").slice(-RESO_N); // 流派共鳴
  let healed = 0;
  if (!S.battle) {
    if (c.kind === "rest") healed = Math.min(20, Math.round(calc.minutes / 3));
    if (r.hp_change > 0) healed = Math.max(healed, r.hp_change);
    if (healed) S.p.hp = Math.min(S.p.maxHp, S.p.hp + healed);
  }
  let spawned = null;
  if (calc.monster) {
    const cands = DV.neighbors(S.map.cells, S.pos).filter((k) => !S.map.cells[k].visited && ["empty", "event", "chest"].includes(S.map.cells[k].type));
    if (cands.length) { S.map.cells[DV.pick(S, cands)].type = calc.monster; spawned = calc.monster; }
  }
  // 戰鬥中回報有生產力的事 → 現實之力（時間越久越痛，最多 +12）
  const strikeBonus = c.kind === "productive" ? Math.min(12, 4 + Math.round(calc.minutes / 10)) : 0;
  return { gain: calc.steps, detail: calc.detail, minutes: calc.minutes, category: catId, healed, spawned,
    strike: !!S.battle && strikeBonus > 0, strikeBonus, school: c.school || null, reso: resoCount(S, c.school) };
}

Object.assign(DV, { CATEGORIES, CAT, guessCategory, calcSteps, applyReport, RESO_N, resoCount, resoMul });
})(typeof window !== "undefined" ? window : globalThis);
