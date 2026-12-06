// =====================================================================
// 日常星航 Daily Voyage｜彩蛋畫面（⚠️ 劇透注意！）
//   彩蛋一「禁書庫」：星域第 2、3 層的某格空地藏著門 → 兩道隨機謎題 → 怠惰 → 星源技能「我即是暗影」
//   彩蛋二「湖畔誓約」：事件格偶爾變成「湖中的聲音」→ 立誓 → 連續三天現實回報 → 石中劍 → 記住咒文 → 「星誓爆裂」
// 規則在 logic/eggs.js；這個檔案負責畫面。要在 main.js 之後載入（會用到 main.js 的 S、GAMES、render、addLog…）。
// 星源技能解鎖後存在星域存檔的 legacy 裡，之後每一輪、今日星域都會帶著。
// =====================================================================
const PRODUCTIVE = ["study", "chores", "exercise"];
const legacyList = () => (GAMES.world && Array.isArray(GAMES.world.legacy) ? GAMES.world.legacy : []);

// ---------------- 星源技能：保存、帶進每一輪 ----------------
function grantLegacy(g) {
  if (!g || !g.p) return;
  for (const id of legacyList()) if (!g.p.skills.includes(id)) g.p.skills.push(id);
}
function eggSyncGame(g) {
  if (!g) return;
  if (g.kind === "world") {
    if (!Array.isArray(g.legacy)) g.legacy = [];
    g.egg = g.egg || {};
    g.egg.salt = Account.user ? Account.user.username : "guest";
    g.egg.hasOath = g.legacy.includes("oath");
    g.egg.oathAccepted = !!(g.oath && g.oath.accepted);
  }
  grantLegacy(g);
}
function eggSync() { eggSyncGame(GAMES.world); eggSyncGame(GAMES.daily); }
function unlockOrigin(id) {
  const w = GAMES.world;
  if (!Array.isArray(w.legacy)) w.legacy = [];
  const first = !w.legacy.includes(id);
  if (first) w.legacy.push(id);
  for (const g of [GAMES.world, GAMES.daily]) if (g && !g.p.skills.includes(id)) g.p.skills.push(id); // 星源技能不佔技能欄，不用裝備
  eggSync(); saveAll();
  showOriginReward(id, first);
}
function showOriginReward(id, first) {
  const s = G.SKILLS[id];
  $("orIcon").textContent = s.emoji;
  $("orName").innerHTML = `${esc(s.name)} <span class="rar rar-6">${RAR[6]}</span>`;
  $("orDesc").textContent = s.desc;
  $("orNote").innerHTML = first
    ? "✨ 星源技能不佔技能欄：之後每一場戰鬥，它都會出現在技能列的最後面。<br>之後的每一輪、今日星域也都會帶著。"
    : "你早就擁有這個技能了。這次的獎勵換成一次高稀有度的三選一。";
  $("originModal").classList.add("open");
}

// ---------------- 現實回報：誓約用的天數、今天的努力 ----------------
function productiveDays() { return new Set(records.filter((r) => PRODUCTIVE.includes(r.cat)).map((r) => dayKey(r.ts))); }
function oathStreak() { // 連續幾天（含今天）有回報有生產力的事
  const days = productiveDays();
  let n = 0;
  for (let d = new Date(); days.has(dayKey(d.getTime())); d.setDate(d.getDate() - 1)) n++;
  return n;
}
function productiveMinutesToday() {
  const t = dayKey(Date.now());
  return records.filter((r) => PRODUCTIVE.includes(r.cat) && dayKey(r.ts) === t).reduce((a, r) => a + r.minutes, 0);
}
const OATH_KEY = () => `dv-oath-day:${Account.user ? Account.user.username : "guest"}`;
// 每天一次：記在星域存檔（會跟著帳號同步到雲端）和這台電腦
function oathUsedToday() {
  if (GAMES.world && GAMES.world.oathDay === todayStr()) return true;
  try { return localStorage.getItem(OATH_KEY()) === todayStr(); } catch (e) { return false; }
}
function markOathUsed() {
  if (GAMES.world) GAMES.world.oathDay = todayStr();
  try { localStorage.setItem(OATH_KEY(), todayStr()); } catch (e) {}
}

