// =====================================================================
// 日常星航 Daily Voyage：畫面（UI）
// 這個檔案只負責「顯示」和「接收點擊」。
// 遊戲規則（戰鬥、怪物、強化、地圖、模擬）全部在 logic.js 的 window.Game 裡。
// =====================================================================
const G = window.Game;
const API_URL = "/api/narrate";
const QUICK = [
  { text: "寫報告", cat: "study", min: 60 },
  { text: "洗碗", cat: "chores", min: 15 },
  { text: "去跑步", cat: "exercise", min: 30 },
  { text: "吃午餐", cat: "rest", min: 30 },
  { text: "滑手機不想做事", cat: "phone", min: 45 },
];
const TIME_PRESETS = [15, 30, 60, 120, 240, 480]; // 最多 10 小時（滑桿上限 600 分鐘）
const SIZE = 40;
const RAR = G.RARITY.map((r) => r.name); // 基本、普通、稀有、史詩、超凡、神話、星源
// 技能流派小標籤（見 logic/skills.js 的 SCHOOLS）
// 技能等級小標籤：Lv1 不顯示
const lvTag = (id) => { const lv = G.skillLv(S.p, id); return lv > 1 ? `<span class="lv lv-${lv}">Lv${lv}</span>` : ""; };
const schTag = (s) => { const x = s && G.SCHOOL[s.school]; return x ? `<span class="sch" data-sch="${x.id}">${x.emoji} ${x.name}</span>` : ""; };
// 菁英詞綴光環的顏色（只有畫面用，見 style.css 的 .enemy.elite）
const AFFIX_COL = { berserk: "#ef4444", armored: "#a8a29e", regen: "#f472b6", split: "#a3e635", vampiric: "#dc2626", thorns: "#4ade80", swift: "#67e8f9", corrode: "#bef264" };
// 三選一卡片上的流派共鳴提示（見 logic/report.js 的 resoCount）
const resoTag = (s) => { const x = s && G.SCHOOL[s.school], n = x ? G.resoCount(S, x.id) : 0; return n ? `<span class="u-lv reso-hint" data-sch="${x.id}">🔗 ${x.emoji} ${x.name}共鳴 ${Math.min(3, n)}/3：你最近的回報讓這張卡更常出現</span>` : ""; };
// 技能欄裡各流派的狀態：[{ x, n, tier }]，只列出裝了至少 1 個的
const schoolStatus = (loadout) => G.SCHOOLS.map((x) => { const n = G.schoolCount(loadout, x.id); return { x, n, tier: G.tierFor(S.p, n) }; }).filter((o) => o.n > 0);
const schoolLine = (o) => `${o.x.emoji} ${o.x.name} ×${o.n}${o.tier ? `：${o.x.tiers[o.tier - 1]}` : "（再 1 個啟動：" + o.x.tiers[0] + "）"}`;
const cdText = (s) => (s.once ? "每場限 1 次" : `冷卻 ${s.cd}`);
// 特效：戰鬥規則發生的每件事都交給 fx.js（只有按下技能後才會收集）
window.DV.fx = (ev) => FX.push(ev);
const KIND_LABEL = { combat: "⚔️ 戰鬥", elite: "💀 菁英戰", portal: "🌀 守門 Boss", boss: "🐉 最終 Boss", secret: "🌑 禁書庫・真正的元兇" };

const $ = (id) => document.getElementById(id);
// 把文字放進 innerHTML 之前一定要先經過 esc()（使用者打的字、AI 寫的故事、好友的名字…）
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const pickOne = (a) => a[Math.floor(Math.random() * a.length)];

// ================= 雙星域 =================
// 📅 今日星域：每天換一張新地圖（大家同一張），看今天能走多遠
// 🌌 星域：持續保留的地圖，每天回報慢慢推進，打倒巨龍算破關一次，再開下一輪
// 回報現實行動時，兩邊各自獲得一樣多的行動點，在一邊花掉不會影響另一邊
const MODE = "dual";
const SLOT = MODE === "dual" ? { world: "dualWorld", daily: "dualDaily" } : { world: "world" };
const GAMES = { world: null, daily: null }; // 各自的遊戲狀態
let active = MODE === "dual" ? "daily" : "world";
let S = null;   // 目前畫面上的那一個遊戲狀態（GAMES 裡的其中一個）
let walking = null, offline = true, target = null;
let selCat = null; // 回報分類：null = 自動判斷
let records = []; // 這個帳號每天的回報紀錄（跟遊戲存檔分開，重開星域也不會不見）
const myAvatar = () => (Account.user && Account.user.profile.avatar) || "🧙";

// 存檔交給 account.js：本機馬上存，雲端帳號會自動同步到伺服器
// 順便更新「好友摘要」，好友排行榜就是看這份
function save() { if (S && !S.sandbox) Account.save({ games: { [SLOT[active]]: S }, summary: buildSummary() }); } // 管理員試打的複製品不存
Account.beforeFlush = () => { if (renderQueued) save(); }; // 剛走完、畫面還沒更新就關分頁／登出，也要存到這一步
function saveAll() {
  const games = {};
  for (const key in SLOT) if (GAMES[key]) games[SLOT[key]] = GAMES[key];
  Account.save({ games, summary: buildSummary() });
}
function lifeStats() {
  const now = new Date(), today = dayKey(now.getTime());
  const ws = new Date(now); ws.setHours(0, 0, 0, 0); ws.setDate(ws.getDate() - ((ws.getDay() + 6) % 7));
  const week = records.filter((r) => r.ts >= ws.getTime());
  const days = new Set(records.map((r) => dayKey(r.ts)));
  // 連續天數：休息日不懲罰——每 7 天可以休息 1 天（前後兩天都有回報），連續不會斷，但休息那天不加天數
  // 伺服器 rules.js buildSummary 用一樣的規則算好友排行
  let streak = 0, lastRest = -99; const d = new Date(now);
  if (!days.has(today)) d.setDate(d.getDate() - 1); // 今天還沒回報，不算斷掉
  for (let i = 0; ; i++) {
    if (days.has(dayKey(d.getTime()))) streak++;
    else { const prev = new Date(d); prev.setDate(prev.getDate() - 1); if (i - lastRest >= 7 && days.has(dayKey(prev.getTime()))) lastRest = i; else break; }
    d.setDate(d.getDate() - 1);
  }
  return {
    todayMin: records.filter((r) => dayKey(r.ts) === today).reduce((a, r) => a + r.minutes, 0),
    weekMin: week.reduce((a, r) => a + r.minutes, 0), weekLayers: week.length, streak,
  };
}
const explored = (g) => (g ? Object.values(g.map.cells).filter((c) => c.visited).length : 0);
function worldSummary(g) { return g ? { clears: g.clears || 0, run: g.run || 1, eclipse: Math.max(0, g.eclipseBest || 0), floor: g.floor + 1, explored: explored(g), won: !!g.won } : null; }
function buildSummary() {
  const out = { life: lifeStats() };
  const lg = (GAMES.world && GAMES.world.legacy) || [];
  if (MODE === "dual") out.v2 = { world: worldSummary(GAMES.world), daily: GAMES.daily ? { date: GAMES.daily.date, floor: GAMES.daily.floor + 1, explored: explored(GAMES.daily), won: !!GAMES.daily.won } : null, eggs: { umbra: lg.includes("umbra"), oath: lg.includes("oath") } };
  else out.v1 = worldSummary(GAMES.world);
  return out;
}
const busy = () => !!(S.battle || S.pendingUpgrade || S.won || S.choice);

// ================= 冒險紀錄 =================
function addLog(text, kind = "", tags = "") {
  S.log.push({ text, kind, tags });
  if (S.log.length > 80) S.log.shift();
  drawLog();
  if (kind !== "you") toast(text, kind);
}
// 地圖正上方的小通知：每筆冒險紀錄顯示 2.5 秒（紀錄本身還是留在左邊的冒險紀錄裡）
function toast(text, kind) {
  const box = $("toasts"); if (!box) return;
  const el = document.createElement("div");
  el.className = "toast " + (kind || "");
  el.textContent = String(text).split("\n")[0];
  box.appendChild(el);
  while (box.children.length > 3) box.firstChild.remove(); // 同時最多 3 則
  setTimeout(() => el.remove(), 2500);
}
function drawLog() {
  $("log").innerHTML = S.log.map((e) =>
    `<div class="entry ${e.kind}">${esc(e.text).replace(/\n/g, "<br>")}${e.tags ? `<div class="tags">${esc(e.tags)}</div>` : ""}</div>`).join("");
  $("log").scrollTop = $("log").scrollHeight;
  $("logCount").textContent = S.log.length;
}

// ================= 地圖 =================
// 地圖上的照片讀不到（例如網路斷了）就改回表情符號
let mapPhotoBroken = false;
document.addEventListener("error", (e) => { if (e.target && e.target.classList && e.target.classList.contains("av-svg")) { mapPhotoBroken = true; render(); } }, true);
const px = (q, r) => [SIZE * Math.sqrt(3) * (q + r / 2), SIZE * 1.5 * r];
function renderMap() {
  const { cells, end } = S.map;
  const { vis, fog } = G.visibility(S);
  const adj = new Set(G.neighbors(cells, S.pos));

  // 傳送門藏在星霧裡：靠近時只給一點提示，不告訴你在哪
  if ((fog.has(end) || vis.has(end)) && S.hintFloor !== S.floor) {
    S.hintFloor = S.floor;
    addLog(G.FLOORS[S.floor].final ? "🐉 空氣突然變得灼熱……拖延巨龍就在附近。" : "🌀 你感覺到附近有一股奇異的引力……傳送門就在不遠處。", "sys");
  }

  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  for (const k in cells) { const [x, y] = px(cells[k].q, cells[k].r); minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const pad = SIZE + 6;
  $("board").setAttribute("viewBox", `${minX - pad} ${minY - pad} ${maxX - minX + pad * 2} ${maxY - minY + pad * 2}`);
  const pts = (cx, cy) => Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 180) * (60 * i - 30);
    return `${(cx + (SIZE - 3) * Math.cos(a)).toFixed(1)},${(cy + (SIZE - 3) * Math.sin(a)).toFixed(1)}`;
  }).join(" ");

  let html = "";
  for (const k in cells) {
    const c = cells[k], [x, y] = px(c.q, c.r);
    // 石中劍（彩蛋）：還沒走到附近也看得到——遠方的金色微光，告訴你往哪裡走
    if (c.type === "sword" && !vis.has(k)) { html += `<g class="hex fog beacon" data-k="${k}" role="button" tabindex="0" aria-label="遠方發著金光的石中劍"><polygon points="${pts(x, y)}" fill="rgba(58,48,16,0.55)" stroke="#facc15" stroke-dasharray="4 4"/><text class="icon" x="${x}" y="${y}" font-size="22">🗡️</text></g>`; continue; }
    if (!vis.has(k) && !fog.has(k)) continue;
    // 霧格：顏色直接寫在 SVG 屬性上（半透明深色），不靠 CSS，避免被瀏覽器的自動深色模式或外掛反白
    if (fog.has(k)) { html += `<g class="hex fog" data-k="${k}" role="button"${adj.has(k) ? ' tabindex="0"' : ""} aria-label="未探索的格子${adj.has(k) ? "（相鄰，可以移動）" : ""}"><polygon points="${pts(x, y)}" fill="rgba(14,11,26,0.55)" stroke="#3a3156" stroke-dasharray="4 4"/><text x="${x}" y="${y}" font-size="20" fill="#8a7fb8">？</text></g>`; continue; }
    const t = G.TYPES[c.type];
    const cls = ["hex"];
    if (k === S.pos) cls.push("cur"); else if (adj.has(k)) cls.push("reach");
    if (c.done && k !== S.pos) cls.push("done");
    const icon = k === S.pos ? myAvatar() : t.icon;
    const photo = k === S.pos && !mapPhotoBroken ? Account.photoURL(Account.user.profile, Account.user.username) : null;
    const label = k === S.pos ? `你在這裡：${t.name}` : `${t.name}${c.done && c.type !== "start" ? "（已完成）" : ""}${adj.has(k) ? "（相鄰，可以移動）" : ""}`;
    html += `<g class="${cls.join(" ")}" data-k="${k}" role="button"${adj.has(k) ? ' tabindex="0"' : ""} aria-label="${esc(label)}"><polygon points="${pts(x, y)}" fill="${t.fill}" stroke="${t.stroke}"/>` +
      (photo
        ? `<clipPath id="meClip"><circle cx="${x}" cy="${y}" r="${SIZE * 0.6}"/></clipPath>` +
          `<image class="av-svg" href="${esc(photo)}" aria-hidden="true" x="${x - SIZE * 0.6}" y="${y - SIZE * 0.6}" width="${SIZE * 1.2}" height="${SIZE * 1.2}" clip-path="url(#meClip)" preserveAspectRatio="xMidYMid slice"/>` +
          `<circle cx="${x}" cy="${y}" r="${SIZE * 0.6}" fill="none" stroke="#ffcc4d" stroke-width="2.5"/>`
        : `<text class="icon" x="${x}" y="${y}" font-size="${k === S.pos ? 30 : 24}">${icon}</text>`) + `</g>`;
  }
  $("board").innerHTML = html;
}

// ================= 側邊欄數值 =================
function renderStats() {
  const p = S.p;
  $("steps").textContent = S.steps;
  $("steps").classList.toggle("empty", S.steps <= 0);
  $("hpText").textContent = `${p.hp} / ${p.maxHp}`;
  $("hpFill").style.width = `${(p.hp / p.maxHp) * 100}%`;
  $("mpText").textContent = `${p.maxMp}（每回合 +${p.mpRegen}）`;
  $("mpFill").style.width = "100%";
  $("atk").textContent = p.atk;
  $("crit").textContent = `${Math.round(p.crit * 100)}% / ${Math.round(p.critDmg * 100)}%`;
  $("eff").textContent = `+${Math.round(p.effHit * 100)}% / ${Math.round(p.effRes * 100)}%`;
  $("shieldPow").textContent = p.shieldPow + Math.floor(p.maxHp / 20);
  $("gold").textContent = p.gold;
  $("potions").textContent = p.potions;
  $("slotText").textContent = `${p.loadout.length} / ${p.slots} 格`;
  $("loadoutChips").innerHTML = p.loadout.map((id) => `<span class="chip" data-r="${G.SKILLS[id].rarity}" title="${esc(RAR[G.SKILLS[id].rarity] + "・" + G.SKILLS[id].desc)}">${G.SKILLS[id].emoji} ${esc(G.SKILLS[id].name)}${lvTag(id)}</span>`).join("")
    + Array.from({ length: p.slots - p.loadout.length }, () => '<span class="chip" style="opacity:.5">＋ 空格</span>').join("")
    + schoolStatus(p.loadout).filter((o) => o.tier).map((o) => `<span class="chip sch-on" data-sch="${o.x.id}" title="${esc(schoolLine(o))}">${o.x.emoji} ${o.x.name} ${o.tier === 2 ? "Ⅱ" : "Ⅰ"}</span>`).join("")
    + G.SCHOOLS.map((x) => [x, Math.min(3, G.resoCount(S, x.id))]).filter(([, n]) => n).map(([x, n]) => `<span class="chip reso" data-sch="${x.id}" title="${esc(`流派共鳴：最近 ${G.RESO_N} 次回報裡有 ${G.resoCount(S, x.id)} 次對應${x.name}，三選一更容易抽到${x.name}技能（×${G.resoMul(S, x.id).toFixed(2)}）`)}">🔗 ${x.emoji}${"●".repeat(n)}${"○".repeat(3 - n)}</span>`).join("");
  const ups = Object.entries(p.upgrades);
  $("upgCount").textContent = ups.length ? `（${ups.reduce((a, [, n]) => a + n, 0)} 級）` : "";
  $("upgList").innerHTML = ups.length
    ? ups.map(([id, n]) => `<button type="button" class="chip up-chip" data-info="up" title="${esc(G.UPG[id].desc)}（點一下看詳細）">${G.UPG[id].emoji} ${esc(G.UPG[id].name)} <b>Lv${n}</b><small>/${G.UPG[id].max}</small></button>`).join("")
    : '<span class="sub">打贏戰鬥後可以三選一。按「🔍 檢視強化」看全部 13 種強化。</span>';
  const rel = p.relics || [];
  $("relicCount").textContent = rel.length ? `（${rel.length} / ${G.RELICS.length}）` : "";
  $("relicList").innerHTML = rel.length
    ? rel.filter((id) => G.RELIC[id]).map((id) => `<span class="chip relic-chip" title="${esc(G.RELIC[id].desc)}">${G.RELIC[id].emoji} ${esc(G.RELIC[id].name)}</span>`).join("")
    : '<span class="sub">打贏菁英或守門 Boss 時，可以多選一件遺物（被動道具）。</span>';
  $("floorName").textContent = G.FLOORS[S.floor].name;
  $("seedText").textContent = seedLabel();
  $("floorBar").innerHTML = G.FLOORS.map((_, i) => `<span class="${i < S.floor || S.won ? "done" : i === S.floor ? "now" : ""}"></span>`).join("");
  $("modeBadge").textContent = offline ? "離線模式" : "AI 說書中";
}

