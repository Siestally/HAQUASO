// =====================================================================
// 日常星航 Daily Voyage｜logic/map.js
// 地圖：蜂巢地圖生成、視野
// 純邏輯，不碰畫面。所有模組共用 DV 這個物件：別的模組的東西用 DV.名字 取用。
// =====================================================================
(function (root) {
"use strict";
const DV = (root.DV = root.DV || {});

// ---------------- 地圖 ----------------
const FLOORS = [
  { cells: 24, name: "第一層：雜念星域" },
  { cells: 30, name: "第二層：分心星雲" },
  { cells: 36, name: "第三層：拖延巨龍的巢穴", final: true },
];
const TYPES = {
  start:  { icon: "⭐", name: "起點",   desc: "冒險從這裡開始。",                       fill: "#2b2450", stroke: "#5a4d8f" },
  combat: { icon: "⚔️", name: "戰鬥",   desc: "一波怪物。打贏回復 25% 生命並三選一強化。", fill: "#3a2245", stroke: "#6b3f7a" },
  elite:  { icon: "💀", name: "菁英",   desc: "強力的怪物組合，獎勵更多。",              fill: "#4a1d2c", stroke: "#9b3b55" },
  event:  { icon: "❓", name: "事件",   desc: "未知的遭遇，二選一。",                    fill: "#272a58", stroke: "#4d55a8" },
  chest:  { icon: "🎁", name: "寶箱",   desc: "免費的獎勵。",                           fill: "#3d3216", stroke: "#8a6d22" },
  rest:   { icon: "⛲", name: "休息",   desc: "回復 50% 生命。",                         fill: "#16323f", stroke: "#2f6f86" },
  shop:   { icon: "🛒", name: "商店",   desc: "用金幣購買補給，可以重複光顧。",          fill: "#18372b", stroke: "#2f7a5a" },
  empty:  { icon: "",   name: "空地",   desc: "安靜的星塵，什麼都沒有。",                fill: "#1f1a34", stroke: "#3a3156" },
  portal: { icon: "🌀", name: "傳送門", desc: "有守門 Boss 擋著。打倒它，前往下一層。",          fill: "#2a1f5a", stroke: "#7c6ae0" },
  boss:   { icon: "🐉", name: "拖延巨龍", desc: "最終 Boss。打倒它就是這趟冒險的終點。",  fill: "#4a2410", stroke: "#f97316" },
  sword:  { icon: "🗡️", name: "石中劍", desc: "插在石頭裡的劍。據說只有守住誓約的人，才拔得出來。", fill: "#3a3010", stroke: "#facc15" },
};
const HEX_DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
const K = (q, r) => `${q},${r}`;
const neighbors = (cells, key) => { const [q, r] = key.split(",").map(Number); return HEX_DIRS.map(([dq, dr]) => K(q + dq, r + dr)).filter((k) => cells[k]); };
function hexDist(cells, from) {
  const d = { [from]: 0 }, q = [from];
  while (q.length) { const k = q.shift(); for (const n of neighbors(cells, k)) if (d[n] === undefined) { d[n] = d[k] + 1; q.push(n); } }
  return d;
}
function buildFloor(seed, fi) {
  for (let salt = 0; ; salt++) { const m = tryBuild(seed, fi, salt); if (m) return m; }
}
function tryBuild(seed, fi, salt) {
  const cfg = FLOORS[fi];
  const rng = DV.mulberry32(DV.hashStr(`${seed}#hex${fi}#${salt}`));
  const cells = {};
  const add = (q, r) => (cells[K(q, r)] = { q, r, type: "empty", visited: false, done: false });
  add(0, 0);
  let guard = 0;
  while (Object.keys(cells).length < cfg.cells && guard++ < 4000) {
    const list = Object.values(cells);
    let base;
    if (rng() < 0.6) {
      const ws = list.map((c) => Math.pow(c.q + c.r / 2 + 3, 2));
      let t = rng() * ws.reduce((a, b) => a + b, 0);
      base = list[ws.findIndex((w) => (t -= w) <= 0)] || list[list.length - 1];
    } else base = list[Math.floor(rng() * list.length)];
    const [dq, dr] = HEX_DIRS[Math.floor(rng() * 6)];
    const q = base.q + dq, r = base.r + dr;
    if (!cells[K(q, r)] && Math.abs(r) <= 3 && q + r / 2 >= -1) add(q, r);
  }
  const start = K(0, 0);
  const d = hexDist(cells, start);
  const keys = Object.keys(cells);
  const end = keys.reduce((a, b) => (d[b] > d[a] || (d[b] === d[a] && cells[b].q > cells[a].q) ? b : a));
  if (d[end] < 6 + fi) return null;
  cells[start].type = "start"; cells[start].visited = true; cells[start].done = true;
  cells[end].type = cfg.final ? "boss" : "portal";
  const rest = DV.shuffle(keys.filter((k) => k !== start && k !== end), rng);
  const n = rest.length;
  const take = (count, filter = () => true) => {
    const out = [];
    for (let i = 0; i < rest.length && out.length < count; i++) if (filter(rest[i])) { out.push(rest[i]); rest.splice(i, 1); i--; }
    return out;
  };
  take(1, (k) => d[k] >= 2).forEach((k) => (cells[k].type = "shop"));
  take(rng() < 0.5 ? 1 : 2, (k) => d[k] >= 2).forEach((k) => (cells[k].type = "rest"));
  take(Math.round(n * 0.1), (k) => d[k] >= 3).forEach((k) => (cells[k].type = "elite"));
  take(Math.round(n * 0.12)).forEach((k) => (cells[k].type = "chest"));
  take(Math.round(n * 0.2)).forEach((k) => (cells[k].type = "event"));
  take(Math.round(rest.length * 0.75)).forEach((k) => (cells[k].type = "combat"));
  return { cells, start, end, distEnd: hexDist(cells, end) };
}
// 看得到內容的格子（走過的 + 相鄰）與只看得到輪廓的格子
function visibility(S) {
  const { cells } = S.map, vis = new Set(), fog = new Set();
  for (const k in cells) if (cells[k].visited) { vis.add(k); neighbors(cells, k).forEach((n) => vis.add(n)); }
  for (const k of vis) neighbors(cells, k).forEach((n) => { if (!vis.has(n)) fog.add(n); });
  // 傳送門 / 巨龍不會提前顯示：要走到附近才看得到
  return { vis, fog };
}

Object.assign(DV, { FLOORS, TYPES, HEX_DIRS, K, neighbors, hexDist, buildFloor, tryBuild, visibility });
})(typeof window !== "undefined" ? window : globalThis);