// 誓約達成了嗎？達成就在星域放石中劍（每次回報、切到星域、換樓層都會檢查）
function checkOath(fromReport) {
  const w = GAMES.world;
  if (!w || !w.oath || !w.oath.accepted || legacyList().includes("oath")) return;
  eggSyncGame(w);
  const n = oathStreak();
  if (fromReport && n !== w.oath.lastStreak) {
    w.oath.lastStreak = n;
    if (n < 3) addLog(`🌊 湖畔的誓約：已經連續 ${n} / 3 天在現實中努力了。${n === 2 ? "明天再一天！" : ""}`, "whisper");
  }
  if (n < 3) return;
  const had = w.egg.sword && w.egg.sword.floor === w.floor && !w.egg.sword.done;
  const k = G.placeSword(w);
  if (k && !had) {
    const msg = "🗡️ 三日誓約達成了！星域的某處，傳來清脆的劍鳴……（去找插在石頭裡的劍吧）";
    if (S === w) addLog(msg, "sys"); else { w.log.push({ text: msg, kind: "sys" }); toast(msg, "sys"); }
    FX.sound("portal");
    render();
  }
}

// ---------------- 移動時遇到彩蛋 ----------------
function handleEggStep(r) {
  if (r.egg === "door") { stopWalk(); openLibrary(true); return; }
  if (r.egg === "sword") { stopWalk(); openSword(); return; }
  if (r.egg === "lake") { stopWalk(); S.choice = { kind: "lake" }; FX.sound("magic"); render(); }
}
function showNote(text) {
  $("noteText").textContent = text.replace(/^📜[^\n]*\n/, "");
  $("noteModal").classList.add("open");
  FX.sound("page");
}
// 湖中的聲音（main.js 的 renderChoice 會呼叫）
function lakeChoices() {
  return [
    { label: "🤝 立下誓約", act: () => {
      GAMES.world.oath = { accepted: todayStr(), lastStreak: 0 };
      S.map.cells[S.pos].done = true; S.choice = null;
      eggSyncGame(GAMES.world);
      addLog("🌊 你把手放進湖水裡，立下了誓約：連續三天，在現實中做一件有意義的事（學習・工作、家事、運動，今天也算一天）。", "sys");
      checkOath(true);
    } },
    { label: "🙅 現在還不要", act: () => { S.map.cells[S.pos].done = true; S.choice = null; addLog("湖面恢復了平靜……（之後還有機會再遇到）"); } },
  ];
}