// ================= 戰鬥畫面 =================
function renderBattle(hitUids = []) {
  const b = S.battle, p = S.p;
  const open = !!b && !S.pendingUpgrade && !S.won;
  $("battleModal").classList.toggle("open", open);
  if (!open) return;
  $("battleBox").classList.toggle("boss", b.kind === "boss" || b.kind === "portal");
  $("battleBox").classList.toggle("secret", b.kind === "secret");
  $("bKind").textContent = (S.practice ? "🎮 練習・" : S.sandbox ? "🛠️ 試打（不會存檔）・" : "") + KIND_LABEL[b.kind];
  $("bFlee").textContent = S.sandbox && !S.practice ? "🛠️ 結束試打" : "🏃 撤退";
  $("bRound").textContent = `第 ${b.round} 回合`;

  if (!S.sandbox && oathUsedToday()) b.dailyUsed = true; // 星誓爆裂：現實時間每天一次（管理員試打不算）
  const valid = new Set(G.validTargets(S, "strike").map((e) => e.uid));
  if (target == null || !valid.has(target)) target = [...valid][0];

  $("enemies").innerHTML = b.enemies.map((e) => {
    const warn = e.alive && e.stun === 0 && ((G.isPrep(e) && e.phase === 2) || (e.id === "bomb" && e.fuse <= 1));
    const cls = ["enemy"];
    if (!e.alive) cls.push("dead");
    else if (e.uid === target) cls.push("target");
    else if (!valid.has(e.uid)) cls.push("untargetable");
    if (warn) cls.push("danger");
    // 菁英詞綴光環（純視覺）：用詞綴顏色畫一圈會轉的光邊；特效關閉就不畫、簡潔模式不轉
    const fxLv = (window.FX && FX.settings.fx) || "high", affCol = e.alive && fxLv !== "off" ? (e.affix || []).map((a) => AFFIX_COL[a]).filter(Boolean) : [];
    if (affCol.length) cls.push("elite", ...(fxLv === "low" ? ["still"] : []));
    const affStyle = affCol.length ? ` style="--a1:${affCol[0]};--a2:${affCol[1] || affCol[0]}"` : "";
    const badges = (e.affix || []).filter(() => e.alive).map((a) => `<span class="badge affix" title="${esc(G.AFFIXES[a].desc)}">${G.AFFIXES[a].emoji} ${G.AFFIXES[a].name}</span>`); // 菁英詞綴
    if (e.lazy && e.alive) badges.push('<span class="badge lazy">💤 躺平結界 -90%</span>');
    if (e.taunt && e.alive) badges.push('<span class="badge taunt">🗿 嘲諷</span>');
    if (e.shield > 0) badges.push(`<span class="badge shield">🛡️ ${e.shield}</span>`);
    if (e.poison > 0) badges.push(`<span class="badge poison">☠️ 中毒 ${e.poison}</span>`);
    if (e.stun > 0) badges.push('<span class="badge stun">💫 暈眩</span>');
    if (e.weak > 0) badges.push(`<span class="badge weak">😵 虛弱 ${e.weak}</span>`);
    if (e.vuln > 0) badges.push(`<span class="badge vuln">🔨 易傷 ${e.vuln}</span>`);
    if (e.rage > 0) badges.push(`<span class="badge rage">🐺 狂暴 ${e.rage}</span>`);
    if (e.dodge && e.alive) badges.push(`<span class="badge">👤 閃避 ${Math.round(e.dodge * 100)}%</span>`);
    if (e.reflect && e.alive) badges.push(`<span class="badge">🪞 反彈 ${Math.round(e.reflect * 100)}%</span>`);
    const elabel = `${e.name}，生命 ${e.hp}／${e.maxHp}${e.uid === target ? "，目前的目標" : ""}${!e.alive ? "，已倒下" : ""}`;
    return `<div class="${cls.join(" ")}"${affStyle} data-uid="${e.uid}" title="${esc(e.desc + (e.affix && e.affix.length ? "\n" + e.affix.map((x) => `${G.AFFIXES[x].emoji} ${G.AFFIXES[x].name}：${G.AFFIXES[x].desc}`).join("\n") : ""))}" role="button" aria-label="${esc(elabel)}"${e.alive && valid.has(e.uid) ? ' tabindex="0"' : ""} aria-pressed="${e.uid === target}">
      <span class="e-info">ⓘ</span>
      <div class="e-emoji ${hitUids.includes(e.uid) ? "hit" : ""}">${e.emoji}</div>
      <div class="e-name">${esc(e.name)}</div>
      <div class="bar"><div style="width:${(e.hp / e.maxHp) * 100}%"></div></div>
      <div class="e-hp">${e.hp} / ${e.maxHp}</div>
      <div class="badges">${badges.join("")}</div>
      ${e.alive ? `<div class="intent ${warn ? "warn" : ""}">${esc(G.intent(e))}</div>` : ""}
    </div>`;
  }).join("");

  $("bHp").textContent = `${p.hp} / ${p.maxHp}`;
  $("bHpFill").style.width = `${(p.hp / p.maxHp) * 100}%`;
  $("bRegen").textContent = p.mpRegen;
  $("bMp").textContent = `${p.mp} / ${p.maxMp}`;
  $("bMpPips").innerHTML = Array.from({ length: p.maxMp }, (_, i) => `<span class="${i < p.mp ? "on" : ""}"></span>`).join("");
  const st = [];
  if (p.shield > 0) st.push(`<span class="badge shield">🛡️ 護盾 ${p.shield}</span>`);
  if (p.poison > 0) st.push(`<span class="badge poison">☠️ 中毒 ${p.poison}（每回合扣 ${p.poison}）</span>`);
  if (p.weak > 0) st.push(`<span class="badge weak">😵 虛弱 ${p.weak}（傷害 -30%）</span>`);
  if (p.vuln > 0) st.push(`<span class="badge vuln">🕸️ 易傷 ${p.vuln}（受傷 +30%）</span>`);
  if (p.rage > 0) st.push(`<span class="badge rage">😤 狂怒 ${p.rage}</span>`);
  if (p.focus > 0) st.push(`<span class="badge buff">🎯 必暴 ×${p.focus}</span>`);
  if (p.evade > 0) st.push(`<span class="badge buff">👻 殘影 ×${p.evade}</span>`);
  if (p.regen > 0) st.push(`<span class="badge buff">🌿 再生 ${p.regen}</span>`);
  if (p.familiar > 0) st.push(`<span class="badge buff">🌟 星靈 ${p.familiar}</span>`);
  if (p.counter) st.push('<span class="badge buff">🤺 反擊架式</span>');
  $("bStatus").innerHTML = st.join("");

  // 情境提示：讓玩家知道「現在不能只按攻擊」
  const alive = G.alive(b);
  const dragon = alive.find((e) => G.isPrep(e) && e.phase === 2 && e.stun === 0); // 巨龍、守門 Boss 蓄力完成
  const bomb = alive.find((e) => e.id === "bomb" && e.fuse <= 1);
  const golem = alive.find((e) => e.taunt);
  const shroom = alive.find((e) => e.id === "shroom");
  const skillsNow = G.usableSkills(S);
  const stunNow = skillsNow.find((k) => G.STUN_SKILLS.includes(k) && G.canUse(S, k));
  const defNow = skillsNow.find((k) => ["fortress", "shield", "evade", "parry"].includes(k) && G.canUse(S, k));
  const has = (id) => alive.some((e) => e.id === id);
  let hint = `點怪物選擇目標，再按技能（鍵盤 1～${skillsNow.length} 也可以）。`;
  const sloth = alive.find((e) => e.id === "sloth");
  let suggest = null;
  if (sloth && sloth.lazy && !b.umbraAwake) hint = "🛡️ 躺平結界讓傷害只剩 10%……先撐過去！行動兩次後你的影子會甦醒（在現實中回報一件有生產力的事也可以）。";
  else if (sloth && sloth.lazy && b.umbraAwake) { hint = "🌑 暗影已經甦醒！按「🌑 我即是暗影」吞噬躺平結界！"; suggest = "umbra"; }
  else if (sloth) hint = "🦥 結界碎了！真正的怠惰甦醒，攻擊會越來越重——全力打倒它！";
  else if (dragon) { hint = `⚡ ${dragon.name}蓄力完成，下回合要放大招了！${stunNow ? `用「${G.SKILLS[stunNow].name}」把它暈住` : "暈眩技能都不能用，"}${defNow ? `，或用「${G.SKILLS[defNow].name}」擋下來` : ""}！`; suggest = stunNow || defNow; }
  else if (bomb) { hint = "💥 炸彈下回合就會爆炸！趁現在打掉它（會噴 3 點碎片），或架起護盾。"; }
  else if (golem && alive.length > 1) { hint = "🗿 石像正在嘲諷：攻擊和重擊只能打它。火球打全體，不受嘲諷影響。"; }
  else if (shroom && alive.length > 1) { hint = "🍄 蘑菇會一直替隊友補血，最好先解決它。"; }
  else if (has("tv")) { hint = "📺 電視每 3 回合會召喚小怪，越拖越多，先打掉它！"; }
  else if (has("mirror")) { hint = "🪞 鏡子會反彈 35% 傷害。用中毒、召喚星靈或先打別隻比較安全。"; }
  else if (has("shadow")) { hint = "👤 影子會閃避單體攻擊，範圍技能和中毒打得到它。"; }
  else if (has("wolf")) { hint = "🐺 熬夜狼每回合都更狂暴，越早解決越好。"; }
  else if (has("frost")) { hint = "🥶 冰精會凍住你，效果抗性可以降低機率。"; }
  if (p.stun > 0) hint = "🥶 你被凍住了……";
  $("bHint").textContent = hint;

  $("skillRow").innerHTML = skillsNow.map((id, i) => {
    const s = G.SKILLS[id], cd = b.cds[id] || 0, ok = G.canUse(S, id);
    const mp = G.mpCost(S, id), lent = id === "umbra" && !!b.umbraAwake;
    let sub = cd > 0 ? `<span class="s-cd">${s.once ? "本場已使用" : `冷卻 ${cd} 回合`}</span>` : `<span class="s-cost">${mp ? `MP ${mp}` : "不耗 MP"}</span>`;
    if (id === "umbra" && cd === 0) sub = lent ? '<span class="s-cost awake">暗影已甦醒！</span>' : `<span class="${(p.umbraCharge || 0) >= 3 ? "s-cost" : "s-cd"}">暗影值 ${p.umbraCharge || 0}/3・MP ${mp}</span>`;
    if (id === "oath" && b.dailyUsed) sub = '<span class="s-cd">今天已使用</span>';
    return `<button class="skill ${suggest === id && ok ? "suggest" : ""}" data-skill="${id}" data-r="${s.rarity || 0}" ${ok ? "" : "disabled"} title="${esc(s.desc)}">
      <span class="s-ico">${s.emoji}</span><span class="s-name">${i + 1}. ${s.name}${lvTag(id)}</span>${sub}</button>`;
  }).join("");
  $("bPotion").disabled = !(p.potions > 0 && p.hp < p.maxHp);
  $("bPotion").textContent = `🧪 喝藥水 ×${p.potions}（不耗回合）`;

  $("bLog").innerHTML = b.log.slice(-40).map((l) => `<div class="${l.startsWith("【") ? "round" : ""}">${esc(l)}</div>`).join("");
  $("bLog").scrollTop = $("bLog").scrollHeight;
}

// 戰鬥按鍵節流：0.25 秒內只算一次，避免連按快捷鍵多放一次技能
let lastSkillAt = 0;
function useSkill(id) {
  if (!S.battle || FX.busy) return; // 特效還在播的時候先不接受下一個指令
  if (Date.now() - lastSkillAt < 250) return;
  lastSkillAt = Date.now();
  const before = Object.fromEntries(S.battle.enemies.map((e) => [e.uid, e.hp])), kind = S.battle.kind;
  if (id === "oath" && !S.sandbox) {
    if (oathUsedToday()) { $("bHint").textContent = "⚠️ 星誓爆裂今天已經用過了，明天再來！（現實時間每天一次）"; return; }
    S.battle.oathMin = productiveMinutesToday(); // 今天在現實中的努力 = 聖劍的光
  }
  FX.begin();
  const r = G.playerAct(S, id, target);
  if (r.error) { FX.cancel(); $("bHint").textContent = "⚠️ " + r.error; return; }
  if (id === "oath" && !S.sandbox) markOathUsed();
  playBattle(r, before, kind);
}
// 先播特效（血條跟著扣），播完才重畫戰鬥畫面；特效、音效都關閉時會立刻重畫
function playBattle(r, before, kind) {
  $("battleBox").classList.add("fx-busy");
  FX.end(r.result, () => { $("battleBox").classList.remove("fx-busy"); handleBattleResult(r, before, kind); });
}
function handleBattleResult(r, before = {}, kind) {
  if (r.result === "win") {
    const line = r.log.find((l) => l.startsWith("🏆")) || "🏆 戰鬥勝利！";
    addLog(line, "good");
    if (r.egg) addLog(r.log.find((l) => l.startsWith("🦥")) || "🦥 怠惰化成一本闔上的書……", "good");
    if (r.final) addLog("🐉 拖延巨龍化成一堆過期的待辦清單，星域終於恢復了寧靜……", "sys");
    else if (S.pendingUpgrade) addLog("✨ 選一個強化吧！", "sys");
  } else if (r.result === "lose") {
    addLog(`😵 你被${r.killer ? ` ${r.killer} ` : ""}擊倒了……回到這層的起點，HP 回復一半。人生沒有 Game Over。`, "bad");
  }
  eggBattleEnd(r, kind); // 禁書庫的戰鬥結束（egg-ui.js）
  if (typeof adminBattleEnd === "function" && adminBattleEnd()) return; // 管理員試打結束（admin.js）
  const hit = S.battle ? S.battle.enemies.filter((e) => before[e.uid] !== undefined && e.hp < before[e.uid]).map((e) => e.uid) : [];
  render(hit);
}

// ================= 升級三選一 =================
function renderUpgrade() {
  const open = !!S.pendingUpgrade && !S.won;
  $("upgModal").classList.toggle("open", open);
  if (!open) return;
  const p = S.p;
  $("upGrid").innerHTML = S.pendingUpgrade.map((key) => {
    const [type, id] = key.split(":");
    if (type === "re") {
      const r = G.RELIC[id];
      return `<button class="up-card relic-card" data-up="${key}"><span class="u-tag">🏺 遺物・一直有效</span><span class="u-ico">${r.emoji}</span><span class="u-name">${esc(r.name)}</span>
        <span class="u-desc">${esc(r.desc)}</span><span class="u-lv">打贏菁英、守門 Boss 才有的額外選擇</span></button>`;
    }
    if (type === "lv") {
      const s = G.SKILLS[id], lv = G.skillLv(p, id), on = p.loadout.includes(id);
      return `<button class="up-card skill-card lv-card" data-up="${key}" data-r="${s.rarity}"><span class="u-tag">⬆️ 技能升級・<span class="rar rar-${s.rarity}">${RAR[s.rarity]}</span> ${schTag(s)}</span>
        <span class="u-ico">${s.emoji}</span><span class="u-name">${esc(s.name)} <span class="lv lv-${lv + 1}">Lv${lv} → Lv${lv + 1}</span></span>
        <span class="u-desc">${esc(G.lvDesc(id, lv + 1))}</span><span class="u-lv">${on ? "✔ 裝備中，馬上生效" : "還沒裝備：裝上技能欄才有效果"}</span>${resoTag(s)}</button>`;
    }
    if (type === "sk") {
      const s = G.SKILLS[id];
      const where = p.loadout.length < p.slots ? "會直接裝進空的技能欄" : "技能欄已滿，之後可在技能配置替換";
      const x = G.SCHOOL[s.school], n = x ? G.schoolCount(p.loadout, x.id) : 0;
      const combo = x && n >= 1 && n < 3 ? `<span class="u-lv sch-hint" data-sch="${x.id}">${x.emoji} 技能欄已有 ${n} 個${x.name}，裝上就是 ×${n + 1}：${esc(x.tiers[n - 1])}</span>` : "";
      return `<button class="up-card skill-card" data-up="${key}" data-r="${s.rarity}"><span class="u-tag">📘 新技能・<span class="rar rar-${s.rarity}">${RAR[s.rarity]}</span> ${schTag(s)}</span>
        <span class="u-ico">${s.emoji}</span><span class="u-name">${esc(s.name)}</span>
        <span class="u-desc">${esc(s.desc)}</span><span class="u-lv">MP ${s.mp}・${cdText(s)}｜${where}</span>${combo}${resoTag(s)}</button>`;
    }
    const u = G.UPG[id], have = p.upgrades[id] || 0;
    return `<button class="up-card" data-up="${key}"><span class="u-tag">✨ 數值強化</span><span class="u-ico">${u.emoji}</span><span class="u-name">${esc(u.name)}</span>
      <span class="u-desc">${esc(u.desc)}</span><span class="u-lv">${have ? `Lv ${have} → ${have + 1}（最高 ${u.max}）` : `新強化（最高 ${u.max} 級）`}</span></button>`;
  }).join("");
}

