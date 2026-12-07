// =====================================================================
// 日常星航 Daily Voyage｜logic/combat.js
// 戰鬥：傷害計算、玩家回合、敵人回合、勝負、動態難度
// 純邏輯，不碰畫面。所有模組共用 DV 這個物件：別的模組的東西用 DV.名字 取用。
// =====================================================================
(function (root) {
"use strict";
const DV = (root.DV = root.DV || {});

// 特效通知：畫面那邊（fx.js）可以設定 DV.fx 來接收「誰打了誰、打多少、有沒有暴擊」，用來播放特效和音效。
// 只是通知，不會改變任何規則；自動模擬和伺服器沒有設定 DV.fx，所以完全不受影響。
const fx = (ev) => { if (DV.fx) DV.fx(ev); };

// ---------------- 戰鬥 ----------------
function startBattle(S, hexKey, kind) {
  const enemies = DV.makeWave(S, kind);
  S.battle = { hexKey, kind, enemies, nextUid: enemies.length, cds: {}, round: 1, log: [], over: null, lastHit: null, fresh: {} };
  Object.assign(S.p, DV.battleTemp(), { poison: S.p.poison || 0 });
  S.p.mp = S.p.maxMp;
  const b = S.battle;
  if (DV.hasRelic(S.p, "coffee")) { S.p.shield += 10; b.log.push("☕ 黑咖啡：獲得 10 點護盾"); }
  if (DV.hasRelic(S.p, "cutter")) S.p.focus = Math.max(S.p.focus, 1); // 美工刀：第一次攻擊必定暴擊
  b.log.push(`⚔️ ${enemies.map((e) => e.emoji + e.name).join("、")} 出現了！`);
  const aff = enemies.filter((e) => e.affix && e.affix.length);
  if (aff.length) b.log.push(`💀 菁英詞綴：${aff.map((e) => `${e.name}（${e.affix.map((a) => DV.AFFIXES[a].emoji + DV.AFFIXES[a].name).join("、")}）`).join("；")}`);
  if (kind === "boss") b.log.push("🐉 拖延巨龍：「再滑五分鐘就好……你明明也這麼想的，對吧？」");
  if (kind === "portal" && enemies[0].id === "doom") b.log.push("📱 無盡滑動：「下一則會更好看喔……再一則就好。」");
  if (kind === "portal" && enemies[0].id === "mist") b.log.push("🌫️ 分心迷霧：「剛剛要做什麼來著？……不重要，對吧？」");
  if (kind === "secret") {
    b.log.push("🦥 怠惰：「……好麻煩。你就不能明天再來嗎？」");
    b.log.push("🛡️ 躺平結界：怠惰受到的傷害只剩 10%。撐過兩回合，你的影子就會甦醒。");
    b.acts = 0;
  }
}
const alive = (b) => b.enemies.filter((e) => e.alive);
function validTargets(S, skill) {
  const al = alive(S.battle), s = DV.SKILLS[skill];
  if (s.target === "enemy") { const taunt = al.filter((e) => e.taunt); if (taunt.length) return taunt; }
  return al;
}
// 星源技能（彩蛋）不佔技能欄：拿到之後，戰鬥中一直都會出現在技能列的最後面
// 禁書庫裡暗影甦醒時，就算還沒拿到「我即是暗影」也會出現這個按鈕（而且不用 MP、不用暗影值）
const lentUmbra = (S) => !!(S.battle && S.battle.umbraAwake);
const ownedOrigin = (S) => DV.ORIGIN.filter((k) => S.p.skills.includes(k));
const usableSkills = (S) => [...new Set(["strike", ...S.p.loadout.filter((k) => !DV.SKILLS[k].origin), ...ownedOrigin(S), ...(lentUmbra(S) ? ["umbra"] : [])])];
const mpCost = (S, skill) => (skill === "umbra" && lentUmbra(S) ? 0
  : DV.hasRelic(S.p, "pomodoro") && S.battle && S.battle.round % 3 === 0 ? 0 // 番茄鐘：第 3、6、9…回合不花 MP
  : DV.SKILLS[skill].mp);
function canUse(S, skill) {
  const b = S.battle, s = DV.SKILLS[skill];
  if (!b || b.over || !s) return false;
  const lent = skill === "umbra" && lentUmbra(S);
  if (!s.basic && !lent && !(s.origin ? S.p.skills.includes(skill) : S.p.loadout.includes(skill))) return false;
  if (skill === "umbra" && !lent && (S.p.umbraCharge || 0) < 3) return false; // 暗影值不夠
  if (s.daily && b.dailyUsed) return false; // 今天已經用過了
  return S.p.mp >= mpCost(S, skill) && (b.cds[skill] || 0) === 0;
}
// 不吃任何加成、不會暴擊的傷害（暗影吞噬結界、處決用）
function pureDamage(S, e, amount, log) {
  if (!e.alive) return 0;
  const d = Math.max(0, Math.min(e.hp, Math.round(amount)));
  e.hp -= d; log.push(`  → ${e.emoji}${e.name} 受到 ${d} 傷害`);
  fx({ k: "hit", uid: e.uid, dmg: d, crit: false, blocked: 0, hp: e.hp, max: e.maxHp, shield: e.shield, big: true });
  if (e.hp <= 0) killEnemy(S, e, log);
  return d;
}
function effectChance(base, hit, res) { return Math.max(0, Math.min(0.95, base * (1 + hit) * (1 - res))); }
function tryStun(S, e, base, log) {
  if (!e.alive) return false;
  const frost = DV.schoolTier(S, "frost");
  const castId = S.battle && S.battle.casting;
  const mastery = castId && DV.SKILLS[castId].school === "frost" && DV.skillLv(S.p, castId) >= 3 ? 0.15 : 0; // 寒霜精通
  if (DV.chance(S, effectChance(Math.min(1, base + mastery), S.p.effHit + (frost ? 0.2 : 0), e.res))) {
    e.stun = 1;
    if (frost >= 2) e.vuln = Math.max(e.vuln || 0, 2); // 寒霜第 2 階：凍傷 = 易傷 2 回合
    if (DV.hasRelic(S.p, "icepack")) { log.push("  🧊 冰敷袋"); dealTo(S, e, S.p.atk * 0.5, log, { aoe: true, noReflect: true }); }
    if (DV.isPrep(e) && e.phase === 2) { e.phase = 0; log.push(`  💫 ${e.name}被打暈，蓄力被打斷了！`); }
    else log.push(`  💫 ${e.name} 暈眩了！`);
    fx({ k: "stun", uid: e.uid });
    return true;
  }
  log.push(`  ${e.name} 抵抗了暈眩。`); fx({ k: "resist", uid: e.uid }); return false;
}
// 玩家打怪物（所有傷害都走這裡）
function dealTo(S, e, base, log, o = {}) {
  const p = S.p;
  if (!e.alive) return 0;
  if (e.dodge && !o.aoe && DV.chance(S, e.dodge)) { log.push(`  → ${e.emoji}${e.name} 閃開了！`); fx({ k: "dodge", uid: e.uid }); return 0; }
  // 技能流派加成（見 logic/skills.js 的 SCHOOLS）
  const castId = S.battle && S.battle.casting, casting = castId ? DV.SKILLS[castId].school : null;
  const lv = castId ? DV.skillLv(p, castId) : 1; // 技能等級
  const tFire = casting === "fire" ? DV.schoolTier(S, "fire") : 0;
  const tShadow = DV.schoolTier(S, "shadow");
  const schoolMul = DV.LV_POWER[lv] * (1 + 0.2 * tFire) * (DV.schoolTier(S, "star") >= 2 ? 1.15 : 1) * (e.poison > 0 && DV.schoolTier(S, "venom") >= 2 ? 1.2 : 1);
  let crit = !!o.forceCrit;
  if (!crit && p.focus > 0) { crit = true; p.focus--; }
  if (!crit) crit = DV.chance(S, p.crit + (o.critBonus || 0) + (p.enchant > 0 ? 0.15 : 0) + (tShadow ? 0.1 : 0) + (lv >= 3 && casting === "shadow" ? 0.2 : 0));
  let dmg = base * schoolMul * (p.rage > 0 ? 1.5 : 1) * (p.enchant > 0 ? 1.25 : 1) * (p.weak > 0 ? 0.7 : 1) * (e.vuln > 0 ? 1.3 : 1) * (crit ? p.critDmg + (tShadow >= 2 ? 0.4 : 0) : 1);
  if (e.lazy && !e.lazyBroken && !o.ignoreLazy) dmg *= 0.1; // 躺平結界：只剩 10%
  if (!o.pierce && DV.hasAffix(e, "armored")) dmg *= 0.75; // 詞綴：堅硬
  dmg = Math.max(1, Math.round(dmg));
  let d = dmg;
  if (e.shield > 0 && !o.pierce) { const ab = Math.min(e.shield, d); e.shield -= ab; d -= ab; }
  e.hp = Math.max(0, e.hp - d);
  log.push(`  → ${e.emoji}${e.name} 受到 ${d} 傷害${crit ? "（暴擊！）" : ""}${dmg > d ? `（護盾擋下 ${dmg - d}）` : ""}`);
  fx({ k: "hit", uid: e.uid, dmg: d, crit, blocked: dmg - d, hp: e.hp, max: e.maxHp, shield: e.shield });
  if (p.lifesteal && d > 0) healPlayer(S, Math.round(d * p.lifesteal), null);
  if (p.poisonStrike && !o.aoe && e.alive && d > 0) e.poison += p.poisonStrike;
  if (e.reflect && d > 0 && !o.noReflect) { const r = Math.max(1, Math.round(d * e.reflect)); p.hp = Math.max(1, p.hp - r); log.push(`  🪞 鏡子把 ${r} 點傷害反彈給你`); }
  if (tFire >= 2 && e.hp > 0 && d > 0) e.poison += 1; // 烈焰第 2 階：灼燒 +1
  if (lv >= 3 && casting === "fire" && e.hp > 0 && d > 0) e.poison += 2; // 烈焰精通：灼燒 +2
  if (castId && DV.SKILLS[castId].target === "all" && e.hp > 0 && d > 0 && DV.hasRelic(p, "handwarmer")) e.poison += 1; // 暖暖包
  if (e.hp <= 0) {
    killEnemy(S, e, log);
    if (tShadow >= 2 && p.mp < p.maxMp) { p.mp = Math.min(p.maxMp, p.mp + 2); log.push("  🗡️ 暗影流派：MP +2"); }
    if (DV.hasRelic(p, "todo") && p.mp < p.maxMp) { p.mp = Math.min(p.maxMp, p.mp + 2); log.push("  📋 待辦清單：MP +2"); }
  }
  return d;
}
function aoe(S, mul, log) { for (const e of alive(S.battle)) dealTo(S, e, DV.baseAtk(S) * mul, log, { aoe: true }); }
const skillPower = (S) => (S.battle && S.battle.casting ? DV.LV_POWER[DV.skillLv(S.p, S.battle.casting)] : 1);
function healPlayer(S, h, log) {
  if (log) h = Math.round(h * skillPower(S)); // 技能等級
  const p = S.p, v = Math.max(0, Math.min(p.maxHp - p.hp, h));
  p.hp += v; if (log && v) log.push(`  💚 回復 ${v} HP`); if (v) fx({ k: "heal", v, quiet: !log, php: p.hp, pmax: p.maxHp }); return v;
}
function gainShield(S, amt, log) { amt = Math.round(amt * skillPower(S) * (DV.schoolTier(S, "guard") ? 1.3 : 1)); /* 技能等級、守護流派 */ S.p.shield += amt; log.push(`🛡️ 你獲得 ${amt} 點護盾（目前 ${S.p.shield}），持續到你的下回合`); fx({ k: "shield", v: amt }); }
function killEnemy(S, e, log) {
  e.alive = false;
  log.push(`  💀 ${e.emoji}${e.name} 被擊倒了！`);
  fx({ k: "kill", uid: e.uid });
  if (e.id === "bomb" && !e.exploded) hitPlayer(S, e, 3, log, "  💣 炸彈碎片噴到你", true);
  // 詞綴：分裂（分身不會再分裂）
  if (DV.hasAffix(e, "split") && !e.splitChild && spawn(S, e.id, log)) {
    const c = S.battle.enemies[S.battle.enemies.length - 1];
    c.hp = c.maxHp = Math.max(1, Math.round(e.maxHp * 0.4)); c.splitChild = true; c.name = e.name + "的分身";
    log.push(`  🧬 ${e.name} 分裂了！`);
  }
}
// 怪物打玩家（所有傷害都走這裡）
function hitPlayer(S, e, base, log, label, raw) {
  const p = S.p;
  if (!raw && p.evade > 0) { p.evade--; log.push(`${label}……但只打到殘影！`); fx({ k: "pevade", uid: e.uid }); return -1; } // -1 = 閃過
  const berserk = !raw && DV.hasAffix(e, "berserk") && e.hp < e.maxHp / 2 ? 1.5 : 1; // 詞綴：狂暴
  let dmg = raw ? base : base * berserk * (e.weak > 0 ? 0.7 : 1) * (p.vuln > 0 ? 1.3 : 1) * (1 + 0.25 * (e.rage || 0));
  dmg = Math.max(0, Math.round(dmg));
  let d = dmg;
  if (p.shield > 0) {
    const ab = Math.min(p.shield, d); p.shield -= ab; d -= ab;
    if (ab > 0 && p.counter && e.alive && !raw) { log.push(`  🤺 你把 ${ab} 點傷害反擊回去`); dealTo(S, e, ab, log, { aoe: true, forceNoCrit: true }); }
    if (ab > 0 && e.alive && !raw && DV.hasRelic(p, "pocketmirror")) { log.push("  🪞 隨身鏡反射"); dealTo(S, e, ab * 0.5, log, { aoe: true, noReflect: true }); }
  }
  if (d >= p.hp && p.hp > 1 && DV.hasRelic(p, "charm") && !S.battle.charmUsed) { S.battle.charmUsed = true; const cut = d - (p.hp - 1); d -= cut; dmg -= cut; log.push("  🧧 平安符發光，你撐住了最後一口氣！"); }
  p.hp = Math.max(0, p.hp - d);
  S.battle.lastHit = e.name;
  fx({ k: "phit", uid: e.uid, id: e.id, dmg: d, blocked: dmg - d, raw: !!raw, php: p.hp, pmax: p.maxHp });
  log.push(`${label}，你受到 ${d} 傷害${dmg > d ? `（護盾擋下 ${dmg - d}）` : ""}`);
  if (!raw && d > 0 && e.alive && DV.hasAffix(e, "vampiric")) { const h = Math.min(e.maxHp - e.hp, Math.round(d * 0.5)); if (h > 0) { e.hp += h; log.push(`  🩸 ${e.name} 吸血 +${h}`); } }
  if (!raw && d > 0 && DV.hasAffix(e, "corrode") && DV.chance(S, 1 - Math.min(0.95, p.effRes))) { p.poison += 2; log.push(`  🧪 腐蝕：你中毒 +2（現在 ${p.poison} 層）`); }
  return d;
}

// 玩家行動
function playerAct(S, skill, targetUid) {
  const b = S.battle, p = S.p;
  if (!canUse(S, skill)) return { error: "現在不能使用這個技能" };
  const log = [`【第 ${b.round} 回合】`];
  const s = DV.SKILLS[skill];
  p.mp -= mpCost(S, skill);
  const lv3 = DV.skillLv(p, skill) >= 3 ? s.school : null; // Lv3 精通
  if (s.cd) b.cds[skill] = Math.max(1, s.cd - p.cdr - (lv3 === "star" && s.cd < 99 ? 1 : 0)) + 1; // +1：下回合開始時會先減 1
  let t = null;
  if (s.target === "enemy" || s.target === "any") {
    const ts = validTargets(S, skill);
    t = ts.find((e) => e.uid === targetUid) || ts[0];
  }
  fx({ k: "cast", id: skill, uid: t ? t.uid : null, mp: p.mp, mpMax: p.maxMp, lv: DV.skillLv(p, skill) }); // lv：特效用（Lv3 魔法陣）
  b.casting = skill; // 讓 dealTo 知道是哪個流派的技能
  s.use(S, t, log);
  if (lv3 === "venom") { const ps = alive(b).filter((e) => e.poison > 0); ps.forEach((e) => { e.poison += 2; }); if (ps.length) log.push("  🐍 劇毒精通：中毒的敵人毒性 +2"); }
  if (lv3 === "guard") healPlayer(S, Math.round(p.maxHp * 0.06 / DV.LV_POWER[3]), log); // 守護精通（除掉等級倍率，實際回 6%）
  b.casting = null;
  return finishPlayerTurn(S, log);
}
// 現實回報觸發的免費一擊（必定暴擊，不消耗回合）
function realityStrike(S, targetUid, bonus = 6) {
  const b = S.battle; if (!b || b.over) return null;
  const ts = validTargets(S, "strike");
  const t = ts.find((e) => e.uid === targetUid) || ts[0];
  const log = [`💥 現實中的努力化成一道光，擊向 ${t.emoji}${t.name}！`];
  fx({ k: "cast", id: "reality", uid: t.uid });
  if (b.kind === "secret" && !b.umbraAwake) { b.umbraAwake = true; log.push("🌑 現實中的努力讓你的影子變深了……「暗影」甦醒了！"); fx({ k: "awaken" }); }
  dealTo(S, t, S.p.atk + bonus, log, { forceCrit: true });
  b.log.push(...log);
  if (S.p.hp <= 0) return loseBattle(S, log);
  if (!alive(b).length) return winBattle(S, log);
  return { log };
}
function usePotion(S) {
  const p = S.p;
  if (p.potions <= 0 || p.hp >= p.maxHp) return null;
  p.potions--; const h = 30; p.hp = Math.min(p.maxHp, p.hp + h); p.poison = 0;
  const msg = `🧪 你喝下藥水，回復 ${h} HP，解除中毒。`;
  if (S.battle) S.battle.log.push(msg);
  return msg;
}
function flee(S) {
  if (!S.battle) return;
  S.battle = null; S.pos = S.prev;
  Object.assign(S.p, DV.battleTemp(), { poison: 0 });
  return "🏃 你退回了上一格。怪物還在那裡等你。";
}

function endPlayerTurn(S, log) {
  const b = S.battle, p = S.p;
  if (p.familiar > 0 && alive(b).length) {
    const al = alive(b), t = al[Math.floor(DV.R(S) * al.length)];
    log.push(`🌟 星靈攻擊 ${t.emoji}${t.name}`);
    fx({ k: "cast", id: "familiarHit", uid: t.uid });
    dealTo(S, t, p.atk * 0.6, log, { aoe: true, noReflect: true });
    p.familiar--;
  }
  for (const k of ["rage", "enchant", "weak", "vuln"]) if (p[k] > 0 && !b.fresh[k]) p[k]--;
  b.fresh = {};
}
function startPlayerTurn(S, log) {
  const b = S.battle, p = S.p;
  p.shield = 0; p.counter = false;
  p.mp = Math.min(p.maxMp, p.mp + p.mpRegen + (DV.schoolTier(S, "star") ? 1 : 0)); // 星輝流派：MP 回復 +1
  for (const k in b.cds) if (b.cds[k] > 0) b.cds[k]--;
  if (p.poison > 0) { const pd = DV.hasRelic(p, "headphones") ? Math.min(3, p.poison) : p.poison; /* 降噪耳機 */ p.hp = Math.max(0, p.hp - pd); fx({ k: "pdot", dmg: pd, php: p.hp, pmax: p.maxHp }); log.push(`☠️ 毒素發作，你受到 ${pd} 傷害`); p.poison--; if (p.hp <= 0) b.lastHit = "分心中毒"; }
  if (p.regen > 0 && p.hp > 0) { healPlayer(S, p.regenAmt, log); p.regen--; }
  if (p.hp > 0 && DV.hasRelic(p, "candle")) healPlayer(S, 2, null); // 香氛蠟燭
  if (p.hp > 0 && DV.schoolTier(S, "guard") >= 2) healPlayer(S, Math.max(2, Math.round(p.maxHp * 0.04)), log); // 守護第 2 階
  b.round++;
}
function finishPlayerTurn(S, log) {
  const b = S.battle, p = S.p;
  // 禁書庫：行動兩次之後，影子甦醒
  if (b.kind === "secret" && !b.umbraAwake && ++b.acts >= 2) { b.umbraAwake = true; log.push("🌑 你的影子在腳下顫動……「暗影」甦醒了！按「🌑 我即是暗影」吞噬躺平結界！"); fx({ k: "awaken" }); }
  for (let guard = 0; guard < 6; guard++) {
    if (p.hp <= 0) return loseBattle(S, log);
    endPlayerTurn(S, log);
    if (p.hp <= 0) return loseBattle(S, log);
    if (!alive(b).length) return winBattle(S, log);
    enemyPhase(S, log);
    if (p.hp <= 0) return loseBattle(S, log);
    if (!alive(b).length) return winBattle(S, log);
    startPlayerTurn(S, log);
    if (p.hp <= 0) return loseBattle(S, log);
    if (p.stun > 0) { p.stun--; log.push(`【第 ${b.round} 回合】`, p.sleep ? "😴 你睡著了，這回合無法行動……" : p.exhaust ? "😵 你力竭了，這回合動不了……" : "🥶 你被凍住了，這回合無法行動！"); p.exhaust = false; p.sleep = false; continue; }
    break;
  }
  b.log.push(...log);
  return { log };
}

function enemyPhase(S, log) {
  const b = S.battle, p = S.p;
  for (const e of b.enemies) if (e.alive) e.shield = 0; // 敵方護盾持續到下一個敵方階段
  fx({ k: "phase", p: "enemy" });
  for (const e of b.enemies.slice()) {
    if (!e.alive || p.hp <= 0) continue;
    e.turn++;
    if (e.poison > 0) {
      const pd = DV.schoolTier(S, "venom") ? Math.round(e.poison * 1.5) : e.poison; // 劇毒流派：毒發傷害 +50%
      const dd = Math.min(e.hp, pd);
      e.hp = Math.max(0, e.hp - pd); fx({ k: "dot", uid: e.uid, dmg: dd, hp: e.hp, max: e.maxHp }); log.push(`☠️ ${e.emoji}${e.name} 毒發，受到 ${pd} 傷害`); if (!(DV.hasRelic(p, "lemon") && DV.chance(S, 0.5))) e.poison--; // 檸檬片
      if (e.hp <= 0) { killEnemy(S, e, log); continue; }
    }
    if (DV.hasAffix(e, "regen") && e.hp < e.maxHp && !(e.poison > 0)) { const h = Math.min(e.maxHp - e.hp, Math.max(1, Math.round(e.maxHp * 0.08))); e.hp += h; log.push(`💗 ${e.emoji}${e.name} 再生 +${h}`); fx({ k: "eheal", uid: e.uid, from: e.uid, v: h, hp: e.hp, max: e.maxHp }); }
    if (e.stun > 0) { e.stun--; if (DV.isPrep(e)) e.phase = 0; log.push(`💫 ${e.emoji}${e.name} 暈眩中，無法行動`); decay(e); continue; }
    if (e.boss && !e.enraged && e.hp < e.maxHp * 0.5 && DV.eclipseOf(S) >= 4) { e.enraged = true; e.atk = Math.round(e.atk * 1.3); log.push(`🌑 星蝕之力：${e.emoji}${e.name} 狂怒了！攻擊力 +30%`); } // 星蝕Ⅳ
    fx({ k: "act", uid: e.uid, id: e.id, phase: e.phase });
    DV.enemyAct(S, e, log);
    decay(e);
  }
}
function decay(e) { if (e.weak > 0) e.weak--; if (e.vuln > 0) e.vuln--; }
function spawn(S, id, log) {
  const b = S.battle;
  if (alive(b).length >= 4) return false;
  const e = DV.makeEnemy(S, id, b.nextUid++);
  b.enemies.push(e); log.push(`  ${e.emoji}${e.name} 加入了戰鬥！`); fx({ k: "spawn", uid: e.uid }); return true;
}
function winBattle(S, log) {
  const b = S.battle, p = S.p;
  b.over = "win";
  const c = S.map.cells[b.hexKey];
  c.done = true;
  S.kills += b.enemies.length; S.battlesWon++;
  if (p.skills.includes("umbra")) p.umbraCharge = Math.min(3, (p.umbraCharge || 0) + 1); // 暗影值 +1
  const gold = b.enemies.length * DV.ri(S, 4, 8) + (b.kind === "elite" ? 15 : 0) + b.enemies.reduce((a, e) => a + 5 * ((e.affix && e.affix.length) || 0), 0); // 每個詞綴 +5 金幣
  p.gold += gold;
  const heal = Math.round(p.maxHp * ((DV.eclipseOf(S) >= 2 ? 0.12 : DV.BAL.waveHeal) + (DV.hasRelic(p, "bento") ? 0.1 : 0))); // 星蝕Ⅱ：只回 12%；便當：多回 10%
  p.hp = Math.min(p.maxHp, p.hp + heal);
  Object.assign(p, DV.battleTemp());
  let drop = "";
  if (b.kind === "portal" || DV.chance(S, b.kind === "elite" ? 0.7 : 0.2)) { p.potions++; drop = "、🧪 藥水"; } // 守門 Boss 必掉藥水
  log.push(`🏆 戰鬥勝利！🪙 +${gold}${drop}，回復 ${heal} HP`);
  ddaUpdate(S, "win");
  b.log.push(...log);
  S.battle = null;
  if (b.kind === "boss") { S.won = true; return { log, result: "win", final: true }; }
  // 禁書庫：打倒怠惰 → 星源技能（解鎖交給畫面那邊處理），額外金幣、回滿生命
  if (b.kind === "secret") {
    p.gold += 60; p.hp = p.maxHp;
    log.push("🦥 怠惰化成一本闔上的書……禁書庫安靜了下來。🪙 +60，生命回滿");
    b.log.push(log[log.length - 1]);
    if (p.skills.includes("umbra")) DV.offerUpgrades(S, { skills: 1, rare: true }); // 已經有暗影了：改給一次高稀有度的三選一
    return { log, result: "win", egg: "umbra" };
  }
  // 菁英和守門 Boss：三選一裡至少有一張新技能
  DV.offerUpgrades(S, { skills: b.kind === "elite" || b.kind === "portal" ? 1 : 0, rare: b.kind === "elite" || b.kind === "portal", relic: b.kind === "elite" || b.kind === "portal" }); // 菁英、守門 Boss：第一張是遺物
  if (b.kind === "portal") S.afterUpgrade = "nextFloor";
  return { log, result: "win" };
}
function loseBattle(S, log) {
  const b = S.battle, p = S.p;
  b.over = "lose"; S.battlesLost++;
  log.push(`😵 你被擊倒了……回到這層的起點，HP 回復一半。人生沒有 Game Over。`);
  b.log.push(...log);
  Object.assign(p, DV.battleTemp());
  p.hp = Math.ceil(p.maxHp / 2);
  S.pos = S.prev = S.map.start;
  ddaUpdate(S, "lose");
  S.battle = null;
  return { log, result: "lose", killer: b.lastHit };
}

// ---------------- 動態難度 ----------------
// 打得太輕鬆 → 怪物慢慢變強；常常被打倒 → 怪物變弱。範圍 ±15%，玩家不容易察覺
function ddaUpdate(S, outcome) {
  const f = S.p.hp / S.p.maxHp;
  if (outcome === "lose") S.dda -= 0.08;
  else if (f > 0.7) S.dda += 0.04;
  else if (f < 0.35) S.dda -= 0.03;
  S.dda = Math.max(-DV.BAL.ddaMax, Math.min(DV.BAL.ddaMax, Math.round(S.dda * 100) / 100));
}

Object.assign(DV, { startBattle, alive, validTargets, usableSkills, canUse, mpCost, pureDamage, effectChance, tryStun, dealTo, aoe, healPlayer, gainShield, killEnemy, hitPlayer, playerAct, realityStrike, usePotion, flee, endPlayerTurn, startPlayerTurn, finishPlayerTurn, enemyPhase, decay, spawn, winBattle, loseBattle, ddaUpdate });
})(typeof window !== "undefined" ? window : globalThis);