// ================= 彩蛋一：禁書庫 =================
let lib = null; // { trials, idx, done, msg }
function openLibrary(fresh) {
  const E = S.egg;
  if (!E.trials) { E.trials = G.makeTrials(); E.idx = 0; }
  lib = { failed: false, passed: false };
  $("libModal").classList.add("open");
  if (fresh) { FX.sound("door"); $("libBox").classList.remove("lib-in"); void $("libBox").offsetWidth; $("libBox").classList.add("lib-in"); }
  renderLibrary();
}
function closeLibrary(relocate, moved) {
  $("libModal").classList.remove("open");
  if (relocate) { G.relocateDoor(S); S.egg.idx = 0; }
  if (relocate || moved) { addLog("🚪 你回頭一看，門已經消失在星塵裡了……（它換到這一層的另一個地方）", "whisper"); saveAll(); }
  lib = null; render();
}
function libFail(text) {
  lib.failed = true;
  G.relocateDoor(S); S.egg.idx = 0; saveAll(); // 先換位置再存檔：重新整理頁面也逃不掉
  FX.sound("lose");
  $("libStage").innerHTML = `<div class="lib-result bad">❌ ${esc(text)}<br><small>書庫把你推了出去。門會換到這一層的另一格空地，要重新找。</small></div>
    <div class="lib-actions"><button id="libOut">離開</button></div>`;
  $("libOut").onclick = () => closeLibrary(false, true);
  $("libHint").textContent = "";
}
function libPass(text) {
  lib.passed = true;
  FX.sound("levelup");
  const E = S.egg, last = E.idx >= E.trials.length - 1;
  $("libStage").insertAdjacentHTML("beforeend", `<div class="lib-result good">✅ ${esc(text)}</div><div class="lib-actions"><button id="libNext">${last ? "📖 走向書庫深處 →" : "下一道試煉 →"}</button></div>`);
  $("libNext").onclick = () => { E.idx++; saveAll(); renderLibrary(); };
}
function renderLibrary() {
  const E = S.egg, n = E.trials.length;
  lib.passed = false; lib.failed = false;
  if (E.idx >= n) return renderLibraryBoss();
  const t = E.trials[E.idx];
  $("libStep").textContent = `試煉 ${E.idx + 1} / ${n}`;
  $("libHint").textContent = "離開書庫的話，門會消失、換位置。";
  if (t.type === "runes") renderRunes(t);
  else if (t.type === "code") renderCode(t);
  else renderBooks(t);
}
// ---- 試煉：符文陣 ----
function renderRunes(t) {
  $("libDesc").innerHTML = "🔯 <b>符文陣</b>：點一個符文，它和<b>周圍相鄰</b>的符文會一起翻面（亮 ↔ 暗）。把 19 個符文<b>全部點亮</b>。";
  const R = 24, pts = (x, y) => Array.from({ length: 6 }, (_, i) => { const a = (Math.PI / 180) * (60 * i - 30); return `${(x + R * 0.94 * Math.cos(a)).toFixed(1)},${(y + R * 0.94 * Math.sin(a)).toFixed(1)}`; }).join(" ");
  const cells = G.RUNE_CELLS.map(([q, r]) => {
    const k = q + "," + r, x = R * Math.sqrt(3) * (q + r / 2), y = R * 1.5 * r, on = t.lit[k];
    return `<g class="rune ${on ? "on" : ""}" data-k="${k}" role="button" tabindex="0" aria-label="符文（${on ? "亮" : "暗"}）" aria-pressed="${!!on}"><polygon points="${pts(x, y)}"/><text x="${x}" y="${y + 1}">${on ? "✦" : "·"}</text></g>`;
  }).join("");
  const lit = Object.values(t.lit).filter(Boolean).length;
  $("libStage").innerHTML = `<svg class="rune-board" viewBox="-130 -110 260 220">${cells}</svg>
    <div class="lib-meta">已點亮 <b>${lit}</b> / 19　・　點了 ${t.moves} 次　<button class="ghost" id="runeReset" type="button">↺ 回到一開始</button></div>`;
  const press = (g) => {
    if (!g || lib.passed || lib.failed) return;
    const k = g.dataset.k;
    G.runeToggle(t.lit, k); t.moves++; FX.sound("ui");
    renderRunes(t);
    if (G.runesSolved(t)) return libPass(`符文陣全部亮起來了！（點了 ${t.moves} 次）`);
    const again = $("libStage").querySelector(`.rune[data-k="${k}"]`); if (again && document.activeElement === document.body) again.focus(); // 鍵盤操作時焦點留在原地
  };
  const board = $("libStage").querySelector(".rune-board");
  board.onclick = (e) => press(e.target.closest(".rune"));
  board.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); press(e.target.closest(".rune")); } };
  $("runeReset").onclick = () => { t.lit = { ...t.start }; t.moves = 0; renderRunes(t); };
}
// ---- 試煉：禁書密碼 ----
function renderCode(t) {
  $("libDesc").innerHTML = "🔐 <b>禁書密碼</b>：四本書各封著一種符文（<b>不會重複</b>），順序就是密碼。每猜一次：<b>●</b> = 符文和位置都對，<b>○</b> = 有這個符文但位置不對。最多猜 <b>7</b> 次。";
  t.cur = t.cur || [];
  const rows = t.guesses.map((g) => `<div class="code-row"><span class="code-syms">${g.guess.map((x) => `<i>${x}</i>`).join("")}</span><span class="code-fb">${"●".repeat(g.exact)}${"○".repeat(g.near)}${"·".repeat(4 - g.exact - g.near)}</span></div>`).join("");
  const slots = [0, 1, 2, 3].map((i) => `<i class="${t.cur[i] ? "" : "empty"}">${t.cur[i] || "？"}</i>`).join("");
  $("libStage").innerHTML = `<div class="code-hist">${rows || '<div class="sub">還沒猜過。先隨便猜一組看看提示吧！</div>'}</div>
    <div class="code-row cur"><span class="code-syms">${slots}</span><span class="sub">還可以猜 ${t.max - t.guesses.length} 次</span></div>
    <div class="code-pad">${G.CODE_SYMBOLS.map((x) => `<button type="button" data-sym="${x}" ${t.cur.includes(x) || t.cur.length >= 4 ? "disabled" : ""}>${x}</button>`).join("")}
      <button type="button" class="ghost" id="codeDel" ${t.cur.length ? "" : "disabled"}>⌫</button><button type="button" id="codeGo" ${t.cur.length === 4 ? "" : "disabled"}>送出</button></div>`;
  $("libStage").querySelector(".code-pad").onclick = (e) => {
    const b = e.target.closest("button[data-sym]"); if (!b || b.disabled || lib.passed || lib.failed) return;
    t.cur.push(b.dataset.sym); FX.sound("ui"); renderCode(t);
  };
  $("codeDel").onclick = () => { t.cur.pop(); renderCode(t); };
  $("codeGo").onclick = () => {
    if (t.cur.length !== 4 || lib.passed || lib.failed) return;
    const sc = G.scoreCode(t.code, t.cur);
    t.guesses.push({ guess: t.cur.slice(), ...sc }); t.cur = []; saveAll();
    FX.sound(sc.exact === 4 ? "chest" : "page");
    renderCode(t);
    if (sc.exact === 4) libPass(`密碼是 ${t.code.join("")}！書本自己翻開了。（猜了 ${t.guesses.length} 次）`);
    else if (t.guesses.length >= t.max) libFail(`七次都沒猜中……正確的密碼是 ${t.code.join("")}。`);
  };
}
// ---- 試煉：三本書的證詞 ----
function renderBooks(t) {
  const rule = t.rule === "oneTrue" ? "三本書裡，<b>只有一本說真話</b>，另外兩本都在說謊。" : "三本書裡，<b>只有一本在說謊</b>，另外兩本說的都是真話。";
  $("libDesc").innerHTML = `📚 <b>三本書的證詞</b>：鑰匙夾在其中一本書裡。${rule}<br>推理出鑰匙在哪一本——<b>只能選一次</b>。`;
  const icons = ["📕", "📘", "📒"];
  $("libStage").innerHTML = `<div class="books">${t.texts.map((tx, i) => `<button type="button" class="book b${i}" data-b="${i}"><span class="b-ico">${icons[i]}</span><b>${G.BOOKS[i]}</b><span class="b-say">「${esc(tx)}」</span></button>`).join("")}</div>`;
  $("libStage").querySelector(".books").onclick = (e) => {
    const b = e.target.closest(".book"); if (!b || lib.passed || lib.failed) return;
    const i = +b.dataset.b; t.picked = i; saveAll();
    if (i === t.key) { b.classList.add("right"); libPass(`鑰匙就夾在${G.BOOKS[i]}裡！`); }
    else { b.classList.add("wrong"); libFail(`${G.BOOKS[i]}裡什麼都沒有……鑰匙其實在${G.BOOKS[t.key]}。`); }
  };
}
// ---- 書庫深處：怠惰 ----
function renderLibraryBoss() {
  const again = legacyList().includes("umbra");
  $("libStep").textContent = "書庫深處";
  $("libDesc").innerHTML = "";
  $("libStage").innerHTML = `<div class="lib-boss"><div class="lib-boss-ico">🦥</div>
    <p>書庫最深處，一本巨大的書慢慢翻開……<br>「……誰……吵醒我的……」</p>
    <p class="sub">真正的元兇「怠惰」張著躺平結界（受到的傷害只剩 10%）。撐過兩回合，${again ? "你的暗影就會回應你" : "你的影子會甦醒"}——在戰鬥中回報一件有生產力的現實行動，也能立刻喚醒它。</p>
    <div class="lib-actions"><button id="libFight">⚔️ 面對它</button></div></div>`;
  $("libHint").textContent = "輸了或撤退，門也會換位置。";
  $("libFight").onclick = () => {
    $("libModal").classList.remove("open"); lib = null;
    S.egg.boss = true;
    G.startBattle(S, S.pos, "secret"); target = null;
    addLog("🦥 你在禁書庫深處遇見了真正的元兇——怠惰。", "bad");
    FX.sound("charge"); render();
  };
}
// 戰鬥結束（main.js 的 handleBattleResult 會呼叫）
function eggBattleEnd(r, kind) {
  if (kind !== "secret" || S.sandbox) return; // 管理員試打不算
  const E = S.egg; if (!E) return;
  if (r.result === "win") {
    E.cleared = S.seed; E.boss = false; E.idx = 0; E.trials = null;
    addLog("🌑 禁書庫安靜了下來。你感覺到，自己的影子變得不一樣了……", "sys");
    unlockOrigin("umbra");
  } else if (r.result === "lose" || r.result === "flee") {
    G.relocateDoor(S); E.idx = 0;
    addLog("🚪 禁書庫的門在你身後關上，消失在星塵裡……（它換到這一層的另一個地方）", "whisper");
  }
}

