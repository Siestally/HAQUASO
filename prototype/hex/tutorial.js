// =====================================================================
// 日常星航 Daily Voyage｜互動練習關（新手教學）
//   第一次進遊戲、或按上方「📖 教學」時打開。
//   做法：暫時把 S 換成一份「練習用的遊戲」（S.practice = true，不會存檔、不會送到伺服器），
//   玩家用真正的畫面操作：回報 → 走格子 → 戰鬥 → 三選一 → 技能配置。
//   右下角的提示框告訴玩家下一步做什麼，並讓要點的東西發光；做到了就自動進到下一步。
//   練習中的回報只算行動點，不會存進漢堡日曆，也不會用掉每天的回報次數。
// 要在 main.js、admin.js 之後載入（會用到 S、GAMES、render、addLog、drawLog、openTutorial…）。
// =====================================================================
const PRACTICE = { real: null, game: null, step: 0, timer: null, glow: null, lastPos: "", flash: "" };

// 練習用的小地圖：起點 → 空地 → ⚔️ 戰鬥 → 空地 → 🌀 傳送門（旁邊多幾格空地，比較像真的地圖）
function practiceMap() {
  const cells = {};
  const add = (q, r, type) => (cells[G.K(q, r)] = { q, r, type, visited: false, done: false });
  [[0, 0, "start"], [1, 0, "empty"], [2, 0, "combat"], [3, 0, "empty"], [4, 0, "portal"],
   [0, 1, "empty"], [1, -1, "empty"], [2, -1, "empty"], [1, 1, "empty"], [3, -1, "empty"], [2, 1, "empty"]].forEach(([q, r, t]) => add(q, r, t));
  const start = G.K(0, 0), end = G.K(4, 0);
  cells[start].visited = cells[start].done = true;
  return { cells, start, end, distEnd: G.hexDist(cells, end) };
}
function makePracticeGame() {
  const g = G.newGame("practice-tutorial");
  g.map = practiceMap(); g.pos = g.prev = g.map.start;
  Object.assign(g, { practice: true, sandbox: true, steps: 0, kind: S.kind, hintFloor: 0 });
  g.p.potions = 1; g.p.slots = 4; // 多一格，三選一拿到的技能會直接裝上，流派馬上啟動
  g.log = [{ text: "🎮 練習關開始！這裡的一切都不會存檔，放心亂按。", kind: "sys" }];
  return g;
}

// 練習中的回報：只在本機算行動點，不叫 AI、不存紀錄、不同步另一張地圖
function practiceReport(text, cat, minutes) {
  const m = Math.max(5, Math.min(600, minutes || 30));
  addLog(text, "you");
  const r = mockNarrate(text);
  const out = G.applyReport(S, { ...r, category: cat, minutes: m });
  const C = G.CAT[cat];
  FX.sound("coin");
  addLog(r.story, C.kind === "procrastinate" ? "bad" : "good", `🎮 練習・${C.icon} ${C.name}・${out.minutes} 分鐘 → 👣 行動點 +${out.gain}`);
  if (out.spawned) addLog("👾 你拖延的念頭在旁邊的星域化成了怪物……（真的遊戲也會這樣！）", "bad");
  PRACTICE.flash = `👣 +${out.gain}！${C.kind === "procrastinate" ? "滑手機只給 1 步，還會生出怪物喔。" : `${C.name} ${out.minutes} 分鐘換到 ${out.gain} 步。`}`;
  resetReportForm(); $("input").value = "";
  closeDrawers();
  render();
}

