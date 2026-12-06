// =====================================================================
// 日常星航 Daily Voyage｜logic/eggs.js
// 彩蛋（劇透注意！）：禁書庫的門、試煉謎題、湖畔誓約、石中劍
// 只有畫面那邊替遊戲設定了 S.egg（星域）才會作用；自動模擬和伺服器完全不受影響。
// 這裡用 Math.random（不用遊戲裡的固定亂數），所以不會改變地圖和戰鬥的結果。
// =====================================================================
(function (root) {
"use strict";
const DV = (root.DV = root.DV || {});
const rnd = (n) => Math.floor(Math.random() * n);

// ---------------- 彩蛋一：禁書庫的門 ----------------
// 星域第 2、3 層的某一格「空地」藏著門（每個玩家位置不同）。
// 靠近時會聽見翻書聲；站上去 → 離開 → 馬上再踩回來（敲兩下），門就會出現。
// 試煉失敗、輸給怠惰、中途離開：門會消失，換到這層的另一格空地（要重新找）。
const NOTE = "📜 寶箱底部壓著一張泛黃的紙條：\n「禁書庫的門，不在路的盡頭。\n　它藏在沒有人停留的星塵裡（空地）。\n　靠近時，你會聽見翻書的聲音。\n　站上去，離開，再回來——敲兩下，它就會回應你。」";
function eggOn(S) { return !!(S.egg && S.kind === "world"); }
function doorFloor(S) {
  const E = S.egg, at = S.seed + "#" + S.floor;
  if (E.at !== at) { E.at = at; E.attempt = 0; E.door = null; E.knock = 0; E.trials = null; E.boss = false; }
  if (S.floor < 1 || E.cleared === S.seed) return null; // 第一層沒有門；這一輪打倒怠惰後就不會再出現
  if (E.door && S.map.cells[E.door] && S.map.cells[E.door].type === "empty") return E.door;
  const d = DV.hexDist(S.map.cells, S.map.start);
  const cands = Object.keys(S.map.cells).filter((k) => S.map.cells[k].type === "empty" && d[k] >= 2 && k !== E.lastDoor).sort();
  if (!cands.length) return null;
  E.door = cands[DV.hashStr(`${E.salt || ""}#${S.seed}#${S.floor}#${E.attempt}`) % cands.length];
  return E.door;
}
// 門換位置（試煉失敗、離開、戰敗）
function relocateDoor(S) {
  if (!eggOn(S)) return;
  const E = S.egg; E.lastDoor = E.door; E.attempt = (E.attempt || 0) + 1; E.door = null; E.knock = 0; E.trials = null; E.boss = false;
  doorFloor(S);
}
// 每次移動之後呼叫；回傳 null = 照原本的結果，或是新的結果
function eggAfterMove(S, k, res) {
  if (!eggOn(S)) return null;
  const E = S.egg;
  // 彩蛋二：石中劍
  if (E.sword && E.sword.k === k && E.sword.floor === S.floor && !E.sword.done && S.map.cells[k] && S.map.cells[k].type === "sword") return { type: "egg", egg: "sword" };
  const door = doorFloor(S);
  if (!door) return null;
  if (k === door) {
    if (E.knock === 2) { E.knock = 0; return { type: "egg", egg: "door" }; }
    E.knock = 1;
    return res && res.type === null ? { type: "msg", text: "……腳下的星塵發出空洞的回音。", whisper: true } : null;
  }
  E.knock = E.knock === 1 ? 2 : 0;
  if (res && res.type === null && DV.neighbors(S.map.cells, k).includes(door) && Math.random() < 0.6)
    return { type: "msg", text: "📖 ……你好像聽見很輕的翻書聲。", whisper: true };
  return null;
}
// 星域第 2 層以後，這一輪第一個打開的寶箱裡有紙條
function eggChestNote(S) {
  if (!eggOn(S) || S.floor < 1 || S.egg.noteRun === S.seed || S.egg.cleared === S.seed) return null;
  S.egg.noteRun = S.seed;
  return NOTE;
}

// ---------------- 試煉謎題（三種隨機抽兩種，每次參數都不同） ----------------
// 1. 符文陣：19 格六角形，點一格會切換它和周圍的符文，要把全部點亮（像 Lights Out）
const RUNE_CELLS = [];
for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) if (Math.abs(q + r) <= 2) RUNE_CELLS.push([q, r]);
const runeKey = (q, r) => q + "," + r;
function runeToggle(lit, key) {
  const [q, r] = key.split(",").map(Number);
  for (const [dq, dr] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]]) {
    const k = runeKey(q + dq, r + dr); if (k in lit) lit[k] = !lit[k];
  }
}
function makeRunes() {
  const lit = Object.fromEntries(RUNE_CELLS.map(([q, r]) => [runeKey(q, r), true]));
  const keys = Object.keys(lit), presses = 3 + rnd(2), used = new Set();
  while (used.size < presses) used.add(keys[rnd(keys.length)]);
  used.forEach((k) => runeToggle(lit, k));
  if (Object.values(lit).every(Boolean)) return makeRunes();
  return { type: "runes", lit, start: { ...lit }, moves: 0 };
}
const runesSolved = (t) => Object.values(t.lit).every(Boolean);
// 2. 禁書密碼：四本書的順序（6 種符文挑 4 種、不重複），最多猜 7 次，● = 位置也對、○ = 有這本但位置不對
const CODE_SYMBOLS = ["🔥", "💧", "🌿", "⚡", "🌙", "⭐"];
function makeCode() {
  const pool = CODE_SYMBOLS.slice(), code = [];
  while (code.length < 4) code.push(pool.splice(rnd(pool.length), 1)[0]);
  return { type: "code", code, guesses: [], max: 7 };
}
function scoreCode(code, guess) {
  let exact = 0, near = 0;
  guess.forEach((g, i) => { if (code[i] === g) exact++; else if (code.includes(g)) near++; });
  return { exact, near };
}
// 3. 三本書的證詞：三本書各說一句話，「只有一本說真話」或「只有一本說謊」，推理出鑰匙夾在哪一本
const BOOKS = ["紅皮書", "藍皮書", "金皮書"];
function stmtTrue(st, key, T) {
  switch (st.t) {
    case "in": return key === st.x;
    case "notin": return key !== st.x;
    case "truth": return T[st.x];
    case "lie": return !T[st.x];
  }
  return false;
}
function stmtText(st, self) {
  const where = (x) => (x === self ? "我這一本" : BOOKS[x] + "裡");
  switch (st.t) {
    case "in": return `鑰匙夾在${where(st.x)}。`;
    case "notin": return `鑰匙不在${where(st.x)}。`;
    case "truth": return `${BOOKS[st.x]}說的是真話。`;
    case "lie": return `${BOOKS[st.x]}在說謊。`;
  }
  return "";
}
function solveBooks(stmts, rule) {
  const sols = [];
  for (let key = 0; key < 3; key++) for (let m = 0; m < 8; m++) {
    const T = [m & 1, (m >> 1) & 1, (m >> 2) & 1].map(Boolean), n = T.filter(Boolean).length;
    if (rule === "oneTrue" ? n !== 1 : n !== 2) continue;
    if (stmts.every((st, i) => stmtTrue(st, key, T) === T[i])) sols.push({ key, T });
  }
  return sols;
}
function makeBooks() {
  for (let tries = 0; tries < 2000; tries++) {
    const rule = Math.random() < 0.5 ? "oneTrue" : "oneLie";
    const stmts = [0, 1, 2].map((i) => {
      const t = ["in", "notin", "truth", "lie"][rnd(4)];
      let x = rnd(3);
      if ((t === "truth" || t === "lie") && x === i) x = (i + 1 + rnd(2)) % 3; // 不能說自己
      return { t, x };
    });
    const sols = solveBooks(stmts, rule);
    // 要有唯一解，而且不能三句都在講鑰匙（太簡單）
    if (sols.length === 1 && stmts.some((s) => s.t === "truth" || s.t === "lie")) {
      return { type: "books", rule, stmts, texts: stmts.map((s, i) => stmtText(s, i)), key: sols[0].key, picked: null };
    }
  }
  return { type: "books", rule: "oneTrue", stmts: [], texts: ["鑰匙夾在我這裡。", "鑰匙不在紅皮書裡。", "鑰匙不在我這裡。"], key: 2, picked: null };
}
function makeTrials() {
  const kinds = [makeRunes, makeCode, makeBooks];
  const a = rnd(3), b = (a + 1 + rnd(2)) % 3;
  return [kinds[a](), kinds[b]()];
}

