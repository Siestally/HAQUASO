// =====================================================================
// 日常星航 Daily Voyage｜logic/skills.js
// 玩家與技能：玩家初始值、技能、技能流派、數值強化
// 純邏輯，不碰畫面。所有模組共用 DV 這個物件：別的模組的東西用 DV.名字 取用。
// =====================================================================
(function (root) {
"use strict";
const DV = (root.DV = root.DV || {});

// ---------------- 玩家 ----------------
function newPlayer() {
  return { hp: 60, maxHp: 60, mp: 8, maxMp: 8, mpRegen: 2, atk: 8, crit: 0.10, critDmg: 1.5,
    effHit: 0, effRes: 0, shieldPow: 8, lifesteal: 0, poisonStrike: 0, fireMul: 1, cdr: 0,
    potions: 1, gold: 15, upgrades: {}, skillLv: {}, relics: [], // relics：擁有的遺物 // skillLv：技能等級（沒寫 = Lv1） umbraCharge: 3, // umbraCharge：暗影值（有「我即是暗影」才用得到）
    skills: ["bash", "fireball", "shield"], loadout: ["bash", "fireball", "shield"], slots: DV.BAL.startSlots,
    ...battleTemp() };
}
// 只在戰鬥中有效的狀態（每場戰鬥開始時清空）
function battleTemp() {
  return { shield: 0, poison: 0, stun: 0, weak: 0, vuln: 0, regen: 0, regenAmt: 0, rage: 0, focus: 0, evade: 0, familiar: 0, enchant: 0, counter: false, exhaust: false, sleep: false };
}

// ---------------- 稀有度（六階） ----------------
// 普通 < 稀有 < 史詩 < 超凡 < 神話 < 星源（最高，保留給彩蛋）
// 越稀有越少出現在三選一；超凡從第二層開始比較常見，神話只在第二、三層出現，菁英和守門 Boss的機率比較高
const RARITY = [
  { id: 0, name: "基本", en: "Basic",        color: "#a59bc4" },
  { id: 1, name: "普通", en: "Common",       color: "#cbd5e1" },
  { id: 2, name: "稀有", en: "Rare",         color: "#60a5fa" },
  { id: 3, name: "史詩", en: "Epic",         color: "#c084fc" },
  { id: 4, name: "超凡", en: "Transcendent", color: "#fb923c" },
  { id: 5, name: "神話", en: "Mythic",       color: "#f43f5e" },
  { id: 6, name: "星源", en: "Origin",       color: "#fff3c4" }, // 最高稀有度：保留給彩蛋，目前不會掉落
];

// ---------------- 技能（58 種 + 2 種星源 + 基本攻擊） ----------------
// target: enemy = 單體（會被嘲諷擋住）；any = 單體（無視嘲諷）；all = 全體；self = 自己
// rarity: 見上面的 RARITY；once = 每場戰鬥限用一次（冷卻設成 99）
// use(S, t, log)：技能效果；ai(c, t)：給自動模擬用的評分
const baseAtk = (S) => S.p.atk + DV.ri(S, 0, 3);
const SKILLS = {
  strike: { name: "攻擊", emoji: "⚔️", mp: 0, cd: 0, target: "enemy", rarity: 0, basic: true, desc: "單體 1.0 倍傷害。永遠可以用，不佔技能欄。",
    use: (S, t, log) => { log.push(`⚔️ 你攻擊 ${t.emoji}${t.name}`); DV.dealTo(S, t, baseAtk(S), log); },
    ai: (c, t) => c.dmgVal(t, 1) },

  // —— 單體輸出 ——
  bash: { name: "重擊", emoji: "💥", mp: 3, cd: 2, target: "enemy", rarity: 1, tags: ["stun"], desc: "單體 0.8 倍傷害，85% 暈眩 1 回合。",
    use: (S, t, log) => { log.push(`💥 你重擊 ${t.emoji}${t.name}`); DV.dealTo(S, t, baseAtk(S) * 0.8, log); DV.tryStun(S, t, 0.85, log); },
    ai: (c, t) => c.dmgVal(t, 0.8) + c.stunVal(t, 0.85) },
  pierce: { name: "穿刺", emoji: "🗡️", mp: 2, cd: 1, target: "any", rarity: 1, desc: "單體 1.0 倍傷害，無視嘲諷和護盾。",
    use: (S, t, log) => { log.push(`🗡️ 你穿刺 ${t.emoji}${t.name}`); DV.dealTo(S, t, baseAtk(S), log, { pierce: true }); },
    ai: (c, t) => c.dmgVal(t, 1, { pierce: true }) },
  execute: { name: "斬殺", emoji: "⚰️", mp: 3, cd: 2, target: "enemy", rarity: 2, desc: "單體 1.0 倍傷害；目標血量低於 35% 時變成 3 倍。",
    use: (S, t, log) => { const low = t.hp / t.maxHp < 0.35; log.push(`⚰️ 你對 ${t.emoji}${t.name} 使出斬殺${low ? "（處決！）" : ""}`); DV.dealTo(S, t, baseAtk(S) * (low ? 3 : 1), log); },
    ai: (c, t) => c.dmgVal(t, t.hp / t.maxHp < 0.35 ? 3 : 1) },
  combo: { name: "連斬", emoji: "✴️", mp: 3, cd: 2, target: "enemy", rarity: 2, desc: "連續攻擊 3 次，每次 0.45 倍（每下都能暴擊）。",
    use: (S, t, log) => { log.push(`✴️ 你使出連斬！`); for (let i = 0; i < 3; i++) { const tt = t.alive ? t : DV.validTargets(S, "combo")[0]; if (!tt) break; DV.dealTo(S, tt, baseAtk(S) * 0.45, log); } },
    ai: (c, t) => c.dmgVal(t, 1.35) },
  assassinate: { name: "背刺", emoji: "🥷", mp: 4, cd: 3, target: "any", rarity: 3, desc: "單體 1.6 倍傷害，暴擊率 +50%，無視嘲諷。",
    use: (S, t, log) => { log.push(`🥷 你繞到 ${t.emoji}${t.name} 背後`); DV.dealTo(S, t, baseAtk(S) * 1.6, log, { critBonus: 0.5 }); },
    ai: (c, t) => c.dmgVal(t, 1.6, { critBonus: 0.5 }) },
  drain: { name: "吸血斬", emoji: "🩸", mp: 3, cd: 2, target: "enemy", rarity: 2, desc: "單體 1.0 倍傷害，回復造成傷害的 50%。",
    use: (S, t, log) => { log.push(`🩸 你使出吸血斬`); const d = DV.dealTo(S, t, baseAtk(S), log); DV.healPlayer(S, Math.round(d * 0.5), log); },
    ai: (c, t) => c.dmgVal(t, 1) + c.healVal(c.A * 0.5) },
  sunder: { name: "破甲", emoji: "🔨", mp: 2, cd: 2, target: "enemy", rarity: 1, desc: "單體 0.6 倍傷害，讓目標易傷 3 回合（受到傷害 +30%）。",
    use: (S, t, log) => { log.push(`🔨 你敲碎 ${t.emoji}${t.name} 的防禦`); DV.dealTo(S, t, baseAtk(S) * 0.6, log); if (t.alive) { t.vuln = 3; log.push(`  ${t.name} 易傷 3 回合`); } },
    ai: (c, t) => c.dmgVal(t, 0.6) + (t.vuln ? 0 : c.A * 0.3 * Math.min(2, t.hp / c.A)) },
  venom: { name: "毒刃", emoji: "🐍", mp: 2, cd: 1, target: "enemy", rarity: 1, desc: "單體 0.5 倍傷害，附加 4 層中毒。",
    use: (S, t, log) => { log.push(`🐍 你用毒刃劃過 ${t.emoji}${t.name}`); DV.dealTo(S, t, baseAtk(S) * 0.5, log); if (t.alive) { t.poison += 4; log.push(`  ☠️ ${t.name} 中毒 ${t.poison} 層`); } },
    ai: (c, t) => c.dmgVal(t, 0.5) + Math.min(t.hp, 10) * 0.55 },
  smite: { name: "雷擊", emoji: "⚡", mp: 4, cd: 2, target: "enemy", rarity: 2, tags: ["stun"], desc: "單體 1.3 倍傷害，40% 暈眩 1 回合。",
    use: (S, t, log) => { log.push(`⚡ 落雷劈向 ${t.emoji}${t.name}`); DV.dealTo(S, t, baseAtk(S) * 1.3, log); DV.tryStun(S, t, 0.4, log); },
    ai: (c, t) => c.dmgVal(t, 1.3) + c.stunVal(t, 0.4) },

  // —— 範圍輸出（受「法術強化」加成） ——
  fireball: { name: "火球", emoji: "🔥", mp: 5, cd: 3, target: "all", rarity: 1, desc: "全體 0.7 倍傷害。",
    use: (S, t, log) => { log.push("🔥 你施放火球！"); DV.aoe(S, 0.7 * S.p.fireMul, log); },
    ai: (c) => c.aoeVal(0.7 * c.p.fireMul) },
  chain: { name: "連鎖閃電", emoji: "🌩️", mp: 4, cd: 2, target: "enemy", rarity: 2, desc: "單體 0.9 倍，再彈到其他每隻 0.5 倍。",
    use: (S, t, log) => { log.push("🌩️ 閃電在敵人之間跳躍！"); const others = DV.alive(S.battle).filter((e) => e !== t); DV.dealTo(S, t, baseAtk(S) * 0.9, log); others.forEach((e) => e.alive && DV.dealTo(S, e, baseAtk(S) * 0.5 * S.p.fireMul, log, { aoe: true })); },
    ai: (c, t) => c.dmgVal(t, 0.9) + c.al.filter((e) => e !== t).reduce((a, e) => a + c.dmgVal(e, 0.5 * c.p.fireMul, { aoe: true }), 0) },
  toxic: { name: "毒霧", emoji: "☁️", mp: 4, cd: 3, target: "all", rarity: 2, desc: "全體附加 3 層中毒（閃避、反彈都擋不住）。",
    use: (S, t, log) => { log.push("☁️ 毒霧籠罩了戰場！"); DV.alive(S.battle).forEach((e) => { e.poison += 3; }); log.push(`  全體中毒 +3`); },
    ai: (c) => c.al.reduce((a, e) => a + Math.min(e.hp, 6) * 0.55, 0) },
  quake: { name: "地震", emoji: "🌋", mp: 6, cd: 4, target: "all", rarity: 3, tags: ["stun"], desc: "全體 0.5 倍傷害，每隻 35% 暈眩。",
    use: (S, t, log) => { log.push("🌋 大地裂開了！"); DV.aoe(S, 0.5 * S.p.fireMul, log); DV.alive(S.battle).forEach((e) => DV.tryStun(S, e, 0.35, log)); },
    ai: (c) => c.aoeVal(0.5 * c.p.fireMul) + c.al.reduce((a, e) => a + c.stunVal(e, 0.35), 0) },
  meteor: { name: "隕石", emoji: "☄️", mp: 8, cd: 5, target: "all", rarity: 3, desc: "全體 1.2 倍傷害。",
    use: (S, t, log) => { log.push("☄️ 隕石從天而降！"); DV.aoe(S, 1.2 * S.p.fireMul, log); },
    ai: (c) => c.aoeVal(1.2 * c.p.fireMul) },
  whirlwind: { name: "旋風斬", emoji: "🌀", mp: 3, cd: 2, target: "all", rarity: 1, desc: "全體 0.45 倍傷害，便宜好用。",
    use: (S, t, log) => { log.push("🌀 你轉起旋風！"); DV.aoe(S, 0.45, log); },
    ai: (c) => c.aoeVal(0.45) },

  // —— 防禦 ——
  shield: { name: "護盾", emoji: "🛡️", mp: 2, cd: 0, target: "self", rarity: 1, desc: "獲得護盾（護盾值），持續到你的下回合。",
    use: (S, t, log) => { DV.gainShield(S, shieldAmt(S), log); },
    ai: (c) => c.shieldVal(shieldAmt(c.S)) },
  fortress: { name: "鐵壁", emoji: "🏰", mp: 4, cd: 3, target: "self", rarity: 2, desc: "獲得 2.2 倍護盾值的護盾。",
    use: (S, t, log) => { DV.gainShield(S, Math.round(shieldAmt(S) * 2.2), log); },
    ai: (c) => c.shieldVal(Math.round(shieldAmt(c.S) * 2.2)) },
  parry: { name: "招架", emoji: "🤺", mp: 1, cd: 2, target: "self", rarity: 1, desc: "獲得小護盾，擋下的傷害全部反彈給攻擊者。",
    use: (S, t, log) => { DV.gainShield(S, S.p.atk + 4, log); S.p.counter = true; log.push("  🤺 擺好架式，準備反擊"); },
    ai: (c) => c.shieldVal(c.p.atk + 4) + Math.min(c.p.atk + 4, c.incoming) * 0.6 },
  evade: { name: "殘影", emoji: "👻", mp: 3, cd: 3, target: "self", rarity: 2, desc: "閃過接下來 2 次敵人的攻擊。",
    use: (S, t, log) => { S.p.evade = 2; log.push("👻 你留下殘影，下 2 次攻擊會落空"); },
    ai: (c) => (c.p.evade ? 0 : c.incoming * (c.danger > 0.3 ? 1.7 : 0.8)) },
  cleanse: { name: "淨化", emoji: "✨", mp: 2, cd: 2, target: "self", rarity: 1, desc: "解除中毒、虛弱、易傷，並回復 10 HP。",
    use: (S, t, log) => { const p = S.p; p.poison = 0; p.weak = 0; p.vuln = 0; log.push("✨ 身上的負面狀態都消失了"); DV.healPlayer(S, 10, log); },
    ai: (c) => c.p.poison * 2.2 + (c.p.weak ? c.A * 0.6 : 0) + (c.p.vuln ? c.incoming * 0.4 : 0) + c.healVal(10) },

  // —— 回復 ——
  heal: { name: "治癒", emoji: "💚", mp: 4, cd: 3, target: "self", rarity: 2, desc: "回復 30% 最大生命。",
    use: (S, t, log) => { DV.healPlayer(S, Math.round(S.p.maxHp * 0.3), log); },
    ai: (c) => c.healVal(Math.round(c.p.maxHp * 0.3)) },
  meditate: { name: "冥想", emoji: "🧘", mp: 0, cd: 3, target: "self", rarity: 1, desc: "回復 5 MP（花掉這回合）。",
    use: (S, t, log) => { S.p.mp = Math.min(S.p.maxMp, S.p.mp + 5); log.push("🧘 你深呼吸，MP +5"); },
    ai: (c) => (c.p.mp <= 2 ? 7 : c.p.mp <= 4 ? 2 : -5) - c.danger * 6 },
  regen: { name: "再生", emoji: "🌿", mp: 2, cd: 4, target: "self", rarity: 2, desc: "接下來 3 回合，每回合回復 8% 最大生命。",
    use: (S, t, log) => { S.p.regen = 3; S.p.regenAmt = Math.max(3, Math.round(S.p.maxHp * 0.08)); log.push(`🌿 再生：之後 3 回合每回合 +${S.p.regenAmt} HP`); },
    ai: (c) => (c.p.regen ? 0 : c.healVal(Math.round(c.p.maxHp * 0.24)) * 0.8) },

  // —— 控制 ——
  freeze: { name: "凍結", emoji: "❄️", mp: 3, cd: 3, target: "any", rarity: 2, tags: ["stun"], desc: "單體必定嘗試暈眩（基礎 100%，受抗性影響），沒有傷害。",
    use: (S, t, log) => { log.push(`❄️ 寒氣包住了 ${t.emoji}${t.name}`); DV.tryStun(S, t, 1, log); },
    ai: (c, t) => c.stunVal(t, 1) },
  weaken: { name: "削弱", emoji: "😵", mp: 2, cd: 2, target: "any", rarity: 1, desc: "讓目標虛弱 3 回合（造成的傷害 -30%）。",
    use: (S, t, log) => { t.weak = 3; log.push(`😵 ${t.emoji}${t.name} 虛弱了 3 回合`); },
    ai: (c, t) => (t.weak ? 0 : c.inc(t) * 0.3 * 2) },
  timestop: { name: "時間暫停", emoji: "⏳", mp: 6, cd: 5, target: "all", rarity: 3, tags: ["stun"], desc: "全體 70% 暈眩 1 回合。",
    use: (S, t, log) => { log.push("⏳ 時間停止了……"); DV.alive(S.battle).forEach((e) => DV.tryStun(S, e, 0.7, log)); },
    ai: (c) => c.al.reduce((a, e) => a + c.stunVal(e, 0.7), 0) },

  // —— 強化 ——
  rage: { name: "狂怒", emoji: "😤", mp: 3, cd: 4, target: "self", rarity: 3, desc: "接下來 3 回合，造成的傷害 +50%。",
    use: (S, t, log) => { S.p.rage = 3; S.battle.fresh.rage = true; log.push("😤 你進入狂怒狀態！3 回合傷害 +50%"); },
    ai: (c) => (c.p.rage ? 0 : c.A * 0.5 * Math.min(3, c.turnsLeft) * 0.9 - c.danger * 5) },
  focus: { name: "專注", emoji: "🎯", mp: 2, cd: 3, target: "self", rarity: 2, desc: "接下來 2 次攻擊必定暴擊。",
    use: (S, t, log) => { S.p.focus = 2; log.push("🎯 你瞄準弱點，下 2 次攻擊必定暴擊"); },
    ai: (c) => (c.p.focus ? 0 : c.A * (c.p.critDmg - 1) * 2 * (1 - c.p.crit) * 0.8 - c.danger * 5) },
  burnlife: { name: "燃燒生命", emoji: "❤️‍🔥", mp: 0, cd: 4, target: "self", rarity: 2, desc: "失去 10% 最大生命，換 5 MP（不花回合以外的代價）。",
    use: (S, t, log) => { const p = S.p, h = Math.round(p.maxHp * 0.1); p.hp = Math.max(1, p.hp - h); p.mp = Math.min(p.maxMp, p.mp + 5); log.push(`❤️‍🔥 你燃燒生命（-${h} HP），MP +5`); },
    ai: (c) => (c.p.hp / c.p.maxHp > 0.6 && c.p.mp <= 3 ? 5 : -5) },
  familiar: { name: "召喚星靈", emoji: "🌟", mp: 5, cd: 5, target: "self", rarity: 3, desc: "召喚星靈 3 回合，每回合結束時對隨機敵人造成 0.6 倍傷害。",
    use: (S, t, log) => { S.p.familiar = 3; log.push("🌟 星靈出現在你身邊！"); },
    ai: (c) => (c.p.familiar ? 0 : c.A * 0.6 * Math.min(3, c.turnsLeft) - c.danger * 4) },

  // —— 超凡 ——
  phantom: { name: "幻影劍陣", emoji: "⚜️", mp: 6, cd: 4, target: "all", rarity: 4, desc: "身後展開 6 把幻影劍，各自飛向隨機敵人：每把 0.4 倍傷害、暴擊率 +15%，不會被閃開。",
    use: (S, t, log) => { log.push("⚜️ 六把幻影劍在你身後展開！"); for (let i = 0; i < 6; i++) { const al = DV.alive(S.battle); if (!al.length) break; DV.dealTo(S, al[Math.floor(DV.R(S) * al.length)], baseAtk(S) * 0.4, log, { aoe: true, critBonus: 0.15 }); } },
    ai: (c) => (c.al.length ? c.al.reduce((a, e) => a + c.dmgVal(e, 2.4 / c.al.length, { aoe: true, critBonus: 0.15 }), 0) : 0) },
  starsigil: { name: "星痕魔法陣", emoji: "🪐", mp: 7, cd: 5, target: "all", rarity: 4, desc: "在敵人腳下畫出巨大的魔法陣：全體 0.8 倍傷害，並讓全體易傷 2 回合（受到傷害 +30%）。",
    use: (S, t, log) => { log.push("🪐 星痕魔法陣在戰場上展開！"); DV.aoe(S, 0.8 * S.p.fireMul, log); DV.alive(S.battle).forEach((e) => { e.vuln = Math.max(e.vuln, 2); }); log.push("  全體易傷 2 回合"); },
    ai: (c) => c.aoeVal(0.8 * c.p.fireMul) + c.al.reduce((a, e) => a + (e.vuln ? 0 : Math.min(e.hp, c.A) * 0.3), 0) },
  frostbreath: { name: "霜龍吐息", emoji: "🧊", mp: 7, cd: 4, target: "all", rarity: 4, tags: ["stun"], desc: "吐出冰龍的寒息：全體 0.75 倍傷害，每隻 50% 凍結（暈眩 1 回合）。",
    use: (S, t, log) => { log.push("🧊 冰龍的寒息席捲戰場！"); DV.aoe(S, 0.75 * S.p.fireMul, log); DV.alive(S.battle).forEach((e) => DV.tryStun(S, e, 0.5, log)); },
    ai: (c) => c.aoeVal(0.75 * c.p.fireMul) + c.al.reduce((a, e) => a + c.stunVal(e, 0.5), 0) },
  rend: { name: "斷界一閃", emoji: "🌙", mp: 6, cd: 4, target: "any", rarity: 4, desc: "連空間一起斬開：單體 2.6 倍傷害，無視嘲諷和護盾，暴擊率 +30%；擊倒目標時退還 3 MP。",
    use: (S, t, log) => { log.push("🌙 一閃——連空間都被斬開了！"); DV.dealTo(S, t, baseAtk(S) * 2.6, log, { pierce: true, critBonus: 0.3 }); if (!t.alive) { S.p.mp = Math.min(S.p.maxMp, S.p.mp + 3); log.push("  🌙 斬斷了！退還 3 MP"); } },
    ai: (c, t) => c.dmgVal(t, 2.6, { pierce: true, critBonus: 0.3 }) },
  enchant: { name: "星輝附魔", emoji: "💠", mp: 4, cd: 5, target: "self", rarity: 4, desc: "替武器刻上星輝附魔：接下來 3 回合，造成的傷害 +25%、暴擊率 +15%（可以跟狂怒疊加）。",
    use: (S, t, log) => { S.p.enchant = 3; S.battle.fresh.enchant = true; log.push("💠 武器亮起星輝的附魔紋路！3 回合傷害 +25%、暴擊率 +15%"); },
    ai: (c) => (c.p.enchant ? 0 : c.A * 0.4 * Math.min(3, c.turnsLeft) * 0.9 - c.danger * 5) },

  // —— 神話 ——
  thousand: { name: "萬刃歸一", emoji: "🌸", mp: 9, cd: 6, target: "all", rarity: 5, desc: "十道劍光亂舞（每道 0.3 倍、隨機敵人、不會被閃開），最後一刀必定暴擊，斬向血量最少的敵人（1.2 倍）。",
    use: (S, t, log) => {
      log.push("🌸 劍光如花瓣般亂舞——萬刃歸一！");
      for (let i = 0; i < 10; i++) { const al = DV.alive(S.battle); if (!al.length) break; DV.dealTo(S, al[Math.floor(DV.R(S) * al.length)], baseAtk(S) * 0.3, log, { aoe: true }); }
      const al = DV.alive(S.battle);
      if (al.length) { const low = al.reduce((a, e) => (e.hp < a.hp ? e : a)); log.push(`  🌸 最後一刀斬向 ${low.emoji}${low.name}`); DV.dealTo(S, low, baseAtk(S) * 1.2, log, { aoe: true, forceCrit: true }); }
    },
    ai: (c) => (c.al.length ? c.al.reduce((a, e) => a + c.dmgVal(e, 3 / c.al.length, { aoe: true }), 0) + c.A * 1.2 * c.p.critDmg * 0.8 : 0) },
  dragonfire: { name: "焚天龍息", emoji: "🐲", mp: 10, cd: 6, target: "all", rarity: 5, desc: "召喚火龍噴出烈焰：全體 1.6 倍傷害，附加 5 層灼燒（跟中毒一樣每回合扣血）。",
    use: (S, t, log) => { log.push("🐲 火龍從天而降，烈焰吞沒了戰場！"); DV.aoe(S, 1.6 * S.p.fireMul, log); DV.alive(S.battle).forEach((e) => { e.poison += 5; }); log.push("  🔥 全體灼燒 +5"); },
    ai: (c) => c.aoeVal(1.6 * c.p.fireMul) + c.al.reduce((a, e) => a + Math.min(e.hp, 10) * 0.55, 0) },
  genesis: { name: "創星魔典", emoji: "🌌", mp: 8, cd: 99, once: true, target: "self", rarity: 5, desc: "翻開創星魔典：回復 40% 生命、解除負面狀態、獲得 2 倍護盾值的護盾，並對全體造成 0.8 倍傷害。每場戰鬥限用一次。",
    use: (S, t, log) => { const p = S.p; log.push("🌌 創星魔典展開，星辰在你身邊重新誕生！"); p.poison = 0; p.weak = 0; p.vuln = 0; DV.healPlayer(S, Math.round(p.maxHp * 0.4), log); DV.gainShield(S, Math.round(shieldAmt(S) * 2), log); DV.aoe(S, 0.8 * p.fireMul, log); },
    ai: (c) => c.healVal(Math.round(c.p.maxHp * 0.4)) + c.shieldVal(Math.round(shieldAmt(c.S) * 2)) + c.aoeVal(0.8 * c.p.fireMul) + c.p.poison * 2 },

  // —— 第一批擴充（2026-12）：每個流派 2 種，補齊各流派缺的稀有度 ——
  sparks: { name: "火花連射", emoji: "🎆", mp: 3, cd: 2, target: "all", rarity: 2, desc: "連射 3 顆火花，各自飛向隨機敵人：每顆 0.45 倍傷害（吃法術強化，不會被閃開）。",
    use: (S, t, log) => { log.push("🎆 火花連射！"); for (let i = 0; i < 3; i++) { const al = DV.alive(S.battle); if (!al.length) break; DV.dealTo(S, al[Math.floor(DV.R(S) * al.length)], baseAtk(S) * 0.45 * S.p.fireMul, log, { aoe: true }); } },
    ai: (c) => (c.al.length ? c.al.reduce((a, e) => a + c.dmgVal(e, (1.35 * c.p.fireMul) / c.al.length, { aoe: true }), 0) : 0) },
  lavaburst: { name: "熔岩爆裂", emoji: "♨️", mp: 5, cd: 3, target: "enemy", rarity: 3, desc: "單體 1.8 倍傷害；擊倒目標時熔岩炸開，對其他敵人造成 0.6 倍傷害。",
    use: (S, t, log) => {
      log.push(`♨️ 熔岩在 ${t.emoji}${t.name} 腳下爆開！`); DV.dealTo(S, t, baseAtk(S) * 1.8, log);
      if (!t.alive) { const rest = DV.alive(S.battle); if (rest.length) { log.push("  ♨️ 熔岩濺向四周！"); rest.forEach((e) => DV.dealTo(S, e, baseAtk(S) * 0.6 * S.p.fireMul, log, { aoe: true })); } }
    },
    ai: (c, t) => c.dmgVal(t, 1.8) + (t.hp <= c.A * 1.8 ? (c.al.length - 1) * c.A * 0.6 * 0.8 : 0) },
  icicle: { name: "冰錐", emoji: "🔹", mp: 2, cd: 1, target: "enemy", rarity: 1, desc: "單體 1.1 倍傷害；目標暈眩中時變成 2 倍（2.2 倍）。",
    use: (S, t, log) => { const st = t.stun > 0; log.push(`🔹 冰錐射向 ${t.emoji}${t.name}${st ? "（趁它凍住，碎裂！）" : ""}`); DV.dealTo(S, t, baseAtk(S) * (st ? 2.2 : 1.1), log); },
    ai: (c, t) => c.dmgVal(t, t.stun > 0 ? 2.2 : 1.1) },
  permafrost: { name: "永凍領域", emoji: "🏔️", mp: 10, cd: 6, target: "all", rarity: 5, tags: ["stun"], desc: "讓整個戰場進入永凍：全體 1.0 倍傷害，每隻 60% 凍結（暈眩 1 回合），被凍住的敵人易傷 2 回合。",
    use: (S, t, log) => {
      log.push("🏔️ 永凍領域展開，戰場瞬間結冰！"); DV.aoe(S, 1.0 * S.p.fireMul, log);
      DV.alive(S.battle).forEach((e) => { DV.tryStun(S, e, 0.6, log); if (e.alive && e.stun > 0) e.vuln = Math.max(e.vuln || 0, 2); });
    },
    ai: (c) => c.aoeVal(1.0 * c.p.fireMul) + c.al.reduce((a, e) => a + c.stunVal(e, 0.6) + (e.vuln ? 0 : Math.min(e.hp, c.A) * 0.15), 0) },
  detonate: { name: "毒爆", emoji: "🧨", mp: 4, cd: 3, target: "any", rarity: 3, desc: "引爆目標身上的所有中毒：0.5 倍傷害，加上每層中毒 2.5 點（無視護盾），然後中毒清空。",
    use: (S, t, log) => { const n = t.poison || 0; log.push(`🧨 ${t.emoji}${t.name} 體內的毒素被引爆了！（${n} 層）`); t.poison = 0; DV.dealTo(S, t, baseAtk(S) * 0.5 + n * 2.5, log, { pierce: true }); },
    ai: (c, t) => c.dmgVal(t, 0.5, { pierce: true }) + (t.poison || 0) * 2.5 - Math.min(t.hp, (t.poison || 0) * 1.5) * 0.55 },
  plague: { name: "瘟疫孢子", emoji: "🍄", mp: 6, cd: 4, target: "all", rarity: 4, desc: "灑出瘟疫孢子：全體中毒 +5，並虛弱 2 回合（造成的傷害 -30%）。閃避、反彈都擋不住。",
    use: (S, t, log) => { log.push("🍄 瘟疫孢子飄滿戰場！"); DV.alive(S.battle).forEach((e) => { e.poison += 5; e.weak = Math.max(e.weak || 0, 2); }); log.push("  全體中毒 +5、虛弱 2 回合"); },
    ai: (c) => c.al.reduce((a, e) => a + Math.min(e.hp, 12) * 0.55 + (e.weak ? 0 : c.inc(e) * 0.3 * 1.5), 0) },
  shadowstrike: { name: "影襲", emoji: "🌘", mp: 2, cd: 1, target: "enemy", rarity: 1, desc: "從影子裡出手：單體 1.1 倍傷害，暴擊率 +35%。",
    use: (S, t, log) => { log.push(`🌘 你從影子裡襲向 ${t.emoji}${t.name}`); DV.dealTo(S, t, baseAtk(S) * 1.1, log, { critBonus: 0.35 }); },
    ai: (c, t) => c.dmgVal(t, 1.1, { critBonus: 0.35 }) },
  shadowdance: { name: "千影亂舞", emoji: "🌒", mp: 9, cd: 6, target: "all", rarity: 5, desc: "分出無數影子亂舞：7 段攻擊各自打向隨機敵人（每段 0.5 倍、暴擊率 +20%、不會被閃開）；每擊倒一隻回復 1 MP。",
    use: (S, t, log) => {
      log.push("🌒 影子分裂成無數個你——千影亂舞！");
      for (let i = 0; i < 7; i++) {
        const al = DV.alive(S.battle); if (!al.length) break;
        const e = al[Math.floor(DV.R(S) * al.length)]; DV.dealTo(S, e, baseAtk(S) * 0.5, log, { aoe: true, critBonus: 0.2 });
        if (!e.alive) { S.p.mp = Math.min(S.p.maxMp, S.p.mp + 1); log.push("  🌒 擊倒！MP +1"); }
      }
    },
    ai: (c) => (c.al.length ? c.al.reduce((a, e) => a + c.dmgVal(e, 3.5 / c.al.length, { aoe: true, critBonus: 0.2 }), 0) : 0) },
  shieldbash: { name: "盾擊", emoji: "🔰", mp: 3, cd: 2, target: "enemy", rarity: 2, desc: "舉盾撞過去：獲得護盾值的護盾，並造成 0.5 倍攻擊力＋0.6 倍護盾值的傷害。",
    use: (S, t, log) => { const sh = shieldAmt(S); DV.gainShield(S, sh, log); log.push(`🔰 你舉盾撞向 ${t.emoji}${t.name}`); DV.dealTo(S, t, baseAtk(S) * 0.5 + sh * 0.6, log); },
    ai: (c, t) => c.shieldVal(shieldAmt(c.S)) + c.dmgVal(t, 0.5 + (0.6 * shieldAmt(c.S)) / Math.max(1, c.A)) },
  sanctuary: { name: "聖域結界", emoji: "⛪", mp: 6, cd: 4, target: "self", rarity: 4, desc: "張開聖域：獲得 2.5 倍護盾值的護盾，解除中毒、虛弱、易傷，並回復 15% 最大生命。",
    use: (S, t, log) => { const p = S.p; log.push("⛪ 聖域結界籠罩了你！"); p.poison = 0; p.weak = 0; p.vuln = 0; DV.gainShield(S, Math.round(shieldAmt(S) * 2.5), log); DV.healPlayer(S, Math.round(p.maxHp * 0.15), log); },
    ai: (c) => c.shieldVal(Math.round(shieldAmt(c.S) * 2.5)) + c.healVal(Math.round(c.p.maxHp * 0.15)) + c.p.poison * 2 + (c.p.weak ? c.A * 0.6 : 0) },
  stardust: { name: "星塵彈", emoji: "🔆", mp: 2, cd: 2, target: "enemy", rarity: 2, desc: "單體 1.0 倍傷害，打中後收集星塵回復 2 MP（等於不花 MP）。",
    use: (S, t, log) => { log.push(`🔆 星塵彈飛向 ${t.emoji}${t.name}`); DV.dealTo(S, t, baseAtk(S), log); S.p.mp = Math.min(S.p.maxMp, S.p.mp + 2); log.push("  🔆 收集星塵，MP +2"); },
    ai: (c, t) => c.dmgVal(t, 1) + (c.p.mp <= 4 ? 3 : 1) },
  starfall: { name: "流星召喚", emoji: "🎇", mp: 7, cd: 5, target: "all", rarity: 3, desc: "召來流星雨：全體 0.6 倍傷害，並讓星靈陪你戰鬥 2 回合（每回合結束時 0.6 倍傷害；已經有星靈就延長）。",
    use: (S, t, log) => { log.push("🎇 流星雨劃過戰場！"); DV.aoe(S, 0.6 * S.p.fireMul, log); S.p.familiar = Math.max(S.p.familiar || 0, 2); log.push("  🌟 星靈跟著流星來了（2 回合）"); },
    ai: (c) => c.aoeVal(0.6 * c.p.fireMul) + (c.p.familiar >= 2 ? 0 : c.A * 0.6 * Math.min(2, c.turnsLeft)) },

  // —— 第二批擴充（2026-12）：補劇毒神話、守護史詩、星輝普通等缺口 ——
  firewall: { name: "火牆", emoji: "🧱", mp: 3, cd: 2, target: "all", rarity: 2, desc: "升起一道火牆：全體 0.35 倍傷害，附加 2 層灼燒（跟中毒一樣每回合扣血）。",
    use: (S, t, log) => { log.push("🧱 火牆從地面竄起！"); DV.aoe(S, 0.35 * S.p.fireMul, log); DV.alive(S.battle).forEach((e) => { e.poison += 2; }); log.push("  🔥 全體灼燒 +2"); },
    ai: (c) => c.aoeVal(0.35 * c.p.fireMul) + c.al.reduce((a, e) => a + Math.min(e.hp, 4) * 0.55, 0) },
  phoenix: { name: "鳳凰涅槃", emoji: "🐦‍🔥", mp: 7, cd: 5, target: "all", rarity: 4, desc: "化身浴火鳳凰：全體 0.9 倍傷害，附加 3 層灼燒；自己血量低於 30% 時，從火中重生回復 20% 最大生命。",
    use: (S, t, log) => {
      const p = S.p, low = p.hp < p.maxHp * 0.3; log.push("🐦‍🔥 鳳凰展翅，烈焰席捲戰場！"); DV.aoe(S, 0.9 * p.fireMul, log);
      DV.alive(S.battle).forEach((e) => { e.poison += 3; }); log.push("  🔥 全體灼燒 +3");
      if (low) { log.push("  🐦‍🔥 你從火焰中重生！"); DV.healPlayer(S, Math.round(p.maxHp * 0.2), log); }
    },
    ai: (c) => c.aoeVal(0.9 * c.p.fireMul) + c.al.reduce((a, e) => a + Math.min(e.hp, 6) * 0.55, 0) + (c.p.hp < c.p.maxHp * 0.3 ? c.healVal(Math.round(c.p.maxHp * 0.2)) : 0) },
  glacier: { name: "冰河斷層", emoji: "🧊", mp: 6, cd: 4, target: "enemy", rarity: 4, desc: "劈開冰河：單體 2.2 倍傷害；目標暈眩中時必定暴擊。",
    use: (S, t, log) => { const st = t.stun > 0; log.push(`🧊 冰河在 ${t.emoji}${t.name} 腳下裂開${st ? "（凍住的身體一碰就碎！）" : ""}`); DV.dealTo(S, t, baseAtk(S) * 2.2, log, st ? { forceCrit: true } : {}); },
    ai: (c, t) => c.dmgVal(t, 2.2, t.stun > 0 ? { forceCrit: true } : {}) },
  snakebite: { name: "蛇吻", emoji: "🐍", mp: 4, cd: 2, target: "enemy", rarity: 3, desc: "毒蛇咬下：單體 1.2 倍傷害並中毒 3 層；目標原本就中毒時，改成 6 層。",
    use: (S, t, log) => {
      const n = (t.poison || 0) > 0 ? 6 : 3; log.push(`🐍 毒蛇咬住 ${t.emoji}${t.name}`); DV.dealTo(S, t, baseAtk(S) * 1.2, log);
      if (t.alive) { t.poison += n; log.push(`  ☠️ ${t.name} 中毒 +${n}（共 ${t.poison} 層）`); }
    },
    ai: (c, t) => c.dmgVal(t, 1.2) + Math.min(t.hp, ((t.poison || 0) > 0 ? 6 : 3) * 1.5) * 0.55 },
  bonetide: { name: "蝕骨毒潮", emoji: "🦴", mp: 9, cd: 6, target: "all", rarity: 5, desc: "毒潮淹沒戰場：全體 0.8 倍傷害，然後每隻敵人身上的中毒層數翻倍（至少 +3 層）。",
    use: (S, t, log) => {
      log.push("🦴 蝕骨毒潮湧上戰場！"); DV.aoe(S, 0.8 * S.p.fireMul, log);
      DV.alive(S.battle).forEach((e) => { e.poison = Math.max((e.poison || 0) * 2, (e.poison || 0) + 3); }); log.push("  ☠️ 全體中毒層數翻倍");
    },
    ai: (c) => c.aoeVal(0.8 * c.p.fireMul) + c.al.reduce((a, e) => a + Math.min(e.hp, Math.max(e.poison || 0, 3) * 1.5) * 0.55, 0) },
  shuriken: { name: "暗器", emoji: "🎯", mp: 2, cd: 1, target: "all", rarity: 1, desc: "射出 2 枚暗器，各自飛向隨機敵人：每枚 0.55 倍傷害、暴擊率 +30%。",
    use: (S, t, log) => { log.push("🎯 暗器出手！"); for (let i = 0; i < 2; i++) { const al = DV.alive(S.battle); if (!al.length) break; DV.dealTo(S, al[Math.floor(DV.R(S) * al.length)], baseAtk(S) * 0.55, log, { aoe: true, critBonus: 0.3 }); } },
    ai: (c) => (c.al.length ? c.al.reduce((a, e) => a + c.dmgVal(e, 1.1 / c.al.length, { aoe: true, critBonus: 0.3 }), 0) : 0) },
  thornwall: { name: "荊棘壁壘", emoji: "🌵", mp: 5, cd: 3, target: "self", rarity: 3, desc: "築起荊棘壁壘：獲得 1.8 倍護盾值的護盾，這回合擋下的傷害全部反彈給攻擊者。",
    use: (S, t, log) => { const sh = Math.round(shieldAmt(S) * 1.8); DV.gainShield(S, sh, log); S.p.counter = true; log.push("  🌵 荊棘豎起，靠近的敵人會被刺傷"); },
    ai: (c) => { const sh = Math.round(shieldAmt(c.S) * 1.8); return c.shieldVal(sh) + Math.min(sh, c.incoming) * 0.6; } },
  starcharm: { name: "星輝護符", emoji: "🪬", mp: 0, cd: 2, target: "self", rarity: 1, desc: "握住星輝護符：獲得 0.6 倍護盾值的護盾，並回復 2 MP。",
    use: (S, t, log) => { DV.gainShield(S, Math.round(shieldAmt(S) * 0.6), log); S.p.mp = Math.min(S.p.maxMp, S.p.mp + 2); log.push("  🪬 護符發光，MP +2"); },
    ai: (c) => c.shieldVal(Math.round(shieldAmt(c.S) * 0.6)) + (c.p.mp <= 4 ? 3 : 0.8) },

  // —— 星源（彩蛋，三選一不會出現；解鎖後每一輪都會帶著，見 logic/eggs.js） ——
  // 我即是暗影：在禁書庫打倒「怠惰」時甦醒。平常要累積 3 格暗影值（每打贏一場 +1）才能用
  umbra: { name: "我即是暗影", emoji: "🌑", mp: 6, cd: 99, once: true, target: "all", rarity: 6, origin: true,
    desc: "影子吞沒戰場：全體 3 倍傷害（無視護盾、閃避、躺平結界，暴擊率 +20%），之後血量低於 30% 的小怪直接消滅。要 3 格暗影值（每打贏一場 +1）；每場限一次。",
    use: (S, t, log) => {
      log.push("🌑 我即是暗影——");
      for (const e of DV.alive(S.battle)) {
        if (e.lazy && !e.lazyBroken) {
          e.lazyBroken = true; e.lazy = false;
          log.push(`  🌑 ${e.emoji}${e.name} 的躺平結界被暗影吞噬了！`);
          DV.pureDamage(S, e, Math.round(e.maxHp * (DV.MON.sloth.breakDmg || 0.35)), log);
          if (e.alive && DV.MON.sloth.breakVuln) { e.vuln = Math.max(e.vuln || 0, DV.MON.sloth.breakVuln); log.push(`  🌑 暗影纏住了 ${e.name}：受到的傷害 +30%（${DV.MON.sloth.breakVuln} 回合）`); }
          if (e.alive && e.id === "sloth") { e.phase = 1; e.atk = Math.round(e.atk * (DV.MON.sloth.wake || 1.25)); log.push(`  🦥 ${e.name}：「……你把我吵醒了。」（真正的怠惰甦醒，攻擊力上升）`); }
          continue;
        }
        DV.dealTo(S, e, baseAtk(S) * 3, log, { pierce: true, aoe: true, critBonus: 0.2, noReflect: true, ignoreLazy: true });
        if (e.alive && !e.boss && e.hp / e.maxHp < 0.3) { log.push(`  🌑 ${e.emoji}${e.name} 被影子吞沒了`); DV.pureDamage(S, e, e.hp, log); }
      }
      S.p.umbraCharge = 0;
    },
    ai: (c) => (c.al.some((e) => e.lazy && !e.lazyBroken) ? 500 : c.aoeVal(3) + c.al.filter((e) => !e.boss).length * 6) },
  // 星誓爆裂：湖畔的誓約達成後，從石中拔出的劍。每天（現實時間）只能用一次，用完會力竭
  oath: { name: "星誓爆裂", emoji: "🌠", mp: 8, cd: 99, once: true, daily: true, target: "all", rarity: 6, origin: true,
    desc: "詠唱誓約之咒，以今天在現實中的努力為劍：全體 6 倍傷害（今天每做 1 小時有生產力的事 +0.5 倍，最多 +3 倍），無視護盾、閃避、結界。施放後力竭：MP 歸零、下回合受到的傷害 +30%。每天（現實時間）限用一次。",
    use: (S, t, log) => {
      const bonus = Math.min(3, ((S.battle.oathMin || 0) / 60) * 0.5), mul = 6 + bonus;
      log.push(`🌠 以今日之誓——星誓爆裂！（今天的努力讓威力變成 ${mul.toFixed(1)} 倍）`);
      for (const e of DV.alive(S.battle)) DV.dealTo(S, e, baseAtk(S) * mul, log, { pierce: true, aoe: true, noReflect: true, ignoreLazy: true });
      S.p.mp = 0; S.p.vuln = Math.max(S.p.vuln || 0, 1); S.battle.dailyUsed = true;
      log.push("  😵 力竭了……MP 歸零，下回合受到的傷害 +30%。");
    },
    // 一天只能用一次：留給拖延巨龍和怠惰（模擬顯示：太早用掉，打巨龍時就沒了）
    ai: (c) => (c.b.dailyUsed || (c.b.kind !== "boss" && c.b.kind !== "secret") ? -999 : c.aoeVal(6) + 12 - c.danger * 6) },
};
const STUN_SKILLS = Object.keys(SKILLS).filter((k) => (SKILLS[k].tags || []).includes("stun"));
const shieldAmt = (S) => S.p.shieldPow + Math.floor(S.p.maxHp / 20);

// ---------------- 技能流派（六系） ----------------
// 技能欄裡「同一流派」裝 2 個 → 啟動第 1 階加成；裝 3 個以上 → 第 2 階（取代第 1 階）
// 只算裝備中的技能；基本攻擊和星源技能不屬於任何流派
// 加成的實際效果寫在 logic/combat.js（搜尋 schoolTier）
const SCHOOLS = [
  { id: "fire",   name: "烈焰", emoji: "🔥", color: "#fb923c",
    skills: ["fireball", "meteor", "whirlwind", "chain", "starsigil", "dragonfire", "sparks", "lavaburst", "firewall", "phoenix"],
    tiers: ["烈焰技能傷害 +20%", "烈焰技能傷害 +40%，命中的敵人灼燒 +1"] },
  { id: "frost",  name: "寒霜", emoji: "❄️", color: "#7dd3fc",
    skills: ["bash", "smite", "freeze", "quake", "timestop", "frostbreath", "icicle", "permafrost", "glacier"],
    tiers: ["暈眩機率 +20%", "暈眩機率 +20%，被暈住的敵人凍傷 2 回合（受到傷害 +30%）"] },
  { id: "venom",  name: "劇毒", emoji: "🐍", color: "#86efac",
    skills: ["venom", "toxic", "sunder", "weaken", "drain", "burnlife", "detonate", "plague", "snakebite", "bonetide"],
    tiers: ["敵人毒發傷害 +50%", "敵人毒發傷害 +50%，中毒的敵人受到傷害 +20%"] },
  { id: "shadow", name: "暗影", emoji: "🗡️", color: "#c4b5fd",
    skills: ["pierce", "execute", "combo", "assassinate", "focus", "evade", "rend", "shadowstrike", "shadowdance", "shuriken"],
    tiers: ["暴擊率 +10%", "暴擊率 +10%、暴擊傷害 +40%，擊倒敵人回復 2 MP"] },
  { id: "guard",  name: "守護", emoji: "🛡️", color: "#fde68a",
    skills: ["shield", "fortress", "parry", "cleanse", "heal", "regen", "genesis", "shieldbash", "sanctuary", "thornwall"],
    tiers: ["護盾 +30%", "護盾 +30%，每回合開始回復 4% 最大生命"] },
  { id: "star",   name: "星輝", emoji: "✨", color: "#f9a8d4",
    skills: ["meditate", "rage", "familiar", "enchant", "phantom", "thousand", "stardust", "starfall", "starcharm"],
    tiers: ["每回合 MP 回復 +1", "每回合 MP 回復 +1，所有傷害 +15%"] },
];
const SCHOOL = Object.fromEntries(SCHOOLS.map((x) => [x.id, x]));
for (const x of SCHOOLS) for (const k of x.skills) SKILLS[k].school = x.id;
// 某流派在技能欄裡裝了幾個 / 目前第幾階（0 = 沒啟動）
const schoolCount = (loadout, id) => loadout.reduce((n, k) => n + (SKILLS[k] && SKILLS[k].school === id ? 1 : 0), 0);
const tierOf = (n) => (n >= 3 ? 2 : n >= 2 ? 1 : 0);
// 有「⭐ 星星貼紙」遺物時：同流派 2 個就直接是第Ⅱ階
const tierFor = (p, n) => (p && p.relics && p.relics.includes("sticker") ? (n >= 2 ? 2 : 0) : tierOf(n));
const schoolTier = (S, id) => tierFor(S.p, schoolCount(S.p.loadout, id));

// ---------------- 技能等級（Lv1～3） ----------------
// 三選一抽到「已經學會的技能」= 升級卡。只有屬於流派的技能能升級（基本攻擊、星源技能不行）
//   Lv2：效果 ×1.25（傷害、治療、護盾）
//   Lv3：效果 ×1.5，再加上該流派的「精通」效果
// 實際效果寫在 logic/combat.js（搜尋 skillPower、mastery）
const MAX_SKILL_LV = 3;
const LV_POWER = [1, 1, 1.25, 1.5];
const MASTERY = {
  fire: "精通：命中的敵人灼燒 +2",
  frost: "精通：這招的暈眩機率 +15%",
  venom: "精通：施放後，所有中毒的敵人中毒 +2",
  shadow: "精通：這招暴擊率 +20%",
  guard: "精通：施放後回復 6% 最大生命",
  star: "精通：冷卻 -1 回合",
};
const skillLv = (p, id) => Math.max(1, Math.min(MAX_SKILL_LV, (p.skillLv && p.skillLv[id]) || 1));
const canLevel = (id) => !!(SKILLS[id] && SKILLS[id].school);
const lvDesc = (id, lv) => (lv >= 3 ? `效果 ×1.5，${MASTERY[SKILLS[id].school]}` : lv === 2 ? "效果 ×1.25（傷害、治療、護盾）" : "");

// ---------------- 數值強化（三選一裡跟技能卡混在一起） ----------------
const UPGRADES = [
  { id: "atk",     name: "磨利武器", emoji: "🗡️", desc: "攻擊力 +3",                    max: 9, apply: (p) => { p.atk += 3; } },
  { id: "crit",    name: "鷹眼",     emoji: "🎯", desc: "暴擊率 +8%",                   max: 5, apply: (p) => { p.crit += 0.08; } },
  { id: "critdmg", name: "致命一擊", emoji: "💢", desc: "暴擊傷害 +35%",                max: 5, apply: (p) => { p.critDmg += 0.35; } },
  { id: "hp",      name: "強健體魄", emoji: "❤️", desc: "最大生命 +15，並回復 15",      max: 9, apply: (p) => { p.maxHp += 15; p.hp += 15; } },
  { id: "mpregen", name: "冥想呼吸", emoji: "🫁", desc: "每回合 MP 回復 +1",            max: 3, apply: (p) => { p.mpRegen += 1; } },
  { id: "mp",      name: "魔力泉",   emoji: "💧", desc: "最大 MP +4",                   max: 4, apply: (p) => { p.maxMp += 4; p.mp += 4; } },
  { id: "poison",  name: "淬毒",     emoji: "☠️", desc: "所有單體攻擊附加 2 層中毒",    max: 3, apply: (p) => { p.poisonStrike += 2; } },
  { id: "stun",    name: "震盪",     emoji: "💫", desc: "效果命中 +25%（更容易暈眩）",  max: 3, apply: (p) => { p.effHit += 0.25; } },
  { id: "shield",  name: "厚實護甲", emoji: "🧱", desc: "護盾值 +6",                    max: 4, apply: (p) => { p.shieldPow += 6; } },
  { id: "res",     name: "抗干擾",   emoji: "📵", desc: "效果抗性 +25%（更不容易中毒、凍住、虛弱）", max: 3, apply: (p) => { p.effRes += 0.25; } },
  { id: "fire",    name: "法術強化", emoji: "🔮", desc: "範圍技能傷害 +35%",            max: 4, apply: (p) => { p.fireMul += 0.35; } },
  { id: "leech",   name: "吸取",     emoji: "🧲", desc: "回復造成傷害的 12%",           max: 3, apply: (p) => { p.lifesteal += 0.12; } },
  { id: "cdr",     name: "急速冷卻", emoji: "⏱️", desc: "技能冷卻 -1 回合",             max: 1, apply: (p) => { p.cdr += 1; } },
];
const UPG = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));

