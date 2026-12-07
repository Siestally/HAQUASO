// =====================================================================
// 日常星航 Daily Voyage｜logic/game.js
// 遊戲流程：開新局、移動、寶箱、商店、事件、三選一、技能配置
// 純邏輯，不碰畫面。所有模組共用 DV 這個物件：別的模組的東西用 DV.名字 取用。
// =====================================================================
(function (root) {
"use strict";
const DV = (root.DV = root.DV || {});

// ---------------- 挑戰模式：星蝕等級（只有星域有，今日星域大家地圖一樣所以沒有） ----------------
// 破關後可以選下一輪的星蝕等級；破了第 N 級就解鎖第 N+1 級（最高 5）。效果會累加（星蝕Ⅲ = Ⅰ＋Ⅱ＋Ⅲ）
// 獎勵：每一級開局金幣 +15、超凡和神話技能出現機率 +15%
// ⚠️ 最高等級要跟 functions/_lib/rules.js 的 MAX_ECLIPSE 一致
const ECLIPSE = [
  { name: "無星蝕", desc: "一般難度" },
  { name: "星蝕Ⅰ", desc: "一般戰鬥的怪物也會帶 1 個詞綴" },
  { name: "星蝕Ⅱ", desc: "打贏戰鬥只回 12% 生命、休息格只回 30%" },
  { name: "星蝕Ⅲ", desc: "菁英怪每隻多 1 個詞綴" },
  { name: "星蝕Ⅳ", desc: "Boss 血量剩一半時狂怒：攻擊力 +30%" },
  { name: "星蝕Ⅴ", desc: "所有怪物強度 +8%" },
];
const MAX_ECLIPSE = ECLIPSE.length - 1;
const eclipseOf = (S) => (S && S.kind === "world" ? Math.max(0, Math.min(MAX_ECLIPSE, S.eclipse | 0)) : 0);

// ---------------- 遊戲狀態 ----------------
function newGame(seed) {
  const map = DV.buildFloor(seed, 0);
  return {
    seed, rs: DV.hashStr("rs" + seed), floor: 0, steps: DV.BAL.startSteps, dda: 0, p: DV.newPlayer(),
    map, pos: map.start, prev: map.start, battle: null, pendingUpgrade: null, afterUpgrade: null,
    won: false, kills: 0, stepsUsed: 0, reports: 0, reso: [], battlesWon: 0, battlesLost: 0, startedAt: Date.now(),
    log: [], recent: [],
  };
}
function nextFloor(S) {
  S.floor++; S.map = DV.buildFloor(S.seed, S.floor); S.pos = S.prev = S.map.start;
}

// ---------------- 移動與格子事件 ----------------
function moveTo(S, k) {
  if (S.battle || S.pendingUpgrade || S.won) return { type: "busy" };
  if (S.steps <= 0) return { type: "nosteps" };
  const c = S.map.cells[k];
  if (!c || !DV.neighbors(S.map.cells, S.pos).includes(k)) return { type: "invalid" };
  S.steps--; S.stepsUsed++; S.prev = S.pos; S.pos = k; c.visited = true;
  const res = moveResult(S, k, c);
  const egg = DV.eggAfterMove ? DV.eggAfterMove(S, k, res) : null; // 彩蛋（只在星域、畫面那邊開啟時）
  return egg || res;
}
function moveResult(S, k, c) {
  if (c.done && c.type !== "shop" && c.type !== "sword") return { type: null };
  switch (c.type) {
    case "combat": case "elite": case "portal": case "boss":
      DV.startBattle(S, k, c.type); return { type: "battle" };
    case "chest": { c.done = true; const note = DV.eggChestNote ? DV.eggChestNote(S) : null;
      return { type: "msg", text: openChest(S), good: true, note }; }
    case "sword": return { type: null }; // 石中劍：彩蛋那邊處理
    case "rest": { c.done = true; const h = Math.round(S.p.maxHp * (eclipseOf(S) >= 2 ? 0.3 : DV.BAL.restHeal)); // 星蝕Ⅱ：休息只回 30% S.p.hp = Math.min(S.p.maxHp, S.p.hp + h);
      return { type: "msg", text: `⛲ 你在星光泉水旁休息，回復 ${h} HP。`, good: true }; }
    case "shop": return { type: "shop" };
    case "event": { const egg = DV.eggEvent ? DV.eggEvent(S) : null; if (egg) return egg;
      return { type: "event", event: Math.floor(DV.R(S) * EVENTS.length) }; }
    default: c.done = true; return { type: null };
  }
}
function openChest(S) {
  const p = S.p, roll = DV.R(S);
  if (roll < DV.BAL.slotChestChance && p.slots < DV.BAL.maxSlots) { p.slots++; return `🎒 寶箱裡是「擴充背帶」！技能欄 +1（現在 ${p.slots} 格，最多 ${DV.BAL.maxSlots} 格）`; }
  if (roll < 0.35) { const g = DV.ri(S, 12, 25); p.gold += g; return `🎁 寶箱裡有 ${g} 枚金幣！`; }
  if (roll < 0.55) { p.potions++; return "🎁 寶箱裡有一瓶回復藥水 🧪！"; }
  if (roll < 0.85) { offerUpgrades(S, { skills: 1 }); return "🎁 寶箱裡是一顆強化水晶，選一個強化或技能吧！"; }
  S.steps += 3; return "🎁 寶箱裡是「時間沙漏」，行動點 +3！";
}

// 商店
const SHOP = [
  { id: "potion", label: "🧪 回復藥水", price: 15, buy: (S) => { S.p.potions++; return "買了一瓶藥水。"; } },
  { id: "upgrade", label: "✨ 強化水晶（三選一）", price: 30, buy: (S) => { offerUpgrades(S); return "買了一顆強化水晶。"; } },
  { id: "scroll", label: "📜 技能卷軸（三選一新技能）", price: 35, buy: (S) => { offerUpgrades(S, { skills: 3 }); return "買了一張技能卷軸。"; } },
  { id: "steps", label: "⏳ 時間膠囊（行動點 +3）", price: 20, buy: (S) => { S.steps += 3; return "行動點 +3。"; } },
];
function buy(S, id) {
  const it = SHOP.find((x) => x.id === id);
  if (!it || S.p.gold < it.price) return null;
  if (id === "scroll" && !unownedSkills(S).length) return null;
  S.p.gold -= it.price; return "🛒 " + it.buy(S);
}

// 事件（二選一）
const EVENTS = [
  { icon: "🧚", title: "迷途的時間精靈", desc: "一隻小精靈抱著壞掉的懷錶在哭：「我找不到回家的路……」",
    choices: [
      { label: "幫它找路（行動點 +2）", fn: (S) => { S.steps += 2; if (DV.chance(S, 0.4)) { S.p.potions++; return "🧚 精靈分給你一點時間（行動點 +2），還塞給你一瓶藥水！"; } return "🧚 精靈道謝後分給你一點時間，行動點 +2。"; } },
      { label: "裝作沒看到", fn: () => "你快步走過。身後的哭聲越來越小……" },
    ] },
  { icon: "🎰", title: "發光的自動販賣機", desc: "一台漂浮在星空中的販賣機，螢幕寫著「投幣試試手氣」。",
    choices: [
      { label: "投 10 金幣", needGold: 10, fn: (S) => { S.p.gold -= 10; const r = DV.R(S); if (r < 0.4) { S.p.potions++; return "🎰 掉出一瓶藥水！"; } if (r < 0.75) { S.p.atk += 2; return "🎰 掉出一顆力量糖果，攻擊力 +2！"; } return "🎰 ……什麼都沒掉出來。"; } },
      { label: "用力踢一腳", fn: (S) => { if (DV.chance(S, 0.5)) { S.p.gold += 15; return "🎰 匡啷！掉出 15 枚金幣！"; } S.p.hp = Math.max(1, S.p.hp - 8); return "🎰 販賣機電了你一下，HP -8。"; } },
    ] },
  { icon: "📳", title: "通知風暴", desc: "上百則訊息通知像流星雨一樣砸下來，每一則都在呼喚你點開。",
    choices: [
      { label: "全部關掉（效果抗性 +15%）", fn: (S) => { S.p.effRes = Math.min(0.75, S.p.effRes + 0.15); return "📳 世界安靜了。效果抗性 +15%！"; } },
      { label: "點開看看……", fn: (S) => { S.p.gold += 15; S.p.poison += 3; return "📳 你撿到 15 金幣的優惠券，但被分心毒素纏上了（中毒 3 層）。"; } },
    ] },
  { icon: "📜", title: "古老的待辦清單", desc: "地上有一張泛黃的清單，上面寫著你上個月就該做完的事。",
    choices: [
      { label: "拿起筆劃掉一項（強化三選一）", fn: (S) => { offerUpgrades(S); return "📜 劃掉的瞬間，一股力量湧上來！"; } },
      { label: "揉掉它（行動點 +2，HP -6）", fn: (S) => { S.steps += 2; S.p.hp = Math.max(1, S.p.hp - 6); return "📜 清單化成碎紙割傷了你，但你跑得更快了。"; } },
    ] },
  { icon: "🛋️", title: "宇宙級沙發", desc: "一張柔軟到不可思議的沙發出現在路中間。它好像在對你招手。",
    choices: [
      { label: "坐一下就好（HP +20，行動點 -1）", fn: (S) => { S.p.hp = Math.min(S.p.maxHp, S.p.hp + 20); S.steps = Math.max(0, S.steps - 1); return "🛋️ 好舒服……HP +20，但一不小心多坐了一會兒。"; } },
      { label: "繞過去（暴擊率 +4%）", fn: (S) => { S.p.crit += 0.04; return "🛋️ 你忍住了誘惑，意志更加敏銳，暴擊率 +4%。"; } },
    ] },
  { icon: "🧙", title: "神秘的交易者", desc: "披著星空斗篷的人說：「用一點生命，換一點力量，如何？」",
    choices: [
      { label: "交換（最大生命 -8，攻擊 +4）", fn: (S) => { S.p.maxHp -= 8; S.p.hp = Math.min(S.p.hp, S.p.maxHp); S.p.atk += 4; return "🧙 力量灌進手臂，攻擊力 +4。"; } },
      { label: "婉拒", fn: () => "🧙 「明智的選擇……或許吧。」交易者消失了。" },
    ] },
];

function resolveEvent(S, evIdx, choiceIdx) {
  const ch = EVENTS[evIdx].choices[choiceIdx];
  if (ch.needGold && S.p.gold < ch.needGold) return null;
  S.map.cells[S.pos].done = true;
  return ch.fn(S);
}

// ---------------- 三選一（數值強化 + 新技能） ----------------
// 卡片代號："up:atk" = 數值強化，"sk:pierce" = 新技能
const unownedSkills = (S) => Object.keys(DV.SKILLS).filter((k) => !DV.SKILLS[k].basic && !DV.SKILLS[k].origin && !S.p.skills.includes(k));
// 稀有度權重：普通 3、稀有 2、史詩 1；超凡第一層 0.15、之後 0.45；神話第二層 0.06、第三層 0.18；星源不掉落
// 菁英、守門 Boss（opts.rare）的超凡和神話機率 ×2.5
function rarityWeight(S, r, opts) {
  const f = S.floor, boost = opts.rare ? 2.5 : 1;
  const ec = 1 + 0.15 * eclipseOf(S); // 星蝕獎勵：超凡、神話更常出現
  return ([0, 3, 2, 1, (f === 0 ? 0.15 : 0.45) * boost * ec, (f === 0 ? 0 : f === 1 ? 0.06 : 0.18) * boost * ec, 0][r]) || 0;
}
// 可以升級的技能：已經學會、屬於流派、還沒到 Lv3
const upgradableSkills = (S) => S.p.skills.filter((k) => DV.canLevel(k) && DV.skillLv(S.p, k) < DV.MAX_SKILL_LV);
function offerUpgrades(S, opts = {}) {
  // 新手練習關：固定的三選一，用來介紹技能流派（雷擊 + 重擊 = 寒霜）
  if (S.practice) { S.pendingUpgrade = ["sk:smite", "up:atk", "sk:venom"]; return; }
  const ups = DV.UPGRADES.filter((u) => (S.p.upgrades[u.id] || 0) < u.max).map((u) => "up:" + u.id);
  // 技能卡：沒學會的 → 新技能（sk:），學會的 → 升級（lv:）
  const sks = [...unownedSkills(S).map((k) => "sk:" + k), ...upgradableSkills(S).map((k) => "lv:" + k)];
  const out = [];
  const takeSkill = () => {
    const pool = sks.filter((k) => !out.includes(k));
    if (!pool.length) return false;
    const w = pool.map((k) => { const s = DV.SKILLS[k.slice(3)]; return rarityWeight(S, s.rarity, opts) * DV.resoMul(S, s.school); }); // 流派共鳴：最近回報多的流派更常出現
    if (!w.some((x) => x > 0)) return false;
    let r = DV.R(S) * w.reduce((a, b) => a + b, 0), i = 0;
    while ((r -= w[i]) > 0) i++;
    out.push(pool[i]); return true;
  };
  const takeUp = () => {
    const pool = ups.filter((u) => !out.includes(u));
    if (!pool.length) return false;
    out.push(pool[Math.floor(DV.R(S) * pool.length)]); return true;
  };
  const minSkills = Math.min(3, opts.skills || 0);
  for (let i = 0; i < minSkills; i++) takeSkill();
  while (out.length < 3) {
    if (DV.chance(S, DV.BAL.skillCardChance) ? !takeSkill() && !takeUp() : !takeUp() && !takeSkill()) break;
  }
  // 遺物卡（re:）：菁英、守門 Boss 打贏後多一張，放在最前面（變成四選一，不會擠掉原本的三張）
  if (opts.relic) { const rs = DV.RELICS.filter((r) => !DV.hasRelic(S.p, r.id)); if (rs.length) out.unshift("re:" + rs[Math.floor(DV.R(S) * rs.length)].id); }
  S.pendingUpgrade = out.length ? out : null;
}
function chooseUpgrade(S, key) {
  if (!S.pendingUpgrade || !S.pendingUpgrade.includes(key)) return null;
  const [type, id] = key.split(":");
  const p = S.p;
  let msg;
  if (type === "up") {
    DV.UPG[id].apply(p); p.upgrades[id] = (p.upgrades[id] || 0) + 1;
    msg = `✨ 獲得強化：${DV.UPG[id].emoji} ${DV.UPG[id].name}（${DV.UPG[id].desc}）`;
  } else if (type === "re") {
    p.relics = p.relics || []; p.relics.push(id);
    const r = DV.RELIC[id];
    msg = `🏺 獲得遺物：${r.emoji} ${r.name}（${r.desc}）`;
  } else if (type === "lv") {
    p.skillLv = p.skillLv || {};
    const lv = (p.skillLv[id] = DV.skillLv(p, id) + 1), sk = DV.SKILLS[id];
    msg = `⬆️ ${sk.emoji} ${sk.name} 升到 Lv${lv}！${DV.lvDesc(id, lv)}`;
  } else {
    p.skills.push(id);
    const sk = DV.SKILLS[id];
    if (p.loadout.length < p.slots) { p.loadout.push(id); msg = `📘 學會新技能：${sk.emoji} ${sk.name}，已經裝進技能欄！`; }
    else msg = `📘 學會新技能：${sk.emoji} ${sk.name}。技能欄滿了，可以到「🎒 技能配置」換上它。`;
  }
  S.pendingUpgrade = null;
  if (S.afterUpgrade === "nextFloor") { S.afterUpgrade = null; nextFloor(S); msg += `\n🌀 你穿過星門，來到「${DV.FLOORS[S.floor].name}」`; }
  return msg;
}
// 技能配置（只能在戰鬥外換）
function equip(S, id) {
  const p = S.p;
  if (S.battle) return { error: "戰鬥中不能換技能" };
  if (!p.skills.includes(id) || p.loadout.includes(id)) return { error: "無法裝備" };
  if (DV.SKILLS[id].origin) return { error: "星源技能不佔技能欄，戰鬥中一直都在，不用裝備" };
  if (p.loadout.length >= p.slots) return { error: `技能欄滿了（${p.slots} 格），先卸下一個` };
  p.loadout.push(id); return { ok: true };
}
function unequip(S, id) {
  if (S.battle) return { error: "戰鬥中不能換技能" };
  S.p.loadout = S.p.loadout.filter((x) => x !== id); return { ok: true };
}

Object.assign(DV, { ECLIPSE, MAX_ECLIPSE, eclipseOf, newGame, nextFloor, moveTo, openChest, SHOP, buy, EVENTS, resolveEvent, unownedSkills, upgradableSkills, offerUpgrades, chooseUpgrade, equip, unequip });
})(typeof window !== "undefined" ? window : globalThis);