// ================= 事件 / 商店 =================
function renderChoice() {
  const c = S.choice;
  const open = !!c && !S.pendingUpgrade && !S.battle && !S.won;
  $("choiceModal").classList.toggle("open", open);
  if (!open) return;
  let items;
  if (c.kind === "shop") {
    $("cIcon").textContent = "🛒"; $("cTitle").textContent = "星際雜貨店";
    $("cDesc").textContent = `老闆眨了眨八隻眼睛：「需要什麼嗎，冒險者？」（你有 🪙 ${S.p.gold}）`;
    items = G.SHOP.map((it) => ({ label: `${it.label} — ${it.price} 金幣`, disabled: S.p.gold < it.price, act: () => {
      const msg = G.buy(S, it.id); if (msg) addLog(msg, "good");
      if (S.pendingUpgrade) S.choice = null;
    } }));
    items.push({ label: "👋 離開", act: () => { S.choice = null; } });
  } else if (c.kind === "lake") {
    $("cIcon").textContent = "🌊"; $("cTitle").textContent = "湖中的聲音";
    $("cDesc").textContent = "星塵湖面泛起一圈一圈的光。一個聲音從湖底傳來：「旅人啊，願意立下誓約嗎？連續三天，在現實中做一件有意義的事——學習・工作、家事、運動都可以。第三天，湖畔石中的劍就會回應你。」";
    items = lakeChoices();
  } else {
    const ev = G.EVENTS[c.ev];
    $("cIcon").textContent = ev.icon; $("cTitle").textContent = ev.title; $("cDesc").textContent = ev.desc;
    items = ev.choices.map((ch, i) => ({ label: ch.label, disabled: ch.needGold && S.p.gold < ch.needGold, act: () => {
      const msg = G.resolveEvent(S, c.ev, i); if (!msg) return;
      S.choice = null; addLog(msg, "good");
    } }));
  }
  $("cList").innerHTML = "";
  items.forEach((it) => {
    const b = document.createElement("button");
    b.textContent = it.label; b.disabled = !!it.disabled;
    b.onclick = () => { it.act(); render(); };
    $("cList").appendChild(b);
  });
}

// ================= 挑戰模式：星蝕等級 =================
// 星域破關後選下一輪的難度。破了第 N 級才解鎖第 N+1 級；效果會累加
let nextEclipse = 0;
const ROMAN = ["", "Ⅰ", "Ⅱ", "Ⅲ", "Ⅳ", "Ⅴ"];
function renderEclipsePick() {
  const box = $("eclipsePick");
  box.hidden = active !== "world";
  if (box.hidden) return;
  const max = Math.min(G.MAX_ECLIPSE, (S.eclipseBest ?? -1) + 1);
  nextEclipse = Math.min(max, Math.max(nextEclipse, G.eclipseOf(S)));
  box.innerHTML = `<div class="field-label">🌑 下一輪的星蝕等級<span class="sub">（破了一級就解鎖下一級；效果會累加，獎勵：每級開局金幣 +15、超凡和神話更常出現）</span></div>
    <div class="ec-row">${G.ECLIPSE.map((e, i) => `<button type="button" class="ec-btn ${i === nextEclipse ? "on" : ""}" data-ec="${i}" ${i > max ? "disabled" : ""} title="${esc(e.desc)}">
      <b>${i ? ROMAN[i] : "—"}</b><span>${i > max ? "🔒" : esc(e.name)}</span></button>`).join("")}</div>
    <p class="ec-desc">${nextEclipse ? G.ECLIPSE.slice(1, nextEclipse + 1).map((e) => `${esc(e.name)}：${esc(e.desc)}`).join("<br>") : "一般難度，沒有額外效果。"}</p>`;
}
$("eclipsePick").addEventListener("click", (e) => { const b = e.target.closest("button[data-ec]"); if (!b || b.disabled) return; nextEclipse = +b.dataset.ec; renderEclipsePick(); });

// ================= 通關 =================
function renderWin() {
  const modal = $("winModal");
  if (!S.won || S.winSeen) { modal.classList.remove("open"); return; }
  if (modal.classList.contains("open")) return; // 已經打開了，不要重播動畫
  if (active === "world" && !S.clearCounted) { S.clears = (S.clears || 0) + 1; S.clearCounted = true; S.eclipseBest = Math.max(S.eclipseBest ?? -1, G.eclipseOf(S)); }
  $("winTitle").textContent = active === "world" ? `第 ${S.run || 1} 輪${G.eclipseOf(S) ? `（${G.ECLIPSE[G.eclipseOf(S)].name}）` : ""}破關！累計破關 ${S.clears} 次 🎉` : "今日星域破關！";
  renderEclipsePick();
  $("againBtn").textContent = active === "world" ? `🌌 開始第 ${(S.run || 1) + 1} 輪` : "🌌 去星域繼續冒險";
  const mins = Math.max(1, Math.round((Date.now() - S.startedAt) / 60000));
  const nUp = Object.values(S.p.upgrades).reduce((a, b) => a + b, 0);
  $("winStats").innerHTML = `
    🧭 移動了 <b>${S.stepsUsed}</b> 格<br>
    ⚔️ 打贏 <b>${S.battlesWon}</b> 場戰鬥，倒下 <b>${S.battlesLost}</b> 次<br>
    ✨ 收集了 <b>${nUp}</b> 個強化、學會 <b>${S.p.skills.length}</b> 個技能<br>
    📝 回報了 <b>${S.reports}</b> 件現實中的事<br>
    ⏱️ 冒險時間 <b>${mins}</b> 分鐘`;
  // 結算漢堡：這趟冒險期間（從開始到現在）回報的現實行動，只顯示、不另外存
  const run = records.filter((r) => r.ts >= S.startedAt).sort((a, b) => a.ts - b.ts);
  const multiDay = run.length && dayKey(run[0].ts) !== dayKey(run[run.length - 1].ts);
  $("winBurger").innerHTML = burgerHTML(run, { scale: 0.75, clickable: false, showDate: multiDay,
    empty: "這趟冒險沒有回報現實行動（大概是用了 Demo 步數 😉）" });
  const totalMin = run.reduce((a, r) => a + r.minutes, 0);
  $("winBurgerStats").innerHTML = run.length
    ? `<span class="chip">🍔 ${run.length} 層</span><span class="chip">⏱️ ${fmtMin(totalMin)}</span>` +
      G.CATEGORIES.map((c) => { const rs = run.filter((r) => r.cat === c.id); return rs.length ? `<span class="chip"><span class="sw sw-${c.id}" style="display:inline-block;width:10px;height:8px;border-radius:2px"></span> ${c.icon} ${c.name} ${fmtMin(rs.reduce((a, r) => a + r.minutes, 0))}</span>` : ""; }).join("")
    : "";
  modal.classList.add("open");
}

// 畫面更新節流：同一個畫格裡呼叫很多次 render()，只會真的重畫一次（自動走路、連續回報時不會卡）
let renderQueued = false, pendingHits = [];
function render(hitUids) {
  if (hitUids && hitUids.length) pendingHits.push(...hitUids);
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(renderNow);
}
function renderNow() {
  renderQueued = false;
  const hits = pendingHits; pendingHits = [];
  if (!S) return;
  renderMap(); renderStats(); renderModeUI(); renderBattle(hits); renderUpgrade(); renderChoice(); renderWin();
  save();
}

// ================= 移動 =================
// 回傳 true = 自動走路可以繼續
function stepTo(k) {
  const cell = S.map.cells[k], fresh = cell && !cell.visited;
  const r = G.moveTo(S, k);
  if (r.type !== "nosteps" && r.type !== "busy" && r.type !== "invalid") FX.sound(fresh && cell.type === "chest" ? "chest" : r.type === "battle" ? "charge" : "step");
  if (r.type === "egg") { handleEggStep(r); return false; } // 彩蛋（egg-ui.js）
  if (r.type === "msg" && r.whisper) { addLog(r.text, "whisper"); render(); return true; }
  if (r.type === "msg" && r.note) { addLog(r.text, "good"); addLog("📜 寶箱底部壓著一張泛黃的紙條……", "whisper"); render(); showNote(r.note); return false; }
  switch (r.type) {
    case "nosteps": needSteps(); return false;
    case "busy": case "invalid": return false;
    case null: render(); return true;
    case "battle":
      target = null;
      addLog(`⚔️ 遭遇 ${S.battle.enemies.map((e) => e.emoji + e.name).join("、")}！`, "bad");
      render(); return false;
    case "msg": addLog(r.text, r.good ? "good" : ""); render(); return false;
    case "shop": S.choice = { kind: "shop" }; render(); return false;
    case "event": S.choice = { kind: "event", ev: r.event }; render(); return false;
  }
  return false;
}
function needSteps() {
  addLog("⏳ 行動點用完了！回報一件你「現實中」正在做的事，就能繼續前進。", "bad");
  render();
  openDrawer("reportDrawer");
  $("input").classList.remove("flash"); void $("input").offsetWidth; $("input").classList.add("flash");
}
// ================= 側邊抽屜 =================
function openDrawer(id) {
  closeDrawers(true);
  $(id).classList.add("open"); $("drawerMask").classList.add("open"); document.body.classList.add("drawer-open");
  if (id === "reportDrawer") setTimeout(() => $("input").focus(), 250);
  if (id === "logDrawer") setTimeout(() => ($("log").scrollTop = $("log").scrollHeight), 50);
}
function closeDrawers(keepMask) {
  document.querySelectorAll(".drawer.open").forEach((d) => d.classList.remove("open"));
  if (!keepMask) { $("drawerMask").classList.remove("open"); document.body.classList.remove("drawer-open"); }
}
function clickHex(k) {
  if (busy() || k === S.pos) return;
  stopWalk();
  const { cells } = S.map;
  const { vis } = G.visibility(S);
  if (!vis.has(k)) return addLog("🌫️ 那裡還籠罩在星霧裡，先往旁邊探索吧。");
  if (G.neighbors(cells, S.pos).includes(k)) return stepTo(k);
  // 遠處：只能經由走過的格子前往
  const prev = { [S.pos]: null }, q = [S.pos];
  while (q.length) {
    const cur = q.shift();
    if (cur === k) break;
    for (const n of G.neighbors(cells, cur)) {
      if (prev[n] !== undefined) continue;
      if (n !== k && !cells[n].visited) continue;
      prev[n] = cur; q.push(n);
    }
  }
  if (prev[k] === undefined) return addLog("🧭 沒有已探索的路可以直接到那裡，要從相鄰的格子一步步走過去。");
  const path = []; for (let c = k; c !== S.pos; c = prev[c]) path.unshift(c);
  walking = setInterval(() => { const nx = path.shift(); if (!nx || !stepTo(nx) || !path.length) stopWalk(); }, 160);
}
function stopWalk() { if (walking) { clearInterval(walking); walking = null; } }

// ================= 現實回報 → 行動點 =================
// 回報節流：兩次回報至少隔 2.5 秒，避免連點或連按 Enter 重複送出
const REPORT_COOLDOWN = 2500, DAY_REPORTS = 30, DAY_MINUTES = 1440;
let lastReportAt = 0;
async function report(text, catOverride, minOverride) {
  text = text.trim(); if (!text) return;
  if (S.practice) return practiceReport(text, catOverride || selCat || G.guessCategory(text), Math.round(minOverride || +$("minutes").value)); // 新手練習關（tutorial.js）
  if (S.sandbox) { toast("🛠️ 試打中不能回報，先按「結束試打」吧。", "bad"); return; }
  const wait = REPORT_COOLDOWN - (Date.now() - lastReportAt);
  if (wait > 0) { toast(`⏳ 慢一點～ ${Math.ceil(wait / 1000)} 秒後再回報`, "bad"); return; }
  if ($("sendBtn").disabled) return; // 上一筆還在等 AI 說書
  const cat = catOverride || selCat || G.guessCategory(text);
  const minutes = Math.max(5, Math.min(600, Math.round(minOverride || +$("minutes").value)));
  // 每天上限（伺服器也會檢查）：最多 30 筆、加起來最多 1440 分鐘（24 小時）
  const todayList = records.filter((r) => dayKey(r.ts) === dayKey(Date.now()));
  if (todayList.length >= DAY_REPORTS) { toast(`📅 今天已經回報 ${DAY_REPORTS} 次了，明天再繼續吧！`, "bad"); return; }
  const usedMin = todayList.reduce((a, r) => a + r.minutes, 0);
  if (usedMin + minutes > DAY_MINUTES) { toast(`📅 今天已經記了 ${usedMin} 分鐘，一天最多 ${DAY_MINUTES} 分鐘（還能記 ${Math.max(0, DAY_MINUTES - usedMin)} 分鐘）`, "bad"); return; }
  lastReportAt = Date.now();
  $("sendBtn").disabled = true;
  S.recent.push(text); if (S.recent.length > 5) S.recent.shift();
  addLog(text, "you");
  let r;
  // AI 說書：最多等 10 秒，失敗或太慢就改用內建故事，行動點照常計算，不會卡住
  const ctrl = new AbortController(), aiTimer = setTimeout(() => ctrl.abort(), AI_TIMEOUT);
  try {
    const res = await fetch(API_URL, {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: ctrl.signal,
      body: JSON.stringify({ action: text, type: "action", time: new Date().toLocaleTimeString("zh-TW"),
        state: { level: 1, hp: S.p.hp, boss: null, recent: S.recent } }),
    });
    if (!res.ok) {
      let info = {}; try { info = await res.json(); } catch (e) {}
      throw Object.assign(new Error(info.error || "HTTP " + res.status), { code: info.code || res.status, detail: info.detail });
    }
    r = await res.json();
    if (!r || typeof r.story !== "string" || !r.story.trim()) throw Object.assign(new Error("AI 回傳的內容不完整"), { code: "parse" });
    offline = false;
  } catch (e) {
    r = mockNarrate(text); offline = true;
    aiTrouble(e.name === "AbortError" ? "timeout" : e.code, e);
  } finally { clearTimeout(aiTimer); }

  if (MODE === "dual") ensureDaily();
  const out = G.applyReport(S, { ...r, category: cat, minutes });
  FX.sound("coin");
  // 雙星域：另一張地圖也拿到一樣多的行動點（兩邊各自花用，互不影響）
  if (MODE === "dual") {
    const otherKey = active === "daily" ? "world" : "daily", other = GAMES[otherKey];
    if (other) {
      const o2 = G.applyReport(other, { ...r, category: cat, minutes });
      other.log.push({ text: `${r.story}`, kind: "good", tags: `（在${otherKey === "daily" ? "今日星域" : "星域"}回報）👣 行動點 +${o2.gain}` });
      setTimeout(() => toast(`${otherKey === "daily" ? "📅 今日星域" : "🌌 星域"}也獲得 👣 +${o2.gain}（各自計算）`, "good"), 300);
    }
  }
  const C = G.CAT[cat];
  const procrast = C.kind === "procrastinate";
  const builtIn = offline && Account.mode === "cloud" ? "📖 內建故事・" : ""; // AI 這次沒接上：在紀錄上標出來，玩家知道不是壞掉
  const rx = out.school && G.SCHOOL[out.school]; // 流派共鳴
  addLog(r.story, procrast ? "bad" : "good", `${builtIn}${C.icon} ${C.name}・${out.minutes} 分鐘 → 👣 行動點 +${out.gain}${out.healed ? `、💚 +${out.healed} HP` : ""}${rx ? `、${rx.emoji} ${rx.name}共鳴 ${Math.min(3, out.reso)}/3` : ""}`);
  if (out.spawned) addLog(out.spawned === "elite" ? "💀 耍廢太久了……旁邊的星域出現了一隻菁英怪！" : "👾 你拖延的念頭在旁邊的星域化成了怪物……", "bad");
  // 存進本週紀錄（漢堡的一層）
  records.push({ id: Date.now() + "" + Math.floor(Math.random() * 1000), ts: Date.now(), text, cat, minutes: out.minutes, steps: out.gain, story: r.story, detail: out.detail });
  if (PRODUCTIVE.includes(cat)) setTimeout(() => checkOath(true), 0); // 湖畔誓約的進度
  saveRecords();
  if (MODE === "dual") saveAll();
  resetReportForm();
  $("sendBtn").disabled = false;
  closeDrawers(); // 回報完收起抽屜，讓你看到地圖上的通知
  if (out.strike) {
    const before = Object.fromEntries(S.battle.enemies.map((e) => [e.uid, e.hp])), kind = S.battle.kind;
    FX.begin();
    const sr = G.realityStrike(S, target, out.strikeBonus);
    if (sr) return playBattle(sr, before, kind);
    FX.cancel();
  }
  render();
}
// AI 出問題時的提示（同一種問題這次開網頁只提示一次；本機模式本來就沒有 AI，不提示）
const AI_TIMEOUT = 10000;
const AI_MSG = {
  timeout: "AI 說書回應太慢",
  quota: "AI 說書今天太忙了（額度用完）",
  key: "AI 說書的金鑰設定有問題", nokey: "AI 說書還沒設定好",
  network: "AI 說書連不上（網路不穩）", parse: "AI 說書這次講得亂七八糟",
  filtered: "AI 說書不方便改寫這句話",
};
const aiWarned = new Set();
function aiTrouble(code, err) {
  console.warn("[日常星航] AI 說書失敗，改用內建故事：", code, err && err.message, err && err.detail ? err.detail : "");
  if (Account.mode !== "cloud") return;
  if (!navigator.onLine) code = "network";
  const key = AI_MSG[code] ? code : "other";
  if (aiWarned.has(key) && key !== "filtered") return; // 被過濾跟這句話有關，每次都說；其他問題這次開網頁只說一次
  aiWarned.add(key);
  toast(`🤖 ${AI_MSG[key] || "AI 說書暫時連不上"}，這次先用內建故事（行動點照常計算）`, "sys");
}
function mockNarrate(text) {
  const has = (w) => w.some((s) => text.includes(s));
  if (has(["滑手機", "追劇", "不想", "發呆", "拖延", "耍廢", "躺"]))
    return { story: "你盯著發光的魔鏡，腳步停了下來。附近的星霧裡傳來窸窸窣窣的聲音……", xp: 1, hp_change: -3, mood: "procrastinate" };
  if (has(["休息", "吃", "睡", "喝水", "喝了"]))
    return { story: "你在星光下補充體力，傷口慢慢癒合。休息也是冒險的一部分。", xp: 8, hp_change: 10, mood: "rest" };
  if (has(["寫", "讀", "報告", "作業", "工作", "程式", "洗", "掃", "整理", "運動", "跑步", "開始"]))
    return { story: pickOne(["你完成了一項現實試煉，雙腳湧出力量，前方的星路亮了起來。", "你的努力化成星塵，鋪出了一條新的通道！"]), xp: 14 + Math.floor(Math.random() * 11), mood: "productive" };
  return { story: "你踏出了一小步。在這片星域裡，每一步都算數。", xp: 6, mood: "other" };
}

