// =====================================================================
// 日常星航 Daily Voyage｜logic/core.js
// 平衡參數、亂數工具
// 純邏輯，不碰畫面。所有模組共用 DV 這個物件：別的模組的東西用 DV.名字 取用。
// =====================================================================
(function (root) {
"use strict";
const DV = (root.DV = root.DV || {});

// ---------------- 平衡參數（調數值改這裡） ----------------
const BAL = {
  enemyMul: 0.95,       // 全體怪物強度（用 sim.js 調：會用技能的 AI 當日通關約 55%，只按攻擊幾乎贏不了）
  floorScale: 0.22,     // 每往下一層，怪物強度 +22%
  waveHeal: 0.25,       // 每打完一波回復 25% 最大生命
  restHeal: 0.5,        // 休息格回復 50%
  dayReports: 10,       // 模擬：一天最多回報幾次現實行動
  ddaMax: 0.15,         // 動態難度上下限 ±15%
  ngStep: 0.015,        // 星域第 2 輪以後，每一輪怪物 +1.5%……
  ngRuns: 4,            // ……最多算 4 輪（第 5 輪以後都是 +6%）
  originTax: 0.02,      // 每擁有一個星源技能（彩蛋），怪物 +2%（模擬：兩個都有時第 1 輪 64%、第 6 輪 55%，沒有時 58%）
  startSteps: 6,
  stepFactor: 2.25,     // 行動點演算法的時間係數（越大，現實回報給的步數越多）；2026-12-07 從 1.5 調成 2.25（×1.5），讓找彩蛋、走今日星域比較不卡
  startSlots: 3,        // 一開始的技能欄（不含基本攻擊）
  maxSlots: 5,          // 技能欄上限
  slotChestChance: 0.12,// 寶箱開出「技能欄 +1」的機率
  skillCardChance: 0.3, // 三選一時，每張卡是「新技能」的機率
};

// ---------------- 亂數 ----------------
function hashStr(s) { let h = 1779033703; for (const ch of String(s)) { h = Math.imul(h ^ ch.charCodeAt(0), 3432918353); h = (h << 13) | (h >>> 19); } return h >>> 0; }
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// 戰鬥用亂數：狀態存在 S.rs 裡，存檔/讀檔後結果一樣
function R(S) { let a = (S.rs = (S.rs + 0x6D2B79F5) | 0); let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
const ri = (S, a, b) => a + Math.floor(R(S) * (b - a + 1));
const chance = (S, p) => R(S) < p;
const pick = (S, arr) => arr[Math.floor(R(S) * arr.length)];
function shuffle(arr, rng) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }

Object.assign(DV, { BAL, hashStr, mulberry32, R, ri, chance, pick, shuffle });
})(typeof window !== "undefined" ? window : globalThis);