// ---------------- 每一步 ----------------
// sel：要發光的東西；text：提示；done()：做到了就進下一步；btn：沒有 done 的步驟用按鈕繼續
const q1 = (sel) => document.querySelector(sel);
const isOpen = (id) => $(id).classList.contains("open");
const COACH = [
  { text: "👋 歡迎來到<b>日常星航</b>！<br>我們用一個小練習關，<b>邊玩邊學</b>。這裡的一切都<b>不會存檔</b>，大約 2 分鐘。", btn: "🎮 開始練習" },
  { sel: "#openReport", text: "這個遊戲靠<b>現實生活</b>前進。<br>先點 <b>📝 回報現實行動</b>，告訴遊戲你做了什麼。", done: () => isOpen("reportDrawer") || S.steps > 0 },
  { sel: "#reportDrawer .drawer-body", text: "① 選分類 ② 拉時間 ③ 輸入做了什麼（例如「讀書」），按<b>回報</b>。<br>做越久步數越多；<b>滑手機只給 1 步</b>，還會生出怪物。", done: () => S.steps > 0 },
  { sel: "#board .hex.reach", text: () => `${PRACTICE.flash ? `<span class="coach-flash">${esc(PRACTICE.flash)}</span><br>` : ""}點<b>發光的相鄰格子</b>前進，每走一格用掉 1 步。<br>往右走到 <b>⚔️ 戰鬥</b>格！${S.steps <= 0 ? "<br>⏳ 步數用完了？再回報一次就有。" : ""}`, done: () => !!S.battle },
  { sel: "#enemies .intent", text: "遇到怪物了！每隻怪物下面都有<b>「意圖」</b>：它下回合要做什麼。<br>先看意圖，再決定怎麼打。", btn: "懂了" },
  { sel: '#skillRow .skill[data-skill="fireball"]', text: "有<b>兩隻</b>怪物，用 <b>🔥 火球</b> 一次打全部！<br>（技能會花 MP，用完要等冷卻）", done: () => !S.battle || (S.battle.cds.fireball || 0) > 0 },
  { sel: "#skillRow", text: "接下來自由發揮，打贏這場！<br><b>🛡️ 護盾</b>擋傷害、<b>💥 重擊</b>可以把怪物暈住、<b>⚔️ 攻擊</b>不花 MP。", done: () => !S.battle },
  { sel: '#upGrid .up-card[data-up="sk:smite"]', text: "打贏了！每場勝利都能<b>三選一</b>。<br>推薦 <b>⚡ 雷擊</b>：它和 💥 重擊 都是 <b>❄️ 寒霜</b>流派，同流派裝 2 個就有加成！（選別的也可以）<br>之後再抽到學過的技能，會變成 <b>⬆️ 升級卡</b>，最高 Lv3。", done: () => !S.pendingUpgrade },
  { sel: "#loadoutBtn", text: "點 <b>🎒 技能配置</b>，看看你的技能和流派。", done: () => isOpen("loadoutModal") },
  { sel: "#loSchools", text: () => `這裡顯示<b>流派加成</b>：同流派裝 2 個啟動第Ⅰ階、3 個以上第Ⅱ階。${G.schoolCount(S.p.loadout, "frost") >= 2 ? "<br>你的 <b>❄️ 寒霜</b>已經啟動了：暈眩機率 +20%！" : ""}<br>點下面的技能可以換上、點上面的格子可以卸下。看完就按 ✕ 關閉。`, done: () => !isOpen("loadoutModal") },
  { sel: '#board .hex[data-k="4,0"]', text: "最後：發光的那一格後面就是 <b>🌀 傳送門</b>。每一層都有一個，真的地圖裡要自己在星霧中找；打倒守門 Boss就到下一層。<br>第三層最深處是最終 Boss <b>🐉 拖延巨龍</b>。<br><b>練習完成！</b>去回報一件今天真的做過的事吧！", btn: "🚀 開始真正的冒險", alt: "📖 看圖文說明" },
];

// ---------------- 開始 / 結束 ----------------
function openPractice() {
  if (PRACTICE.game) return; // 已經在練習了
  // 正在打仗、三選一、事件、管理員試打時不能開練習關：改開圖文說明
  if (S.battle || S.pendingUpgrade || S.choice || S.sandbox || S.won) return openTutorial(0);
  $("tutorialModal").classList.remove("open");
  closeDrawers();
  stopWalk();
  PRACTICE.real = S; PRACTICE.game = makePracticeGame(); PRACTICE.step = 0; PRACTICE.flash = "";
  S = PRACTICE.game; target = null;
  drawLog(); render();
  $("coach").hidden = false;
  showCoach();
  PRACTICE.timer = setInterval(tickCoach, 250);
}
function endPractice(then) {
  if (!PRACTICE.game) return;
  clearInterval(PRACTICE.timer); PRACTICE.timer = null;
  setGlow(null);
  $("coach").hidden = true;
  const wasPractice = S === PRACTICE.game;
  if (wasPractice) S = PRACTICE.real; // 練習中切換了星域或登出：S 已經不是練習關了，不要蓋掉
  PRACTICE.game = PRACTICE.real = null;
  ["battleModal", "upgModal", "loadoutModal", "choiceModal"].forEach((id) => { const m = $(id); if (m) m.classList.remove("open"); });
  closeDrawers();
  try { localStorage.setItem(TU_KEY(), "1"); } catch (e) {}
  if (!wasPractice) return;
  target = null;
  drawLog(); render();
  if (then === "text") return openTutorial(0);
  toast("🎮 練習結束！剛才的練習沒有存檔，現在是你真正的冒險。", "sys");
  if (then === "done") { const b = $("openReport"); b.classList.add("coach-target"); setTimeout(() => b.classList.remove("coach-target"), 6000); }
}

