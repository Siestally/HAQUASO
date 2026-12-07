// =====================================================================
// 日常星航 Daily Voyage｜logic/monsters.js
// 怪物：資料、出怪組合、行為、意圖、AI 估傷
// 純邏輯，不碰畫面。所有模組共用 DV 這個物件：別的模組的東西用 DV.名字 取用。
// =====================================================================
(function (root) {
"use strict";
const DV = (root.DV = root.DV || {});

// ---------------- 怪物 ----------------
// 每種怪物的行為寫在下面 enemyAct()，意圖文字寫在 intent()，AI 估傷寫在 estimate()
const MON = {
  slime:  { name: "雜念史萊姆",   emoji: "🟢", hp: 22, atk: 5, res: 0,    desc: "普通攻擊，10% 機率三連擊。" },
  shroom: { name: "耍廢蘑菇",     emoji: "🍄", hp: 18, atk: 3, res: 0,    desc: "治療受傷最重、還救得回來的隊友；沒人受傷才攻擊。" },
  golem:  { name: "完美主義石像", emoji: "🗿", hp: 40, atk: 4, res: 0.3,  taunt: true, desc: "嘲諷：單體技能只能打它（範圍技能不受影響）。會替受傷的隊友加護盾。" },
  bat:    { name: "通知蝙蝠",     emoji: "🦇", hp: 16, atk: 4, res: 0,    desc: "30% 暴擊（2 倍），40% 機率讓你中毒。" },
  bomb:   { name: "截止日炸彈",   emoji: "💣", hp: 20, atk: 0, res: 0,    fuse: 3, desc: "引信歸零時爆炸造成大傷害；被擊殺時只炸出 3 點。暈眩可以拖延引信。" },
  frost:  { name: "賴床冰精",     emoji: "🥶", hp: 24, atk: 4, res: 0.2,  desc: "攻擊時 30% 機率把你凍住（暈眩 1 回合），凍過之後要休息 3 次才能再凍。效果抗性可以防。" },
  imp:    { name: "藉口小惡魔",   emoji: "😈", hp: 20, atk: 4, res: 0,    desc: "攻擊時 50% 機率讓你虛弱（造成的傷害 -30%，2 回合）。" },
  spider: { name: "待辦蜘蛛",     emoji: "🕷️", hp: 26, atk: 5, res: 0,    desc: "每隔一回合吐絲，讓你易傷（受到的傷害 +30%，2 回合）。" },
  wolf:   { name: "熬夜狼",       emoji: "🐺", hp: 30, atk: 5, res: 0,    desc: "每行動一次就更狂暴（傷害 +25%，最多 4 層）。越早解決越好。" },
  mirror: { name: "完美主義之鏡", emoji: "🪞", hp: 28, atk: 3, res: 0.2,  reflect: 0.35, desc: "受到傷害時，把 35% 反彈給你。用中毒或召喚物打它比較安全。" },
  tv:     { name: "追劇電視",     emoji: "📺", hp: 34, atk: 3, res: 0.1,  desc: "每 3 回合召喚一隻小怪（場上最多 4 隻）。先解決它！" },
  vamp:   { name: "能量吸血鬼",   emoji: "🧛", hp: 30, atk: 5, res: 0.1,  desc: "攻擊會吸血（回復傷害的 50%），還會偷走你 2 MP。" },
  shadow: { name: "拖延影子",     emoji: "👤", hp: 22, atk: 6, res: 0,    dodge: 0.35, desc: "35% 機率閃避單體攻擊；範圍技能、中毒閃不掉。" },
  // 守門 Boss（第一、二層的傳送門）：prep = 會蓄力的 Boss，phase 0 → 1 → 2（2 = 蓄力完成，下回合放大招；暈住可以打斷）
  doom:   { name: "無盡滑動",     emoji: "📱", hp: 70, atk: 5, res: 0.25, boss: true, prep: true,
    desc: "第一層的守門 Boss。攻擊 → 推播轟炸（連打 3 下）→ 蓄力「無限下滑」（重擊並偷走 4 MP）。蓄力時把它暈住可以打斷。血量剩一半時召喚一隻史萊姆。" },
  mist:   { name: "分心迷霧",     emoji: "🌫️", hp: 100, atk: 6, res: 0.3, boss: true, prep: true,
    desc: "第二層的守門 Boss。攻擊 → 注意力渙散（讓你虛弱、易傷）→ 蓄力「迷霧吞噬」。蓄力時把它暈住可以打斷。血量剩一半時築起迷霧之牆（一回合的大護盾，穿刺類可以無視），之後每次攻擊都會補一點護盾。" },
  dragon: { name: "拖延巨龍",     emoji: "🐉", hp: 170, atk: 9, res: 0.25, boss: true, prep: true, desc: "攻擊 → 蓄力 → 火焰吐息。蓄力後把它暈住可以打斷。血量剩一半時會叫來兩隻蝙蝠。" },
  // 彩蛋：禁書庫深處的真正元兇（見 logic/eggs.js）
  sloth:  { name: "怠惰",         emoji: "🦥", hp: 240, atk: 7, res: 0.5, boss: true, lazy: true,
    desc: "真正的元兇。躺平結界：受到的傷害只剩 10%。撐過兩回合（或在現實中回報一件有生產力的事），你的影子就會甦醒。",
    // 招式數值（用模擬調過：會用技能的 AI 剛到第 2 層打贏約 44%、第 3 層約 40%；真人可以在戰鬥中回報現實行動，會再高一些）
    // heavy / heavy2 = 怠惰重壓（結界中 / 結界破後）的倍率、yawn = 深淵呵欠讓你睡著的機率、fogVuln = 拖延之霧的易傷回合
    // breakDmg = 暗影吞掉結界時扣的最大生命比例、breakVuln = 之後被暗影纏住（易傷）的回合、wake = 結界破後攻擊力倍率
    heavy: 1.5, heavy2: 1.6, yawn: 0.25, fogVuln: 1, breakDmg: 0.4, wake: 1.15, drainHeal: 0, breakVuln: 3 },
};
const WAVES = {
  combat: [
    [["slime"], ["bat"], ["slime", "slime"], ["bomb"], ["slime", "shroom"], ["imp"], ["frost"]],
    [["slime", "bat"], ["bat", "bat"], ["bomb", "slime"], ["slime", "shroom"], ["golem", "slime"], ["imp", "slime"], ["spider", "bat"], ["wolf"], ["shadow"], ["frost", "slime"]],
    [["bat", "bat", "slime"], ["bomb", "bat"], ["slime", "slime", "shroom"], ["golem", "bat"], ["bomb", "bomb"], ["wolf", "imp"], ["mirror", "slime"], ["tv"], ["vamp", "bat"], ["shadow", "spider"], ["frost", "wolf"]],
  ],
  elite: [
    [["golem", "shroom"], ["bat", "bat", "shroom"], ["wolf", "slime"], ["tv"]],
    [["golem", "shroom", "bat"], ["bomb", "golem", "slime"], ["bat", "bat", "shroom"], ["mirror", "imp"], ["tv", "shroom"], ["vamp", "frost"]],
    [["golem", "shroom", "bat"], ["bomb", "golem", "bat"], ["bat", "bat", "shroom", "slime"], ["wolf", "wolf", "shroom"], ["tv", "mirror"], ["shadow", "vamp", "imp"]],
  ],
  portal: [
    [["golem", "slime"], ["frost", "imp"], ["spider", "slime"]],
    [["golem", "bomb", "bat"], ["tv", "spider"], ["vamp", "wolf"], ["mirror", "golem"]],
  ],
};
// 怪物強度 = 基本 × 樓層 × 動態難度 × 二週目加成
// 二週目：星域每多破關一輪 +4%（最多 +20%）；帶著星源技能時每個 +6%（星源太強，怪物要跟上）
function enemyMul(S) {
  const og = (S.p && S.p.skills ? S.p.skills.filter((k) => DV.SKILLS[k] && DV.SKILLS[k].origin).length : 0);
  // 星域第 2 輪以後每輪 +2%（最多 +10%）；每擁有一個星源技能 +4%（數字用模擬調過，見 MAZE_IDEA.md）
  const B = DV.BAL, ng = (S.kind === "world" ? 1 + B.ngStep * Math.min(B.ngRuns, (S.run || 1) - 1) : 1) * (1 + B.originTax * og);
  return DV.BAL.enemyMul * (1 + S.floor * DV.BAL.floorScale) * (1 + S.dda) * ng * (DV.eclipseOf(S) >= 5 ? 1.08 : 1); // 星蝕Ⅴ：+8%
}
function makeEnemy(S, id, uid) {
  const t = MON[id], mul = enemyMul(S), hp = Math.round(t.hp * mul);
  return { ...t, id, uid, hp, maxHp: hp, atk: Math.max(1, Math.round(t.atk * mul)), boom: Math.round(16 * mul),
    shield: 0, poison: 0, stun: 0, weak: 0, vuln: 0, rage: 0, fuse: t.fuse || 0, phase: 0, turn: 0, alive: true };
}
function makeWave(S, kind) {
  const f = S.floor;
  // 新手練習關（tutorial.js）：固定兩隻比較弱的史萊姆，讓新玩家一定打得贏
  if (S.practice) return ["slime", "slime"].map((id, i) => { const e = makeEnemy(S, id, i); e.hp = e.maxHp = 14; e.atk = 3; return e; });
  let ids;
  if (kind === "boss") ids = ["dragon"];
  else if (kind === "secret") ids = ["sloth"];
  else if (kind === "portal") ids = [f === 0 ? "doom" : "mist"]; // 守門 Boss（舊的守門小怪組合留在 WAVES.portal，目前不用）
  else ids = DV.pick(S, WAVES[kind === "elite" ? "elite" : "combat"][Math.min(f, 2)]);
  const wave = ids.map((id, i) => makeEnemy(S, id, i));
  // 菁英戰：每隻都有 1 個詞綴（第三層的第一隻有 2 個）
  const ec = DV.eclipseOf(S);
  if (kind === "elite") wave.forEach((e, i) => addAffixes(S, e, (f >= 2 && i === 0 ? 2 : 1) + (ec >= 3 ? 1 : 0))); // 星蝕Ⅲ：多 1 個
  if (kind === "combat" && ec >= 1) wave.forEach((e) => { addAffixes(S, e, 1); }); // 星蝕Ⅰ：一般怪物也有詞綴
  return wave;
}

// ---------------- 菁英詞綴 ----------------
// 菁英怪身上會隨機帶詞綴，讓同一種怪也有不同打法。效果寫在 logic/combat.js（搜尋 hasAffix）
// not：這些怪不會抽到這個詞綴（本來就有類似能力，或會變得不合理）
const AFFIXES = {
  berserk:  { name: "狂暴", emoji: "😡", desc: "血量低於一半時，造成的傷害 ×1.5" },
  armored:  { name: "堅硬", emoji: "🪨", desc: "受到的傷害 -25%（穿刺類、無視護盾的攻擊不受影響）" },
  regen:    { name: "再生", emoji: "💗", desc: "每回合回復 8% 最大生命（中毒可以壓制它）" },
  split:    { name: "分裂", emoji: "🧬", desc: "被擊倒時分裂出一隻 40% 血量的分身", not: ["bomb", "tv"] },
  vampiric: { name: "吸血", emoji: "🩸", desc: "打中你時回復造成傷害的 50%", not: ["vamp"] },
  thorns:   { name: "荊棘", emoji: "🌵", desc: "受到傷害時把 20% 反彈給你", not: ["mirror"] },
  swift:    { name: "迅捷", emoji: "💨", desc: "20% 機率閃避單體攻擊（範圍技能、中毒閃不掉）", not: ["shadow"] },
  corrode:  { name: "腐蝕", emoji: "🧪", desc: "打中你時讓你中毒 +2（效果抗性可以防）" },
};
const AFFIX_IDS = Object.keys(AFFIXES);
// 會蓄力的 Boss（用 MON 查，舊存檔裡的怪物物件沒有 prep 欄位也能判斷）
const isPrep = (e) => !!(e && MON[e.id] && MON[e.id].prep);
const hasAffix = (e, a) => !!(e.affix && e.affix.includes(a));
function addAffixes(S, e, n) {
  e.affix = e.affix || [];
  for (let k = 0; k < n; k++) {
    const pool = AFFIX_IDS.filter((a) => !e.affix.includes(a) && !(AFFIXES[a].not || []).includes(e.id));
    if (!pool.length) break;
    const a = DV.pick(S, pool);
    e.affix.push(a);
    if (a === "thorns") e.reflect = Math.max(e.reflect || 0, 0.2);
    if (a === "swift") e.dodge = Math.max(e.dodge || 0, 0.2);
  }
  e.hp = e.maxHp = Math.round(e.maxHp * (1 + 0.1 * e.affix.length)); // 每個詞綴血量 +10%
}

function enemyAct(S, e, log) {
  const b = S.battle, p = S.p;
  const fx = (ev) => { if (DV.fx) DV.fx(ev); }; // 只是通知畫面播特效，不影響規則
  const hit = (dmg, label) => DV.hitPlayer(S, e, dmg, log, label);
  const resist = (base) => DV.chance(S, DV.effectChance(base, 0, p.effRes));
  switch (e.id) {
    case "slime":
      if (DV.chance(S, 0.10)) { log.push(`🟢 ${e.name} 發動三連擊！`); for (let i = 0; i < 3; i++) hit(e.atk, "  啪"); }
      else hit(e.atk + DV.ri(S, 0, 2), `🟢 ${e.name} 撞向你`);
      break;
    case "shroom": {
      const heal = Math.round(e.atk * 2.7);
      const cands = DV.alive(b).filter((a) => a !== e && a.maxHp - a.hp >= 5).sort((a, c) => a.hp / a.maxHp - c.hp / c.maxHp);
      if (cands.length) { const t = cands[0]; t.hp = Math.min(t.maxHp, t.hp + heal); log.push(`🍄 ${e.name} 治療了 ${t.emoji}${t.name}（+${heal}）`); fx({ k: "eheal", uid: t.uid, from: e.uid, v: heal, hp: t.hp, max: t.maxHp }); }
      else hit(e.atk + DV.ri(S, 0, 1), `🍄 ${e.name} 噴出孢子`);
      break;
    }
    case "golem": {
      const hurt = DV.alive(b).filter((a) => a !== e && a.hp < a.maxHp);
      if (hurt.length && DV.chance(S, 0.6)) { const sh = Math.round(e.atk * 2); hurt.forEach((a) => (a.shield += sh)); log.push(`🗿 ${e.name} 替受傷的隊友加上護盾（${sh} 點）`); hurt.forEach((a) => fx({ k: "eshield", uid: a.uid })); }
      else hit(e.atk + DV.ri(S, 0, 2), `🗿 ${e.name} 重重一拳`);
      break;
    }
    case "bat": {
      const crit = DV.chance(S, 0.30);
      const d = hit((e.atk + DV.ri(S, 0, 1)) * (crit ? 2 : 1), `🦇 ${e.name} 咬了你${crit ? "（暴擊！）" : ""}`);
      if (d > 0 && resist(0.40)) { p.poison += 2; log.push(`  ☠️ 你中毒了（${p.poison} 層）`); }
      break;
    }
    case "bomb":
      e.fuse--;
      if (e.fuse <= 0) { e.exploded = true; e.alive = false; e.hp = 0; fx({ k: "boom", uid: e.uid }); hit(e.boom, `💥 ${e.name} 爆炸了`); }
      else log.push(`💣 ${e.name} 的引信剩下 ${e.fuse}……`);
      break;
    case "frost": {
      const d = hit(e.atk + DV.ri(S, 0, 1), `🥶 ${e.name} 吐出寒氣`);
      // 凍住你之後要休息 3 次行動才能再凍（避免一直被控）
      if (e.frostCd > 0) e.frostCd--;
      else if (d >= 0 && resist(0.3)) { p.stun = 1; e.frostCd = 3; log.push("  🥶 你被凍住了！下回合無法行動"); fx({ k: "pfrozen" }); }
      break;
    }
    case "imp": {
      hit(e.atk + DV.ri(S, 0, 1), `😈 ${e.name} 戳了你一下`);
      if (resist(0.5)) { p.weak = Math.max(p.weak, 2); log.push("  😈「明天再做也可以啦～」你虛弱了 2 回合（傷害 -30%）"); }
      break;
    }
    case "spider":
      if (e.turn % 2 === 0) { p.vuln = Math.max(p.vuln, 2); log.push(`🕷️ ${e.name} 吐出待辦清單絲線纏住你！你易傷 2 回合（受到傷害 +30%）`); }
      else hit(e.atk + DV.ri(S, 0, 1), `🕷️ ${e.name} 咬了你`);
      break;
    case "wolf":
      hit(e.atk + DV.ri(S, 0, 1), `🐺 ${e.name} 撲向你${e.rage ? `（狂暴 ${e.rage} 層）` : ""}`);
      if (e.rage < 4) { e.rage++; log.push(`  🐺 ${e.name} 越來越狂暴（${e.rage} 層）`); }
      break;
    case "mirror":
      hit(e.atk + DV.ri(S, 0, 2), `🪞 ${e.name} 射出刺眼的光`);
      break;
    case "tv":
      if (e.turn % 3 === 0 && DV.alive(b).length < 4) { log.push(`📺 ${e.name} 自動播放下一集……`); DV.spawn(S, DV.chance(S, 0.5) ? "slime" : "bat", log); }
      else hit(e.atk + DV.ri(S, 0, 1), `📺 ${e.name} 發出催眠的藍光`);
      break;
    case "vamp": {
      const d = hit(e.atk + DV.ri(S, 0, 1), `🧛 ${e.name} 咬住你`);
      const h = d > 0 ? Math.round(d * 0.5) : 0; e.hp = Math.min(e.maxHp, e.hp + h);
      const m = d >= 0 ? Math.min(2, p.mp) : 0; p.mp -= m; if (m || h) log.push(`  🧛 ${e.name} 吸走你 ${m} MP，回復了 ${h} HP`);
      break;
    }
    case "shadow":
      hit(e.atk + DV.ri(S, 0, 1), `👤 ${e.name} 從背後偷襲`);
      break;
    case "sloth": {
      const SL = MON.sloth;
      // 躺平結界還在：重壓 → 拖延之霧 → 再睡五分鐘 → 無限滑動（召喚）；結界被暗影吞掉之後：重壓 → 深淵呵欠 → 吞噬時間
      if (!e.lazyBroken) {
        const step = e.turn % 4;
        if (step === 1) hit(Math.round(e.atk * SL.heavy) + DV.ri(S, 0, 3), `🦥 ${e.name}使出「怠惰重壓」，整個星域壓在你身上`);
        else if (step === 2) {
          if (resist(0.85)) { p.weak = Math.max(p.weak, 2); p.vuln = Math.max(p.vuln, SL.fogVuln); log.push(`🌫️ ${e.name}吐出「拖延之霧」：你虛弱 2 回合、易傷 ${SL.fogVuln} 回合`); }
          else log.push(`🌫️ ${e.name}吐出「拖延之霧」……你撐住了！`);
        } else if (step === 3) {
          const h = Math.min(e.maxHp - e.hp, Math.round(e.maxHp * 0.05));
          e.hp += h; log.push(`💤 ${e.name}：「再睡五分鐘……」（回復 ${h} HP）`); if (h) fx({ k: "eheal", uid: e.uid, from: e.uid, v: h, hp: e.hp, max: e.maxHp });
        } else {
          if (DV.alive(b).length < 3) { log.push(`📱 ${e.name}開始「無限滑動」……`); DV.spawn(S, DV.chance(S, 0.5) ? "bat" : "slime", log); }
          else hit(e.atk + DV.ri(S, 0, 2), `🦥 ${e.name}懶洋洋地揮了一下`);
        }
      } else {
        const step = e.turn % 3;
        if (step === 0) hit(Math.round(e.atk * SL.heavy2) + DV.ri(S, 0, 4), `🦥 真正的怠惰使出「怠惰重壓」`);
        else if (step === 1) {
          const d = hit(e.atk + DV.ri(S, 0, 2), `🥱 ${e.name}打了一個「深淵呵欠」`);
          if (d >= 0 && resist(SL.yawn)) { p.stun = 1; p.sleep = true; log.push("  🥱 你被傳染了睡意，下回合無法行動！"); fx({ k: "pfrozen" }); }
        } else {
          const m = Math.min(3, p.mp); p.mp -= m;
          const h = Math.min(e.maxHp - e.hp, Math.round(e.maxHp * SL.drainHeal)); e.hp += h;
          log.push(`⏳ ${e.name}「吞噬時間」：偷走你 ${m} MP${h ? `，回復 ${h} HP` : ""}`); if (h) fx({ k: "eheal", uid: e.uid, from: e.uid, v: h, hp: e.hp, max: e.maxHp });
        }
      }
      break;
    }
    case "doom": {
      if (!e.summoned && e.hp < e.maxHp * 0.5) { e.summoned = true; log.push(`📱 ${e.name}：「演算法為你推薦——」召喚了一隻史萊姆！`); DV.spawn(S, "slime", log); }
      const a = e.atk;
      if (e.phase === 0) { hit(a + DV.ri(S, 0, 2), `📱 ${e.name} 甩出一則短影音`); e.phase = 1; }
      else if (e.phase === 1) {
        log.push(`📲 ${e.name} 發動推播轟炸！`);
        for (let i = 0; i < 3; i++) hit(Math.ceil(a * 0.5), "  叮");
        log.push(`⚡ ${e.name} 開始蓄力「無限下滑」！下回合會重擊並偷走 MP——把它打暈！`); e.phase = 2; fx({ k: "charge", uid: e.uid });
      } else {
        fx({ k: "breath", uid: e.uid });
        hit(Math.round(a * 2.5) + DV.ri(S, 0, 3), `🌀 ${e.name} 的無限下滑把你捲了進去`);
        const st = Math.min(4, p.mp); p.mp -= st; if (st) log.push(`  📱 你的注意力被吸走了：MP -${st}`);
        e.phase = 0;
      }
      break;
    }
    case "mist": {
      const a = e.atk;
      if (!e.walled && e.hp < e.maxHp * 0.5) { e.walled = true; e.shield += a * 4; log.push(`🌫️ ${e.name} 築起迷霧之牆！（護盾 ${a * 4}，穿刺類攻擊可以無視）`); fx({ k: "eshield", uid: e.uid }); }
      if (e.phase === 0) {
        hit(a + DV.ri(S, 0, 2), `🌫️ ${e.name} 纏住了你`);
        if (e.walled) { const sh = Math.round(a * 1.5); e.shield += sh; log.push(`  🌫️ 迷霧補上護盾 ${sh}`); fx({ k: "eshield", uid: e.uid }); }
        e.phase = 1;
      } else if (e.phase === 1) {
        hit(Math.round(a * 0.6), `😵 ${e.name} 讓你注意力渙散`);
        if (resist(0.9)) { p.weak = Math.max(p.weak, 2); p.vuln = Math.max(p.vuln, 2); log.push("  你虛弱了、也變得易傷（2 回合）"); } else log.push("  你撐住了，沒有分心！");
        log.push(`⚡ ${e.name} 開始蓄力「迷霧吞噬」！下回合會重擊——把它打暈！`); e.phase = 2; fx({ k: "charge", uid: e.uid });
      } else { fx({ k: "breath", uid: e.uid }); hit(a * 3 + DV.ri(S, 0, 4), `🌫️ ${e.name} 的迷霧吞噬了你`); e.phase = 0; }
      break;
    }
    case "dragon":
      if (!e.summoned && e.hp < e.maxHp * 0.5) { e.summoned = true; log.push(`🐉 ${e.name} 怒吼，召來了幫手！`); DV.spawn(S, "bat", log); DV.spawn(S, "bat", log); }
      if (e.phase === 0) { hit(e.atk + DV.ri(S, 0, 3), `🐉 ${e.name} 揮出利爪`); e.phase = 1; }
      else if (e.phase === 1) { log.push(`⚡ ${e.name} 開始蓄力！下回合會噴出火焰吐息——把它打暈！`); e.phase = 2; fx({ k: "charge", uid: e.uid }); }
      else { fx({ k: "breath", uid: e.uid }); hit(e.atk * 3 + DV.ri(S, 0, 4), `🔥 ${e.name} 噴出火焰吐息`); e.phase = 0; }
      break;
  }
}
// 敵人下一步意圖（給畫面顯示）
function intent(e) {
  if (!e.alive) return "";
  if (e.stun > 0) return "💫 暈眩中，下回合無法行動";
  const a = e.atk, nt = e.turn + 1;
  switch (e.id) {
    case "doom": return [`⚔️ 攻擊 ${a}～${a + 2}`, `📲 推播轟炸 ${Math.ceil(a * 0.5)}×3，然後開始蓄力`, `🌀 下回合無限下滑 ${Math.round(a * 2.5)}～${Math.round(a * 2.5) + 3}、偷 4 MP！快把它暈住！`][e.phase];
    case "mist": return [`⚔️ 攻擊 ${a}～${a + 2}${e.walled ? "，並補護盾" : ""}`, `😵 注意力渙散 ${Math.round(a * 0.6)}（虛弱＋易傷），然後開始蓄力`, `🌫️ 下回合迷霧吞噬 ${a * 3}～${a * 3 + 4}！快把它暈住！`][e.phase];
    case "dragon": return [`⚔️ 攻擊 ${a}～${a + 3}`, "⚡ 準備蓄力（下下回合吐息）", `🔥 下回合火焰吐息 ${a * 3}～${a * 3 + 4}！快把它暈住！`][e.phase];
    case "sloth":
      if (!e.lazyBroken) return ["📱 無限滑動（召喚小怪）", `🦥 怠惰重壓 ${Math.round(a * MON.sloth.heavy)}～${Math.round(a * MON.sloth.heavy) + 3}`, "🌫️ 拖延之霧（讓你虛弱、易傷）", "💤 再睡五分鐘（回血）"][nt % 4];
      return [`🦥 怠惰重壓 ${Math.round(a * MON.sloth.heavy2)}～${Math.round(a * MON.sloth.heavy2) + 4}`, `🥱 深淵呵欠 ${a}～${a + 2}（${Math.round(MON.sloth.yawn * 100)}% 讓你睡著）`, `⏳ 吞噬時間（偷 3 MP${MON.sloth.drainHeal ? "、回血" : ""}）`][nt % 3];
    case "bomb": return e.fuse <= 1 ? `💥 下回合爆炸 ${e.boom}！` : `💣 引信 ${e.fuse}（歸零時爆炸 ${e.boom}）`;
    case "shroom": return `🍄 治療受傷的隊友 +${Math.round(a * 2.7)}，沒人受傷就攻擊 ${a}`;
    case "golem": return `🗿 替受傷隊友加護盾 ${a * 2}，或攻擊 ${a}～${a + 2}`;
    case "bat": return `🦇 攻擊 ${a}～${a + 1}（30% 暴擊、40% 讓你中毒）`;
    case "slime": return `⚔️ 攻擊 ${a}～${a + 2}（10% 三連擊）`;
    case "frost": return e.frostCd > 0 ? `🥶 攻擊 ${a}～${a + 1}（凍結冷卻中，還要 ${e.frostCd} 次）` : `🥶 攻擊 ${a}～${a + 1}，30% 把你凍住`;
    case "imp": return `😈 攻擊 ${a}～${a + 1}，50% 讓你虛弱`;
    case "spider": return nt % 2 === 0 ? "🕷️ 準備吐絲：讓你易傷 2 回合" : `🕷️ 攻擊 ${a}～${a + 1}`;
    case "wolf": { const m = 1 + 0.25 * e.rage; return `🐺 攻擊 ${Math.round(a * m)}～${Math.round((a + 1) * m)}（狂暴 ${e.rage} 層，每回合 +1）`; }
    case "mirror": return `🪞 攻擊 ${a}～${a + 2}｜被打時反彈 35%`;
    case "tv": return nt % 3 === 0 ? "📺 下回合召喚小怪！" : `📺 攻擊 ${a}～${a + 1}（${3 - (nt % 3)} 回合後召喚）`;
    case "vamp": return `🧛 攻擊 ${a}～${a + 1}，吸血並偷走 2 MP`;
    case "shadow": return `👤 攻擊 ${a}～${a + 1}｜35% 閃避單體攻擊`;
  }
  return "⚔️ 攻擊";
}
// AI 用：估計這隻怪物下一步會對玩家造成多少傷害
function estimate(S, e) {
  if (!e.alive || e.stun > 0) return 0;
  const p = S.p, a = e.atk, nt = e.turn + 1;
  let d = 0;
  switch (e.id) {
    case "slime": d = (a + 1) * 1.2; break;
    case "shroom": d = DV.alive(S.battle).some((x) => x !== e && x.maxHp - x.hp >= 5) ? 0 : a + 0.5; break;
    case "golem": d = DV.alive(S.battle).some((x) => x !== e && x.hp < x.maxHp) ? (a + 1) * 0.4 : a + 1; break;
    case "bat": d = (a + 0.5) * 1.3 + 0.4 * (1 - p.effRes) * 3; break;
    case "bomb": d = e.fuse <= 1 ? e.boom : 0; break;
    case "frost": d = a + 0.5 + (e.frostCd > 0 ? 0 : 0.3 * (1 - p.effRes) * 8); break;
    case "imp": d = a + 0.5 + 0.5 * (1 - p.effRes) * 3; break;
    case "spider": d = nt % 2 === 0 ? 4 : a + 0.5; break;
    case "wolf": d = (a + 0.5) * (1 + 0.25 * e.rage) + 1.5; break;
    case "tv": d = nt % 3 === 0 ? 8 : a + 0.5; break;
    case "vamp": d = a + 0.5 + 2; break;
    case "dragon": d = [a + 1.5, 0, a * 3 + 2][e.phase]; break;
    case "doom": d = [a + 1, Math.ceil(a * 0.5) * 3, a * 2.5 + 1.5][e.phase]; break;
    case "mist": d = [a + 1, a * 0.6 + 3, a * 3 + 2][e.phase]; break;
    case "sloth": d = !e.lazyBroken ? [a * 0.6, a * MON.sloth.heavy + 1.5, 5, 0][nt % 4] : [a * MON.sloth.heavy2 + 2, a + 4, 2][nt % 3]; break;
    default: d = a + 1;
  }
  return d * (e.weak > 0 ? 0.7 : 1) * (p.vuln > 0 ? 1.3 : 1);
}

Object.assign(DV, { MON, WAVES, enemyMul, makeEnemy, makeWave, enemyAct, intent, estimate, AFFIXES, hasAffix, addAffixes, isPrep });
})(typeof window !== "undefined" ? window : globalThis);