// ================= 回報表單：分類 + 時間 + 預估步數 =================
function initReportForm() {
  $("catChips").innerHTML = G.CATEGORIES.map((c) =>
    `<button type="button" class="cat-chip" data-cat="${c.id}" title="${c.food}"><span class="sw sw-${c.id}"></span>${c.icon} ${c.name}</button>`).join("");
  $("catChips").addEventListener("click", (e) => {
    const b = e.target.closest(".cat-chip"); if (!b) return;
    selCat = selCat === b.dataset.cat ? null : b.dataset.cat; // 再點一次 = 取消，回到自動判斷
    updatePreview();
  });
  $("timeChips").innerHTML = TIME_PRESETS.map((m) => `<button type="button" class="ghost" data-min="${m}">${m >= 60 ? m / 60 + " 小時" : m + " 分"}</button>`).join("");
  $("timeChips").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; $("minutes").value = b.dataset.min; updatePreview(); });
  $("minutes").addEventListener("input", updatePreview);
  $("input").addEventListener("input", updatePreview);
  updatePreview();
}
function resetReportForm() { selCat = null; $("minutes").value = 30; updatePreview(); }
function updatePreview() {
  const m = +$("minutes").value;
  $("minLabel").textContent = m >= 60 ? `${Math.floor(m / 60)} 小時${m % 60 ? ` ${m % 60} 分` : ""}` : `${m} 分鐘`;
  document.querySelectorAll("#catChips .cat-chip").forEach((b) => b.classList.toggle("on", b.dataset.cat === selCat));
  document.querySelectorAll("#timeChips button").forEach((b) => b.classList.toggle("on", +b.dataset.min === m));
  const text = $("input").value.trim();
  const cat = selCat || (text ? G.guessCategory(text) : null);
  const box = $("stepPreview");
  if (!cat) { box.className = "preview"; box.innerHTML = "選一個分類、拉一下時間，這裡會顯示可以拿到幾步。"; return; }
  const C = G.CAT[cat], calc = G.calcSteps(cat, m);
  box.className = "preview" + (C.kind === "procrastinate" ? " bad" : "");
  const rx = C.school && G.SCHOOL[C.school];
  box.innerHTML = `預估 <b>+${calc.steps} 步</b>　${C.icon} ${C.name}${selCat ? "" : "（自動判斷）"}・${$("minLabel").textContent}${rx ? `　🔗 ${rx.emoji} ${rx.name}共鳴` : ""}` +
    `<span class="formula">${esc(calc.detail)}</span>`;
}

// ================= 技能配置 =================
function openLoadout() {
  if (S.battle) return addLog("⚔️ 戰鬥中不能換技能。", "bad");
  $("loadoutModal").classList.add("open"); $("loHint").textContent = ""; renderLoadout();
}
function skillCard(k, p, opts = {}) {
  const s = G.SKILLS[k], have = p.skills.includes(k), on = p.loadout.includes(k);
  const tag = `<span class="rar rar-${s.rarity}">${RAR[s.rarity]}</span>`;
  if (!have) {
    const secret = s.rarity >= 4;
    const tag2 = secret ? tag : tag + schTag(s);
    const why = s.rarity === 6 ? "最高稀有度，不會出現在三選一。據說藏在星域的某個角落……" : `還沒遇見的${RAR[s.rarity]}技能。${s.rarity === 5 ? "只在第二、三層出現，極稀有。" : "第二層以後比較常見。"}菁英和守門 Boss的機率比較高。`;
    return `<div class="sk-card locked" data-r="${s.rarity}"><span class="ico">${secret ? "🔒" : "❔"}</span><span class="nm">${secret ? "？？？" : esc(s.name)} ${tag2}</span><span class="ds">${secret ? why : "還沒學會。打贏戰鬥、開寶箱或在商店買技能卷軸都有機會學到。"}</span></div>`;
  }
  const inner = `<span class="ico">${s.emoji}</span>
      <span class="nm">${esc(s.name)}${lvTag(k)} ${tag}${schTag(s)}${on ? '<span class="cost">✔ 已裝備</span>' : ""}${s.origin ? '<span class="cost origin-free">✦ 不佔技能欄・戰鬥中一直都在</span>' : ""}</span>
      <span class="ds">${esc(s.desc)}${G.skillLv(p, k) > 1 ? `<br><span class="lv-desc">⬆️ Lv${G.skillLv(p, k)}：${esc(G.lvDesc(k, G.skillLv(p, k)))}</span>` : ""}<br><span class="cost">MP ${s.mp}・${cdText(s)}</span></span>`;
  // 星源技能不用裝備：只顯示，不能點
  return opts.static || s.origin ? `<div class="sk-card ${on || s.origin ? "on" : ""}" data-r="${s.rarity}">${inner}</div>` : `<button class="sk-card ${on ? "on" : ""}" data-eq="${k}" data-r="${s.rarity}">${inner}</button>`;
}
function renderLoadout() {
  const p = S.p;
  $("loSlots").textContent = p.slots;
  $("loSlotRow").innerHTML = Array.from({ length: G.BAL.maxSlots }, (_, i) => {
    if (i >= p.slots) return `<div class="lo-slot locked"><span class="ico">🔒</span><span>寶箱可解鎖</span></div>`;
    const id = p.loadout[i];
    if (!id) return `<div class="lo-slot"><span class="ico">＋</span><span>空格</span></div>`;
    const s = G.SKILLS[id];
    return `<div class="lo-slot filled" data-un="${id}" data-r="${s.rarity}" title="點一下卸下"><span class="ico">${s.emoji}</span><span class="nm">${esc(s.name)}${lvTag(id)}</span><span class="sub">MP ${s.mp}・${cdText(s)}</span>${schTag(s)}</div>`;
  }).join("");
  const st = schoolStatus(p.loadout);
  $("loSchools").innerHTML = st.length
    ? st.map((o) => `<div class="sch-row ${o.tier ? "on" : ""}" data-sch="${o.x.id}"><b>${o.x.emoji} ${o.x.name} ×${o.n}</b><span>${o.tier ? `第 ${o.tier === 2 ? "Ⅱ" : "Ⅰ"} 階：${esc(o.x.tiers[o.tier - 1])}` : `再裝 1 個啟動：${esc(o.x.tiers[0])}`}</span></div>`).join("")
    : '<span class="sub">還沒有裝備技能。</span>';
  const all = Object.keys(G.SKILLS).filter((k) => !G.SKILLS[k].basic);
  const owned = all.filter((k) => p.skills.includes(k));
  $("loCount").textContent = `（已學會 ${owned.length} / ${all.length}）`;
  // 依稀有度分組（高的在上面）；超凡、神話還沒學會時名字是 ？？？
  $("loGrid").innerHTML = [6, 5, 4, 3, 2, 1].map((r) => {
    const list = all.filter((k) => G.SKILLS[k].rarity === r).sort((x, y) => (p.skills.includes(y) - p.skills.includes(x)));
    if (!list.length) return "";
    const got = list.filter((k) => p.skills.includes(k)).length;
    return `<div class="lo-sec" data-r="${r}"><span class="rar rar-${r}">${RAR[r]}</span><span class="sub">已學會 ${got} / ${list.length}</span></div>` + list.map((k) => skillCard(k, p)).join("");
  }).join("");
  renderStats(); save();
}

