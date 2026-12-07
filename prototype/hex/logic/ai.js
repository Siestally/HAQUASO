// =====================================================================
// 日常星航 Daily Voyage｜logic/ai.js
// 自動模擬：AI 玩家、平衡統計
// 純邏輯，不碰畫面。所有模組共用 DV 這個物件：別的模組的東西用 DV.名字 取用。
// =====================================================================
(function (root) {
"use strict";
const DV = (root.DV = root.DV || {});

// =====================================================================
// 自動模擬：讓 AI 玩 N 局，統計結果
// policy: "smart" 會看意圖、評估每個技能的 AI；"spam" 只會按攻擊的 AI（對照組）
// 通關定義：一天之內（BAL.dayReports 次現實回報）打倒拖延巨龍
// =====================================================================
// 給技能 ai() 用的評估工具
function aiContext(S) {
  const b = S.battle, p = S.p, al = DV.alive(b);
  const A = p.atk + 1.5;
  const incoming = al.reduce((a, e) => a + DV.estimate(S, e), 0) + p.poison;
  const totalHp = al.reduce((a, e) => a + e.hp + e.shield, 0);
  const critP = (bonus) => (p.focus > 0 ? 1 : Math.min(1, p.crit + (bonus || 0)));
  const threat = (e) => 1 + ({ shroom: 0.6, tv: 0.7, bat: 0.3, vamp: 0.3, imp: 0.2, frost: 0.2, spider: 0.2 }[e.id] || 0)
    + (e.id === "bomb" ? (e.fuse <= 1 ? 1.5 : 0.2) : 0) + (e.id === "wolf" ? 0.2 * e.rage : 0);
  const c = {
    S, b, p, al, A, incoming, totalHp,
    danger: incoming / Math.max(1, p.hp),
    turnsLeft: totalHp / Math.max(1, A),
    inc: (e) => DV.estimate(S, e),
    dmgVal: (e, mul, o = {}) => {
      if (!e.alive) return 0;
      let d = A * mul * (1 + critP(o.critBonus) * (p.critDmg - 1)) * (p.rage > 0 ? 1.5 : 1) * (p.weak > 0 ? 0.7 : 1) * (e.vuln > 0 ? 1.3 : 1);
      if (e.dodge && !o.aoe) d *= 1 - e.dodge;
      const eff = o.pierce ? d : Math.max(0, d - e.shield);
      let v = Math.min(eff, e.hp) * threat(e);
      if (eff >= e.hp) v += DV.estimate(S, e) * 1.5 + 3;
      if (e.reflect) v -= eff * e.reflect * 0.8;
      return v;
    },
    aoeVal: (mul) => al.reduce((a, e) => a + c.dmgVal(e, mul, { aoe: true }), 0),
    stunVal: (e, base) => {
      if (!e.alive || e.stun > 0) return 0;
      const ch = DV.effectChance(base, p.effHit, e.res);
      let v = ch * DV.estimate(S, e) * 1.3;
      if (DV.isPrep(e) && e.phase === 2) v += ch * 40; // 會蓄力的 Boss：打斷大招
      return v;
    },
    shieldVal: (amt) => Math.min(amt, incoming) * (c.danger > 0.5 ? 2.2 : c.danger > 0.3 ? 1.5 : 0.7),
    healVal: (h) => { const eff = Math.min(h, p.maxHp - p.hp), r = p.hp / p.maxHp; return eff * (r < 0.35 ? 1.6 : r < 0.6 ? 1 : 0.25); },
  };
  return c;
}
function aiBattle(S) {
  const b = S.battle, p = S.p;
  if (p.hp < p.maxHp * 0.35 && p.potions > 0) DV.usePotion(S);
  const c = aiContext(S);
  const dragon = c.al.find((e) => DV.isPrep(e)); // 巨龍和守門 Boss
  let best = null, bestV = -1e9;
  for (const id of DV.usableSkills(S)) {
    if (!DV.canUse(S, id)) continue;
    const s = DV.SKILLS[id];
    const targets = s.target === "enemy" || s.target === "any" ? DV.validTargets(S, id) : [null];
    for (const t of targets) {
      let v = s.ai(c, t) - s.mp * 0.6;
      // 巨龍下回合要蓄力完成：保留暈眩技能和 MP
      if (dragon && dragon.phase === 1 && dragon.stun === 0) {
        if (DV.STUN_SKILLS.includes(id)) v -= 25;
        const reserve = Math.min(...p.loadout.filter((k) => DV.STUN_SKILLS.includes(k)).map((k) => DV.SKILLS[k].mp), 99);
        if (reserve < 99 && p.mp - s.mp + p.mpRegen < reserve) v -= 20;
      }
      if (v > bestV) { bestV = v; best = { id, t }; }
    }
  }
  return DV.playerAct(S, best.id, best.t ? best.t.uid : undefined);
}
// 對照組：只會按「攻擊」的玩家（不用技能、不喝藥水、目標只挑第一隻）
function aiSpam(S) {
  const t = DV.validTargets(S, "strike")[0];
  return DV.playerAct(S, "strike", t.uid);
}
// AI 心中的技能排行（自動模擬換技能、挑三選一用）
const AI_SK = { bash: 6, smite: 5.5, fireball: 5, chain: 5, quake: 5.2, heal: 5, drain: 4.6, freeze: 4.6, timestop: 4.4, meteor: 4.2,
  combo: 4.2, execute: 4, rage: 4, shield: 4, familiar: 3.8, assassinate: 3.8, fortress: 3.6, evade: 3.6, focus: 3.5, sunder: 3.4,
  toxic: 3.4, regen: 3.2, pierce: 3.2, venom: 3.1, whirlwind: 3, parry: 3, weaken: 3, cleanse: 2.6, meditate: 2.5, burnlife: 2,
  phantom: 5.6, starsigil: 5.6, frostbreath: 6.3, rend: 5.8, enchant: 4.5, thousand: 7, dragonfire: 7.2, genesis: 6.6,
  sparks: 4.6, lavaburst: 4.6, icicle: 3.6, permafrost: 7, detonate: 3.8, plague: 5.4, shadowstrike: 3.4, shadowdance: 6.8, // 第一批擴充
  shieldbash: 4, sanctuary: 5.6, stardust: 3.4, starfall: 4.6,
  firewall: 4.4, phoenix: 6.4, glacier: 5.8, snakebite: 4.6, bonetide: 7, shuriken: 3.4, thornwall: 4.4, starcharm: 3.4,
  umbra: 8, oath: 6 };
const AI_RELIC = { sticker: 5, charm: 4, coffee: 4, pomodoro: 3.5, bento: 3.5, todo: 3, cutter: 3, candle: 3, pocketmirror: 2.5, icepack: 2.5, handwarmer: 2.5, lemon: 2, headphones: 2 }; // AI 心中的遺物價值（跟數值強化比較）
const AI_UPG = { atk: 5, hp: 4, leech: 3.2, crit: 3, fire: 2.8, cdr: 3, mpregen: 2.5, critdmg: 2, shield: 2, stun: 2.2, poison: 2, res: 1.8, mp: 1.4 };
// 一組技能欄的分數：技能本身 + 流派加成（第 1 階 +2.5、第 2 階再 +2.5）+ 沒帶暈眩技能扣分（打巨龍要用）
const SCHOOL_BONUS = [0, 2.5, 5];
function loadoutScore(set) {
  let v = set.reduce((a, k) => a + AI_SK[k] + 1.2 * (DV.skillLv(CUR_P, k) - 1), 0); // 等級越高越想帶
  for (const x of DV.SCHOOLS) v += SCHOOL_BONUS[DV.tierFor(CUR_P, DV.schoolCount(set, x.id))];
  if (!set.some((k) => DV.STUN_SKILLS.includes(k))) v -= 6;
  return v;
}
let CUR_P = { skillLv: {} };
function aiLoadout(S) {
  const p = S.p; CUR_P = p;
  const pool = p.skills.filter((k) => !DV.SKILLS[k].origin).sort((a, b) => AI_SK[b] - AI_SK[a]); // 星源技能不佔技能欄
  // 先依分數填滿，再一個一個試著換掉，換了分數更高就換（考慮流派搭配）
  const chosen = pool.slice(0, p.slots);
  for (let improved = true, guard = 0; improved && guard < 10; guard++) {
    improved = false;
    for (let i = 0; i < chosen.length; i++) for (const k of pool) {
      if (chosen.includes(k)) continue;
      const trial = chosen.slice(); trial[i] = k;
      if (loadoutScore(trial) > loadoutScore(chosen) + 1e-9) { chosen[i] = k; improved = true; }
    }
  }
  p.loadout = chosen;
}
function aiPickUpgrade(S) {
  const p = S.p;
  const worst = p.loadout.length < p.slots ? 0 : Math.min(...p.loadout.map((k) => AI_SK[k]));
  const w = (key) => {
    const [type, id] = key.split(":");
    if (type === "re") return AI_RELIC[id] || 4; // 遺物
    if (type === "lv") return p.loadout.includes(id) ? 3 + AI_SK[id] * 0.3 + (DV.skillLv(p, id) === 2 ? 0.8 : 0) : 1; // 升級：裝備中的技能才值得
    if (type === "up") return AI_UPG[id] + (id === "critdmg" && p.crit >= 0.18 ? 1.5 : 0) + (id === "hp" && p.maxHp >= 110 ? -2 : 0);
    const sameSchool = DV.schoolCount(p.loadout, DV.SKILLS[id].school); // 能湊成流派的技能比較想要
    return Math.max(1, (AI_SK[id] - worst) * 1.5 + 2 + (sameSchool >= 1 ? 1.5 : 0));
  };
  return S.pendingUpgrade.slice().sort((a, b) => w(b) - w(a) + (DV.R(S) - 0.5) * 0.6)[0];
}
function aiChooseHex(S) {
  const { cells, distEnd, end } = S.map, p = S.p, hpF = p.hp / p.maxHp;
  let best = null, bestScore = -1e9;
  for (const k of DV.neighbors(cells, S.pos)) {
    const c = cells[k];
    let v = -3 * distEnd[k];
    if (!c.done || c.type === "shop") {
      v += { chest: 4, rest: hpF < 0.6 ? 6 : 0.3, shop: p.gold >= 30 ? 3 : 0, event: 2, combat: hpF > 0.5 ? 1.5 : -3,
        elite: hpF > 0.75 ? 1 : -6, portal: hpF > 0.55 || p.potions ? 0 : -4, boss: hpF > 0.7 || p.potions >= 2 ? 0 : -5, empty: 0 }[c.type] || 0;
    } else v -= 0.5;
    if (k === S.prev) v -= 1;
    v += DV.R(S) * 0.3;
    if (k === end && hpF > 0.45) v += 2;
    if (v > bestScore) { bestScore = v; best = k; }
  }
  return best;
}
function runAI(S, budget, policy = "smart") {
  let reports = 0, guard = 0;
  while (!S.won && guard++ < 6000) {
    if (S.pendingUpgrade) { DV.chooseUpgrade(S, aiPickUpgrade(S)); if (policy === "smart") aiLoadout(S); continue; }
    if (S.battle) { const r = policy === "spam" ? aiSpam(S) : aiBattle(S); if (r && r.result === "lose") S._killers.push(r.killer || "?"); continue; }
    if (S.steps <= 0) {
      if (reports >= budget) break;
      reports++;
      // 模擬一般人的一天：20% 在耍廢，其他時候做各種事，每件花 15～90 分鐘
      const procr = DV.chance(S, 0.2);
      DV.applyReport(S, procr ? { category: "phone", minutes: DV.ri(S, 15, 60) }
        : { category: DV.pick(S, ["study", "study", "chores", "exercise", "social", "rest"]), minutes: DV.ri(S, 15, 90) });
      continue;
    }
    const ev = DV.moveTo(S, aiChooseHex(S));
    if (ev.type === "event") { const ch = DV.EVENTS[ev.event].choices; let i = Math.floor(DV.R(S) * ch.length); if (ch[i].needGold && S.p.gold < ch[i].needGold) i = 1 - i; DV.resolveEvent(S, ev.event, i); }
    if (ev.type === "shop") {
      if (S.p.gold >= 35 && DV.unownedSkills(S).length && DV.R(S) < 0.5) DV.buy(S, "scroll");
      else if (S.p.gold >= 30) DV.buy(S, "upgrade");
      else if (S.p.gold >= 15 && S.p.potions < 2) DV.buy(S, "potion");
      S.map.cells[S.pos].done = true;
    }
  }
  return reports;
}
function simulate(N = 1000, opts = {}) {
  const budget = opts.dayReports ?? DV.BAL.dayReports;
  const useDDA = opts.dda !== false;
  const st = { wins: 0, reports: 0, floor: [0, 0, 0], battles: 0, losses: 0, killers: {}, upgrades: 0, skills: 0, slots: 0, dda: 0 };
  const saveMax = DV.BAL.ddaMax;
  if (!useDDA) DV.BAL.ddaMax = 0;
  for (let i = 0; i < N; i++) {
    const S = DV.newGame(`sim-${opts.seed || ""}-${i}`);
    S._killers = [];
    const reports = runAI(S, budget, opts.policy || "smart");
    if (S.won) st.wins++;
    st.reports += reports;
    st.floor[S.floor]++;
    st.battles += S.battlesWon + S.battlesLost; st.losses += S.battlesLost;
    S._killers.forEach((k) => (st.killers[k] = (st.killers[k] || 0) + 1));
    st.upgrades += Object.values(S.p.upgrades).reduce((a, b) => a + b, 0);
    st.skills += S.p.skills.length; st.slots += S.p.slots;
    st.dda += S.dda;
  }
  DV.BAL.ddaMax = saveMax;
  const pct = (x) => Math.round((x / N) * 1000) / 10;
  const avg = (x) => Math.round((x / N) * 10) / 10;
  const totalK = Object.values(st.killers).reduce((a, b) => a + b, 0) || 1;
  return {
    局數: N,
    當日通關率: pct(st.wins) + "%",
    平均回報次數: avg(st.reports),
    停在第1層: pct(st.floor[0]) + "%",
    停在第2層: pct(st.floor[1]) + "%",
    到達第3層: pct(st.floor[2]) + "%",
    戰鬥勝率: Math.round((1 - st.losses / Math.max(1, st.battles)) * 1000) / 10 + "%",
    平均數值強化: avg(st.upgrades),
    平均擁有技能: avg(st.skills),
    平均技能欄: avg(st.slots),
    結束時動態難度: (st.dda / N >= 0 ? "+" : "") + Math.round((st.dda / N) * 100) + "%",
    最常擊倒玩家: Object.entries(st.killers).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k} ${Math.round((v / totalK) * 100)}%`).join("、") || "無",
    _winRate: st.wins / N,
  };
}

Object.assign(DV, { aiContext, aiBattle, aiSpam, AI_SK, AI_UPG, aiLoadout, aiPickUpgrade, aiChooseHex, runAI, simulate });
})(typeof window !== "undefined" ? window : globalThis);