// ---------------- 提示框 ----------------
function setGlow(el) {
  if (PRACTICE.glow && PRACTICE.glow !== el) PRACTICE.glow.classList.remove("coach-target");
  PRACTICE.glow = el;
  if (el) el.classList.add("coach-target");
}
function showCoach() {
  const st = COACH[PRACTICE.step];
  $("coachStep").textContent = `練習 ${PRACTICE.step + 1} / ${COACH.length}`;
  $("coachText").innerHTML = typeof st.text === "function" ? st.text() : st.text;
  $("coachBtns").innerHTML = (st.alt ? `<button type="button" class="ghost" data-coach="alt">${st.alt}</button>` : "")
    + (st.btn ? `<button type="button" data-coach="next">${st.btn}</button>` : "")
    + (PRACTICE.step === 0 ? '<button type="button" class="ghost" data-coach="text">📖 我想看圖文說明</button>' : "");
  PRACTICE.lastText = $("coachText").innerHTML;
  placeCoach();
}
function nextStep() {
  if (PRACTICE.step >= COACH.length - 1) return endPractice("done");
  PRACTICE.step++;
  FX.sound("step");
  showCoach();
}
function tickCoach() {
  if (!PRACTICE.game) return;
  if (S !== PRACTICE.game) return endPractice(); // 切換星域、登出：練習自動結束
  const st = COACH[PRACTICE.step];
  // 戰鬥輸了（練習關的怪很弱，幾乎不會發生）：回到「走格子」那一步
  if (PRACTICE.step >= 4 && PRACTICE.step <= 6 && !S.battle && !S.pendingUpgrade && !S.map.cells["2,0"].done) {
    PRACTICE.step = 3; PRACTICE.flash = "差一點！再走到戰鬥格試一次。"; showCoach(); return;
  }
  if (st.done && st.done()) return nextStep();
  // 文字會跟著狀態變（例如步數用完）
  if (typeof st.text === "function") { const t = st.text(); if (t !== PRACTICE.lastText) { $("coachText").innerHTML = t; PRACTICE.lastText = t; } }
  placeCoach();
}
// 讓要點的東西發光，提示框放在它旁邊（放不下就放在畫面下方）
function placeCoach() {
  const st = COACH[PRACTICE.step], box = $("coach");
  let el = st.sel ? q1(st.sel) : null;
  if (el && !el.getClientRects().length) el = null; // 被藏起來了（例如視窗還沒打開）
  setGlow(el);
  const W = window.innerWidth, H = window.innerHeight, bw = box.offsetWidth, bh = box.offsetHeight, m = 12;
  let x = (W - bw) / 2, y = H - bh - 20;
  if (el) {
    const r = el.getBoundingClientRect();
    if (r.bottom + bh + m < H) y = r.bottom + m;          // 放下面
    else if (r.top - bh - m > 0) y = r.top - bh - m;      // 放上面
    else if (r.right + bw + m < W) { x = r.right + m; y = Math.min(H - bh - m, Math.max(m, r.top)); } // 放右邊
    else if (r.left - bw - m > 0) { x = r.left - bw - m; y = Math.min(H - bh - m, Math.max(m, r.top)); }
    if (y === r.bottom + m || y === r.top - bh - m) x = Math.min(W - bw - m, Math.max(m, r.left + r.width / 2 - bw / 2));
  }
  const pos = `${Math.round(x)},${Math.round(y)}`;
  if (pos !== PRACTICE.lastPos) { box.style.left = `${Math.round(x)}px`; box.style.top = `${Math.round(y)}px`; PRACTICE.lastPos = pos; }
}

$("coachBtns").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-coach]");
  if (!b) return;
  if (b.dataset.coach === "next") nextStep();
  else endPractice("text"); // alt / text：改看圖文說明
});
$("coachSkip").onclick = () => endPractice("skip");
window.addEventListener("resize", () => { if (PRACTICE.game) placeCoach(); });