// ================= 漢堡日曆（一天一顆漢堡） =================
let recSort = "time", calMonth = null, selDay = null;
const KEEP_DAYS = 180;
const dayKey = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const keyToDate = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
function pruneRecords() { const keep = Date.now() - KEEP_DAYS * 864e5; records = records.filter((r) => r.ts >= keep); }
// 每日摘要（年度星圖用）：days = { "2026-12-07": { study: 分鐘, ... } }
// 跟伺服器 functions/_lib/rules.js 的 mergeDays 同一套算法：紀錄還在的日子用紀錄重算，更早的日子沿用舊摘要
let days = {};
function mergeDays(oldDays, recs) {
  const fresh = {}; let first = null;
  for (const r of recs) {
    if (!r || !G.CAT[r.cat]) continue;
    const d = dayKey(r.ts); if (first === null || d < first) first = d;
    const o = (fresh[d] = fresh[d] || {}); o[r.cat] = (o[r.cat] || 0) + (+r.minutes || 0);
  }
  const out = {};
  for (const [d, v] of Object.entries(oldDays || {})) if (/^\d{4}-\d{2}-\d{2}$/.test(d) && v && typeof v === "object" && (first === null || d <= first)) out[d] = { ...v };
  for (const [d, o] of Object.entries(fresh)) {
    if (d === first && out[d]) for (const c of Object.keys(o)) out[d][c] = Math.max(out[d][c] || 0, o[c]);
    else out[d] = o;
  }
  const keys = Object.keys(out).sort(); for (const d of keys.slice(0, Math.max(0, keys.length - 400))) delete out[d];
  return out;
}
function saveRecords() { days = mergeDays(days, records); Account.save({ records, days, summary: buildSummary() }); }
const WD = ["日", "一", "二", "三", "四", "五", "六"];
const hhmm = (ts) => { const d = new Date(ts); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} 小時${m % 60 ? ` ${m % 60} 分` : ""}` : `${m} 分`);
const recordsOf = (k) => records.filter((r) => dayKey(r.ts) === k);

function openRecords() {
  pruneRecords();
  const now = new Date();
  calMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  $("recModal").classList.add("open");
  showCalendar();
}
function showCalendar() {
  selDay = null; closeSlice(); stopYear();
  $("calView").hidden = false; $("dayView").hidden = true; $("yearView").hidden = true;
  renderCalendar();
}
function renderCalendar() {
  const y = calMonth.getFullYear(), m = calMonth.getMonth();
  $("calTitle").textContent = `${y} 年 ${m + 1} 月`;
  const first = new Date(y, m, 1), startOffset = (first.getDay() + 6) % 7; // 週一開頭
  const start = new Date(y, m, 1 - startOffset);
  const todayK = dayKey(Date.now());
  let html = "", monthCount = 0, monthMin = 0, days = 0;
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    if (i >= 35 && d.getMonth() !== m) break;
    const k = dayKey(d.getTime()), rs = recordsOf(k).sort((a, b) => a.ts - b.ts);
    const other = d.getMonth() !== m, future = k > todayK;
    if (!other && rs.length) { monthCount += rs.length; monthMin += rs.reduce((a, r) => a + r.minutes, 0); days++; }
    const show = rs.slice(-7); // 盤子上最多畫 7 層
    // 小漢堡的每層厚度也跟時間成正比；整顆太高就等比例縮小，才放得進盤子
    const raw = show.map((r) => Math.max(2, Math.min(16, r.minutes / 24)));
    const scale = Math.min(1, 40 / raw.reduce((a, h) => a + h, 0));
    const layers = show.map((r, j) => ({ r, h: Math.max(2, raw[j] * scale) })).reverse()
      .map(({ r, h }) => `<div class="mb-${r.cat} sw-${r.cat}" style="height:${h.toFixed(1)}px"></div>`).join("");
    const burger = rs.length ? `<div class="mini-burger"><div class="mb-top"></div>${layers}<div class="mb-bot"></div>${rs.length > 7 ? `<span class="mb-more">+${rs.length - 7}</span>` : ""}</div>` : "";
    html += `<button class="cal-cell ${other ? "other" : ""} ${k === todayK ? "today" : ""} ${rs.length ? "has" : ""} ${future ? "future" : ""}" data-day="${k}" ${future ? "disabled" : ""}
      title="${d.getMonth() + 1}/${d.getDate()}：${rs.length} 筆紀錄">
      <span class="cal-date">${d.getDate()}</span><div class="plate">${burger}</div>${rs.length ? `<span class="cal-count">${rs.length} 層</span>` : ""}</button>`;
  }
  $("calGrid").innerHTML = html;
  $("calStats").textContent = monthCount ? `這個月做了 ${days} 天漢堡、共 ${monthCount} 層、${(monthMin / 60).toFixed(1)} 小時` : "這個月還沒有任何漢堡。回報一件現實中的事，今天的盤子上就會出現漢堡！";
  // 示範紀錄只給訪客 / 本機帳號（雲端帳號的紀錄會進好友排行，伺服器也不收補登的舊紀錄）
  $("demoRecBtn").style.display = records.length || (Account.mode === "cloud" && !Account.user.guest) ? "none" : "";
}
// ================= 年度星圖：每天一顆星 =================
// 資料來自每日摘要 days（見 mergeDays），所以超過 180 天、詳細紀錄已經刪掉的日子也畫得出來。
// 排法：從 1 月 1 日在中心開始，沿著螺旋往外繞兩圈到 12 月 31 日。
//   大小、亮度 = 那天滑手機以外的總時間；顏色 = 那天時間最多的分類對應的流派（logic/report.js 的 school）
//   連續兩天都有點亮 → 連一條星座線；只有滑手機的日子是一顆灰暗的小星
let yearShown = new Date().getFullYear(), yearRaf = 0, yearStars = [], yearPin = null, yearDim = null;
const PHONE = "phone";
function catSchoolColor(cat) { const c = G.CAT[cat], x = c && G.SCHOOL[c.school]; return x ? x.color : "#94a3b8"; }
function dayInfo(k) {
  const o = days[k]; if (!o) return null;
  let total = 0, top = null;
  for (const [c, m] of Object.entries(o)) if (c !== PHONE) { total += m; if (!top || m > o[top]) top = c; }
  return { o, total, top, phone: o[PHONE] || 0 };
}
function yearData(y) {
  const n = new Date(y, 1, 29).getMonth() === 1 ? 366 : 365, todayK = dayKey(Date.now()), list = [];
  for (let i = 0; i < n; i++) { const d = new Date(y, 0, 1 + i), k = dayKey(d.getTime()); list.push({ i, k, d, info: dayInfo(k), future: k > todayK, today: k === todayK }); }
  return list;
}
function stopYear() { cancelAnimationFrame(yearRaf); yearRaf = 0; yearPin = null; if ($("yearTip")) $("yearTip").hidden = true; }
function openYear() {
  selDay = null; closeSlice();
  $("calView").hidden = true; $("dayView").hidden = true; $("yearView").hidden = false;
  yearShown = calMonth.getFullYear();
  renderYear(true);
}
function renderYear(animate) {
  stopYear();
  const y = yearShown, list = yearData(y), keys = Object.keys(days).sort();
  const firstY = keys.length ? +keys[0].slice(0, 4) : y;
  $("yearTitle").textContent = `${y} 年`;
  $("yearPrev").disabled = y <= Math.min(firstY, new Date().getFullYear());
  $("yearNext").disabled = y >= new Date().getFullYear();
  // 統計
  const lit = list.filter((s) => s.info && s.info.total > 0);
  const totalMin = lit.reduce((a, s) => a + s.info.total, 0);
  // 休息日（跟 lifeStats 同規則）：前後兩天都點亮、而且前 6 天內沒休息過 → 畫成小月亮，連續不斷
  const litAt = (i) => !!(list[i] && list[i].info && list[i].info.total > 0);
  let lastRest = -99;
  for (let i = 1; i < list.length - 1; i++) if (!litAt(i) && litAt(i - 1) && litAt(i + 1) && i - lastRest >= 7) { list[i].rest = true; lastRest = i; }
  let best = 0, run = 0; for (const s of list) { if (s.info && s.info.total > 0) best = Math.max(best, ++run); else if (!s.future && !s.rest) run = 0; }
  const rests = list.filter((s) => s.rest).length;
  const bySchool = {}; for (const s of lit) for (const [c, m] of Object.entries(s.info.o)) { const sc = G.CAT[c] && G.CAT[c].school; if (sc) bySchool[sc] = (bySchool[sc] || 0) + m; }
  const topSc = Object.entries(bySchool).sort((a, b) => b[1] - a[1])[0];
  const topX = topSc && G.SCHOOL[topSc[0]];
  const statText = lit.length
    ? `這一年點亮了 ${lit.length} 顆星・共 ${(totalMin / 60).toFixed(1)} 小時・最長連續 ${best} 天${rests ? `・🌙 休息 ${rests} 天` : ""}${topX ? `・最常共鳴：${topX.emoji} ${topX.name}` : ""}`
    : "這一年還沒有星星。回報一件現實中的事，今天的位置就會亮起來！";
  $("yearStats").textContent = statText;
  $("yearCanvas").setAttribute("aria-label", `${y} 年的年度星圖。${statText}`);
  $("yearLegend").innerHTML = G.CATEGORIES.filter((c) => c.school).map((c) => { const x = G.SCHOOL[c.school]; return `<span class="chip" data-sch="${x.id}"><i class="year-dot"></i>${c.icon} ${esc(c.name)} → ${x.emoji} ${x.name}</span>`; }).join("")
    + '<span class="chip"><i class="year-dot dim"></i>🥩 只有滑手機</span><span class="chip">🌙 休息日（每 7 天 1 天，連續不會斷）</span>';
  // 畫布大小
  const cv = $("yearCanvas"), wrap = $("yearWrap"), W = Math.max(280, Math.min(760, wrap.clientWidth || 600)), H = Math.min(Math.round(W * 0.82), Math.max(300, innerHeight - 300)); // 整個視窗要放得進螢幕
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px"; yearDim = { W, H, dpr };
  const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.46, N = list.length;
  yearStars = list.map((s) => {
    // 半徑用開根號：內圈、外圈每天的間距差不多，內圈才不會擠成一團（2.5 圈）
    const t = s.i / (N - 1), r = R * Math.sqrt(0.05 + 0.95 * t), a = -Math.PI / 2 + (Math.sqrt(0.05 + 0.95 * t) - Math.sqrt(0.05)) / (1 - Math.sqrt(0.05)) * Math.PI * 5;
    const tot = s.info ? s.info.total : 0;
    return { ...s, x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, a,
      size: tot > 0 ? 1.2 + Math.min(2.8, Math.sqrt(tot / 30) * 0.9) : s.info ? 1.1 : 0.7,
      col: tot > 0 ? catSchoolColor(s.info.top) : "#64748b" };
  });
  const motion = animate && FX.settings.fx !== "off" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const t0 = performance.now(), DUR = 1600;
  const frame = (now) => {
    const p = motion ? Math.min(1, (now - t0) / DUR) : 1;
    drawYear(cv.getContext("2d"), W, H, dpr, y, p);
    yearRaf = p < 1 ? requestAnimationFrame(frame) : 0;
  };
  yearRaf = requestAnimationFrame(frame);
}
function drawYear(g, W, H, dpr, y, p) {
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  // 深空背景 + 固定位置的背景小星（用年份當種子，每次打開都一樣）
  const bg = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.7);
  bg.addColorStop(0, "#1b1640"); bg.addColorStop(1, "#07060f");
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  let seed = y * 9301 + 49297; const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 140; i++) { g.globalAlpha = 0.15 + rnd() * 0.35; g.fillStyle = "#cbd5e1"; g.fillRect(rnd() * W, rnd() * H, 1, 1); }
  g.globalAlpha = 0.07; g.fillStyle = "#fff"; g.font = `900 ${Math.round(W * 0.09)}px sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(y), W / 2, H / 2);
  const shown = Math.floor(p * yearStars.length);
  // 航道（淡淡的螺旋）與月份標籤
  g.globalAlpha = 0.12; g.strokeStyle = "#a5b4fc"; g.lineWidth = 1; g.beginPath();
  yearStars.forEach((s, i) => (i ? g.lineTo(s.x, s.y) : g.moveTo(s.x, s.y))); g.stroke();
  g.globalAlpha = 0.55; g.fillStyle = "#c7d2fe"; g.font = "700 11px sans-serif";
  for (const s of yearStars) if (s.d.getDate() === 1) { const ox = Math.cos(s.a) * 16, oy = Math.sin(s.a) * 16; g.fillText(`${s.d.getMonth() + 1}月`, s.x + ox, s.y + oy); }
  // 星座線：連續兩天都點亮
  g.lineWidth = 1.2;
  for (let i = 1; i < shown; i++) {
    const a = yearStars[i - 1], b = yearStars[i];
    const la = a.info && a.info.total > 0, lb = b.info && b.info.total > 0;
    if (la && lb) { g.globalAlpha = 0.45; g.strokeStyle = b.col; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
    else if ((la && b.rest) || (a.rest && lb)) { g.globalAlpha = 0.35; g.strokeStyle = "#fde68a"; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.setLineDash([]); } // 經過休息日：虛線
  }
  // 星星（不用 lighter 疊加，不然相鄰的光暈會糊成一片白）
  for (let i = 0; i < yearStars.length; i++) {
    const s = yearStars[i];
    if (s.future) { g.globalAlpha = 0.07; g.fillStyle = "#94a3b8"; g.beginPath(); g.arc(s.x, s.y, 0.8, 0, Math.PI * 2); g.fill(); continue; }
    if (i >= shown) continue;
    const fresh = Math.min(1, (shown - i) / 12); // 剛出現的星星從小放大
    if (s.info && s.info.total > 0) {
      const r = s.size * (0.4 + 0.6 * fresh), gl = g.createRadialGradient(s.x, s.y, 0, s.x, s.y, r * 2.6);
      gl.addColorStop(0, s.col); gl.addColorStop(1, "rgba(0,0,0,0)");
      g.globalAlpha = 0.32; g.fillStyle = gl; g.beginPath(); g.arc(s.x, s.y, r * 2.6, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1; g.fillStyle = s.col; g.beginPath(); g.arc(s.x, s.y, r, 0, Math.PI * 2); g.fill();
      if (r > 2.4) { g.fillStyle = "#ffffff"; g.globalAlpha = 0.85; g.beginPath(); g.arc(s.x, s.y, r * 0.35, 0, Math.PI * 2); g.fill(); } // 亮的日子中間有白色星芯
    } else if (s.rest) { // 休息日：小月亮（圓減掉偏一點的圓）
      const r = 3.2 * (0.4 + 0.6 * fresh);
      g.globalAlpha = 0.9; g.fillStyle = "#fde68a"; g.beginPath(); g.arc(s.x, s.y, r, 0, Math.PI * 2); g.arc(s.x + r * 0.55, s.y - r * 0.35, r * 0.85, 0, Math.PI * 2, true); g.fill("evenodd");
    } else { g.globalAlpha = s.info ? 0.45 : 0.18; g.fillStyle = s.info ? "#64748b" : "#94a3b8"; g.beginPath(); g.arc(s.x, s.y, s.size, 0, Math.PI * 2); g.fill(); }
  }
  const td = yearStars.find((s) => s.today);
  if (td && p >= 1) { g.globalAlpha = 0.9; g.strokeStyle = "#fde68a"; g.lineWidth = 1.5; g.beginPath(); g.arc(td.x, td.y, 9, 0, Math.PI * 2); g.stroke(); }
  if (yearPin) { g.globalAlpha = 1; g.strokeStyle = "#ffffff"; g.lineWidth = 1.5; g.beginPath(); g.arc(yearPin.x, yearPin.y, 11, 0, Math.PI * 2); g.stroke(); }
  g.globalAlpha = 1;
}
function yearStarAt(ev) {
  const r = $("yearCanvas").getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
  let best = null, bd = 14 * 14;
  for (const s of yearStars) { if (s.future) continue; const d = (s.x - x) ** 2 + (s.y - y) ** 2; if (d < bd) { bd = d; best = s; } }
  return best;
}
function showYearTip(s, pinned) {
  const tip = $("yearTip");
  if (!s) { tip.hidden = true; return; }
  const parts = s.info ? G.CATEGORIES.filter((c) => s.info.o[c.id]).map((c) => `${c.icon} ${esc(c.name)} ${fmtMin(s.info.o[c.id])}`) : [];
  const hasDetail = records.some((r) => dayKey(r.ts) === s.k);
  tip.innerHTML = `<b>${s.d.getMonth() + 1} 月 ${s.d.getDate()} 日（週${WD[s.d.getDay()]}）</b>` +
    (parts.length ? `<div>${parts.join("<br>")}</div>` : (s.rest ? "<div class=\"sub\">🌙 休息日：前後都有回報，連續沒有中斷。</div>" : "<div class=\"sub\">這天沒有回報，休息也很好。</div>")) +
    (pinned && hasDetail ? `<button class="ghost" data-yday="${s.k}">🍔 看這天的漢堡</button>` : pinned && parts.length ? '<div class="sub">詳細紀錄只保留 180 天，這裡只剩摘要。</div>' : "");
  tip.hidden = false;
  const wr = $("yearWrap").getBoundingClientRect(), cr = $("yearCanvas").getBoundingClientRect();
  const left = Math.min(cr.left - wr.left + s.x + 14, wr.width - 220), top = Math.max(4, cr.top - wr.top + s.y - 20);
  tip.style.left = Math.max(4, left) + "px"; tip.style.top = top + "px";
}
function exportYear() {
  stopYear(); renderYear(false);
  const cv = $("yearCanvas"), g = cv.getContext("2d"), W = parseFloat(cv.style.width);
  requestAnimationFrame(() => {
    g.globalAlpha = 0.9; g.fillStyle = "#e0e7ff"; g.font = "800 14px sans-serif"; g.textAlign = "left"; g.textBaseline = "alphabetic";
    g.fillText(`🚀 日常星航・${yearShown} 年度星圖`, 12, 22);
    g.font = "12px sans-serif"; g.globalAlpha = 0.7; g.fillText($("yearStats").textContent.slice(0, Math.floor(W / 11)), 12, parseFloat(cv.style.height) - 12);
    cv.toBlob((b) => { if (!b) return; const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `日常星航-年度星圖-${yearShown}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); renderYear(false); }, "image/png");
  });
}
function openDay(k) {
  selDay = k; closeSlice(); stopYear();
  $("calView").hidden = true; $("dayView").hidden = false; $("yearView").hidden = true;
  const d = keyToDate(k);
  $("dayTitle").textContent = `${d.getMonth() + 1} 月 ${d.getDate()} 日（週${WD[d.getDay()]}）的漢堡${k === dayKey(Date.now()) ? "・今天" : ""}`;
  $("dayNext").disabled = k >= dayKey(Date.now());
  renderBurger();
}
function shiftDay(n) {
  const d = keyToDate(selDay); d.setDate(d.getDate() + n);
  const k = dayKey(d.getTime());
  if (k > dayKey(Date.now())) return;
  calMonth = new Date(d.getFullYear(), d.getMonth(), 1);
  openDay(k);
}
function sortedRecords() {
  const order = Object.fromEntries(G.CATEGORIES.map((c, i) => [c.id, i]));
  const list = recordsOf(selDay);
  if (recSort === "cat") list.sort((a, b) => order[a.cat] - order[b.cat] || a.ts - b.ts);
  else list.sort((a, b) => a.ts - b.ts);
  return list; // 第一筆在最下面（最先掉下來）
}
// 每一層料的厚度 = 花的時間（線性）：1 小時 30px、4 小時 66px、10 小時 138px（最少 24px，字才放得下）
const layerHeight = (min, cat) => Math.max(24, Math.min(140, Math.round(18 + min * 0.2))) + (cat === "study" ? 16 : 0); // 起司多 16px 給滴下來的部分
// 把一串紀錄疊成漢堡的 HTML（第一筆在最下面，最先掉下來）；日曆的單日漢堡和結算畫面共用
function burgerHTML(list, o = {}) {
  const n = list.length, k = o.scale || 1;
  // 掉落順序：下層麵包 → 第 1 筆 → … → 第 n 筆 → 上層麵包；層數多時加快，整體約 2.5 秒內疊完
  const gap = Math.max(45, Math.min(120, 2400 / Math.max(1, n + 2)));
  const rot = () => `${Math.round(Math.random() * 16 - 8)}deg`;
  let html = `<div class="layer bun bun-top" style="--d:${(n + 1) * gap}ms;--r:${rot()};z-index:${n + 3}"></div>`;
  if (!n) html += `<div class="rec-empty">${o.empty || "這一天沒有任何紀錄。"}</div>`;
  for (let i = n - 1; i >= 0; i--) {
    const r = list[i], C = G.CAT[r.cat] || G.CAT.other;
    const short = r.text.length > 13 ? r.text.slice(0, 13) + "…" : r.text;
    const when = o.showDate ? `${new Date(r.ts).getMonth() + 1}/${new Date(r.ts).getDate()} ${hhmm(r.ts)}` : hhmm(r.ts);
    html += `<div class="layer ing-${r.cat}" ${o.clickable === false ? "" : `data-id="${r.id}"`} style="--d:${(i + 1) * gap}ms;--r:${rot()};z-index:${i + 2};height:${Math.max(22, Math.round(layerHeight(r.minutes, r.cat) * k))}px" title="${esc(r.text)}">
      <span class="lt">${C.icon} ${esc(short)}・${fmtMin(r.minutes)}・${when}</span></div>`;
  }
  html += `<div class="layer bun bun-bottom" style="--d:0ms;z-index:1"></div>`;
  return html;
}
function renderBurger() {
  $("sortBtn").textContent = recSort === "time" ? "排序：依時間 ⏱️" : "排序：依分類 🏷️";
  const list = sortedRecords();
  const n = list.length;
  $("burger").innerHTML = burgerHTML(list, { empty: `這一天沒有任何紀錄。<br>${selDay === dayKey(Date.now()) ? "回報一件現實中的事，漢堡就會多一層！" : "空盤子也是一種休息 🍽️"}` });
  $("burgerWrap").scrollTop = 0;
  const totalMin = list.reduce((a, r) => a + r.minutes, 0), totalSteps = list.reduce((a, r) => a + (r.steps || 0), 0);
  $("recStats").innerHTML = `<div><b>${n}</b><span>層</span></div><div><b>${(totalMin / 60).toFixed(1)}</b><span>小時</span></div><div><b>${totalSteps}</b><span>獲得步數</span></div>`;
  $("recLegend").innerHTML = G.CATEGORIES.map((c) => {
    const rs = list.filter((r) => r.cat === c.id);
    return `<div class="legend-item"><span class="sw sw-${c.id}"></span>${c.icon} ${c.name}<span class="sub">＝${c.food}</span>
      <span class="cnt">${rs.length} 層・${fmtMin(rs.reduce((a, r) => a + r.minutes, 0))}</span></div>`;
  }).join("");
}
let sliceId = null;
function openSlice(id) {
  const r = records.find((x) => x.id === id); if (!r) return;
  const C = G.CAT[r.cat] || G.CAT.other;
  sliceId = id;
  // 每次都重新產生元素，切片動畫才會重新播放
  $("sliceWrap").innerHTML = `<div class="slice top-${r.cat}"><div class="slice-inner">
      <div class="s-ico">${C.icon}</div>
      <div class="s-cat">${C.name}（${C.food}）</div>
      <div class="s-text">${esc(r.text)}</div>
      <div class="s-meta">⏱️ ${fmtMin(r.minutes)}・👣 +${r.steps || 0} 步・${hhmm(r.ts)}</div>
      ${r.story ? `<div class="s-story">${esc(r.story)}</div>` : ""}
      ${r.detail ? `<div class="s-formula">${esc(r.detail)}</div>` : ""}
      <div class="s-btns"><button class="ghost" data-act="close">返回漢堡</button><button class="ghost" data-act="del">🗑️ 刪除這層</button></div>
    </div></div><div class="slice-knife"></div>`;
  $("sliceLayer").classList.add("open");
}
function closeSlice() { $("sliceLayer").classList.remove("open"); }
function addDemoRecords() {
  const pool = [
    ["寫資料結構作業", "study", 90], ["洗碗＋擦桌子", "chores", 20], ["滑 IG 停不下來", "phone", 60], ["去操場跑步", "exercise", 40],
    ["跟室友吃宵夜", "social", 60], ["午睡", "rest", 30], ["準備專題簡報", "study", 180], ["追劇三集", "phone", 150],
    ["整理房間", "chores", 45], ["打籃球", "exercise", 60], ["背英文單字", "study", 30], ["整理筆記", "other", 25],
    ["圖書館讀書", "study", 240], ["吃午餐", "rest", 40], ["打電話給家人", "social", 20], ["玩手遊", "phone", 90],
  ];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  for (let back = 13; back >= 0; back--) {
    const n = 2 + Math.floor(Math.random() * 4);
    for (let j = 0; j < n; j++) {
      const [text, cat, min] = pool[Math.floor(Math.random() * pool.length)];
      let ts = today.getTime() - back * 864e5 + (8 + Math.round((j * 14) / n)) * 36e5 + Math.floor(Math.random() * 40) * 6e4;
      if (ts > Date.now()) ts = Date.now() - (n - j) * 6e4;
      const calc = G.calcSteps(cat, min);
      records.push({ id: `demo${back}-${j}-${ts}`, ts, text, cat, minutes: min, steps: calc.steps, story: "", detail: calc.detail });
    }
  }
  saveRecords(); renderCalendar();
}

// ================= 自動模擬 =================
function runSim() {
  const n = 300;
  $("simN").textContent = n;
  $("simResult").textContent = "🤖 AI 正在努力打怪中……";
  $("simModal").classList.add("open");
  setTimeout(() => {
    const smart = G.simulate(n, { policy: "smart" });
    const spam = G.simulate(n, { policy: "spam" });
    const keys = Object.keys(smart).filter((k) => !k.startsWith("_") && k !== "局數");
    const cls = (k, v, other) => (k === "當日通關率" || k === "戰鬥勝率") ? (parseFloat(v) >= parseFloat(other) ? "good" : "bad") : "";
    $("simResult").innerHTML = `<table>
      <tr><th></th><th>🧠 會用技能的 AI</th><th>🔨 只按攻擊的 AI</th></tr>
      ${keys.map((k) => `<tr><th>${k}</th><td class="${cls(k, smart[k], spam[k])}">${smart[k]}</td><td class="${cls(k, spam[k], smart[k])}">${spam[k]}</td></tr>`).join("")}
    </table>
    <p class="sub" style="margin-top:10px">通關 = 一天之內（${G.BAL.dayReports} 次現實回報）打倒拖延巨龍。兩種 AI 都會動態難度，差別只在戰鬥打法。</p>`;
  }, 60);
}

// ================= 事件綁定 =================
$("board").addEventListener("click", (e) => { const g = e.target.closest(".hex"); if (g) clickHex(g.dataset.k); });
// 鍵盤：Tab 選相鄰的格子，Enter 或空白鍵移動；移動後焦點跳到新的相鄰格子，可以一直用鍵盤玩
$("board").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const g = e.target.closest(".hex"); if (!g) return;
  e.preventDefault(); clickHex(g.dataset.k);
  requestAnimationFrame(() => { const n = document.querySelector("#board .hex[tabindex]"); if (n && !busy()) n.focus(); });
});
$("board").addEventListener("focusin", (e) => { const g = e.target.closest(".hex"); if (g) g.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); });
$("board").addEventListener("mouseover", (e) => {
  const g = e.target.closest(".hex"); if (!g) return;
  if (g.classList.contains("fog")) { $("hoverInfo").textContent = "？ 未探索區域：再靠近一點才看得清楚。傳送門也可能藏在這裡。"; return; }
  const c = S.map.cells[g.dataset.k], t = G.TYPES[c.type];
  $("hoverInfo").textContent = `${t.icon} ${t.name}：${t.desc}${c.done && c.type !== "start" ? "（已完成）" : ""}`;
});
$("enemies").addEventListener("click", (e) => {
  const el = e.target.closest(".enemy"); if (!el || !S.battle) return;
  const uid = +el.dataset.uid;
  const valid = G.validTargets(S, "strike").map((x) => x.uid);
  if (!valid.includes(uid)) {
    const en = S.battle.enemies.find((x) => x.uid === uid);
    $("bHint").textContent = en && en.alive ? "🗿 石像正在嘲諷，攻擊和重擊只能打它！（火球不受影響）" : "";
    return;
  }
  target = uid; renderBattle();
});
$("enemies").addEventListener("keydown", (e) => { // 鍵盤：Enter 或空白鍵把這隻怪設成目標
  if (e.key !== "Enter" && e.key !== " ") return;
  const el = e.target.closest(".enemy"); if (!el) return;
  e.preventDefault(); el.click();
  requestAnimationFrame(() => { const n = document.querySelector(`#enemies .enemy[data-uid="${el.dataset.uid}"]`); if (n) n.focus(); });
});
// Esc 關掉「看看就好」的視窗（戰鬥、三選一、事件、禁書庫這些要做決定的不會被關掉）
const ESC_CLOSE = ["noteModal", "originModal", "simModal", "settingsModal", "infoModal", "loadoutModal", "recModal", "friendsModal"];
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const open = ESC_CLOSE.filter((id) => $(id) && $(id).classList.contains("open"));
  if (!open.length) return;
  $(open[open.length - 1]).classList.remove("open"); render();
});
$("skillRow").addEventListener("click", (e) => { const b = e.target.closest(".skill"); if (b && !b.disabled) useSkill(b.dataset.skill); });
$("bPotion").onclick = () => { if (FX.busy) return; const m = G.usePotion(S); if (m) { FX.potion(30); render(); } };
$("bFlee").onclick = () => { if (FX.busy) return; if (S.sandbox && !S.practice && typeof endSandbox === "function") return endSandbox(); const kind = S.battle && S.battle.kind; const m = G.flee(S); if (m) { FX.sound("dodge"); addLog(m); eggBattleEnd({ result: "flee" }, kind); render(); } };
$("upGrid").addEventListener("click", (e) => {
  const b = e.target.closest(".up-card"); if (!b) return;
  const nextFloor = S.afterUpgrade === "nextFloor";
  const msg = G.chooseUpgrade(S, b.dataset.up);
  if (msg) { addLog(msg, "sys"); FX.sound(nextFloor ? "portal" : "levelup"); }
  if (nextFloor) checkOath(false);
  render();
});
$("potionBtn").onclick = () => { const m = G.usePotion(S); addLog(m || "🧪 現在不需要（或沒有）藥水。", m ? "good" : ""); render(); };
document.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT" || !S || !S.battle || S.pendingUpgrade) return;
  const list = G.usableSkills(S), i = ["1", "2", "3", "4", "5", "6", "7", "8"].indexOf(e.key);
  if (i >= 0 && list[i]) { e.preventDefault(); useSkill(list[i]); }
});
$("form").addEventListener("submit", (e) => { e.preventDefault(); const v = $("input").value; $("input").value = ""; $("input").blur(); report(v); });
QUICK.forEach((q) => {
  const b = document.createElement("button"); b.className = "ghost"; b.type = "button";
  b.textContent = `${G.CAT[q.cat].icon} ${q.text}・${q.min}分`;
  b.onclick = () => report(q.text, q.cat, q.min);
  $("quick").appendChild(b);
});
initReportForm();
$("recBtn").onclick = openRecords;
$("recBtn2").onclick = openRecords;
$("recClose").onclick = () => { stopYear(); $("recModal").classList.remove("open"); };
$("sortBtn").onclick = () => { recSort = recSort === "time" ? "cat" : "time"; renderBurger(); };
$("calPrev").onclick = () => { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1); renderCalendar(); };
$("calNext").onclick = () => { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1); renderCalendar(); };
$("calToday").onclick = () => { const n = new Date(); calMonth = new Date(n.getFullYear(), n.getMonth(), 1); renderCalendar(); };
$("calGrid").addEventListener("click", (e) => { const c = e.target.closest(".cal-cell"); if (c && !c.disabled) openDay(c.dataset.day); });
$("backCal").onclick = () => { calMonth = new Date(keyToDate(selDay).getFullYear(), keyToDate(selDay).getMonth(), 1); showCalendar(); };
$("dayPrev").onclick = () => shiftDay(-1);
$("dayNext").onclick = () => shiftDay(1);
$("loadoutBtn").onclick = openLoadout;
$("settingsBtn").onclick = () => FX.openSettings();
$("bSettings").onclick = () => FX.openSettings();
$("infoBtn").onclick = () => openInfo("up");
$("loInfo").onclick = () => openInfo("rar");
$("upgList").addEventListener("click", (e) => { if (e.target.closest("[data-info]")) openInfo("up"); });
$("infoClose").onclick = () => $("infoModal").classList.remove("open");
$("infoTabs").addEventListener("click", (e) => { const b = e.target.closest("button[data-tab]"); if (b) { infoTab = b.dataset.tab; renderInfo(); } });
$("infoBody").addEventListener("click", (e) => { if (e.target.closest("#infoToLoadout")) { $("infoModal").classList.remove("open"); openLoadout(); } });
$("loClose").onclick = () => $("loadoutModal").classList.remove("open");
$("loSlotRow").addEventListener("click", (e) => {
  const el = e.target.closest("[data-un]"); if (!el) return;
  const r = G.unequip(S, el.dataset.un); $("loHint").textContent = r.error || ""; renderLoadout();
});
$("loGrid").addEventListener("click", (e) => {
  const el = e.target.closest("[data-eq]"); if (!el) return;
  const id = el.dataset.eq;
  const r = S.p.loadout.includes(id) ? G.unequip(S, id) : G.equip(S, id);
  $("loHint").textContent = r.error ? "⚠️ " + r.error : ""; renderLoadout();
});
$("demoRecBtn").onclick = addDemoRecords;
// 年度星圖
$("yearBtn").onclick = openYear;
$("yearBack").onclick = showCalendar;
$("yearPrev").onclick = () => { yearShown--; renderYear(true); };
$("yearNext").onclick = () => { yearShown++; renderYear(true); };
$("yearPng").onclick = exportYear;
$("yearCanvas").addEventListener("pointermove", (e) => { if (!yearPin && e.pointerType === "mouse") showYearTip(yearStarAt(e), false); });
$("yearCanvas").addEventListener("pointerleave", () => { if (!yearPin) $("yearTip").hidden = true; });
$("yearCanvas").addEventListener("click", (e) => { const s = yearStarAt(e); yearPin = s; showYearTip(s, true); if (!yearRaf && yearDim) drawYear($("yearCanvas").getContext("2d"), yearDim.W, yearDim.H, yearDim.dpr, yearShown, 1); });
$("yearTip").addEventListener("click", (e) => { const b = e.target.closest("button[data-yday]"); if (!b) return; const d = keyToDate(b.dataset.yday); calMonth = new Date(d.getFullYear(), d.getMonth(), 1); openDay(b.dataset.yday); });
$("sliceLayer").addEventListener("click", (e) => {
  if (e.target.id === "sliceLayer") return closeSlice();
  const b = e.target.closest("button[data-act]"); if (!b) return;
  if (b.dataset.act === "del") { records = records.filter((x) => x.id !== sliceId); saveRecords(); closeSlice(); renderBurger(); }
  else closeSlice();
});
$("burger").addEventListener("click", (e) => { const l = e.target.closest(".layer[data-id]"); if (l) openSlice(l.dataset.id); });
const adminOnly = () => typeof isAdminUser === "function" && isAdminUser();
$("demoBtn").onclick = () => {
  if (!adminOnly()) return toast("⚡ Demo 步數只有管理員能用", "bad");
  if (S.sandbox) return toast("🛠️ 試打中不能加步數，先結束試打吧。", "bad");
  S.steps += 10; addLog("⚡ Demo（管理員）：行動點 +10", "sys"); render(); save();
};
$("simBtn").onclick = () => { if (adminOnly()) runSim(); };
$("simClose").onclick = () => $("simModal").classList.remove("open");
// ================= 開新地圖、切換地圖 =================
function intro() {
  addLog(`🔷 ${Account.user.profile.nickname}，你站在「${G.FLOORS[0].name}」的起點。穿過三層星域，最深處是拖延巨龍的巢穴。`, "sys");
  addLog("🌫️ 傳送門藏在星霧裡，沒有人知道在哪。往外探索，靠近時你會感覺到它。", "sys");
  addLog(active === "world" ? "🌌 星域的進度會一直保留，不用一天打完。每天回報做了什麼，慢慢推進、累積破關次數！" : "📅 今日星域每天換一張新地圖，大家走的是同一張，看看今天能走多遠！", "sys");
}
// 星域：每一輪一張地圖（同一輪的大家地圖一樣，方便跟好友比較），破關次數和剩下的行動點會帶到下一輪
function newWorld(run = 1, carry = {}) {
  const g = G.newGame(`world-run-${run}`);
  g.kind = "world"; g.run = run; g.clears = carry.clears || 0;
  g.eclipseBest = carry.eclipseBest ?? (GAMES.world ? GAMES.world.eclipseBest ?? -1 : -1); // 破過的最高星蝕等級（-1 = 還沒破關過）
  g.eclipse = Math.max(0, Math.min(G.MAX_ECLIPSE, carry.eclipse || 0, g.eclipseBest + 1));
  g.p.gold += 15 * g.eclipse; // 星蝕獎勵：開局金幣
  if (carry.steps != null) g.steps = carry.steps;
  g.legacy = carry.legacy || (GAMES.world && GAMES.world.legacy) || []; // 星源技能（彩蛋）會一直帶著
  g.oath = carry.oath || (GAMES.world && GAMES.world.oath) || null;
  for (const id of g.legacy) if (!g.p.skills.includes(id)) g.p.skills.push(id);
  return g;
}
function newDaily() {
  const g = G.newGame("daily-" + todayStr()); g.kind = "daily"; g.date = todayStr();
  for (const id of legacyList()) if (!g.p.skills.includes(id)) g.p.skills.push(id);
  return g;
}
// 今日星域過了午夜就換新的
function ensureDaily() {
  if (MODE !== "dual") return;
  if (GAMES.daily && GAMES.daily.date === todayStr()) return;
  const wasActive = active === "daily";
  GAMES.daily = newDaily();
  if (wasActive) { S = GAMES.daily; intro(); }
  else GAMES.daily.log.push({ text: "📅 新的一天，新的今日星域！", kind: "sys" });
}
function switchTo(key) {
  if (!GAMES[key] || key === active) return;
  stopWalk(); target = null;
  save();
  active = key; S = GAMES[key];
  if (typeof sandbox !== "undefined") sandbox = null; // 管理員試打中切換星域：試打直接作廢
  if (key === "daily") ensureDaily(); else checkOath(false);
  eggSync();
  $("winModal").classList.remove("open");
  drawLog(); render();
  toast(key === "daily" ? "📅 切換到今日星域" : `🌌 切換到星域（第 ${S.run || 1} 輪）`, "sys");
}
function seedLabel() {
  if (active === "daily") return `📅 今日星域 ${S.date || todayStr()}（今天大家走同一張地圖，明天換新的）${S.won ? "・今日已破關 🎉" : ""}`;
  return `🌌 星域・第 ${S.run || 1} 輪${G.eclipseOf(S) ? `・🌑 ${G.ECLIPSE[G.eclipseOf(S)].name}` : ""}・累計破關 ${S.clears || 0} 次（進度會一直保留，每天回報慢慢推進）`;
}
function renderModeUI() {
  $("modeTabs").hidden = MODE !== "dual";
  if (MODE === "dual" && GAMES.daily && GAMES.world) {
    $("tabDaily").innerHTML = `📅 今日星域<small>第 ${GAMES.daily.floor + 1} 層・<span class="st">👣 ${GAMES.daily.steps}</span>${GAMES.daily.won ? "・已破關" : ""}</small>`;
    $("tabWorld").innerHTML = `🌌 星域<small>第 ${GAMES.world.run || 1} 輪・第 ${GAMES.world.floor + 1} 層・<span class="st">👣 ${GAMES.world.steps}</span></small>`;
    $("tabDaily").classList.toggle("on", active === "daily");
    $("tabWorld").classList.toggle("on", active === "world");
  }
  $("restartBtn").hidden = active !== "world";
}
$("modeTabs").addEventListener("click", (e) => { const b = e.target.closest("button[data-mode]"); if (b) switchTo(b.dataset.mode); });
$("restartBtn").onclick = () => {
  if (!confirm("確定要放棄這一輪，從第一層重新開始嗎？\n（不算破關，剩下的行動點會保留）")) return;
  stopWalk(); target = null;
  GAMES.world = newWorld(S.run || 1, { clears: S.clears, steps: S.steps, legacy: S.legacy, oath: S.oath, eclipse: S.eclipse, eclipseBest: S.eclipseBest });
  S = GAMES.world; eggSync(); checkOath(false); intro(); render();
};
$("againBtn").onclick = () => {
  $("winModal").classList.remove("open");
  if (active === "world") {
    stopWalk(); target = null;
    GAMES.world = newWorld((S.run || 1) + 1, { clears: S.clears, steps: S.steps, legacy: S.legacy, oath: S.oath, eclipse: nextEclipse, eclipseBest: S.eclipseBest });
    if (S.eclipse) addLog(`🌑 ${G.ECLIPSE[S.eclipse].name}：${G.ECLIPSE.slice(1, S.eclipse + 1).map((e) => e.desc).join("；")}`, "bad");
    S = GAMES.world; eggSync(); checkOath(false); intro(); render();
  } else { S.winSeen = true; switchTo("world"); }
};