// ================= 彩蛋二：石中劍 =================
let sword = null; // { order, phase, pos, timer }
function openSword() {
  sword = { phase: "show", pos: 0, order: [0, 1, 2, 3].sort(() => Math.random() - 0.5), fails: 0 };
  $("swordModal").classList.add("open");
  FX.sound("magic");
  renderSword();
}
function closeSword() { clearInterval(sword && sword.timer); $("swordModal").classList.remove("open"); sword = null; render(); }
function renderSword() {
  clearInterval(sword.timer);
  if (sword.phase === "show") {
    let left = sword.fails ? 4 : 6;
    $("swDesc").innerHTML = "劍身上刻著四行咒文。<b>記住它們的順序</b>——劍只回應完整的詠唱。";
    $("swStage").innerHTML = `<ol class="chant-show">${G.CHANT.map((l) => `<li>${esc(l)}</li>`).join("")}</ol>
      <div class="lib-actions"><span class="sub" id="swCount">${left} 秒後咒文會消失</span><button id="swReady">我記住了</button></div>`;
    const go = () => { sword.phase = "input"; sword.pos = 0; sword.order = [0, 1, 2, 3].sort(() => Math.random() - 0.5); renderSword(); };
    $("swReady").onclick = go;
    sword.timer = setInterval(() => { left--; if ($("swCount")) $("swCount").textContent = `${left} 秒後咒文會消失`; if (left <= 0) go(); }, 1000);
    return;
  }
  if (sword.phase === "input") {
    $("swDesc").innerHTML = "照順序點出咒文，完成詠唱。";
    $("swStage").innerHTML = `<div class="chant-done">${G.CHANT.slice(0, sword.pos).map((l) => `<div>${esc(l)}</div>`).join("") || '<div class="sub">（詠唱還沒開始）</div>'}</div>
      <div class="chant-pick">${sword.order.map((i) => `<button type="button" data-l="${i}" ${i < sword.pos ? "disabled" : ""}>${esc(G.CHANT[i])}</button>`).join("")}</div>`;
    $("swStage").querySelector(".chant-pick").onclick = (e) => {
      const b = e.target.closest("button[data-l]"); if (!b || b.disabled) return;
      if (+b.dataset.l === sword.pos) {
        sword.pos++; FX.sound("magic");
        if (sword.pos >= 4) return swordSuccess();
        renderSword();
      } else {
        sword.fails++; FX.sound("lose");
        b.classList.add("wrong");
        $("swDesc").innerHTML = "❌ 詠唱中斷了……咒文會再出現一次。";
        setTimeout(() => { if (!sword) return; sword.phase = "show"; renderSword(); }, 900);
      }
    };
  }
}
function swordSuccess() {
  sword.phase = "done";
  $("swStage").innerHTML = `<div class="chant-done all">${G.CHANT.map((l) => `<div>${esc(l)}</div>`).join("")}</div><div class="sw-stone" id="swStone">🪨🗡️</div>`;
  const st = $("swStone").getBoundingClientRect();
  FX.cinematic("oath", { center: { x: st.left + st.width / 2, y: st.top + st.height / 2 }, from: { x: st.left + st.width / 2, y: st.top + st.height + 60 } }).then(() => {
    const E = GAMES.world.egg;
    if (E && E.sword) { E.sword.done = true; const c = GAMES.world.map.cells[E.sword.k]; if (c && c.type === "sword") { c.type = "empty"; c.done = true; } }
    closeSword();
    addLog("🗡️ 石頭碎裂，你拔出了閃著星光的劍！", "sys");
    unlockOrigin("oath");
  });
}

// ---------------- 按鈕 ----------------
// 離開要按兩次（第一次只是提醒），不用瀏覽器的確認視窗
let leaveArmed = 0;
$("libLeave").onclick = () => {
  if (!lib) return closeLibrary(false);
  if (lib.failed) return closeLibrary(false, true); // 失敗時門已經換位置了
  if (Date.now() - leaveArmed > 3000) { leaveArmed = Date.now(); $("libLeave").textContent = "再按一次離開（門會換位置）"; setTimeout(() => ($("libLeave").textContent = "離開書庫"), 3000); return; }
  leaveArmed = 0; $("libLeave").textContent = "離開書庫";
  closeLibrary(true);
};
$("noteClose").onclick = () => $("noteModal").classList.remove("open");
$("orClose").onclick = () => { $("originModal").classList.remove("open"); render(); };
$("swLeave").onclick = () => { addLog("你暫時離開了石中劍。（之後還可以再回來）"); closeSword(); };