// ---------------- 遺物（被動道具） ----------------
// 打贏菁英戰、守門 Boss 時，三選一的第一張是遺物；商店也有機會賣。每種只能拿一次，拿了就一直有效（這一輪）。
// 效果寫在 logic/combat.js（搜尋 hasRelic）；⚠️ 代號要跟 functions/_lib/rules.js 的 RELIC_IDS 一致
const RELICS = [
  { id: "pomodoro",    name: "番茄鐘",   emoji: "🍅", desc: "每到第 3、6、9…回合，技能不花 MP" },
  { id: "coffee",      name: "黑咖啡",   emoji: "☕", desc: "每場戰鬥開始時獲得 10 點護盾" },
  { id: "headphones",  name: "降噪耳機", emoji: "🎧", desc: "中毒每回合最多只扣你 3 HP" },
  { id: "todo",        name: "待辦清單", emoji: "📋", desc: "擊倒敵人時回復 2 MP" },
  { id: "icepack",     name: "冰敷袋",   emoji: "🧊", desc: "暈住敵人時，再對它造成 50% 攻擊力的傷害" },
  { id: "handwarmer",  name: "暖暖包",   emoji: "🔥", desc: "全體技能命中的敵人灼燒 +1" },
  { id: "lemon",       name: "檸檬片",   emoji: "🍋", desc: "敵人毒發後，50% 機率中毒層數不減少" },
  { id: "pocketmirror",name: "隨身鏡",   emoji: "🪞", desc: "護盾擋下傷害時，把擋下的 50% 反彈給攻擊者" },
  { id: "cutter",      name: "美工刀",   emoji: "✂️", desc: "每場戰鬥的第一次攻擊必定暴擊" },
  { id: "charm",       name: "平安符",   emoji: "🧧", desc: "每場戰鬥第一次受到致命傷害時，保留 1 HP" },
  { id: "bento",       name: "便當",     emoji: "🍱", desc: "打贏戰鬥時額外回復 10% 最大生命" },
  { id: "sticker",     name: "星星貼紙", emoji: "⭐", desc: "流派加成：同流派裝 2 個就直接啟動第Ⅱ階（但只裝 1 個沒有加成）" },
  { id: "candle",      name: "香氛蠟燭", emoji: "🕯️", desc: "戰鬥中每回合開始回復 2 HP" },
];
const RELIC = Object.fromEntries(RELICS.map((r) => [r.id, r]));
const hasRelic = (p, id) => !!(p && p.relics && p.relics.includes(id));

const ORIGIN = Object.keys(SKILLS).filter((k) => SKILLS[k].origin);
Object.assign(DV, { newPlayer, battleTemp, baseAtk, RARITY, SKILLS, STUN_SKILLS, ORIGIN, shieldAmt, UPGRADES, UPG, SCHOOLS, SCHOOL, schoolCount, tierOf, tierFor, schoolTier, RELICS, RELIC, hasRelic, MAX_SKILL_LV, LV_POWER, MASTERY, skillLv, canLevel, lvDesc });
})(typeof window !== "undefined" ? window : globalThis);