// ================= 好友 =================
async function openFriends() {
  $("friendsModal").classList.add("open");
  if (!Account.friends.available()) {
    $("frTable").innerHTML = ""; $("frPending").innerHTML = "";
    $("frMsg").textContent = "訪客不能加好友，先登入或建立帳號吧！"; return;
  }
  $("frNote").textContent = Account.mode === "cloud"
    ? "雙方都同意才會成為好友，只有好友看得到彼此的進度。"
    : "💻 目前是本機帳號：只能跟這台電腦上的其他本機帳號互加（部署到 Cloudflare 後就能加全世界的朋友）。";
  await loadFriends();
}
async function loadFriends() {
  $("frTable").innerHTML = '<tr><td class="sub">讀取中……</td></tr>';
  let data;
  try { data = await Account.friends.list(); } catch (e) {
    $("frTable").innerHTML = ""; $("frPending").innerHTML = "";
    $("frMsg").textContent = "⚠️ " + e.message;
    if (e.expired) $("frTable").innerHTML = '<tr><td><button class="relogin-btn" data-relogin>🔑 重新登入</button></td></tr>';
    return;
  }
  const u = Account.user;
  // 邀請
  const who = (x, btns, noPhoto) => `<div class="who"><span class="av">${Account.avatarHTML(x.profile, x.username, { noPhoto })}</span><b>${esc(x.profile ? x.profile.nickname : x.username)}</b><span class="sub">@${esc(x.username)}</span><div class="btns">${btns}</div></div>`;
  let pend = "";
  if (data.incoming.length) pend += `<div class="fr-pending"><b>📨 好友邀請</b>${data.incoming.map((x) => who(x, `<button data-fr="accept" data-u="${esc(x.username)}">接受</button><button class="ghost" data-fr="decline" data-u="${esc(x.username)}">拒絕</button>`)).join("")}</div>`;
  if (data.outgoing.length) pend += `<div class="fr-pending"><b>⏳ 等待對方接受</b>${data.outgoing.map((x) => who(x, `<button class="ghost" data-fr="cancel" data-u="${esc(x.username)}">收回</button>`, true)).join("")}</div>`;
  $("frPending").innerHTML = pend;
  // 排行：自己 + 好友
  const mine = { username: u.username, profile: u.profile, summary: buildSummary(), me: true };
  const rows = [mine, ...data.friends].map((f) => {
    const s = f.summary || {}, life = s.life || {};
    // 好友玩的是另一個版本時，也拿他那邊的星域進度來比（兩個版本的星域規則一樣）
    const w = MODE === "dual" ? (s.v2 && s.v2.world) || s.v1 || null : s.v1 || (s.v2 && s.v2.world) || null;
    const d = MODE === "dual" && s.v2 && s.v2.daily && s.v2.daily.date === todayStr() ? s.v2.daily : null;
    const eg = (s.v2 && s.v2.eggs) || {};
    const badges = (s.admin || (f.me && Account.user && Account.user.admin) ? '<span class="egg-badge admin" title="管理員帳號：可以用 Demo 步數">🛠️</span>' : "") + (eg.umbra ? '<span class="egg-badge umbra" title="星源技能：我即是暗影">🌑</span>' : "") + (eg.oath ? '<span class="egg-badge oath" title="星源技能：星誓爆裂">🌠</span>' : "");
    return { f, life, w, d, badges };
  });
  rows.sort((a, b) => (b.w ? b.w.clears : -1) - (a.w ? a.w.clears : -1) || (b.w ? b.w.floor * 100 + b.w.explored : 0) - (a.w ? a.w.floor * 100 + a.w.explored : 0) || (b.life.weekMin || 0) - (a.life.weekMin || 0));
  const h = (m) => (m ? (m / 60).toFixed(1) + " 小時" : "—");
  const dailyCols = MODE === "dual";
  $("frTable").innerHTML = `<tr><th>#</th><th style="text-align:left">冒險者</th><th>🏆 破關</th><th>🌌 星域進度</th>${dailyCols ? "<th>📅 今日星域</th>" : ""}<th>⏱️ 今天</th><th>🍔 本週</th><th>🔥 連續</th><th></th></tr>` +
    rows.map((r, i) => `<tr class="${r.f.me ? "me" : ""}">
      <td class="rank">${i + 1}</td>
      <td class="name"><span class="av">${Account.avatarHTML(r.f.profile, r.f.username)}</span><b>${esc(r.f.profile ? r.f.profile.nickname : r.f.username)}</b>${r.badges}${r.f.me ? "（你）" : ""} <span class="sub">@${esc(r.f.username)}</span></td>
      <td><b>${r.w ? r.w.clears : "—"}</b>${r.w && r.w.eclipse > 0 ? `<small class="ec-badge" title="破過的最高星蝕等級">🌑${ROMAN[Math.min(5, r.w.eclipse)]}</small>` : ""}</td>
      <td>${r.w ? `第 ${r.w.run} 輪・第 ${r.w.floor} 層` : "—"}</td>
      ${dailyCols ? `<td>${r.d ? `第 ${r.d.floor} 層・探索 ${r.d.explored} 格${r.d.won ? "・🎉" : ""}` : "今天還沒玩"}</td>` : ""}
      <td>${h(r.life.todayMin)}</td>
      <td>${r.life.weekLayers ? `${r.life.weekLayers} 層・${h(r.life.weekMin)}` : "—"}</td>
      <td>${r.life.streak ? r.life.streak + " 天" : "—"}</td>
      <td>${r.f.me ? "" : `<button class="x" data-fr="remove" data-u="${esc(r.f.username)}" title="刪除好友">✕</button>`}</td>
    </tr>`).join("") +
    (data.friends.length ? "" : `<tr><td colspan="9" class="sub" style="padding:14px">還沒有好友。在上面輸入朋友的帳號送出邀請吧！</td></tr>`);
}
$("friendsBtn").onclick = openFriends;
$("frClose").onclick = () => $("friendsModal").classList.remove("open");
$("frRefresh").onclick = loadFriends;
$("frAdd").addEventListener("submit", async (e) => {
  e.preventDefault();
  try { const r = await Account.friends.act("request", $("frUser").value); $("frMsg").textContent = "✅ " + r.message; $("frUser").value = ""; loadFriends(); }
  catch (err) { $("frMsg").textContent = "⚠️ " + err.message; }
});
$("friendsModal").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-fr]"); if (!b) return;
  if (b.dataset.fr === "remove" && !confirm(`確定要刪除好友 @${b.dataset.u} 嗎？`)) return;
  try { const r = await Account.friends.act(b.dataset.fr, b.dataset.u); $("frMsg").textContent = "✅ " + r.message; loadFriends(); }
  catch (err) { $("frMsg").textContent = "⚠️ " + err.message; }
});

