// =====================================================================
// 日常星航 Daily Voyage｜遊戲邏輯入口
// 規則拆成 logic/ 資料夾裡的 8 個模組（純邏輯，不碰畫面）：
//   core.js     平衡參數、亂數            map.js     地圖生成、視野
//   monsters.js 怪物資料與行為            skills.js  玩家、技能、流派、數值強化
//   game.js     開新局、移動、寶箱、商店、事件、三選一
//   combat.js   戰鬥流程、傷害、勝負、動態難度
//   report.js   現實回報、行動點演算法    ai.js      自動模擬
// 這個檔案把它們組成 window.Game（瀏覽器）或 module.exports（Node，sim.js 用）。
// 瀏覽器：index.html 要先載入 logic/*.js 八個檔案，再載入這個檔案。
// =====================================================================
(function (root) {
"use strict";
const MODULES = ["core", "map", "monsters", "skills", "game", "combat", "report", "ai", "eggs"];
const isNode = typeof module !== "undefined" && module.exports;
if (isNode) MODULES.forEach((m) => require("./logic/" + m + ".js"));
const DV = root.DV;
if (!DV || !DV.simulate) throw new Error("logic/*.js 還沒載入：請確認 index.html 有先載入 logic 資料夾裡的 8 個檔案");
const Game = {};
["BAL", "FLOORS", "TYPES", "MON", "AFFIXES", "isPrep", "RARITY", "SKILLS", "SCHOOLS", "SCHOOL", "schoolCount", "tierOf", "tierFor", "RELICS", "RELIC", "hasRelic", "skillLv", "lvDesc", "MAX_SKILL_LV", "UPGRADES", "UPG", "EVENTS", "SHOP", "STUN_SKILLS", "K", "neighbors", "hexDist", "buildFloor", "visibility", "newPlayer", "newGame", "ECLIPSE", "MAX_ECLIPSE", "eclipseOf", "nextFloor", "moveTo", "buy", "resolveEvent", "offerUpgrades", "chooseUpgrade", "equip", "unequip", "unownedSkills", "startBattle", "playerAct", "realityStrike", "usePotion", "flee", "canUse", "validTargets", "usableSkills", "intent", "alive", "applyReport", "calcSteps", "guessCategory", "CATEGORIES", "CAT", "RESO_N", "resoCount", "resoMul", "simulate", "hashStr", "ORIGIN", "mpCost", "eggAfterMove", "doorFloor", "relocateDoor", "placeSword", "makeTrials", "runeToggle", "runesSolved", "RUNE_CELLS", "scoreCode", "CODE_SYMBOLS", "BOOKS", "CHANT", "EGG_NOTE"].forEach((k) => { if (!(k in DV)) throw new Error("logic 少了 " + k); Game[k] = DV[k]; });
if (isNode) module.exports = Game;
else root.Game = Game;
})(typeof window !== "undefined" ? window : globalThis);
