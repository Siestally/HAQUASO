// =====================================================================
// 日常星航 Daily Voyage｜管理員工具（⚠️ 劇透注意！）
//   只有管理員看得到：設定視窗最下面的「🛠️ 管理員工具」。
//   管理員 = Cloudflare 環境變數 ADMIN_USERS 列出的帳號（伺服器在登入資料裡加上 admin: true），
//   或是在自己電腦（localhost）上開發的時候。
//   功能只有「看」：星源技能試打、只看大招演出。試打用的是角色的複製品，
//   不會存檔、不會解鎖、不會用掉今天的星誓爆裂、不影響排行，所以就算有人偷開也拿不到任何好處。
// 要在 egg-ui.js 之後載入（會用到 main.js、egg-ui.js 的 S、GAMES、render、addLog、drawLog…）。
// =====================================================================
const isAdminUser = () => !!(Account.user && Account.user.admin) || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
let sandbox = null; // { real }：試打中時記住原本的遊戲

function syncAdmin() {
  const box = $("setAdmin");
  if (box) box.hidden = !isAdminUser();
}
function adminMsg(text) { const m = $("setAdminMsg"); if (m) m.textContent = text; }

// 試打：複製目前的角色（數值、技能都一樣），開一場不會存檔的戰鬥
function startSandbox(which) {
  if (!isAdminUser()) return;
  if (sandbox || S.sandbox) return adminMsg("已經在試打了。");
  if (S.battle) return adminMsg("戰鬥中不能試打，先把這場打完吧。");
  if (S.pendingUpgrade || S.choice) return adminMsg("先選完強化或事件，再來試打。");
  const real = S, g = JSON.parse(JSON.stringify(real));
  Object.assign(g, { sandbox: true, won: false, pendingUpgrade: null, choice: null, afterUpgrade: null });
  g.log = [{ text: "🛠️ 管理員試打開始：這場戰鬥不會存檔。", kind: "sys" }];
  for (const id of G.ORIGIN) if (!g.p.skills.includes(id)) g.p.skills.push(id); // 兩個星源技能都能用
  g.p.umbraCharge = 3;
  g.p.maxHp = Math.max(g.p.maxHp, 300); g.p.hp = g.p.maxHp; // 血和 MP 給多一點，方便多看幾次；攻擊力不變，傷害數字是真的
  g.p.maxMp = Math.max(g.p.maxMp, 30);
  sandbox = { real };
  S = g;
  G.startBattle(S, S.pos, which === "umbra" ? "secret" : "elite");
  if (which === "umbra") S.battle.umbraAwake = true; // 直接讓影子甦醒
  S.p.mp = S.p.maxMp;
  target = null;
  $("settingsModal").classList.remove("open");
  addLog(which === "umbra" ? "🛠️ 對手：怠惰（躺平結界）。影子已經甦醒，按「🌑 我即是暗影」。" : "🛠️ 對手：菁英怪群。按「🌠 星誓爆裂」。", "sys");
  drawLog(); render();
}
// 試打結束：丟掉複製品，回到原本的冒險
function endSandbox() {
  if (!sandbox) return;
  const real = sandbox.real;
  sandbox = null;
  if (S.sandbox) S = real; // 試打中如果切換到別的星域，就已經不是複製品了
  target = null;
  drawLog(); render();
  toast("🛠️ 試打結束，回到原本的冒險（剛才的戰鬥沒有存檔）。", "sys");
}
// 戰鬥結束時（main.js 的 handleBattleResult、撤退按鈕會呼叫）
function adminBattleEnd() {
  if (S.sandbox && !S.practice && !S.battle) { endSandbox(); return true; } // 新手練習關不算試打
  return false;
}

// ---------------- 按鈕 ----------------
["settingsBtn", "bSettings"].forEach((id) => { const b = $(id); if (b) b.addEventListener("click", syncAdmin); });
if ($("setAdmin")) {
  $("setAdmin").onclick = (e) => {
    const b = e.target.closest("button[data-admin]");
    if (!b || !isAdminUser()) return;
    const a = b.dataset.admin;
    if (a === "umbra" || a === "oath") return startSandbox(a);
    if (a === "cine-umbra" || a === "cine-oath") {
      if (FX.settings.fx === "off") adminMsg("特效現在是「關閉」，只會播聲音。想看畫面請先把特效改成「華麗」。");
      else adminMsg("");
      $("settingsModal").classList.remove("open");
      FX.cinematic(a === "cine-umbra" ? "umbra" : "oath", {}).then(() => $("settingsModal").classList.add("open"));
    }
  };
}
syncAdmin();