// ---------------- 彩蛋二：湖畔誓約、石中劍 ----------------
// 星域第 2 層以後的事件格，有機會變成「湖中的聲音」（還沒拿到「星誓爆裂」、還沒立誓的人才會遇到）
function eggEvent(S) {
  if (!eggOn(S) || S.floor < 1) return null;
  const E = S.egg;
  if (E.hasOath || E.oathAccepted || E.lakeRun === S.seed) return null;
  if (Math.random() < 0.35) { E.lakeRun = S.seed; return { type: "egg", egg: "lake" }; }
  return null;
}
// 誓約達成：在星域現在這一層挑一格空地放石中劍
function placeSword(S) {
  if (!eggOn(S)) return null;
  const E = S.egg, cells = S.map.cells;
  if (E.sword && E.sword.floor === S.floor && cells[E.sword.k] && cells[E.sword.k].type === "sword") return E.sword.k;
  const d = DV.hexDist(cells, S.pos);
  const cands = Object.keys(cells).filter((k) => cells[k].type === "empty" && k !== S.pos && k !== E.door && d[k] >= 2 && d[k] <= 5);
  const pool = cands.length ? cands : Object.keys(cells).filter((k) => cells[k].type === "empty" && k !== S.pos);
  if (!pool.length) return null;
  const k = pool[rnd(pool.length)];
  cells[k].type = "sword"; cells[k].done = false;
  E.sword = { k, floor: S.floor, done: false };
  return k;
}
// 原創咒文（不是任何作品的台詞）：記住順序的試煉用
const CHANT = ["以今日流下的汗水為誓——", "群星啊，記住我的名字。", "劍鋒所指，即是光的歸處。", "燃盡吧——星誓爆裂！"];

Object.assign(DV, { eggAfterMove, eggChestNote, eggEvent, doorFloor, relocateDoor, placeSword,
  makeTrials, makeRunes, runeToggle, runesSolved, RUNE_CELLS, makeCode, scoreCode, CODE_SYMBOLS, makeBooks, solveBooks, BOOKS, CHANT, EGG_NOTE: NOTE });
})(typeof window !== "undefined" ? window : globalThis);