$("openReport").onclick = () => openDrawer("reportDrawer");
$("openLog").onclick = () => openDrawer("logDrawer");
$("edgeReport").onclick = () => openDrawer("reportDrawer");
$("drawerMask").onclick = () => closeDrawers();
document.querySelectorAll(".drawer [data-close]").forEach((b) => (b.onclick = () => closeDrawers()));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawers(); });

// ================= 帳號 =================
function renderMe() {
  const u = Account.user; if (!u) return;
  const admin = typeof isAdminUser === "function" && isAdminUser(); // 管理員才看得到 Demo、自動模擬（admin.js）
  $("demoBtn").hidden = !admin; $("simBtn").hidden = !admin;
  const p = u.profile, g = Account.genderLabel(p);
  $("meAvatar").innerHTML = Account.avatarHTML(p, u.username);
  $("meName").textContent = p.nickname;
  $("meSub").textContent = u.guest ? "訪客（資料只存在這台電腦）" : `@${u.username}${g ? "・" + g : ""}・${Account.mode === "cloud" ? "☁️ 雲端同步" : "💻 本機帳號"}`;
  $("logoutBtn").textContent = u.guest ? "登入" : "登出";
  $("bAvatar").innerHTML = Account.avatarHTML(p, u.username);
  mapPhotoBroken = false;
}
$("editMeBtn").onclick = () => Account.editProfile();
$("logoutBtn").onclick = () => Account.logout();
Account.onProfile = () => { renderMe(); render(); addLog(`✏️ 角色已更新：${myAvatar()} ${Account.user.profile.nickname}`, "sys"); };
Account.onSync = (ok, msg) => { if (!ok) toast("☁️ 雲端同步失敗：" + msg + "（資料先存在這台電腦）", "bad"); };
// 登入失效：畫面最上面留一條提示（不會自己消失），按一下重新登入；進度已經先存在這台電腦
Account.onExpired = () => {
  if (document.getElementById("expiredBar")) return;
  const bar = document.createElement("div");
  bar.id = "expiredBar"; bar.className = "expired-bar"; bar.setAttribute("role", "alert");
  bar.innerHTML = '🔒 登入已失效（可能在別的裝置改了密碼、重設了密碼，或按了「登出所有裝置」）。<button class="relogin-btn" data-relogin>重新登入</button>';
  document.body.appendChild(bar);
};
document.addEventListener("click", (e) => { if (e.target.closest("[data-relogin]")) Account.logout(); });
// 伺服器發現不合理的存檔（例如用主控台改數值），已經在雲端修正；重新整理後會套用雲端版本
let adjustWarned = false;
Account.onAdjust = (notes) => {
  console.warn("[日常星航] 伺服器修正了存檔：", notes);
  if (adjustWarned) return; adjustWarned = true;
  toast("☁️ " + notes[0] + "（重新整理後會套用雲端的版本）", "bad");
};

// ================= 角色數值：強化、技能、稀有度 =================
// 每種強化對應的數值：[數值欄位, 每級加多少, 名稱, 顯示方式]
const UPG_STAT = {
  atk: ["atk", 3, "攻擊力", "n"], hp: ["maxHp", 15, "最大生命", "n"], mp: ["maxMp", 4, "最大 MP", "n"], mpregen: ["mpRegen", 1, "MP 回復／回合", "n"],
  crit: ["crit", 0.08, "暴擊率", "%"], critdmg: ["critDmg", 0.35, "暴擊傷害", "%"], stun: ["effHit", 0.25, "效果命中", "+%"], res: ["effRes", 0.25, "效果抗性", "%"],
  shield: ["shieldPow", 6, "護盾值", "n"], fire: ["fireMul", 0.35, "範圍技能傷害", "%"], leech: ["lifesteal", 0.12, "吸血", "%"], poison: ["poisonStrike", 2, "淬毒（層／每次單體攻擊）", "n"], cdr: ["cdr", 1, "技能冷卻縮短", "n"],
};
const fmtStat = (v, f) => (f === "n" ? String(Math.round(v * 10) / 10) : f === "+%" ? `+${Math.round(v * 100)}%` : `${Math.round(v * 100)}%`);
let infoTab = "up";
function openInfo(tab) { infoTab = tab || "up"; renderInfo(); $("infoModal").classList.add("open"); }
function renderInfo() {
  document.querySelectorAll("#infoTabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === infoTab));
  const p = S.p, base = G.newPlayer();
  let html = "";
  if (infoTab === "up") {
    // 上方：目前數值 ＝ 基礎 ＋ 強化 ＋ 其他（事件、寶箱）
    const tiles = ["atk", "hp", "mp", "mpregen", "crit", "critdmg", "stun", "res", "shield", "fire", "leech", "poison", "cdr"].map((id) => {
      const [k, per, name, f] = UPG_STAT[id], lv = p.upgrades[id] || 0, cur = p[k], b0 = base[k], up = per * lv, other = cur - b0 - up;
      const show = cur !== b0 || lv;
      if (!show && ["leech", "poison", "cdr", "stun", "res", "fire"].includes(id)) return "";
      return `<div class="st-tile"><div class="k">${G.UPG[id].emoji} ${name}</div><div class="v">${fmtStat(cur, f === "+%" ? "+%" : f)}${id === "shield" ? `<small class="sub"> ＋生命/20 = ${Math.round(cur + p.maxHp / 20)}</small>` : ""}</div>
        <div class="src">基礎 ${fmtStat(b0, f)}${lv ? ` ＋ 強化 <b>${fmtStat(up, f === "n" ? "n" : "%")}</b>` : ""}${Math.abs(other) > 0.001 ? ` ＋ 其他 <i>${fmtStat(other, f === "n" ? "n" : "%")}</i>` : ""}</div></div>`;
    }).join("");
    const rows = G.UPGRADES.map((u) => {
      const lv = p.upgrades[u.id] || 0, [, per, name, f] = UPG_STAT[u.id];
      const pips = Array.from({ length: u.max }, (_, i) => `<span class="${i < lv ? "on" : ""}"></span>`).join("");
      return `<div class="up-row ${lv >= u.max ? "max got" : lv ? "got" : "none"}"><span class="ico">${u.emoji}</span>
        <span class="nm">${esc(u.name)} <small>${lv >= u.max ? "MAX" : `Lv ${lv} / ${u.max}`}</small></span>
        <div class="pips">${pips}</div>
        <span class="ef">每級：${esc(u.desc)}${lv ? `<br>目前一共：<b>${name} ${f === "n" ? "+" + Math.round(per * lv * 10) / 10 : "+" + Math.round(per * lv * 100) + "%"}</b>` : "<br>還沒拿到"}</span></div>`;
    }).join("");
    const total = Object.values(p.upgrades).reduce((a, b) => a + b, 0);
    html = `<div class="info-sec">📊 目前數值 <span class="cnt">「其他」是事件、寶箱給的加成</span></div><div class="st-grid">${tiles}</div>
      <div class="info-sec">📈 13 種強化 <span class="cnt">一共拿了 ${total} 級・打贏戰鬥三選一、寶箱的強化水晶、商店都拿得到</span></div><div class="up-rows">${rows}</div>`;
  } else if (infoTab === "sk") {
    const all = Object.keys(G.SKILLS).filter((k) => !G.SKILLS[k].basic);
    html = `<p class="sub">已學會 ${p.skills.length} / ${all.length} 種技能，裝備中 ${p.loadout.length} / ${p.slots} 格。<button class="link-btn" id="infoToLoadout" type="button">🎒 前往技能配置</button></p>` +
      `<div class="info-sec">🧭 六大流派 <span class="cnt">技能欄裡同流派裝 2 個啟動第Ⅰ階、3 個以上第Ⅱ階</span></div><div class="sch-list">` +
      G.SCHOOLS.map((x) => { const n = G.schoolCount(p.loadout, x.id), t = G.tierOf(n); return `<div class="sch-row ${t ? "on" : ""}" data-sch="${x.id}"><b>${x.emoji} ${x.name}<small>${x.skills.length} 種技能・裝備中 ${n}</small></b><span>Ⅰ（2 個）${esc(x.tiers[0])}<br>Ⅱ（3 個）${esc(x.tiers[1])}</span></div>`; }).join("") + `</div>` +
      [6, 5, 4, 3, 2, 1].map((r) => {
        const list = all.filter((k) => G.SKILLS[k].rarity === r).sort((x, y) => p.skills.includes(y) - p.skills.includes(x));
        return `<div class="info-sec"><span class="rar rar-${r}">${RAR[r]}</span><span class="cnt">已學會 ${list.filter((k) => p.skills.includes(k)).length} / ${list.length}</span></div><div class="lo-grid info-grid">${list.map((k) => skillCard(k, p, { static: true })).join("")}</div>`;
      }).join("");
  } else {
    const count = (r) => Object.values(G.SKILLS).filter((s) => !s.basic && s.rarity === r).length;
    const how = { 1: "到處都很常見。", 2: "常見。", 3: "比較少見。", 4: "第一層很少見，第二層以後比較常見；菁英和守門 Boss的機率 ×2.5。", 5: "只在第二、三層出現，極稀有；菁英和守門 Boss的機率 ×2.5。", 6: "最高稀有度。不會出現在三選一，只能在星域的隱藏彩蛋裡得到；拿到之後每一輪都會帶著。" };
    html = `<p class="sub">技能分成六種稀有度。越稀有越少出現在三選一，但效果和特效也越華麗。</p><div class="rar-ladder">` +
      [6, 5, 4, 3, 2, 1].map((r) => `<div class="rar-step" data-r="${r}"><span class="nm">${RAR[r]}<small>${G.RARITY[r].en.toUpperCase()}</small></span><span>${how[r]}</span><span class="ct">${r === 6 ? `${count(6)} 種・藏在彩蛋裡` : `${count(r)} 種技能`}</span></div>`).join("") + `</div>`;
  }
  $("infoBody").innerHTML = html;
}

// ================= 新手教學 =================
// 圖文說明（7 頁）。第一次進遊戲現在改成互動練習關（tutorial.js），這些頁面從練習關的提示框打開
const TU_KEY = () => `dv-tutorial-done:${Account.user ? Account.user.username : "guest"}`;
let tuPage = 0;
function tuHex(type, opts = {}) {
  const T = G.TYPES[type] || {}, pts = Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 180) * (60 * i - 30); return `${(20 * Math.cos(a)).toFixed(1)},${(20 * Math.sin(a)).toFixed(1)}`;
  }).join(" ");
  const fill = opts.fill || T.fill, stroke = opts.stroke || T.stroke, icon = opts.icon != null ? opts.icon : T.icon;
  return `<svg class="tu-hex" viewBox="-23 -23 46 46"><polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="2"${opts.dash ? ' stroke-dasharray="4 3"' : ""}/>` +
    `<text x="0" y="1" font-size="${opts.size || 17}" text-anchor="middle" dominant-baseline="central"${opts.color ? ` fill="${opts.color}"` : ""}>${esc(icon)}</text></svg>`;
}
function tutorialPages() {
  const T = G.TYPES, st = (c, m) => G.calcSteps(c, m).steps;
  const floor = (i) => esc(G.FLOORS[i].name.replace(/^.*?：/, ""));
  const row = (cat, min, note = "") => { const C = G.CAT[cat];
    return `<tr><td>${C.icon} ${esc(C.name)}</td><td>${min} 分鐘</td><td><span class="gain">👣 +${st(cat, min)}</span>${note ? `<span class="note">${note}</span>` : ""}</td></tr>`; };
  const cell = (type, name, desc, opts = {}) => `<div class="${opts.cls || ""}">${tuHex(type, opts)}<span><b>${name}</b>${desc}</span></div>`;
  const shop = G.SHOP.map((x) => `<li>${esc(x.label)}：<b>${x.price}</b> 金幣</li>`).join("");
  const food = (id) => `${esc(G.CAT[id].name)}是${esc(G.CAT[id].food)}${G.CAT[id].icon}`;
  return [
    { icon: "🎯", title: "遊戲目標：穿越星域", html: `
      <p>這是一款把<b>現實生活</b>變成冒險的遊戲：你在現實中做的每一件事，都會變成在星域裡前進的力量。</p>
      <div class="tu-flow">
        <span class="chip">1️⃣ ${floor(0)}</span><span class="arrow">🌀</span>
        <span class="chip">2️⃣ ${floor(1)}</span><span class="arrow">🌀</span>
        <span class="chip">3️⃣ ${floor(2)}</span><span class="arrow">→</span>
        <span class="chip boss">🐉 拖延巨龍</span><span class="arrow">→</span>
        <span class="chip win">🏆 破關</span>
      </div>
      <ul>
        <li>星域一共 <b>3 層</b>。每層的 🌀 <b>傳送門藏在星霧裡</b>，要自己探索找出來；打倒守門 Boss就能前往下一層。</li>
        <li>第三層最深處是 🐉 <b>拖延巨龍</b>。牠會蓄力噴火，血量剩一半時還會叫來幫手。</li>
        <li>打倒拖延巨龍就是 <b>破關</b> 🏆！</li>
      </ul>
      <div class="tu-cols">
        <div class="tu-card"><h3>📅 今日星域</h3>每天換一張新地圖，今天大家走的都是同一張，看看今天能走多遠。</div>
        <div class="tu-card"><h3>🌌 星域</h3>進度一直保留，不用一天打完。破關後開始下一輪，累積破關次數。</div>
      </div>` },
    { icon: "👣", title: "行動點（步數）怎麼來？", html: `
      <p>在地圖上每走 <b>1 格</b>要花 <b>1 個行動點</b> 👣（一開始送你 ${G.BAL.startSteps} 點）。行動點主要靠<b>回報你在現實中做的事</b>：</p>
      <ol>
        <li>按左邊的 📝 <b>回報現實行動</b>（或畫面右邊緣的「回報」）打開回報欄</li>
        <li>選<b>分類</b>（不選會自動判斷）→ 選<b>花了多久</b> → 寫下<b>做了什麼</b> → 按「回報」</li>
      </ol>
      <table class="tu-table"><tr><th>你回報的事</th><th>時間</th><th>得到</th></tr>
        ${row("study", 30)}${row("study", 60)}${row("exercise", 30)}${row("chores", 15)}
        ${row("rest", 30, "💚 順便回復一點生命")}${row("phone", 60, "👾 旁邊會生出怪物")}
      </table>
      <ul>
        <li>做越久步數越多，但效益會<b>遞減</b>，每個分類也有上限——分成好幾件事回報，比一次灌很長的時間划算。</li>
        <li>滑手機・耍廢只給 1 步，還會在你旁邊生出怪物（太久會是菁英怪 💀）。</li>
        <li>回報一次，<b>今日星域和星域都會拿到一樣多的行動點</b>，兩邊各自花用。每天最多回報 30 次、加起來 24 小時。</li>
        <li>其他來源：🎁 寶箱的「時間沙漏」+3、🛒 商店的「時間膠囊」+3（20 金幣）、❓ 部分事件。</li>
      </ul>` },
    { icon: "🗺️", title: "地圖上的格子", html: `
      <p class="tu-lead-b">點發光的相鄰格子前進；走過的格子可以直接點遠處，會自動走過去。滑鼠移到格子上可以看說明。</p>
      <div class="tu-hexes">
        ${cell("start", T.start.name, "每層的出發點。被打倒也會回到這裡。")}
        ${cell("combat", T.combat.name, "一波怪物。打贏拿金幣、回復 25% 生命，再三選一強化。")}
        ${cell("elite", T.elite.name, "強力的怪物組合。金幣更多，三選一一定有新技能（還有沒學過的技能時）。")}
        ${cell("event", T.event.name, "隨機遭遇，二選一，有好有壞。")}
        ${cell("chest", T.chest.name, "免費獎勵：金幣、藥水、強化、行動點，運氣好還有擴充背帶。")}
        ${cell("rest", T.rest.name, "星光泉水，回復 50% 生命。")}
        ${cell("shop", T.shop.name, "用金幣買補給，可以重複光顧。")}
        ${cell("empty", T.empty.name, "什麼都沒有，只是路。")}
        ${cell("portal", T.portal.name, "藏在星霧裡。打倒守門 Boss，前往下一層。")}
        ${cell("empty", "未探索", "星霧。走近才看得到裡面是什麼。", { fill: "rgba(14,11,26,0.55)", stroke: "#5b5185", icon: "?", color: "#7d72a8", dash: true })}
        ${cell("boss", T.boss.name, "第三層的 Boss。會蓄力噴火，記得用暈眩技能打斷！", { cls: "boss" })}
        ${cell("start", "你", "你現在的位置（用你的角色外觀或照片顯示）。", { icon: myAvatar(), size: 20, stroke: "#ffcc4d", cls: "boss" })}
      </div>` },
    { icon: "⚔️", title: "戰鬥與技能", html: `
      <ul>
        <li>先<b>點怪物選目標</b>，再按技能（也可以按鍵盤數字鍵 1、2、3……）。</li>
        <li>每隻怪物下面會寫牠<b>下一步要做什麼</b>，看準時機用護盾、暈眩。</li>
        <li>技能要花 <b>MP</b>（每回合自動回復），有些有<b>冷卻</b>；「⚔️ 攻擊」永遠可以用。</li>
        <li>🧪 藥水不耗回合；打不過可以 🏃 撤退回上一格。</li>
      </ul>
      <div class="tu-cols">
        <div class="tu-card"><h3>📚 怎麼獲得新技能？（共 ${Object.values(G.SKILLS).filter((s) => !s.basic).length} 種）</h3><ul>
          <li>打贏戰鬥後的<b>三選一</b>，有機會出現新技能</li>
          <li>💀 菁英、🌀 守門 Boss：三選一<b>一定</b>有新技能（還有沒學過的技能時）</li>
          <li>🎁 寶箱的強化水晶</li>
          <li>🛒 📜 技能卷軸（35 金幣，三張都是新技能）</li></ul></div>
        <div class="tu-card"><h3>🎒 技能欄</h3>一開始 <b>${G.BAL.startSlots} 格</b>，最多 <b>${G.BAL.maxSlots} 格</b>（寶箱的「擴充背帶」）。學會的技能比格子多時，按左邊的 🎒 <b>技能配置</b>決定帶哪些上場。</div>
      </div>
      <div class="tu-tip">⚡ 戰鬥中回報有生產力的事（🧀 學習・工作、🥬 家事、🍅 運動），會免費發動一次<b>必定暴擊</b>的「現實之力」！</div>
      <div class="tu-card hl"><h3>🐉 打倒拖延巨龍的訣竅</h3>巨龍會<b>攻擊 → 蓄力 → 火焰吐息</b>輪流出招。看到「下回合火焰吐息」就用<b>暈眩技能</b>（${G.STUN_SKILLS.map((k) => esc(G.SKILLS[k].name)).join("、")}）把牠暈住打斷；血量剩一半時會叫來兩隻蝙蝠。記得帶一個暈眩技能上場！</div>` },
    { icon: "📈", title: "強化與稀有度", html: `
      <p>打贏戰鬥的<b>三選一</b>除了新技能，還有 <b>${G.UPGRADES.length} 種數值強化</b>（攻擊、暴擊、生命、MP……），每種最多可以升好幾級。</p>
      <div class="tu-cols">
        <div class="tu-card"><h3>🔍 看自己拿了什麼</h3>按左邊「已獲得的強化」旁邊的 <b>🔍 檢視強化</b>（或點任何一個強化標籤），可以看到：<ul>
          <li>每種強化目前 <b>Lv 幾 / 最高幾級</b></li><li>每級加多少、總共加了多少</li><li>每項數值的來源：基礎 ＋ 強化 ＋ 事件</li></ul></div>
        <div class="tu-card"><h3>💎 技能的稀有度</h3><div class="tu-rar">${[1, 2, 3, 4, 5, 6].map((r) => `<span class="rar rar-${r}">${RAR[r]}</span>`).join(" → ")}</div>
          <ul><li>越稀有越少出現，特效也越華麗</li><li><b>超凡</b>：第二層以後比較常見</li><li><b>神話</b>：只在第二、三層，極稀有</li><li><b>${RAR[6]}</b>：最高稀有度，藏在某個彩蛋裡……</li></ul></div>
      </div>
      <div class="tu-tip">⚙️ 技能特效和音效可以在上方的「<b>設定</b>」分開調整：特效有 關閉 / 簡潔 / 華麗，音效有 關閉 / 簡潔 / 最高強度。</div>` },
    { icon: "🪙", title: "金幣、商店與生命", html: `
      <div class="tu-cols">
        <div class="tu-card"><h3>🪙 金幣怎麼來</h3><ul>
          <li>打贏戰鬥：每隻怪 4～8 枚</li><li>💀 菁英戰：再多 15 枚</li><li>🎁 寶箱：12～25 枚</li><li>❓ 事件：有機會撿到</li></ul></div>
        <div class="tu-card"><h3>🛒 商店賣什麼</h3><ul>${shop}</ul></div>
        <div class="tu-card wide"><h3>❤️ 生命怎麼回</h3><ul>
          <li>打贏一場戰鬥：回復 25%</li><li>⛲ 休息格：回復 50%</li>
          <li>🧪 藥水：回復 30 並解除中毒（點左邊的藥水，或戰鬥中按「喝藥水」）</li>
          <li>回報「${G.CAT.rest.icon} ${esc(G.CAT.rest.name)}」：順便回復一點生命</li></ul></div>
      </div>` },
    { icon: "💡", title: "最後幾個小提醒", html: `
      <ul>
        <li>😵 <b>被打倒不會 Game Over</b>：回到這層的起點，生命回復一半。人生沒有 Game Over。</li>
        <li>🍔 每次回報都會變成<b>漢堡</b>的一層（${food("study")}、${food("chores")}、${food("exercise")}……）。按 📅 <b>漢堡日曆</b>看每天做了什麼；破關時會結算這趟冒險做出的漢堡。</li>
        <li>🔁 破關後開新的一輪：金幣、強化和技能會重新開始，<b>剩下的行動點會帶過去</b>。</li>
        <li>👥 登入帳號後可以加<b>好友</b>，比較破關次數和本週的漢堡。</li>
        <li>✏️ 按「<b>角色</b>」可以改名字、換外觀，也能上傳自己的照片當大頭貼。</li>
        <li>📜 左邊的<b>冒險紀錄</b>可以回顧發生過的事。</li>
        <li>⚙️ 覺得特效太多、或想要更震撼？按上方的<b>設定</b>，特效和音效可以分開調。</li>
        <li>📖 隨時可以按上方的<b>教學</b>再看一次。</li>
      </ul>
      <div class="tu-tip">準備好了嗎？先去回報一件今天做過的事，拿到行動點就出發吧！</div>` },
  ];
}
function openTutorial(page = 0) { tuPage = page; renderTutorial(); $("tutorialModal").classList.add("open"); }
function closeTutorial() {
  $("tutorialModal").classList.remove("open");
  try { localStorage.setItem(TU_KEY(), "1"); } catch (e) {}
}
function renderTutorial() {
  const pages = tutorialPages(), pg = pages[tuPage], last = tuPage === pages.length - 1;
  $("tuStep").textContent = `${tuPage + 1} / ${pages.length}`;
  $("tuPage").innerHTML = `<div class="tu-icon">${pg.icon}</div><h2 id="tuTitle">${pg.title}</h2>${pg.html}`;
  $("tuPage").style.animation = "none"; void $("tuPage").offsetWidth; $("tuPage").style.animation = "";
  $("tuPage").scrollTop = 0;
  $("tuDots").innerHTML = pages.map((_, i) => `<button type="button" class="${i === tuPage ? "on" : ""}" data-tu="${i}" aria-label="第 ${i + 1} 頁"></button>`).join("");
  $("tuPrev").hidden = tuPage === 0;
  $("tuNext").textContent = last ? "🚀 開始冒險" : "下一頁 →";
}
function tutorialStep(d) {
  const n = tutorialPages().length;
  if (tuPage + d >= n) return closeTutorial();
  tuPage = Math.max(0, tuPage + d); renderTutorial();
}
$("tutorialBtn").onclick = () => openPractice(); // 互動練習關；圖文說明可以從練習關的提示框打開
$("tuNext").onclick = () => tutorialStep(1);
$("tuPrev").onclick = () => tutorialStep(-1);
$("tuSkip").onclick = closeTutorial;
$("tuDots").addEventListener("click", (e) => { const b = e.target.closest("button[data-tu]"); if (b) { tuPage = +b.dataset.tu; renderTutorial(); } });
document.addEventListener("keydown", (e) => {
  if (!$("tutorialModal").classList.contains("open")) return;
  if (e.key === "ArrowRight" || e.key === "Enter") { e.preventDefault(); tutorialStep(1); }
  else if (e.key === "ArrowLeft") { e.preventDefault(); tutorialStep(-1); }
  else if (e.key === "Escape") closeTutorial();
});

// ================= 啟動：登入完才開始 =================
const validGame = (g) => g && g.map && g.p && g.p.loadout;
Account.start(({ user, data }) => {
  records = Array.isArray(data.records) ? data.records : [];
  days = mergeDays(data.days || {}, records); Account.save({ days }); // 先把每日摘要補齊，再刪掉太舊的詳細紀錄
  pruneRecords();
  renderMe();
  const games = data.games || {};
  let fresh = false;
  // 星域：沒有存檔時，舊版的進度（legacy）會直接接過來當第 1 輪
  let w = games[SLOT.world];
  // 沒有星域存檔時，把之前版本的進度接過來（星域持續版的 world，或更早的單一存檔）
  if (!validGame(w)) for (const old of [games.world, games.legacy]) if (validGame(old)) { w = old; w.kind = "world"; w.run = w.run || 1; w.clears = w.clears || 0; break; }
  if (validGame(w)) GAMES.world = w; else { GAMES.world = newWorld(1); fresh = true; }
  if (MODE === "dual") {
    const d = games[SLOT.daily];
    GAMES.daily = validGame(d) ? d : null;
    if (!GAMES.daily || GAMES.daily.date !== todayStr()) fresh = true;
    ensureDaily();
  }
  S = GAMES[active];
  eggSync(); checkOath(false); // 彩蛋：星源技能帶進每一輪、誓約達成就放石中劍（egg-ui.js）
  if (fresh || !S.log.length) { if (!S.log.length) intro(); }
  drawLog(); render(); saveAll();
  toast(`👋 歡迎${fresh ? "" : "回來"}，${user.profile.nickname}！`, "sys");
  if (Account.recovered) setTimeout(() => toast(`☁️ 這台電腦有 ${Account.recovered} 份還沒上傳的進度，已經補傳到雲端`, "good"), 900);
  // 第一次進遊戲：打開新手教學
  let seen = false; try { seen = !!localStorage.getItem(TU_KEY()); } catch (e) {}
  if (!seen) setTimeout(() => openPractice(), 400); // 互動練習關（tutorial.js）
});
