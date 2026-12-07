// =====================================================================
// 日常星航 Daily Voyage｜技能特效（Canvas）＋ 戰鬥演出 ＋ 設定
// 風格參考：刀光（拔刀劍那種月牙刀光、幻影劍）、魔法陣（一圈一圈畫出來的符文和粒子條紋）、
//           龍息（火龍、冰龍的吐息）、附魔（發光的符文）。全部用程式即時畫出來，沒有用任何圖片。
//
// 運作方式：
//   1. 戰鬥規則（logic/combat.js）每發生一件事就呼叫 DV.fx({ k: "hit", uid, dmg, crit, ... })
//   2. 玩家按技能時 FX.begin() 開始收集，FX.end(結果, done) 把收集到的事件排成時間軸播放：
//      先播自己的技能 → 刀光 / 魔法打中敵人（血條跟著扣）→ 敵人的回合 → 結束後才重畫戰鬥畫面
//   3. 特效、音效都關閉時，什麼都不播，直接重畫（跟以前一樣）
// 設定（存在這台裝置的 localStorage「dv-settings」）：
//   fx：off 關閉 / low 簡潔 / high 華麗；sfx：off 關閉 / low 簡潔 / high 最高強度；vol 音量；shake 畫面震動
// =====================================================================
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const ease = (x) => 1 - Math.pow(1 - clamp01(x), 3);
  const easeIn = (x) => clamp01(x) * clamp01(x);
  const TAU = Math.PI * 2;
  // 慢動作（只給開發測試用）：在主控台輸入 FX_SLOW = 5 可以用 5 倍慢動作看特效
  const TS = () => window.FX_SLOW || 1;
  const later = (fn, ms) => setTimeout(fn, (ms || 0) * TS());

  // ---------------- 設定 ----------------
  const KEY = "dv-settings";
  const reduceMotion = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const DEFAULTS = { fx: reduceMotion ? "low" : "high", sfx: "low", vol: 0.6, shake: !reduceMotion };
  const settings = { ...DEFAULTS };
  try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) {}
  const applySound = () => window.SFX && SFX.configure({ level: settings.sfx, vol: settings.vol });
  applySound();
  function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) {} applySound(); }
  const vis = () => settings.fx !== "off";
  const hi = () => settings.fx === "high";
  const snd = (name, o) => { if (settings.sfx !== "off" && window.SFX) SFX.play(name, o); };

  // ---------------- 畫布與粒子 ----------------
  let cv = null, cx = null, W = 0, H = 0, items = [], raf = 0, shakeEl = null, shakeUntil = 0, shakeAmp = 0;
  function canvas() {
    if (cv) return;
    cv = document.createElement("canvas"); cv.id = "fxCanvas"; cv.setAttribute("aria-hidden", "true");
    document.body.appendChild(cv); cx = cv.getContext("2d");
    const t = document.createElement("div"); t.id = "fxText"; t.setAttribute("aria-hidden", "true"); document.body.appendChild(t);
    resize(); addEventListener("resize", resize);
  }
  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  let cineTag = false; // 大招演出期間畫的東西都標記起來，跳過時可以一次清掉
  function add(it) {
    canvas();
    if (cineTag) it.cine = true;
    it.t0 = performance.now() + (it.delay || 0) * TS();
    items.push(it);
    if (!raf) raf = requestAnimationFrame(loop);
    return it;
  }
  function loop(now) {
    raf = -1; // 畫這一格的期間，新加的特效不要再另外排一格（不然每一格會跑好幾次 loop，越跑越多）
    cx.clearRect(0, 0, W, H);
    const list = items; items = [];
    for (const it of list) {
      const age = (now - it.t0) / TS();
      if (age < 0) { items.push(it); continue; }
      const p = age / it.dur;
      if (p >= 1) { if (it.end) try { it.end(); } catch (e) {} continue; }
      cx.save();
      try { it.draw(cx, p, age); } catch (e) { if (window.FX_DEBUG) console.error("[特效]", e); }
      cx.restore();
      items.push(it);
    }
    if (shakeEl) {
      if (now < shakeUntil) { const k = shakeAmp * ((shakeUntil - now) / 300); shakeEl.style.transform = `translate(${rnd(-k, k)}px, ${rnd(-k, k)}px)`; }
      else { shakeEl.style.transform = ""; shakeEl = null; }
    }
    raf = items.length || shakeEl ? requestAnimationFrame(loop) : 0;
  }
  const rgba = (hex, a) => {
    const h = hex.replace("#", ""), n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };
  const pickCol = (c) => (Array.isArray(c) ? c[Math.floor(Math.random() * c.length)] : c);

  // ---- 刀光：月牙形（外緣鼓起、往刀頭變粗），外層光暈 + 主體 + 白色刀芯 ----
  function crescent(c, x, y, r, ta, ha, w, inner) {
    const N = 26, prof = (t) => Math.pow(Math.sin(Math.PI * t), 0.85) * (0.22 + 0.78 * t);
    c.beginPath();
    for (let i = 0; i <= N; i++) { const t = i / N, a = ta + (ha - ta) * t, hw = (w * prof(t)) / 2; const px = x + Math.cos(a) * (r + hw), py = y + Math.sin(a) * (r + hw); i ? c.lineTo(px, py) : c.moveTo(px, py); }
    for (let i = N; i >= 0; i--) { const t = i / N, a = ta + (ha - ta) * t, hw = (w * prof(t)) / 2; c.lineTo(x + Math.cos(a) * (r - hw * inner), y + Math.sin(a) * (r - hw * inner)); }
    c.closePath();
  }
  function slash(tx, ty, o = {}) {
    const r = o.r || 64, w = o.w || 14, ang = o.angle == null ? -0.7 : o.angle, arc = o.arc || 2.3, dir = o.dir || 1;
    // 讓刀光的弧「穿過」目標：圓心往反方向移，弧的中段剛好劃過目標（through: false = 繞著目標轉，例如旋風斬）
    const k = o.through === false ? 0 : 0.82, x = tx - Math.cos(ang) * r * k, y = ty - Math.sin(ang) * r * k;
    const col = o.color || "#bfe9ff", core = o.core || "#ffffff";
    let sparked = false;
    return add({ dur: o.dur || 380, delay: o.delay, draw(c, p) {
      const head = ease(p / 0.4), tail = ease((p - 0.1) / 0.72);
      if (head - tail < 0.01) return;
      const a0 = ang - (dir * arc) / 2, ha = a0 + dir * arc * head, ta = a0 + dir * arc * tail;
      const alpha = p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4;
      c.globalCompositeOperation = "lighter";
      if (hi()) { c.globalAlpha = alpha * 0.22; c.fillStyle = col; crescent(c, x, y, r, ta, ha, w * 2.4, 1); c.fill(); }
      c.globalAlpha = alpha * 0.9; c.fillStyle = col; crescent(c, x, y, r, ta, ha, w, 0.55); c.fill();
      c.globalAlpha = alpha; c.fillStyle = core; crescent(c, x, y, r + w * 0.12, ta + (ha - ta) * 0.25, ha, w * 0.38, 0.4); c.fill();
      if (hi() && o.ghost !== false) { // 殘影：兩條細的弧
        c.globalAlpha = alpha * 0.4; c.strokeStyle = col; c.lineWidth = 1.3;
        for (const k of [0.8, 1.16]) { c.beginPath(); c.arc(x, y, r * k, Math.min(ta, ha), Math.max(ta, ha)); c.stroke(); }
      }
      if (!sparked && p > 0.34) {
        sparked = true;
        const hx = x + Math.cos(ha) * r, hy = y + Math.sin(ha) * r;
        burst(hx, hy, { n: hi() ? 12 : 4, color: [col, core], speed: [80, 280], life: 380, size: [1.2, 2.6], shape: "spark", drag: 4 });
      }
    } });
  }
  // ---- 直線（穿刺、斷界一閃、爪痕） ----
  function lineFx(x0, y0, x1, y1, o = {}) {
    const w = o.w || 6, col = o.color || "#e0f2fe";
    return add({ dur: o.dur || 280, delay: o.delay, draw(c, p) {
      const g = ease(p / (o.grow || 0.35)), a = p < 0.5 ? 1 : 1 - (p - 0.5) / 0.5;
      const ex = x0 + (x1 - x0) * g, ey = y0 + (y1 - y0) * g;
      c.globalCompositeOperation = "lighter"; c.lineCap = "round";
      for (const [wm, sc, al] of [[3, col, 0.2], [1, col, 0.9], [0.3, "#ffffff", 1]]) {
        c.globalAlpha = a * al; c.strokeStyle = sc; c.lineWidth = w * wm * (1 - p * 0.6);
        c.beginPath(); c.moveTo(x0 + (x1 - x0) * Math.max(0, g - 0.75) , y0 + (y1 - y0) * Math.max(0, g - 0.75)); c.lineTo(ex, ey); c.stroke();
      }
    } });
  }
  // ---- 衝擊波圓環（flat < 1 = 地上的橢圓） ----
  function ring(x, y, o = {}) {
    const r0 = o.r0 || 8, r1 = o.r1 || 60, w = o.w || 4, col = o.color || "#ffffff", flat = o.flat || 1;
    return add({ dur: o.dur || 420, delay: o.delay, draw(c, p) {
      const r = r0 + (r1 - r0) * ease(p);
      c.globalCompositeOperation = "lighter"; c.globalAlpha = 1 - p; c.strokeStyle = col; c.lineWidth = Math.max(0.5, w * (1 - p));
      c.beginPath(); c.ellipse(x, y, r, r * flat, 0, 0, TAU); c.stroke();
    } });
  }
  // ---- 粒子 ----
  // 柔光粒子：每種顏色先畫一張小圖（放射漸層），之後每一幀只要貼圖，不用每次重算漸層（省很多效能）
  const sprites = new Map();
  function sprite(col) {
    let cvs = sprites.get(col);
    if (!cvs) {
      cvs = document.createElement("canvas"); cvs.width = cvs.height = 64;
      const g = cvs.getContext("2d"), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, col); gr.addColorStop(0.35, col); gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      sprites.set(col, cvs);
    }
    return cvs;
  }
  const MAXP = () => (hi() ? 420 : 160);
  function particle(x, y, o) {
    if (items.length > MAXP()) return null; // 太多了就不再加，避免卡頓
    const ang = o.angle != null ? o.angle + rnd(-(o.spread || TAU) / 2, (o.spread || TAU) / 2) : rnd(0, TAU);
    const sp = rnd(...(o.speed || [60, 200])), vx = Math.cos(ang) * sp, vy = Math.sin(ang) * sp;
    const size = rnd(...(o.size || [1.5, 3])), col = pickCol(o.color || "#ffffff"), k = o.drag || 0, g = o.gravity || 0;
    const rot0 = rnd(0, TAU), vr = rnd(-8, 8), shape = o.shape || "dot";
    return add({ dur: (o.life || 500) * rnd(0.6, 1), delay: o.delay, draw(c, p, age) {
      const t = age / 1000, d = k ? (1 - Math.exp(-k * t)) / k : t;
      const px = x + vx * d, py = y + vy * d + 0.5 * g * t * t;
      const a = (o.fadeIn ? Math.min(1, p * 4) : 1) * (1 - p);
      c.globalCompositeOperation = o.normal ? "source-over" : "lighter";
      c.globalAlpha = a;
      const pal = o.palette;
      const colNow = pal ? pal[Math.min(pal.length - 1, Math.floor(p * pal.length))] : col;
      c.fillStyle = colNow; c.strokeStyle = colNow;
      const s = size * (o.grow ? 1 + p * o.grow : 1);
      if (shape === "spark") {
        const vxn = vx * Math.exp(-k * t), vyn = vy * Math.exp(-k * t) + g * t, l = Math.hypot(vxn, vyn) * 0.035 + s;
        const n = Math.hypot(vxn, vyn) || 1;
        c.lineWidth = s; c.lineCap = "round"; c.beginPath(); c.moveTo(px, py); c.lineTo(px - (vxn / n) * l, py - (vyn / n) * l); c.stroke();
      } else if (shape === "shard") {
        c.translate(px, py); c.rotate(rot0 + vr * t); c.beginPath(); c.moveTo(0, -s * 2.2); c.lineTo(s * 0.8, s); c.lineTo(-s * 0.8, s); c.closePath(); c.fill();
      } else if (shape === "petal") {
        c.translate(px + Math.sin(t * 6 + rot0) * 10, py); c.rotate(rot0 + vr * t * 0.4); c.beginPath(); c.ellipse(0, 0, s * 1.6, s * 0.8, 0, 0, TAU); c.fill();
      } else if (shape === "plus") {
        c.lineWidth = s * 0.5; c.beginPath(); c.moveTo(px - s, py); c.lineTo(px + s, py); c.moveTo(px, py - s); c.lineTo(px, py + s); c.stroke();
      } else if (shape === "glyph") {
        c.lineWidth = 1.2; c.translate(px, py); drawGlyph(c, o.glyph || glyph(rot0 * 100), s);
      } else if (shape === "soft") {
        c.globalAlpha = a * (o.alpha || 0.85); c.drawImage(sprite(colNow), px - s, py - s, s * 2, s * 2);
      } else if (shape === "streak") { // 往上飄的光條（魔法陣的粒子條紋）
        c.lineWidth = s * 0.6; c.lineCap = "round"; c.beginPath(); c.moveTo(px, py); c.lineTo(px, py + s * 8); c.stroke();
      } else { c.beginPath(); c.arc(px, py, s, 0, TAU); c.fill(); }
    } });
  }
  function burst(x, y, o = {}) { const n = o.n || 10; for (let i = 0; i < n; i++) particle(x, y, o); }
  // 持續噴粒子（龍息、光環、毒霧）
  function emitter(o) { let acc = 0; return add({ dur: o.dur || 600, delay: o.delay, draw(c, p) { acc += o.rate || 2; while (acc >= 1) { acc--; o.spawn(p); } } }); }

  // ---- 魔法陣：外圈雙環 → 符文帶 → 星形 → 內圈，一筆一筆畫出來，再旋轉發光、往上噴粒子條紋 ----
  function glyph(seed) { // 用種子做出一個小符文（幾條短線和弧）
    let st = (Math.abs(Math.floor(seed * 7919)) + 1) >>> 0;
    const nx = () => { st = (Math.imul(st, 1664525) + 1013904223) >>> 0; return st / 4294967296; };
    const out = [];
    for (let i = 0, n = 2 + Math.floor(nx() * 3); i < n; i++) {
      const t = Math.floor(nx() * 4);
      if (t === 0) out.push(["l", nx() * 2 - 1, -1, nx() * 2 - 1, 1]);
      else if (t === 1) out.push(["l", -1, nx() * 2 - 1, 1, nx() * 2 - 1]);
      else if (t === 2) out.push(["a", nx() * 0.6 - 0.3, nx() * 0.6 - 0.3, 0.5 + nx() * 0.4, nx() * TAU]);
      else out.push(["d", nx() * 1.4 - 0.7, nx() * 1.4 - 0.7]);
    }
    return out;
  }
  function drawGlyph(c, g, s) {
    for (const q of g) {
      c.beginPath();
      if (q[0] === "l") { c.moveTo(q[1] * s, q[2] * s); c.lineTo(q[3] * s, q[4] * s); c.stroke(); }
      else if (q[0] === "a") { c.arc(q[1] * s, q[2] * s, q[3] * s, q[4], q[4] + Math.PI * 1.2); c.stroke(); }
      else { c.arc(q[1] * s, q[2] * s, s * 0.18, 0, TAU); c.fill(); }
    }
  }
  const arcP = (c, r, start, prog) => { if (prog <= 0) return; c.beginPath(); c.arc(0, 0, r, start, start + TAU * prog); c.stroke(); };
  function starPoly(c, R, n, prog) {
    const step = n === 6 ? 2 : 2, pts = Array.from({ length: n }, (_, i) => [Math.cos(-Math.PI / 2 + (i * TAU) / n) * R, Math.sin(-Math.PI / 2 + (i * TAU) / n) * R]);
    const segs = [];
    if (n === 6) { for (const off of [0, 1]) for (let i = 0; i < 3; i++) segs.push([pts[(off + i * 2) % 6], pts[(off + i * 2 + 2) % 6]]); }
    else for (let i = 0; i < n; i++) segs.push([pts[(i * step) % n], pts[(i * step + step) % n]]);
    const total = segs.length * prog;
    segs.forEach(([a, b], i) => {
      const f = clamp01(total - i); if (f <= 0) return;
      c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f); c.stroke();
    });
  }
  const circleCache = new Map();
  function circleLayers(r, col, col2, layers, star, runes) {
    const key = [r, col, col2, layers, star, runes].join("|");
    if (circleCache.has(key)) return circleCache.get(key);
    const size = Math.ceil(r * 2.7), mk = (fn) => {
      const cvs = document.createElement("canvas"); cvs.width = cvs.height = size;
      const g = cvs.getContext("2d"); g.translate(size / 2, size / 2); g.lineCap = "round"; g.strokeStyle = col; g.fillStyle = col;
      g.shadowColor = col; g.shadowBlur = 10; fn(g); g.shadowBlur = 0; g.globalAlpha = 0.9; fn(g); // 先畫一次有光暈的，再疊一次清楚的
      return cvs;
    };
    const glyphs = Array.from({ length: runes }, (_, i) => glyph(i * 7.31 + r));
    const out = { size,
      outer: mk((g) => {
        g.lineWidth = 3.2; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke();
        g.lineWidth = 1.6; g.beginPath(); g.arc(0, 0, r * 0.92, 0, TAU); g.stroke();
        g.lineWidth = 1.6; for (let i = 0; i < runes; i++) { g.save(); g.rotate((i / runes) * TAU); g.translate(0, -r * 0.86); drawGlyph(g, glyphs[i], r * 0.045); g.restore(); }
        if (layers > 2) {
          g.lineWidth = 1; for (let i = 0; i < 72; i++) { const a = (i / 72) * TAU, l = i % 6 === 0 ? 0.1 : 0.05; g.beginPath(); g.moveTo(Math.cos(a) * r * 1.08, Math.sin(a) * r * 1.08); g.lineTo(Math.cos(a) * r * (1.08 + l), Math.sin(a) * r * (1.08 + l)); g.stroke(); }
          g.beginPath(); g.arc(0, 0, r * 1.22, 0, TAU); g.stroke();
        }
      }),
      inner: mk((g) => { g.lineWidth = 2.2; g.beginPath(); g.arc(0, 0, r * 0.78, 0, TAU); g.stroke(); g.strokeStyle = col2; g.lineWidth = 2; starPoly(g, r * 0.77, star, 1); }),
      core: layers > 1 ? mk((g) => { g.lineWidth = 1.8; g.beginPath(); g.arc(0, 0, r * 0.42, 0, TAU); g.stroke(); starPoly(g, r * 0.4, star === 6 ? 5 : 6, 1); }) : null,
    };
    const glow = document.createElement("canvas"); glow.width = glow.height = size;
    const gg = glow.getContext("2d"), gr = gg.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, r);
    gr.addColorStop(0, rgba(col, 0.35)); gr.addColorStop(1, "rgba(0,0,0,0)"); gg.fillStyle = gr; gg.fillRect(0, 0, size, size);
    out.glow = glow;
    if (circleCache.size > 40) circleCache.clear();
    circleCache.set(key, out);
    return out;
  }
  function magicCircle(x, y, o = {}) {
    const r = Math.round(o.r || 60), col = o.color || "#a78bfa", col2 = o.color2 || "#ffffff", flat = o.flat || 1, spin = o.spin == null ? 1 : o.spin;
    const layers = hi() ? o.layers || 2 : 1, star = o.star || 6, runes = hi() ? o.runes || 22 : 12, dur = o.dur || 1200;
    const L = circleLayers(r, col, col2, layers, star, runes), h = L.size / 2;
    if (hi() && o.streaks !== false) {
      emitter({ dur: dur * 0.75, delay: (o.delay || 0) + dur * 0.2, rate: o.streakRate || 1, spawn: () => {
        const a = rnd(0, TAU), rr = r * rnd(0.3, 1);
        particle(x + Math.cos(a) * rr, y + Math.sin(a) * rr * flat, { angle: -Math.PI / 2, spread: 0.1, speed: [60, 160], life: 700, size: [1.2, 2.4], color: [col, col2], shape: "streak", fadeIn: true });
      } });
    }
    const layer = (c, img, rot, start, dp, alpha) => {
      c.save(); c.rotate(rot);
      if (dp < 1) { c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, h, start, start + TAU * dp); c.closePath(); c.clip(); }
      c.globalAlpha = alpha; c.drawImage(img, -h, -h); c.restore();
    };
    return add({ dur, delay: o.delay, draw(c, p, age) {
      const dp = ease(p / 0.32), alpha = (p < 0.78 ? 1 : 1 - (p - 0.78) / 0.22) * (o.alpha || 1), rot = (age / 1000) * spin;
      c.translate(x, y); c.scale(1, flat); c.globalCompositeOperation = "lighter";
      c.globalAlpha = alpha * dp * (0.75 + 0.25 * Math.sin(age / 90)); c.drawImage(L.glow, -h, -h);
      layer(c, L.outer, rot * 0.5, -Math.PI / 2, dp, alpha);
      layer(c, L.inner, -rot, Math.PI / 2, dp, alpha);
      if (L.core) layer(c, L.core, rot * 1.5, 0, dp, alpha);
    } });
  }
  // ---- 閃電：每 45ms 重新產生一次鋸齒路徑，看起來會閃 ----
  function jag(x0, y0, x1, y1, j, depth) {
    if (depth === 0) return [[x0, y0], [x1, y1]];
    const mx = (x0 + x1) / 2 + rnd(-j, j), my = (y0 + y1) / 2 + rnd(-j, j);
    return jag(x0, y0, mx, my, j / 2, depth - 1).concat(jag(mx, my, x1, y1, j / 2, depth - 1).slice(1));
  }
  function bolt(x0, y0, x1, y1, o = {}) {
    const col = o.color || "#c4b5fd"; let path = null, br = [], last = -999;
    return add({ dur: o.dur || 380, delay: o.delay, draw(c, p, age) {
      if (age - last > 45) {
        last = age; path = jag(x0, y0, x1, y1, Math.hypot(x1 - x0, y1 - y0) * 0.18, hi() ? 5 : 4);
        br = hi() ? [0, 1].map(() => { const s = path[Math.floor(rnd(2, path.length - 2))]; return jag(s[0], s[1], s[0] + rnd(-60, 60), s[1] + rnd(10, 70), 18, 3); }) : [];
      }
      const a = p < 0.6 ? (Math.random() > 0.15 ? 1 : 0.35) : 1 - (p - 0.6) / 0.4;
      c.globalCompositeOperation = "lighter"; c.lineJoin = "round";
      for (const [lw, sc, al] of [[9, col, 0.18], [3, col, 0.8], [1.2, "#ffffff", 1]]) {
        c.globalAlpha = a * al; c.strokeStyle = sc; c.lineWidth = lw * (o.w || 1);
        for (const pts of [path, ...br]) { c.beginPath(); pts.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py))); c.stroke(); }
      }
    } });
  }
  // ---- 飛行物（火球、星靈、隕石），拖著粒子尾巴 ----
  function projectile(x0, y0, x1, y1, o = {}) {
    const col = o.color || "#ff8c42", size = o.size || 10, arcH = o.arc || 0;
    return add({ dur: o.dur || 420, delay: o.delay, end: o.onHit, draw(c, p) {
      const t = o.linear ? p : easeIn(p), mx = (x0 + x1) / 2, my = (y0 + y1) / 2 - arcH;
      const px = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * mx + t * t * x1, py = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * my + t * t * y1;
      c.globalCompositeOperation = "lighter";
      const gr = c.createRadialGradient(px, py, 0, px, py, size * 2.4); gr.addColorStop(0, "#ffffff"); gr.addColorStop(0.3, col); gr.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = gr; c.beginPath(); c.arc(px, py, size * 2.4, 0, TAU); c.fill();
      if (o.trail !== false && Math.random() < (hi() ? 0.9 : 0.4)) particle(px, py, { n: 1, speed: [10, 50], life: hi() ? 380 : 200, size: [size * 0.3, size * 0.7], color: o.trailColor || [col, "#ffd166"], shape: "soft", grow: 0.5 });
    } });
  }
  // ---- 吐息：一大串粒子從 A 噴到 B ----
  function stream(x0, y0, x1, y1, o = {}) {
    const ang = Math.atan2(y1 - y0, x1 - x0), dist = Math.hypot(x1 - x0, y1 - y0), pal = o.palette;
    return emitter({ dur: o.dur || 700, delay: o.delay, rate: hi() ? Math.min(6, (o.rate || 3) * 1.5) : 1.5, spawn: () => {
      particle(x0, y0, { angle: ang, spread: o.spread || 0.35, speed: [dist * 1.6, dist * 2.4], drag: 1.2, life: 650, size: [3, 7], palette: pal, shape: "soft", grow: 2.6, alpha: 0.45 });
      if (hi() && Math.random() < 0.5) particle(x0, y0, { angle: ang, spread: (o.spread || 0.35) * 0.6, speed: [dist * 1.8, dist * 2.6], drag: 1.2, life: 500, size: [1, 2], color: pal[1], shape: "spark" });
    } });
  }
  // ---- 幻影劍 ----
  function drawBlade(c, L, col) {
    c.beginPath(); c.moveTo(0, -L * 0.6); c.lineTo(L * 0.06, -L * 0.1); c.lineTo(L * 0.035, L * 0.25); c.lineTo(-L * 0.035, L * 0.25); c.lineTo(-L * 0.06, -L * 0.1); c.closePath();
    c.fillStyle = rgba(col, 0.35); c.fill(); c.strokeStyle = col; c.lineWidth = 1.5; c.stroke();
    c.beginPath(); c.moveTo(-L * 0.14, L * 0.25); c.lineTo(L * 0.14, L * 0.25); c.moveTo(0, L * 0.25); c.lineTo(0, L * 0.42); c.stroke();
  }
  function hoverBlade(x, y, until, o) {
    return add({ dur: until, delay: o.delay, draw(c, p, age) {
      const a = Math.min(1, age / 200); c.globalCompositeOperation = "lighter"; c.globalAlpha = a;
      c.translate(x, y + Math.sin(age / 120 + x) * 3); c.rotate(o.rot || 0); c.globalAlpha = a * 0.5; c.drawImage(sprite(o.color), -26, -30, 52, 60); c.globalAlpha = a; drawBlade(c, o.L || 46, o.color);
    } });
  }
  function flyBlade(x0, y0, x1, y1, o) {
    const rot = Math.atan2(y1 - y0, x1 - x0) + Math.PI / 2;
    return add({ dur: o.dur || 160, delay: o.delay, draw(c, p) {
      c.globalCompositeOperation = "lighter";
      for (let k = 3; k >= 0; k--) {
        const t = easeIn(Math.max(0, p - k * 0.08)); c.save();
        c.globalAlpha = k ? 0.25 : 1; c.translate(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t); c.rotate(rot); drawBlade(c, o.L || 46, o.color); c.restore();
      }
    } });
  }
  // ---- 其他小零件 ----
  function flash(col, a, dur) { return add({ dur: dur || 200, draw(c, p) { c.globalAlpha = (a || 0.3) * (1 - p); c.fillStyle = col; c.fillRect(0, 0, W, H); } }); }
  function shake(amp, dur) {
    if (!hi() || !settings.shake) return;
    const el = $("battleBox") && $("battleModal").classList.contains("open") ? $("battleBox") : null;
    if (!el) return;
    canvas(); shakeEl = el; shakeAmp = Math.max(shakeAmp * (performance.now() < shakeUntil ? 1 : 0), amp); shakeUntil = performance.now() + (dur || 260) * TS();
    if (!raf) raf = requestAnimationFrame(loop);
  }
  function hexShield(x, y, o = {}) {
    const r = o.r || 46, col = o.color || "#60a5fa";
    return add({ dur: o.dur || 750, delay: o.delay, draw(c, p) {
      const s = ease(p / 0.25), a = p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4;
      c.translate(x, y); c.scale(s, s); c.globalCompositeOperation = "lighter"; c.globalAlpha = a;
      c.strokeStyle = col; c.lineWidth = 2.5;
      const hex = (R) => { c.beginPath(); for (let i = 0; i < 6; i++) { const an = Math.PI / 6 + (i * TAU) / 6; i ? c.lineTo(Math.cos(an) * R, Math.sin(an) * R) : c.moveTo(Math.cos(an) * R, Math.sin(an) * R); } c.closePath(); };
      hex(r); c.stroke(); c.fillStyle = rgba(col, 0.12); c.fill();
      if (hi()) { c.lineWidth = 1; c.globalAlpha = a * 0.5; for (let i = 0; i < 6; i++) { const an = Math.PI / 6 + (i * TAU) / 6; c.save(); c.translate(Math.cos(an) * r * 0.5, Math.sin(an) * r * 0.5); hex(r * 0.28); c.stroke(); c.restore(); } }
    } });
  }
  function pillar(x, y, o = {}) {
    const col = o.color || "#fff3b0", w = o.w || 40;
    return add({ dur: o.dur || 600, delay: o.delay, draw(c, p) {
      const a = p < 0.3 ? p / 0.3 : 1 - (p - 0.3) / 0.7, top = o.top == null ? 0 : o.top;
      const gr = c.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
      gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(0.5, col); gr.addColorStop(1, "rgba(0,0,0,0)");
      c.globalCompositeOperation = "lighter"; c.globalAlpha = a * 0.8; c.fillStyle = gr; c.fillRect(x - w / 2, top, w, y - top + 20);
    } });
  }
  function aura(x, y, o = {}) {
    return emitter({ dur: o.dur || 700, delay: o.delay, rate: hi() ? 1.5 : 0.5, spawn: () => particle(x + rnd(-(o.r || 26), o.r || 26), y + rnd(0, 18), {
      angle: -Math.PI / 2, spread: 0.3, speed: [40, 110], life: 600, size: [3, 7], palette: o.palette || ["#fff1a8", "#ff8c42", "#e63946", "#4a1020"], shape: "soft", grow: 0.6 }) });
  }
  function clock(x, y, o = {}) {
    const r = o.r || 70, col = o.color || "#a5f3fc";
    return add({ dur: o.dur || 1100, delay: o.delay, draw(c, p, age) {
      const a = p < 0.15 ? p / 0.15 : p > 0.8 ? 1 - (p - 0.8) / 0.2 : 1;
      c.translate(x, y); c.globalCompositeOperation = "lighter"; c.globalAlpha = a; c.strokeStyle = col; c.lineWidth = 2;
      c.beginPath(); c.arc(0, 0, r, 0, TAU); c.stroke();
      for (let i = 0; i < 12; i++) { const an = (i * TAU) / 12; c.beginPath(); c.moveTo(Math.cos(an) * r * 0.86, Math.sin(an) * r * 0.86); c.lineTo(Math.cos(an) * r * 0.97, Math.sin(an) * r * 0.97); c.stroke(); }
      const sp = Math.max(0, 1 - p * 1.4), t = -(age / 1000) * 14 * sp;
      c.lineWidth = 3; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(t - Math.PI / 2) * r * 0.75, Math.sin(t - Math.PI / 2) * r * 0.75); c.stroke();
      c.lineWidth = 4; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(t / 12 - Math.PI / 2) * r * 0.5, Math.sin(t / 12 - Math.PI / 2) * r * 0.5); c.stroke();
    } });
  }
  // ---- Boss 招式預兆：紅色警示圈（外圈虛線慢轉、四個三角形往內縮、中間閃驚嘆號） ----
  function warnCircle(x, y, o = {}) {
    const r = o.r || 58, col = o.color || "#fb7185";
    return add({ dur: o.dur || 1100, delay: o.delay, draw(c, p, age) {
      const a = (p < 0.12 ? p / 0.12 : p > 0.8 ? 1 - (p - 0.8) / 0.2 : 1) * (0.75 + 0.25 * Math.sin(age / 70));
      const rr = r * (1.25 - 0.25 * ease(p / 0.5));
      c.translate(x, y); c.globalCompositeOperation = "lighter"; c.globalAlpha = a; c.strokeStyle = col; c.fillStyle = col;
      c.save(); c.rotate(age / 900); c.setLineDash([10, 7]); c.lineWidth = 3; c.beginPath(); c.arc(0, 0, rr, 0, TAU); c.stroke(); c.restore();
      c.lineWidth = 1.4; c.globalAlpha = a * 0.6; c.beginPath(); c.arc(0, 0, rr * 0.8, 0, TAU); c.stroke();
      c.globalAlpha = a;
      for (let i = 0; i < 4; i++) { // 四個箭頭從外面往目標收攏
        const an = (i * TAU) / 4 + Math.PI / 4 - age / 1400, d = rr + 14 - 10 * ease(p / 0.6);
        c.save(); c.rotate(an); c.translate(d, 0); c.beginPath(); c.moveTo(-7, 0); c.lineTo(5, -6); c.lineTo(5, 6); c.closePath(); c.fill(); c.restore();
      }
      if (hi()) { c.globalAlpha = a * 0.22; c.drawImage(sprite(col), -rr, -rr, rr * 2, rr * 2); }
      if (Math.floor(age / 160) % 2 === 0) { // 驚嘆號（一閃一閃）
        c.globalAlpha = a; c.globalCompositeOperation = "source-over"; c.font = "900 22px sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
        c.lineWidth = 4; c.strokeStyle = "#1a0006"; c.strokeText("!", 0, -rr - 14); c.fillText("!", 0, -rr - 14);
      }
    } });
  }
  // ---- 流派施法光：依流派上色的小光圈；技能 Lv3 時腳下多一個流派色的魔法陣 ----
  const SCHOOL_STAR = { fire: 5, frost: 6, venom: 5, shadow: 6, guard: 6, star: 5 };
  function schoolOf(id) {
    const D = window.DV, s = D && D.SKILLS && D.SKILLS[id], x = s && D.SCHOOL && D.SCHOOL[s.school];
    return x ? { id: x.id, color: x.color } : null;
  }
  function castFlourish(me, id, lv, dur) {
    const sc = schoolOf(id); if (!sc) return;
    const col = sc.color;
    ring(me.x, me.y + 22, { r0: 6, r1: hi() ? 46 : 34, w: 3, color: col, flat: 0.35, dur: 380 });
    burst(me.x, me.y + 18, { n: hi() ? 8 : 3, color: [col, "#ffffff"], angle: -Math.PI / 2, spread: 1.4, speed: [40, 120], life: 500, size: [1.2, 2.4], shape: "spark", drag: 2 });
    if (lv >= 3) {
      magicCircle(me.x, me.y + 24, { r: 46, color: col, color2: "#ffffff", flat: 0.35, dur: Math.max(700, Math.min(1100, dur || 800)), layers: 2, runes: 16, star: SCHOOL_STAR[sc.id] || 6, spin: 1.2, streakRate: 1 });
      if (hi()) for (let i = 0; i < 6; i++) { const an = (i / 6) * TAU; particle(me.x + Math.cos(an) * 40, me.y + 24 + Math.sin(an) * 14, { angle: -Math.PI / 2, spread: 0.2, speed: [30, 60], life: 900, size: [4, 5], color: col, shape: "glyph", glyph: glyph(i * 5.3 + 1), fadeIn: true, delay: 120 + i * 40 }); }
    }
  }
  function floatText(x, y, text, cls) {
    canvas();
    const s = document.createElement("span");
    s.className = "fx-num " + (cls || "") + (hi() ? "" : " lo");
    s.textContent = text; s.style.left = x + rnd(-8, 8) + "px"; s.style.top = y + "px";
    $("fxText").appendChild(s); later(() => s.remove(), 1200);
  }

  // ---------------- 位置（播放前先記下每張怪物卡、自己的大頭貼在哪） ----------------
  let snap = { enemies: {}, me: null, box: null };
  function snapshot() {
    snap = { enemies: {}, me: null, box: null };
    document.querySelectorAll("#enemies .enemy").forEach((el) => {
      const r = (el.querySelector(".e-emoji") || el).getBoundingClientRect();
      snap.enemies[el.dataset.uid] = { x: r.left + r.width / 2, y: r.top + r.height / 2, el, alive: !el.classList.contains("dead") };
    });
    const m = $("bAvatar"); if (m) { const r = m.getBoundingClientRect(); if (r.width) snap.me = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
    const b = $("battleBox"); if (b) { const r = b.getBoundingClientRect(); if (r.width) snap.box = r; }
  }
  const box = () => snap.box || { left: 0, top: 0, right: W, bottom: H, width: W, height: H };
  const posMe = () => snap.me || { x: W * 0.3, y: H * 0.75 };
  const aliveList = () => Object.values(snap.enemies).filter((e) => e.alive);
  const posE = (uid) => snap.enemies[uid] || center();
  function center() { const l = aliveList(); if (!l.length) return { x: W / 2, y: H * 0.35 }; return { x: l.reduce((a, e) => a + e.x, 0) / l.length, y: l.reduce((a, e) => a + e.y, 0) / l.length }; }
  const pan = (x) => (x / Math.max(1, W)) * 1.6 - 0.8;

  // ---------------- 每個技能的演出 ----------------
  // impact = 第一下打中的時間（毫秒）；stagger = 多段攻擊每下間隔；end = 演出結束；lead = perHit 要提早多久開始畫
  const C = { slash: "#bfe9ff", gold: "#ffd166", red: "#ff4d6d", purple: "#c084fc", green: "#4ade80", fire: "#ff8c42", ice: "#7dd3fc",
    poison: "#a3e635", holy: "#fff3b0", blue: "#60a5fa", pink: "#f9a8d4", teal: "#5eead4" };
  const FIRE = ["#fff7d1", "#ffd166", "#ff8c42", "#e63946", "#5a1a1a"], ICE = ["#ffffff", "#e0f2fe", "#7dd3fc", "#3b82f6", "#1e3a5f"];
  const CAST = {
    _default: { impact: 160, end: 400, sound: "slash", color: C.slash, run: (c) => slash(c.t.x, c.t.y, { r: 86, w: 20, color: C.slash }) },
    strike: { impact: 140, end: 380, sound: "slash", color: C.slash, run: (c) => slash(c.t.x, c.t.y, { r: 88, w: 20, angle: rnd(-1, -0.4), dir: Math.random() < 0.5 ? 1 : -1 }) },
    bash: { impact: 170, end: 450, sound: "heavy", color: C.gold, run: (c) => {
      slash(c.t.x, c.t.y, { r: 105, w: 30, angle: -1.75, arc: 2.0, color: "#ffe08a", dur: 420 });
      ring(c.t.x, c.t.y + 30, { r0: 10, r1: 80, w: 5, color: C.gold, flat: 0.35, delay: 170 }); later(() => shake(7, 260), 170);
    } },
    pierce: { impact: 110, end: 340, sound: "thrust", color: "#e0f2fe", run: (c) => {
      const dx = c.t.x - c.me.x, dy = c.t.y - c.me.y, l = Math.hypot(dx, dy) || 1;
      lineFx(c.me.x, c.me.y, c.t.x + (dx / l) * 50, c.t.y + (dy / l) * 50, { w: 7, dur: 300, grow: 0.3 }); ring(c.t.x, c.t.y, { r1: 34, w: 3, delay: 100 });
    } },
    execute: { impact: 210, end: 520, sound: "heavy", color: C.red, run: (c) => {
      slash(c.t.x, c.t.y, { r: 95, w: 24, angle: -0.8, color: C.red }); slash(c.t.x, c.t.y, { r: 95, w: 24, angle: -2.35, dir: -1, color: C.red, delay: 100 });
      if (hi()) later(() => flash("#3a0010", 0.25, 220), 200);
    } },
    combo: { impact: 120, stagger: 115, end: 520, sound: "slash", color: C.slash, run: (c) => {
      [-0.6, -2.5, -1.4].forEach((a, i) => { slash(c.t.x, c.t.y, { r: 82, w: 18, angle: a, dir: i % 2 ? -1 : 1, delay: i * 115 }); if (i) later(() => snd("slash", { pan: pan(c.t.x) }), i * 115); });
    } },
    assassinate: { impact: 270, end: 560, sound: "dodge", color: C.purple, run: (c) => {
      burst(c.me.x, c.me.y, { n: hi() ? 18 : 6, color: ["#7c3aed", "#1e1033"], speed: [30, 120], life: 500, size: [3, 7], shape: "soft", normal: true });
      slash(c.t.x, c.t.y, { r: 92, w: 22, angle: -2.3, dir: -1, color: "#a855f7", core: "#f5d0fe", delay: 200 });
      later(() => snd("slash", { pan: pan(c.t.x) }), 200);
    } },
    drain: { impact: 150, end: 700, sound: "slash", color: C.red, run: (c) => {
      slash(c.t.x, c.t.y, { r: 86, w: 20, angle: -0.6, color: "#ef4444", core: "#fecaca" });
      for (let i = 0; i < (hi() ? 7 : 3); i++) projectile(c.t.x + rnd(-15, 15), c.t.y + rnd(-15, 15), c.me.x, c.me.y, { delay: 180 + i * 45, dur: 420, size: 4, color: "#ef4444", arc: rnd(-60, 60), trail: hi() });
    } },
    sunder: { impact: 170, end: 480, sound: "heavy", color: "#fdba74", run: (c) => {
      slash(c.t.x, c.t.y, { r: 95, w: 27, angle: -1.2, color: "#fdba74" });
      burst(c.t.x, c.t.y, { n: hi() ? 16 : 6, color: ["#9ca3af", "#fdba74", "#e5e7eb"], speed: [120, 300], life: 600, size: [3, 6], shape: "shard", gravity: 500, delay: 170 });
    } },
    venom: { impact: 130, end: 520, sound: "slash", color: C.poison, run: (c) => {
      slash(c.t.x, c.t.y, { r: 82, w: 18, angle: -0.5, color: C.poison, core: "#ecfccb" });
      burst(c.t.x, c.t.y + 10, { n: hi() ? 12 : 4, color: ["#a3e635", "#65a30d"], angle: -Math.PI / 2, spread: 1.2, speed: [20, 80], life: 700, size: [2, 5], delay: 140 });
      later(() => snd("poison", { pan: pan(c.t.x) }), 150);
    } },
    smite: { impact: 300, end: 620, sound: [[0, "magic"], [280, "thunder"]], color: "#fde047", run: (c) => {
      magicCircle(c.t.x, c.t.y - 70, { r: 36, color: "#fde047", flat: 0.35, dur: 600, layers: 1, runes: 12, streaks: false });
      bolt(c.t.x + rnd(-40, 40), box().top - 10, c.t.x, c.t.y, { color: "#fde047", delay: 270, dur: 360, w: 1.3 });
      later(() => { flash("#fff8c4", 0.25, 160); shake(5, 200); }, 290);
    } },
    fireball: { impact: 620, stagger: 40, end: 900, sound: [[0, "magic"], [180, "fire"], [600, "boom"]], color: C.fire, run: (c) => {
      magicCircle(c.me.x, c.me.y, { r: 42, color: C.fire, color2: "#ffd166", flat: 0.4, dur: 700, star: 5, layers: 1 });
      const tgt = c.center;
      projectile(c.me.x, c.me.y - 10, tgt.x, tgt.y, { delay: 220, dur: 400, size: 13, color: C.fire, arc: 60, onHit: () => {
        if (!vis()) return;
        ring(tgt.x, tgt.y, { r1: 140, w: 8, color: "#ffd166", dur: 500 }); flash("#ff8c42", 0.18, 220); shake(9, 300);
        c.all.forEach((e) => burst(e.x, e.y, { n: hi() ? 22 : 8, palette: FIRE, speed: [60, 260], life: 650, size: [4, 10], shape: "soft", drag: 2, grow: 1 }));
      } });
    } },
    chain: { impact: 140, stagger: 95, end: 560, sound: "thunder", color: "#c4b5fd", run: (c) => {
      bolt(c.me.x, c.me.y, c.t.x, c.t.y, { delay: 0, dur: 320 });
      c.all.filter((e) => e !== c.tE).forEach((e, i) => bolt(c.t.x, c.t.y, e.x, e.y, { delay: 95 * (i + 1), dur: 300 }));
    } },
    toxic: { impact: 300, stagger: 40, end: 900, sound: "poison", color: C.poison, run: (c) => {
      c.all.forEach((e) => emitter({ dur: 700, rate: hi() ? 0.8 : 0.3, spawn: () => particle(e.x + rnd(-30, 30), e.y + rnd(-10, 30), { angle: -Math.PI / 2, spread: 1, speed: [10, 50], life: 900, size: [8, 18], palette: ["#bef264", "#84cc16", "#3f6212"], shape: "soft", grow: 1, normal: true, alpha: 0.6 }) }));
    } },
    quake: { impact: 260, stagger: 30, end: 760, sound: "boom", color: "#d6a35c", run: (c) => {
      c.all.forEach((e, i) => {
        lineFx(e.x - 60, e.y + 45, e.x + 60, e.y + 40 + rnd(-8, 8), { w: 3, color: "#d6a35c", dur: 500, delay: i * 30 });
        burst(e.x, e.y + 40, { n: hi() ? 14 : 5, color: ["#a16207", "#78716c", "#d6a35c"], angle: -Math.PI / 2, spread: 1.4, speed: [150, 330], gravity: 900, life: 700, size: [3, 6], shape: "shard", normal: true, delay: 200 });
      });
      later(() => shake(12, 450), 200);
    } },
    meteor: { impact: 780, stagger: 85, end: 1200, sound: [[0, "magic"], [500, "fire"], [760, "boom"]], color: C.fire, run: (c) => {
      const b = box();
      magicCircle(b.left + b.width / 2, b.top + 40, { r: 110, color: "#f97316", color2: "#fde68a", flat: 0.32, dur: 1100, layers: 2, spin: 0.6 });
      c.all.forEach((e, i) => projectile(e.x - 220, b.top - 60, e.x, e.y, { delay: 430 + i * 85, dur: 340, size: 16, color: "#f97316", linear: true, trailColor: FIRE, onHit: () => {
        if (!vis()) return;
        ring(e.x, e.y, { r1: 90, w: 7, color: "#fde68a" }); burst(e.x, e.y, { n: hi() ? 20 : 6, palette: FIRE, speed: [80, 300], life: 650, size: [4, 9], shape: "soft", grow: 1 });
      } }));
      later(() => { flash("#ff8c42", 0.25, 260); shake(13, 420); }, 780);
    } },
    whirlwind: { impact: 160, stagger: 45, end: 520, sound: "slash", color: C.slash, run: (c) => {
      c.all.forEach((e, i) => slash(e.x, e.y, { r: 62, w: 15, angle: i * 1.3, arc: 5.6, dur: 430, delay: i * 45, through: false }));
    } },
    shield: { impact: 120, end: 600, sound: "shield", color: C.blue, run: (c) => hexShield(c.me.x, c.me.y, { r: 40, color: C.blue }) },
    fortress: { impact: 150, end: 800, sound: "shield", color: C.gold, run: (c) => {
      magicCircle(c.me.x, c.me.y + 18, { r: 52, color: C.gold, flat: 0.35, dur: 800, layers: 1, streaks: false });
      hexShield(c.me.x, c.me.y, { r: 54, color: C.gold, dur: 850 }); ring(c.me.x, c.me.y, { r1: 80, color: C.gold, w: 4 });
    } },
    parry: { impact: 100, end: 400, sound: "thrust", color: "#e5e7eb", run: (c) => {
      lineFx(c.me.x - 26, c.me.y - 26, c.me.x + 26, c.me.y + 26, { w: 4, color: "#e5e7eb", dur: 260 }); lineFx(c.me.x + 26, c.me.y - 26, c.me.x - 26, c.me.y + 26, { w: 4, color: "#e5e7eb", dur: 260, delay: 50 });
    } },
    evade: { impact: 100, end: 600, sound: "dodge", color: C.purple, run: (c) => {
      [-30, 26, -14].forEach((dx, i) => add({ dur: 550, delay: i * 70, draw(cc, p) { cc.globalAlpha = 0.5 * (1 - p); cc.fillStyle = "#a78bfa"; cc.beginPath(); cc.arc(c.me.x + dx * ease(p), c.me.y, 16, 0, TAU); cc.fill(); } }));
    } },
    cleanse: { impact: 260, end: 700, sound: "holy", color: "#ffffff", run: (c) => {
      pillar(c.me.x, c.me.y, { color: "#ffffff", w: 46, top: box().top });
      burst(c.me.x, c.me.y + 10, { n: hi() ? 18 : 6, color: ["#ffffff", "#fef9c3"], angle: -Math.PI / 2, spread: 1, speed: [40, 140], life: 800, size: [1.5, 3], shape: "spark" });
    } },
    heal: { impact: 380, end: 900, sound: "holy", color: C.green, run: (c) => {
      magicCircle(c.me.x, c.me.y + 20, { r: 50, color: C.green, color2: "#bbf7d0", flat: 0.35, dur: 900, star: 5 });
      burst(c.me.x, c.me.y + 20, { n: hi() ? 16 : 6, color: ["#4ade80", "#bbf7d0"], angle: -Math.PI / 2, spread: 1.2, speed: [30, 90], life: 900, size: [4, 6], shape: "plus", delay: 250 });
    } },
    meditate: { impact: 300, end: 800, sound: "magic", color: C.blue, run: (c) => {
      for (let i = 0; i < (hi() ? 18 : 6); i++) { const a = rnd(0, TAU), d = rnd(60, 110); projectile(c.me.x + Math.cos(a) * d, c.me.y + Math.sin(a) * d, c.me.x, c.me.y, { delay: i * 25, dur: 420, size: 3, color: C.blue, trail: false }); }
    } },
    regen: { impact: 300, end: 900, sound: "holy", color: C.green, run: (c) => {
      burst(c.me.x, c.me.y, { n: hi() ? 14 : 5, color: ["#86efac", "#22c55e"], speed: [20, 70], life: 1000, size: [3, 5], shape: "petal", gravity: 30, normal: true });
    } },
    freeze: { impact: 220, end: 650, sound: "ice", color: C.ice, run: (c) => {
      magicCircle(c.t.x, c.t.y + 30, { r: 38, color: C.ice, flat: 0.35, dur: 650, layers: 1, streaks: false });
      burst(c.t.x, c.t.y, { n: hi() ? 18 : 7, color: ICE.slice(0, 3), speed: [80, 220], drag: 3, life: 650, size: [3, 6], shape: "shard", delay: 200 });
      ring(c.t.x, c.t.y, { r1: 60, color: C.ice, w: 4, delay: 200 });
    } },
    weaken: { impact: 220, end: 650, sound: "magic", color: C.purple, run: (c) => {
      magicCircle(c.t.x, c.t.y, { r: 34, color: "#a855f7", star: 5, dur: 650, layers: 1, streaks: false });
      burst(c.t.x, c.t.y - 20, { n: hi() ? 10 : 4, color: "#a855f7", angle: Math.PI / 2, spread: 0.5, speed: [40, 90], life: 600, size: [2, 3], shape: "streak", delay: 200 });
    } },
    timestop: { impact: 480, stagger: 60, end: 1150, sound: [[0, "magic"], [300, "charge"]], color: "#a5f3fc", run: (c) => {
      const b = box(), x = b.left + b.width / 2, y = b.top + b.height * 0.32;
      magicCircle(x, y, { r: 95, color: "#a5f3fc", flat: 1, dur: 1100, layers: 3, spin: -0.4 }); clock(x, y, { r: 62 });
      const el = $("battleBox"); if (el && hi()) { el.classList.add("fx-gray"); later(() => el.classList.remove("fx-gray"), 950); }
    } },
    rage: { impact: 200, end: 800, sound: "buff", color: C.red, run: (c) => { aura(c.me.x, c.me.y, {}); ring(c.me.x, c.me.y, { r1: 70, color: C.red, w: 5 }); shake(4, 200); } },
    focus: { impact: 250, end: 700, sound: "buff", color: C.gold, run: (c) => {
      const t = c.center;
      add({ dur: 650, draw(cc, p) { const r = 70 - 45 * ease(p / 0.6), a = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3; cc.globalCompositeOperation = "lighter"; cc.globalAlpha = a; cc.strokeStyle = C.gold; cc.lineWidth = 2;
        cc.beginPath(); cc.arc(t.x, t.y, r, 0, TAU); cc.stroke(); for (let i = 0; i < 4; i++) { const an = (i * TAU) / 4; cc.beginPath(); cc.moveTo(t.x + Math.cos(an) * (r - 10), t.y + Math.sin(an) * (r - 10)); cc.lineTo(t.x + Math.cos(an) * (r + 14), t.y + Math.sin(an) * (r + 14)); cc.stroke(); } } });
    } },
    burnlife: { impact: 200, end: 800, sound: "buff", color: "#e11d48", run: (c) => {
      aura(c.me.x, c.me.y, { palette: ["#fecdd3", "#e11d48", "#7f1d1d"] });
      for (let i = 0; i < (hi() ? 8 : 3); i++) projectile(c.me.x + rnd(-40, 40), c.me.y - rnd(50, 90), c.me.x, c.me.y, { delay: 200 + i * 40, dur: 380, size: 3, color: C.blue, trail: false });
    } },
    familiar: { impact: 400, end: 900, sound: "summon", color: C.gold, run: (c) => {
      magicCircle(c.me.x + 40, c.me.y - 30, { r: 34, color: "#fde68a", flat: 1, dur: 800, layers: 1 });
      burst(c.me.x + 40, c.me.y - 30, { n: hi() ? 16 : 6, color: ["#fde68a", "#ffffff"], speed: [40, 140], life: 600, size: [1.5, 3], shape: "spark", delay: 350 });
    } },
    familiarHit: { impact: 260, end: 420, sound: "stun", color: "#fde68a", run: (c) => projectile(c.me.x + 40, c.me.y - 30, c.t.x, c.t.y, { dur: 260, size: 6, color: "#fde68a", arc: 40 }) },
    reality: { impact: 320, end: 700, sound: [[0, "holy"], [300, "heavy"]], color: C.gold, run: (c) => {
      pillar(c.t.x, c.t.y, { color: "#fde68a", w: 60, top: box().top, dur: 650 });
      ring(c.t.x, c.t.y, { r1: 90, color: C.gold, w: 6, delay: 300 }); later(() => { flash("#fff3c4", 0.3, 220); shake(8, 260); }, 300);
    } },

    // —— 超凡 ——
    phantom: { impact: 520, stagger: 110, lead: 170, end: 1300, sound: [[0, "summon"]], color: "#a5f3fc", run: (c) => {
      c.slots = Array.from({ length: 6 }, (_, i) => { const a = Math.PI + (i + 0.5) * (Math.PI / 6); return { x: c.me.x + Math.cos(a) * 90 + 40, y: c.me.y + Math.sin(a) * 70 - 20 }; });
      // 每把劍後面先展開一個小小的投影魔法陣，劍從陣裡「投影」出來
      if (hi()) c.slots.forEach((s, i) => magicCircle(s.x, s.y, { r: 22, color: "#a5f3fc", color2: "#ffffff", flat: 1, layers: 1, runes: 10, dur: 520 + i * 110, spin: 2.4, streaks: false, delay: i * 40 }));
      c.slots.forEach((s, i) => hoverBlade(s.x, s.y, 520 + i * 110 - 170, { color: "#a5f3fc", delay: i * 40 + 60, rot: 0 }));
    }, perHit: (c, ev, i, p) => {
      const s = (c.slots || [])[i % 6] || c.me;
      flyBlade(s.x, s.y, p.x, p.y, { color: "#a5f3fc", dur: 170 });
      later(() => snd("thrust", { pan: pan(p.x) }), 120);
    } },
    starsigil: { impact: 820, stagger: 40, end: 1400, sound: [[0, "epic"], [0, "magic"], [800, "thunder"]], color: "#fde68a", run: (c) => {
      const t = c.center, spread = c.all.length ? Math.max(...c.all.map((e) => Math.abs(e.x - t.x))) : 0;
      magicCircle(t.x, t.y + 40, { r: spread + 80, color: "#fbbf24", color2: "#ffffff", flat: 0.38, dur: 1400, layers: 3, runes: 32, streakRate: 2 });
      c.all.forEach((e) => pillar(e.x, e.y, { color: "#fde68a", w: 50, top: box().top, delay: 780, dur: 550 }));
      later(() => { flash("#fff7d6", 0.3, 260); shake(10, 360); }, 800);
    } },
    frostbreath: { impact: 480, stagger: 60, end: 1150, sound: [[0, "epic"], [0, "breath"], [450, "ice"]], color: C.ice, run: (c) => {
      stream(c.me.x + 20, c.me.y - 20, c.center.x, c.center.y, { palette: ICE, dur: 750, spread: 0.45 });
      c.all.forEach((e) => { burst(e.x, e.y, { n: hi() ? 14 : 5, color: ICE.slice(0, 3), speed: [60, 200], drag: 3, life: 700, size: [3, 6], shape: "shard", delay: 450 }); ring(e.x, e.y, { r1: 55, color: C.ice, w: 3, delay: 450 }); });
      if (hi()) later(() => flash("#e0f2fe", 0.18, 260), 450);
    } },
    rend: { impact: 340, end: 950, sound: [[0, "epic"], [300, "slash"], [340, "heavy"]], color: "#e0f2fe", run: (c) => {
      const b = box();
      add({ dur: 700, draw(cc, p) { cc.globalAlpha = 0.45 * (p < 0.3 ? p / 0.3 : 1 - (p - 0.3) / 0.7); cc.fillStyle = "#05030c"; cc.fillRect(0, 0, W, H); } });
      lineFx(b.left - 20, c.t.y + 6, b.right + 20, c.t.y - 6, { w: 9, color: "#e0f2fe", dur: 520, grow: 0.25, delay: 260 });
      later(() => {
        if (!vis()) return;
        bolt(b.left + b.width * 0.1, c.t.y + 6, b.right - b.width * 0.1, c.t.y - 6, { color: "#ffffff", dur: 500, w: 0.7 });
        burst(c.t.x, c.t.y, { n: hi() ? 26 : 8, color: ["#ffffff", "#bae6fd"], speed: [100, 380], life: 700, size: [3, 6], shape: "shard", drag: 2 });
        flash("#ffffff", 0.35, 200); shake(14, 420);
      }, 340);
    } },
    enchant: { impact: 350, end: 1000, sound: [[0, "epic"], [0, "buff"], [200, "magic"]], color: C.teal, run: (c) => {
      magicCircle(c.me.x, c.me.y, { r: 46, color: C.teal, color2: "#c4b5fd", flat: 0.5, dur: 1000, layers: 2 });
      for (let i = 0; i < (hi() ? 12 : 4); i++) particle(c.me.x + rnd(-30, 30), c.me.y + rnd(-10, 20), { angle: -Math.PI / 2, spread: 0.4, speed: [30, 70], life: 1000, size: [4, 6], color: [C.teal, "#c4b5fd"], shape: "glyph", glyph: glyph(i * 3.7), delay: 200 + i * 30 });
    } },

    // —— 星源（前面會先播一段大招演出，見 cinematic） ——
    umbra: { impact: 120, stagger: 70, end: 760, sound: [[0, "mega"]], color: "#a78bfa", run: (c) => {
      c.all.forEach((e, i) => { ring(e.x, e.y, { r1: 110, w: 8, color: "#a78bfa", delay: i * 70 }); burst(e.x, e.y, { n: hi() ? 26 : 8, color: ["#1e1033", "#7c3aed", "#e9d5ff"], speed: [60, 300], life: 800, size: [3, 8], shape: "soft", delay: i * 70 }); });
      shake(12, 500);
    } },
    oath: { impact: 120, stagger: 60, end: 820, sound: [[0, "mega"]], color: "#fde68a", run: (c) => {
      c.all.forEach((e, i) => { ring(e.x, e.y, { r1: 120, w: 9, color: "#fde68a", delay: i * 60 }); burst(e.x, e.y, { n: hi() ? 26 : 8, palette: FIRE, speed: [80, 320], life: 800, size: [4, 10], shape: "soft", grow: 1, delay: i * 60 }); });
      shake(14, 520);
    } },

    // —— 神話 ——
    thousand: { impact: 320, stagger: 75, end: 1500, sound: [[0, "epic"]], color: C.pink, run: (c) => {
      const b = box();
      emitter({ dur: 1300, rate: hi() ? 0.6 : 0.2, spawn: () => particle(rnd(b.left, b.right), rnd(b.top, b.top + b.height * 0.5), { angle: Math.PI / 2 + 0.4, spread: 0.6, speed: [40, 100], life: 1500, size: [2.5, 4], color: ["#fbcfe8", "#f9a8d4", "#ffffff"], shape: "petal", normal: true, fadeIn: true }) });
    }, perHit: (c, ev, i, p) => {
      if (i < 10) { slash(p.x, p.y, { r: rnd(70, 95), w: 16, angle: rnd(0, TAU), dir: Math.random() < 0.5 ? 1 : -1, color: i % 2 ? C.pink : C.slash, dur: 300, ghost: false }); snd("slash", { pan: pan(p.x) }); }
      else { slash(p.x, p.y, { r: 150, w: 40, angle: -0.6, arc: 2.6, color: C.pink, core: "#ffffff", dur: 600 }); later(() => { flash("#fff1f7", 0.35, 260); shake(14, 450); }, 180); snd("heavy", { pan: pan(p.x) }); }
    } },
    dragonfire: { impact: 700, stagger: 50, end: 1500, sound: [[0, "epic"], [100, "breath"], [680, "boom"]], color: C.fire, run: (c) => {
      const b = box(), ox = b.left + 70, oy = b.top + 50;
      magicCircle(ox, oy, { r: 60, color: "#f97316", color2: "#fde68a", flat: 1, dur: 1000, layers: 2, spin: 1.4 });
      burst(ox, oy, { n: hi() ? 16 : 5, palette: FIRE, speed: [40, 160], life: 600, size: [3, 6], shape: "soft", delay: 120 });
      stream(ox, oy, c.center.x, c.center.y, { palette: ["#fffbeb", "#fde68a", "#fb923c", "#ef4444", "#7f1d1d"], dur: 900, spread: 0.45, rate: 4, delay: 150 });
      if (hi()) add({ dur: 1200, delay: 300, draw(cc, p) { cc.globalAlpha = 0.18 * Math.sin(p * Math.PI); cc.fillStyle = "#ff6a00"; cc.fillRect(0, 0, W, H); } });
      later(() => { if (!vis()) return; c.all.forEach((e) => { ring(e.x, e.y, { r1: 100, color: "#fde68a", w: 7 }); burst(e.x, e.y, { n: hi() ? 24 : 8, palette: FIRE, speed: [80, 320], life: 800, size: [4, 11], shape: "soft", grow: 1.2 }); }); shake(15, 600); }, 700);
    } },
    genesis: { impact: 950, stagger: 40, end: 1700, sound: [[0, "epic"], [0, "magic"], [900, "holy"]], color: "#fde68a", run: (c) => {
      const b = box(), x = b.left + b.width / 2, y = b.top + b.height * 0.42;
      magicCircle(x, y, { r: 150, color: "#fde68a", color2: "#ffffff", dur: 1600, layers: 3, spin: 0.35, runes: 36, streakRate: 2 });
      magicCircle(x, y, { r: 100, color: "#93c5fd", dur: 1500, layers: 2, spin: -0.7, delay: 120, streaks: false });
      magicCircle(x, y, { r: 56, color: "#c4b5fd", dur: 1400, layers: 1, spin: 1.4, delay: 240, streaks: false });
      for (let i = 0; i < (hi() ? 30 : 8); i++) { const a = rnd(0, TAU), d = rnd(200, 360); projectile(x + Math.cos(a) * d, y + Math.sin(a) * d, x, y, { delay: 200 + i * 18, dur: 600, size: 3, color: "#fde68a", trail: false }); }
      later(() => { if (!vis()) return; flash("#ffffff", 0.45, 320); ring(x, y, { r1: 260, w: 10, color: "#fde68a", dur: 700 }); pillar(c.me.x, c.me.y, { color: "#bbf7d0", w: 60, top: b.top }); shake(10, 400); }, 950);
    } },

    // —— 第一批擴充 ——
    sparks: { impact: 260, stagger: 110, lead: 200, end: 700, sound: [[0, "fire"]], color: C.fire, run: (c) => {
      burst(c.me.x, c.me.y - 10, { n: hi() ? 10 : 4, palette: FIRE, speed: [40, 140], life: 400, size: [2, 4], shape: "soft" });
    }, perHit: (c, ev, i, p) => {
      projectile(c.me.x + 10, c.me.y - 14, p.x, p.y, { dur: 200, size: 6, color: "#ffb347", arc: rnd(-50, 60), trailColor: FIRE });
      later(() => { if (vis()) burst(p.x, p.y, { n: hi() ? 8 : 3, palette: FIRE, speed: [60, 200], life: 380, size: [2, 4], shape: "spark", drag: 3 }); }, 200);
    } },
    lavaburst: { impact: 300, end: 760, sound: [[0, "magic"], [280, "boom"]], color: "#f97316", run: (c) => {
      magicCircle(c.t.x, c.t.y + 32, { r: 40, color: "#f97316", color2: "#fde68a", flat: 0.35, dur: 600, layers: 1, star: 5, streaks: false });
      later(() => { if (!vis()) return; ring(c.t.x, c.t.y, { r1: 90, w: 7, color: "#fb923c" }); burst(c.t.x, c.t.y + 20, { n: hi() ? 22 : 7, palette: FIRE, angle: -Math.PI / 2, spread: 1.6, speed: [120, 320], gravity: 600, life: 700, size: [3, 7], shape: "soft", grow: 0.8 }); shake(8, 280); }, 290);
    } },
    icicle: { impact: 150, end: 420, sound: "ice", color: C.ice, run: (c) => {
      const dx = c.t.x - c.me.x, dy = c.t.y - c.me.y, l = Math.hypot(dx, dy) || 1;
      lineFx(c.me.x, c.me.y, c.t.x + (dx / l) * 20, c.t.y + (dy / l) * 20, { w: 5, color: "#bae6fd", dur: 260, grow: 0.45 });
      burst(c.t.x, c.t.y, { n: hi() ? 12 : 4, color: ICE.slice(0, 3), speed: [80, 220], drag: 3, life: 500, size: [2, 5], shape: "shard", delay: 140 });
    } },
    permafrost: { impact: 620, stagger: 50, end: 1300, sound: [[0, "epic"], [0, "ice"], [600, "ice"]], color: C.ice, run: (c) => {
      const b = box(), x = b.left + b.width / 2, y = c.center.y + 40;
      magicCircle(x, y, { r: Math.max(120, b.width * 0.36), color: "#7dd3fc", color2: "#ffffff", flat: 0.32, dur: 1300, layers: 3, runes: 30, spin: 0.5 });
      emitter({ dur: 900, rate: hi() ? 2 : 0.6, spawn: () => particle(rnd(b.left, b.right), b.top + rnd(0, 30), { angle: Math.PI / 2, spread: 0.3, speed: [60, 140], life: 1200, size: [1.5, 3], color: ["#ffffff", "#e0f2fe"], shape: "dot", fadeIn: true }) });
      later(() => { if (!vis()) return; flash("#e0f2fe", 0.35, 300); shake(10, 380);
        c.all.forEach((e) => { ring(e.x, e.y, { r1: 70, w: 5, color: "#bae6fd" }); burst(e.x, e.y, { n: hi() ? 16 : 5, color: ICE.slice(0, 3), speed: [80, 260], drag: 3, life: 700, size: [3, 6], shape: "shard" }); }); }, 600);
    } },
    detonate: { impact: 330, end: 800, sound: [[0, "poison"], [310, "boom"]], color: C.poison, run: (c) => {
      add({ dur: 320, draw(cc, p) { const r = 70 * (1 - ease(p)); cc.globalCompositeOperation = "lighter"; cc.globalAlpha = 0.4 + 0.6 * p; cc.strokeStyle = "#a3e635"; cc.lineWidth = 3; cc.beginPath(); cc.arc(c.t.x, c.t.y, Math.max(2, r), 0, TAU); cc.stroke(); } });
      later(() => { if (!vis()) return; ring(c.t.x, c.t.y, { r1: 110, w: 8, color: "#bef264" });
        burst(c.t.x, c.t.y, { n: hi() ? 26 : 8, palette: ["#ecfccb", "#a3e635", "#65a30d", "#1a2e05"], speed: [90, 330], life: 750, size: [4, 9], shape: "soft", grow: 1, drag: 1.5 }); flash("#d9f99d", 0.18, 200); shake(9, 300); }, 320);
    } },
    plague: { impact: 340, stagger: 40, end: 1000, sound: [[0, "poison"], [200, "magic"]], color: "#a3e635", run: (c) => {
      c.all.forEach((e) => emitter({ dur: 800, rate: hi() ? 0.9 : 0.3, spawn: () => particle(e.x + rnd(-36, 36), e.y + rnd(-20, 30), { angle: -Math.PI / 2, spread: 1.2, speed: [10, 45], life: 1000, size: [6, 14], palette: ["#d9f99d", "#a78bfa", "#4d7c0f"], shape: "soft", grow: 1, normal: true, alpha: 0.55 }) }));
      c.all.forEach((e) => burst(e.x, e.y - 10, { n: hi() ? 6 : 2, color: "#c4b5fd", angle: Math.PI / 2, spread: 0.6, speed: [30, 70], life: 700, size: [2, 3], shape: "streak", delay: 320 }));
    } },
    shadowstrike: { impact: 180, end: 450, sound: "dodge", color: "#a78bfa", run: (c) => {
      burst(c.me.x, c.me.y, { n: hi() ? 12 : 4, color: ["#4c1d95", "#1e1033"], speed: [30, 100], life: 420, size: [3, 6], shape: "soft", normal: true });
      slash(c.t.x, c.t.y, { r: 80, w: 18, angle: rnd(-2.6, -2), dir: -1, color: "#8b5cf6", core: "#ede9fe", delay: 120 });
      later(() => snd("slash", { pan: pan(c.t.x) }), 120);
    } },
    shadowdance: { impact: 360, stagger: 95, end: 1200, sound: [[0, "epic"], [0, "dodge"]], color: "#8b5cf6", run: (c) => {
      add({ dur: 1100, draw(cc, p) { cc.globalAlpha = 0.4 * Math.sin(Math.PI * Math.min(1, p * 1.2)); cc.fillStyle = "#0b0616"; cc.fillRect(0, 0, W, H); } });
      for (let i = 0; i < (hi() ? 5 : 2); i++) burst(c.me.x + rnd(-40, 40), c.me.y + rnd(-20, 20), { n: 6, color: ["#4c1d95", "#1e1033"], speed: [20, 80], life: 500, size: [4, 8], shape: "soft", normal: true, delay: i * 50 });
    }, perHit: (c, ev, i, p) => {
      slash(p.x, p.y, { r: rnd(66, 90), w: 15, angle: rnd(0, TAU), dir: Math.random() < 0.5 ? 1 : -1, color: i % 2 ? "#8b5cf6" : "#c4b5fd", core: "#f5f3ff", dur: 300, ghost: false });
      snd("slash", { pan: pan(p.x) });
    } },
    shieldbash: { impact: 230, end: 600, sound: [[0, "shield"], [220, "heavy"]], color: C.gold, run: (c) => {
      hexShield(c.me.x, c.me.y, { r: 38, color: C.gold, dur: 500 });
      lineFx(c.me.x, c.me.y, c.t.x, c.t.y, { w: 10, color: "#fde68a", dur: 300, grow: 0.5, delay: 120 });
      later(() => { if (!vis()) return; ring(c.t.x, c.t.y, { r1: 60, w: 6, color: C.gold }); burst(c.t.x, c.t.y, { n: hi() ? 12 : 4, color: ["#fde68a", "#ffffff"], speed: [80, 240], life: 420, size: [1.5, 3], shape: "spark", drag: 3 }); shake(6, 220); }, 220);
    } },
    sanctuary: { impact: 320, end: 1000, sound: [[0, "holy"], [250, "shield"]], color: C.gold, run: (c) => {
      magicCircle(c.me.x, c.me.y + 20, { r: 62, color: "#fde68a", color2: "#ffffff", flat: 0.35, dur: 1000, layers: 2, star: 6 });
      pillar(c.me.x, c.me.y, { color: "#fffbeb", w: 56, top: box().top, delay: 150, dur: 700 });
      hexShield(c.me.x, c.me.y, { r: 58, color: C.gold, dur: 900, delay: 250 });
      burst(c.me.x, c.me.y + 20, { n: hi() ? 14 : 5, color: ["#4ade80", "#fde68a"], angle: -Math.PI / 2, spread: 1.2, speed: [30, 90], life: 900, size: [4, 6], shape: "plus", delay: 300 });
    } },
    stardust: { impact: 280, end: 700, sound: [[0, "magic"]], color: C.pink, run: (c) => {
      projectile(c.me.x + 10, c.me.y - 10, c.t.x, c.t.y, { dur: 280, size: 8, color: "#f9a8d4", arc: 40, trailColor: ["#f9a8d4", "#ffffff", "#c4b5fd"] });
      for (let i = 0; i < (hi() ? 6 : 2); i++) projectile(c.t.x + rnd(-20, 20), c.t.y + rnd(-20, 20), c.me.x, c.me.y, { delay: 320 + i * 40, dur: 380, size: 3, color: C.blue, arc: rnd(-50, 50), trail: false });
    } },
    starfall: { impact: 560, stagger: 70, end: 1150, sound: [[0, "magic"], [500, "boom"], [700, "summon"]], color: C.pink, run: (c) => {
      const b = box();
      c.all.forEach((e, i) => projectile(e.x + 160, b.top - 40, e.x, e.y, { delay: 280 + i * 70, dur: 280, size: 9, color: "#f9a8d4", linear: true, trailColor: ["#ffffff", "#f9a8d4", "#fde68a"], onHit: () => {
        if (!vis()) return; ring(e.x, e.y, { r1: 70, w: 5, color: "#fbcfe8" }); burst(e.x, e.y, { n: hi() ? 12 : 4, color: ["#f9a8d4", "#ffffff", "#fde68a"], speed: [60, 220], life: 520, size: [1.5, 3], shape: "spark", drag: 3 });
      } }));
      later(() => { if (!vis()) return; burst(c.me.x + 40, c.me.y - 30, { n: hi() ? 14 : 5, color: ["#fde68a", "#ffffff"], speed: [40, 140], life: 600, size: [1.5, 3], shape: "spark" }); }, 700);
    } },

    // —— 第二批擴充 ——
    firewall: { impact: 300, stagger: 40, end: 820, sound: [[0, "fire"], [260, "fire"]], color: C.fire, run: (c) => {
      c.all.forEach((e, i) => {
        burst(e.x, e.y + 34, { n: hi() ? 18 : 6, palette: FIRE, angle: -Math.PI / 2, spread: 0.5, speed: [120, 260], life: 600, size: [4, 8], shape: "soft", grow: 0.6, delay: i * 40 });
        add({ dur: 700, delay: i * 40, draw(cc, p) { cc.globalCompositeOperation = "lighter"; cc.globalAlpha = 0.5 * Math.sin(Math.PI * p); cc.fillStyle = "#f97316"; cc.fillRect(e.x - 34, e.y + 36 - 70 * ease(Math.min(1, p * 2)), 68, 70 * ease(Math.min(1, p * 2))); } });
      });
    } },
    phoenix: { impact: 620, stagger: 50, end: 1350, sound: [[0, "epic"], [80, "fire"], [600, "boom"]], color: "#fb923c", run: (c) => {
      const b = box(), sx = b.left - 40, sy = c.center.y - 60;
      stream(sx, sy, b.right + 40, c.center.y - 20, { palette: ["#fffbeb", "#fde68a", "#fb923c", "#ef4444"], dur: 650, spread: 0.25, rate: 3, delay: 0 });
      for (let k = -1; k <= 1; k += 2) slash(c.center.x, c.center.y - 30, { r: 130, w: 26, angle: k < 0 ? -2.4 : -0.7, arc: 1.6, dir: k, color: "#fb923c", core: "#fde68a", dur: 520, delay: 250 });
      later(() => { if (!vis()) return; c.all.forEach((e) => { ring(e.x, e.y, { r1: 90, w: 6, color: "#fde68a" }); burst(e.x, e.y, { n: hi() ? 18 : 6, palette: FIRE, speed: [80, 280], life: 700, size: [3, 8], shape: "soft", grow: 1 }); }); shake(11, 450);
        if (c.me) burst(c.me.x, c.me.y + 20, { n: hi() ? 16 : 5, palette: FIRE, angle: -Math.PI / 2, spread: 0.9, speed: [40, 140], life: 900, size: [2, 4], shape: "plus" }); }, 620);
    } },
    glacier: { impact: 420, end: 950, sound: [[0, "ice"], [400, "heavy"]], color: C.ice, run: (c) => {
      lineFx(c.t.x - 90, c.t.y + 40, c.t.x + 90, c.t.y + 30, { w: 4, color: "#e0f2fe", dur: 380, grow: 0.3 });
      later(() => { if (!vis()) return;
        for (let i = 0; i < (hi() ? 7 : 3); i++) { const ox = rnd(-50, 50); lineFx(c.t.x + ox, c.t.y + 45, c.t.x + ox * 0.6, c.t.y - rnd(30, 70), { w: rnd(8, 14), color: "#bae6fd", dur: 340, grow: 0.5, delay: i * 25 }); }
        ring(c.t.x, c.t.y, { r1: 100, w: 7, color: "#7dd3fc" }); burst(c.t.x, c.t.y, { n: hi() ? 22 : 7, color: ICE.slice(0, 3), speed: [100, 300], drag: 3, life: 700, size: [3, 7], shape: "shard" }); flash("#e0f2fe", 0.22, 220); shake(10, 340); }, 400);
    } },
    snakebite: { impact: 220, end: 620, sound: [[0, "slash"], [200, "poison"]], color: C.poison, run: (c) => {
      for (let k = -1; k <= 1; k += 2) slash(c.t.x + k * 10, c.t.y, { r: 46, w: 10, angle: k < 0 ? -2.2 : -0.9, arc: 1.2, dir: -k, color: "#84cc16", core: "#ecfccb", dur: 260, delay: 80 });
      later(() => { if (!vis()) return; burst(c.t.x, c.t.y, { n: hi() ? 14 : 5, palette: ["#ecfccb", "#a3e635", "#4d7c0f"], speed: [40, 160], life: 650, size: [3, 6], shape: "soft", grow: 0.8 }); }, 220);
    } },
    bonetide: { impact: 560, stagger: 45, end: 1400, sound: [[0, "epic"], [0, "poison"], [520, "boom"]], color: "#a3e635", run: (c) => {
      const b = box();
      add({ dur: 1100, draw(cc, p) { const h = (b.height * 0.55) * ease(Math.min(1, p * 1.8)); cc.globalAlpha = 0.32 * Math.sin(Math.PI * p); cc.fillStyle = "#4d7c0f"; cc.fillRect(b.left - 20, b.bottom - h, b.width + 40, h); } });
      emitter({ dur: 900, rate: hi() ? 1.2 : 0.4, spawn: () => particle(rnd(b.left, b.right), b.bottom - rnd(0, 40), { angle: -Math.PI / 2, spread: 0.5, speed: [40, 120], life: 900, size: [4, 9], palette: ["#d9f99d", "#a3e635", "#e7e5e4"], shape: "soft", grow: 0.6, alpha: 0.6 }) });
      later(() => { if (!vis()) return; c.all.forEach((e) => { ring(e.x, e.y, { r1: 80, w: 6, color: "#bef264" }); burst(e.x, e.y, { n: hi() ? 14 : 5, color: ["#e7e5e4", "#a3e635"], speed: [60, 220], life: 600, size: [2, 4], shape: "shard", drag: 2 }); }); shake(10, 420); }, 560);
    } },
    shuriken: { impact: 200, stagger: 120, lead: 160, end: 560, sound: [[0, "dodge"]], color: "#a78bfa", run: (c) => {
      burst(c.me.x, c.me.y - 10, { n: hi() ? 6 : 2, color: ["#4c1d95", "#1e1033"], speed: [20, 70], life: 360, size: [3, 5], shape: "soft", normal: true });
    }, perHit: (c, ev, i, p) => {
      projectile(c.me.x + 10, c.me.y - 12, p.x, p.y, { dur: 160, size: 5, color: "#e5e7eb", linear: true, trailColor: ["#c4b5fd", "#4c1d95"] });
      later(() => { if (!vis()) return; burst(p.x, p.y, { n: hi() ? 8 : 3, color: ["#ffffff", "#c4b5fd"], speed: [80, 220], life: 300, size: [1.5, 3], shape: "spark", drag: 3 }); snd("thrust", { pan: pan(p.x) }); }, 160);
    } },
    thornwall: { impact: 260, end: 820, sound: [[0, "shield"], [200, "thrust"]], color: "#65a30d", run: (c) => {
      hexShield(c.me.x, c.me.y, { r: 50, color: "#84cc16", dur: 760 });
      for (let i = 0; i < (hi() ? 10 : 5); i++) { const a = -Math.PI / 2 + (i - ((hi() ? 10 : 5) - 1) / 2) * 0.32; lineFx(c.me.x + Math.cos(a) * 30, c.me.y + Math.sin(a) * 30, c.me.x + Math.cos(a) * 66, c.me.y + Math.sin(a) * 66, { w: 4, color: "#bef264", dur: 600, grow: 0.3, delay: 120 + i * 20 }); }
    } },
    starcharm: { impact: 220, end: 700, sound: [[0, "magic"], [150, "shield"]], color: C.pink, run: (c) => {
      hexShield(c.me.x, c.me.y, { r: 40, color: "#f9a8d4", dur: 600 });
      for (let i = 0; i < (hi() ? 8 : 3); i++) { const a = rnd(0, TAU); projectile(c.me.x + Math.cos(a) * 90, c.me.y + Math.sin(a) * 90, c.me.x, c.me.y, { delay: 80 + i * 40, dur: 360, size: 3, color: C.blue, trail: false }); }
    } },
  };

  // ---------------- 打中、狀態、怪物動作的通用演出 ----------------
  function updateEnemyBar(ev) {
    const e = snap.enemies[ev.uid]; if (!e || !e.el || ev.hp == null) return;
    const bar = e.el.querySelector(".bar > div"), txt = e.el.querySelector(".e-hp");
    if (bar) bar.style.width = `${(ev.hp / ev.max) * 100}%`;
    if (txt) txt.textContent = `${ev.hp} / ${ev.max}`;
  }
  function updateMyBar(ev) {
    if (ev.php == null) return;
    const f = $("bHpFill"), t = $("bHp");
    if (f) f.style.width = `${(ev.php / ev.pmax) * 100}%`;
    if (t) t.textContent = `${ev.php} / ${ev.pmax}`;
  }
  function cardFlash(uid, cls, ms) { const e = snap.enemies[uid]; if (!e || !e.el) return; e.el.classList.remove(cls); void e.el.offsetWidth; e.el.classList.add(cls); later(() => e.el && e.el.classList.remove(cls), ms || 300); }
  function hitFx(ev, cur) {
    const p = posE(ev.uid); updateEnemyBar(ev);
    snd("hit", { crit: ev.crit, pan: pan(p.x) });
    if (!vis()) return;
    const col = (cur && cur.def.color) || "#ffffff", sc = cur && cur.id && schoolOf(cur.id); // 火花混入流派色
    cardFlash(ev.uid, "fx-hit", 260);
    burst(p.x, p.y, { n: hi() ? (ev.crit ? 24 : 10) : 4, color: sc ? [col, sc.color, "#ffffff"] : [col, "#ffffff"], speed: [80, ev.crit ? 380 : 220], life: 420, size: [1.4, 3], shape: "spark", drag: 3 });
    if (ev.crit) { ring(p.x, p.y, { r1: hi() ? 70 : 40, w: 5, color: "#ffd166", dur: 380 }); if (hi()) { flash("#fff3c4", 0.1, 150); shake(5, 180); } }
    if (ev.dmg > 0) floatText(p.x, p.y - 26, String(ev.dmg), ev.crit ? "crit" : "");
    else if (ev.blocked > 0) floatText(p.x, p.y - 26, "🛡️" + ev.blocked, "block");
  }
  function statusFx(ev) {
    const p = posE(ev.uid);
    if (ev.k === "dodge") { snd("dodge", { pan: pan(p.x) }); if (vis()) floatText(p.x, p.y - 30, "MISS", "miss"); }
    else if (ev.k === "stun") { snd("stun", { pan: pan(p.x) }); if (vis()) { floatText(p.x, p.y - 44, "💫 暈眩", "status"); burst(p.x, p.y - 30, { n: hi() ? 8 : 3, color: "#fde047", speed: [20, 60], life: 700, size: [2, 3], shape: "spark" }); } }
    else if (ev.k === "resist") { if (vis()) floatText(p.x, p.y - 44, "抵抗", "miss"); }
    else if (ev.k === "kill") {
      snd("kill", { pan: pan(p.x) });
      const e = snap.enemies[ev.uid]; if (e && e.el) { e.el.classList.add("dead"); e.alive = false; }
      if (vis()) burst(p.x, p.y, { n: hi() ? 26 : 8, color: ["#e9d5ff", "#a78bfa", "#ffffff"], speed: [60, 280], life: 700, size: [3, 6], shape: "shard", gravity: 300 });
    }
  }
  function enemyFx(ev, actStart) {
    const p = posE(ev.uid), me = posMe();
    switch (ev.k) {
      case "act": { const e = snap.enemies[ev.uid]; if (e && e.el && vis()) { e.el.classList.remove("fx-lunge"); void e.el.offsetWidth; e.el.classList.add("fx-lunge"); later(() => e.el.classList.remove("fx-lunge"), 420); } break; }
      case "phit":
        updateMyBar(ev); snd("phit");
        if (!vis()) break;
        for (let i = 0; i < 3; i++) lineFx(me.x - 24 + i * 14, me.y - 26, me.x - 8 + i * 14, me.y + 22, { w: 3.5, color: ev.id === "dragon" ? "#fb923c" : "#ff6b81", dur: 260, delay: i * 30 });
        if (ev.dmg > 0) floatText(me.x, me.y - 30, "-" + ev.dmg, "hurt"); else if (ev.blocked > 0) floatText(me.x, me.y - 30, "🛡️" + ev.blocked, "block");
        if (ev.dmg >= 12) { shake(8, 300); flash("#7f1d1d", 0.18, 220); } else shake(3, 160);
        break;
      case "pevade": snd("dodge"); if (vis()) { floatText(me.x, me.y - 30, "閃過！", "miss"); add({ dur: 420, draw(c, q) { c.globalAlpha = 0.5 * (1 - q); c.fillStyle = "#a78bfa"; c.beginPath(); c.arc(me.x + 34 * ease(q), me.y, 16, 0, TAU); c.fill(); } }); } break;
      case "breath": snd("breath"); if (vis()) { stream(p.x, p.y, me.x, me.y, { palette: FIRE, dur: 750, spread: 0.3, rate: 7 }); later(() => flash("#ff6a00", 0.2, 300), 500); } break;
      case "charge": snd("charge", { pan: pan(p.x) }); if (vis()) { aura(p.x, p.y, { r: 34, dur: 800 }); magicCircle(p.x, p.y, { r: 50, color: "#f97316", dur: 800, layers: 1, streaks: false, alpha: 0.7 }); warnCircle(p.x, p.y, { r: 56, dur: 1200, delay: 150 }); } break;
      case "boom": snd("boom", { pan: pan(p.x) }); if (vis()) { ring(p.x, p.y, { r1: 110, w: 8, color: "#fde68a" }); burst(p.x, p.y, { n: hi() ? 24 : 8, palette: FIRE, speed: [80, 300], life: 650, size: [4, 10], shape: "soft", grow: 1 }); shake(9, 300); } break;
      case "eheal": updateEnemyBar(ev); snd("holy", { pan: pan(p.x) }); if (vis()) { floatText(p.x, p.y - 26, "+" + ev.v, "heal"); burst(p.x, p.y, { n: hi() ? 10 : 4, color: "#4ade80", angle: -Math.PI / 2, spread: 1, speed: [30, 80], life: 700, size: [3, 5], shape: "plus" }); } break;
      case "eshield": snd("shield", { pan: pan(p.x) }); if (vis()) hexShield(p.x, p.y, { r: 34, color: "#94a3b8", dur: 600 }); break;
      case "dot": updateEnemyBar(ev); snd("poison", { pan: pan(p.x) }); if (vis() && ev.dmg > 0) floatText(p.x, p.y - 26, String(ev.dmg), "poison"); break;
      case "pdot": updateMyBar(ev); snd("poison"); if (vis()) floatText(me.x, me.y - 30, "-" + ev.dmg, "poison"); break;
      case "pfrozen": snd("ice"); if (vis()) { floatText(me.x, me.y - 50, "🥶 凍住了", "status"); burst(me.x, me.y, { n: hi() ? 14 : 5, color: ICE.slice(0, 3), speed: [60, 180], drag: 3, life: 600, size: [3, 5], shape: "shard" }); } break;
      case "spawn": snd("summon"); if (vis()) { const c0 = center(); burst(c0.x, c0.y - 40, { n: hi() ? 14 : 5, color: ["#c4b5fd", "#ffffff"], speed: [40, 160], life: 500, size: [2, 4], shape: "spark" }); } break;
    }
  }
  function heal(ev) { updateMyBar(ev); if (ev.quiet) return; const me = posMe(); if (vis()) floatText(me.x, me.y - 34, "+" + ev.v, "heal"); }
  function shieldUp(ev) { const me = posMe(); if (vis()) floatText(me.x + 26, me.y - 18, "🛡️+" + ev.v, "block"); }

  // ---------------- 時間軸 ----------------
  let queue = null, busyUntil = 0, timers = [];
  const safe = (fn) => { try { fn(); } catch (e) { console.warn("[特效]", e); } };
  function ctxFor(ev) {
    const all = aliveList(), tE = ev.uid != null ? snap.enemies[ev.uid] : null;
    return { me: posMe(), t: tE || center(), tE, all: all.length ? all : [center()], center: center() };
  }
  function soundsOf(def, c, id) {
    const list = Array.isArray(def.sound) ? def.sound : def.sound ? [[0, def.sound]] : [];
    const x = c.t ? c.t.x : W / 2;
    return list.map(([ms, name]) => [ms, () => snd(name, { pan: pan(x) })]);
  }
  // 播放一串事件：有星源技能就先播大招演出，再播時間軸
  function play(evs, result, done) {
    if (!evs.length || (settings.fx === "off" && settings.sfx === "off")) { done && done(); return 0; }
    const ci = evs.find((e) => e.k === "cast" && CINE[e.id]);
    if (ci) {
      snapshot();
      busyUntil = Infinity;
      cinematic(ci.id, { from: posMe(), center: center() }).then(() => playTimeline(evs, result, done, ci.id));
      return 1;
    }
    return playTimeline(evs, result, done, null);
  }
  function playTimeline(evs, result, done, cined) {
    snapshot();
    const sc = hi() ? 1 : settings.fx === "low" ? 0.6 : 0.55; // 簡潔模式整體快一點
    const plan = [], at = (ms, fn) => plan.push([Math.max(0, ms), fn]);
    let t = 0, cast = null, hitT = 0, hitI = 0, lastT = 0, castEnd = 0, actStart = 0, actHit = null, actN = 0;
    for (const ev of evs) {
      switch (ev.k) {
        case "cast": {
          const def = CAST[ev.id] || CAST._default;
          // 星靈攻擊發生在回合尾，接在前一個技能後面
          if (cast && ev.id === "familiarHit") t = Math.max(t, castEnd, hitT);
          const c = ctxFor(ev), cur = { def, c, id: ev.id, start: t };
          cast = cur;
          at(t, () => { if (vis()) { safe(() => castFlourish(c.me, ev.id, ev.lv || 1, def.end)); safe(() => def.run(c)); } });
          if (cined !== ev.id) soundsOf(def, c, ev.id).forEach(([ms, fn]) => at(t + ms * sc, fn)); // 大招演出已經播過聲音了
          hitT = t + def.impact * sc; hitI = 0; lastT = hitT; castEnd = t + (def.end || def.impact + 300) * sc;
          if (ev.id === "familiarHit") t = castEnd;
          break;
        }
        case "hit": {
          if (cast) {
            const cur = cast, i = hitI++, time = hitT;
            if (cur.def.perHit) at(time - (cur.def.lead || 0) * sc, () => { if (vis()) safe(() => cur.def.perHit(cur.c, ev, i, posE(ev.uid))); });
            at(time, () => hitFx(ev, cur));
            lastT = time; hitT += (cur.def.stagger || 60) * sc;
          } else { const time = actHit != null ? actHit + actN++ * 120 * sc : t; at(time, () => hitFx(ev, null)); if (actHit == null) t += 120 * sc; }
          break;
        }
        case "dodge": case "stun": case "resist": case "kill": {
          const time = (cast ? Math.max(lastT, cast.start + cast.def.impact * sc) : actHit != null ? actHit + actN * 120 * sc : t) + (ev.k === "kill" ? 90 : 50) * sc;
          at(time, () => statusFx(ev));
          break;
        }
        case "heal": { const time = cast ? cast.start + cast.def.impact * sc : actHit != null ? actHit : t; at(time, () => heal(ev)); if (!cast && actHit == null) t += 100 * sc; break; }
        case "shield": { const time = cast ? cast.start + cast.def.impact * sc : t; at(time, () => shieldUp(ev)); break; }
        case "phase": t = Math.max(t, castEnd, hitT) + 260 * sc; cast = null; actHit = null; break;
        case "act": {
          actStart = t; actN = 0;
          at(t, () => enemyFx(ev, t));
          const breath = ["dragon", "doom", "mist"].includes(ev.id) && ev.phase === 2; // 會蓄力的 Boss 放大招
          actHit = t + (breath ? 620 : 170) * sc;
          t += (breath ? 1000 : 420) * sc;
          break;
        }
        case "phit": case "pevade": { const time = (actHit != null ? actHit : t) + actN++ * 130 * sc; at(time, () => enemyFx(ev)); if (actHit == null) t += 140 * sc; break; }
        case "breath": case "charge": at(actStart, () => enemyFx(ev)); break;
        case "boom": case "eheal": case "eshield": case "spawn": at(actStart + 150 * sc, () => enemyFx(ev)); break;
        case "pfrozen": at((actHit != null ? actHit : t) + 120 * sc, () => enemyFx(ev)); break;
        case "dot": case "pdot": cast = null; at(t, () => enemyFx(ev)); t += 170 * sc; break;
        case "awaken": { const time = Math.max(t, castEnd, hitT); at(time, () => awakenFx()); t = time + 700 * sc; break; }
      }
    }
    let total = Math.max(t, castEnd, hitT, lastT) + 220 * sc;
    if (result === "win") { at(total, () => { snd("win"); if (vis()) { const b = box(); burst(b.left + b.width / 2, b.top + b.height * 0.35, { n: hi() ? 60 : 16, color: ["#ffd166", "#ffffff", "#c4b5fd", "#4ade80"], speed: [120, 420], gravity: 500, life: 1100, size: [3, 6], shape: "petal", normal: true }); } }); total += hi() ? 650 : 250; }
    if (result === "lose") { at(total, () => { snd("lose"); if (vis()) flash("#000000", 0.4, 600); }); total += 450; }
    busyUntil = performance.now() + total * TS();
    for (const [ms, fn] of plan) timers.push(later(() => safe(fn), ms));
    timers.push(later(() => { busyUntil = 0; timers = []; done && done(); }, total));
    return total;
  }

  // ---------------- 大招演出：我即是暗影、星誓爆裂 ----------------
  // 全部是原創的畫面和文字（魔法陣、剪影、光球、漩渦、聖劍、爆炸），沒有使用任何作品的角色或台詞。
  const CINE = { umbra: true, oath: true };
  const silhouettes = new Map();
  function silhouette(emoji, size) { // 把大頭貼的表情符號變成黑色剪影
    const key = emoji + size;
    if (silhouettes.has(key)) return silhouettes.get(key);
    const c = document.createElement("canvas"); c.width = c.height = Math.ceil(size * 1.3);
    const g = c.getContext("2d"); g.font = `${size}px serif`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(emoji, c.width / 2, c.height / 2);
    g.globalCompositeOperation = "source-in"; g.fillStyle = "#06030d"; g.fillRect(0, 0, c.width, c.height);
    silhouettes.set(key, c); return c;
  }
  function el(id) { let e = $(id); if (!e) { e = document.createElement("div"); e.id = id; document.body.appendChild(e); } return e; }
  function awakenFx() {
    const me = posMe(); snd("summon");
    if (!vis()) return;
    ring(me.x, me.y, { r1: 120, w: 6, color: "#a78bfa", dur: 700 }); ring(me.x, me.y, { r1: 70, w: 4, color: "#e9d5ff", dur: 600, delay: 120 });
    burst(me.x, me.y, { n: hi() ? 24 : 8, color: ["#7c3aed", "#e9d5ff", "#1e1033"], angle: -Math.PI / 2, spread: 2.4, speed: [40, 160], life: 900, size: [3, 6], shape: "soft" });
    floatText(me.x, me.y - 50, "🌑 暗影甦醒", "status");
  }
  function cinematic(kind, o = {}) {
    if (!vis()) { // 特效關閉：只播聲音
      snd(kind === "umbra" ? "drone" : "choir");
      return new Promise((res) => later(() => { snd("mega"); res(); }, 900));
    }
    canvas();
    const full = hi(), T = full ? 1 : 0.5, bg = el("cineBg"), tx = el("cineText");
    const timers = []; let ended = false, resolveFn;
    const at = (ms, fn) => timers.push(later(() => { if (ended) return; cineTag = true; safe(fn); cineTag = false; }, ms * T));
    bg.className = kind + " on"; tx.className = "on"; tx.innerHTML = "";
    const finish = () => {
      if (ended) return; ended = true;
      timers.forEach(clearTimeout); cineTag = false;
      items = items.filter((it) => !it.cine);
      bg.className = ""; tx.className = ""; tx.innerHTML = "";
      resolveFn();
    };
    tx.onclick = finish; // 點一下跳過
    const R = Math.min(W, H) * 0.3;
    cineTag = true; // 這段期間畫的東西都會被標記
    if (kind === "umbra") {
      const cx = W / 2, cy = H * 0.55, me = (window.Account && Account.user && Account.user.profile && Account.user.profile.avatar) || "🧙";
      tx.innerHTML = '<div class="cine-title umbra">我即是暗影</div><div class="cine-sub">— 萬象，皆歸於影 —</div><div class="cine-skip">點一下跳過</div>';
      snd("drone");
      magicCircle(cx, cy + R * 0.42, { r: R, color: "#a78bfa", color2: "#e0e7ff", flat: 0.3, layers: 3, runes: 40, dur: 2950 * T, spin: 0.45, streakRate: 2 });
      const sil = silhouette(me, Math.round(R * 0.55));
      add({ dur: 2950 * T, draw(c, p) { // 黑色剪影 + 紫色光邊
        const a = Math.min(1, p * 6) * (p > 0.88 ? 1 - (p - 0.88) / 0.12 : 1), w = sil.width;
        c.globalAlpha = a * 0.75; c.globalCompositeOperation = "lighter"; c.drawImage(sprite("#7c3aed"), cx - w * 0.8, cy - w * 0.95, w * 1.6, w * 1.6);
        c.globalCompositeOperation = "source-over"; c.globalAlpha = a; c.drawImage(sil, cx - w / 2, cy - w * 0.62);
      } });
      add({ dur: 2500 * T, delay: 250 * T, draw(c, p, age) { // 慢慢變大的光球
        const r = 4 + R * 0.17 * ease(p * 1.1) * (1 + 0.08 * Math.sin(age / 60)), oy = cy + R * 0.02;
        c.globalCompositeOperation = "lighter";
        c.globalAlpha = 0.9; c.drawImage(sprite("#8b5cf6"), cx - r * 3, oy - r * 3, r * 6, r * 6);
        c.globalAlpha = 1; c.drawImage(sprite("#ffffff"), cx - r, oy - r, r * 2, r * 2);
      } });
      emitter({ dur: 2100 * T, delay: 300 * T, rate: full ? 3 : 1, spawn: () => { // 往中心旋進去的光條
        if (items.length > MAXP()) return;
        const a0 = rnd(0, TAU), r0 = R * rnd(0.9, 1.7), spin = rnd(1.6, 2.6) * (Math.random() < 0.5 ? 1 : -1), col = pickCol(["#c4b5fd", "#ffffff", "#8b5cf6"]);
        let px = null, py = null;
        add({ dur: rnd(650, 1000), draw(c, p) {
          const r = r0 * (1 - easeIn(p)), a = a0 + spin * p, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * 0.75;
          if (px !== null) { c.globalCompositeOperation = "lighter"; c.globalAlpha = Math.min(1, p * 3) * (1 - p * 0.3); c.strokeStyle = col; c.lineWidth = 1.6; c.beginPath(); c.moveTo(px, py); c.lineTo(x, y); c.stroke(); }
          px = x; py = y;
        } });
      } });
      at(150, () => tx.querySelector(".cine-title").classList.add("show"));
      at(1100, () => tx.querySelector(".cine-sub").classList.add("show"));
      at(2250, () => { shake(10, 300); ring(cx, cy, { r1: R * 1.6, w: 6, color: "#c4b5fd", dur: 500 }); });
      at(2450, () => { snd("mega"); flash("#ffffff", 1, 600 * T); for (let i = 0; i < 4; i++) ring(cx, cy, { r1: R * (1.2 + i * 0.5), w: 10 - i * 2, color: i % 2 ? "#ffffff" : "#a78bfa", dur: 700, delay: i * 70 }); });
      at(3000, finish);
    } else {
      const tgt = o.center || { x: W * 0.62, y: H * 0.35 }, from = o.from || { x: W * 0.3, y: H * 0.78 };
      const side = from.x < W / 2 ? "right" : ""; // 咒文放在劍的另一邊
      tx.innerHTML = `<div class="cine-chant ${side}">${(DV_CHANT()).map((l) => `<div>${esc(l)}</div>`).join("")}</div><div class="cine-title oath">星誓爆裂</div><div class="cine-skip">點一下跳過</div>`;
      snd("choir");
      tx.querySelectorAll(".cine-chant div").forEach((d, i) => at(i * 420, () => { d.classList.add("show"); if (i) snd("ui"); }));
      const shift = Math.max(0, 70 - (tgt.y - 240)); // 三層魔法陣疊在目標上方；太靠近畫面頂端就整組往下移
      [[0, 0.55, "#ef4444", 3], [110, 0.42, "#f97316", 2], [200, 0.3, "#fbbf24", 2]].forEach(([dy, k, col, layers], i) =>
        at(150 + i * 380, () => { magicCircle(tgt.x, tgt.y - 40 - dy + shift, { r: R * k, color: col, color2: "#fde68a", flat: 0.3, layers, dur: (2900 - i * 380) * T, spin: i % 2 ? -0.8 : 0.8, streaks: i === 0 }); snd("magic"); }));
      const sx = from.x, sy = from.y - R * 0.55, L = R * 0.8;
      add({ dur: 1500 * T, delay: 700 * T, draw(c, p) { // 金色的劍慢慢成形
        const a = Math.min(1, p * 2.5); c.translate(sx, sy); c.scale(0.6 + 0.4 * ease(p * 1.5), 0.6 + 0.4 * ease(p * 1.5));
        c.globalCompositeOperation = "lighter"; c.globalAlpha = a * 0.8; c.drawImage(sprite("#fbbf24"), -L * 0.35, -L * 0.75, L * 0.7, L * 1.3);
        c.globalAlpha = a; drawBlade(c, L, "#fde68a");
      } });
      emitter({ dur: 1100 * T, delay: 750 * T, rate: full ? 2 : 1, spawn: () => { const a = rnd(0, TAU), d = rnd(120, 220); projectile(sx + Math.cos(a) * d, sy + Math.sin(a) * d, sx, sy, { dur: 420, size: 3, color: "#fde68a", trail: false }); } });
      at(1650, () => tx.querySelector(".cine-title").classList.add("show"));
      at(2150, () => { snd("slash"); lineFx(sx, sy, tgt.x, tgt.y, { w: 30, color: "#fde68a", dur: 500, grow: 0.22 }); slash(tgt.x, tgt.y, { r: R * 0.7, w: 60, color: "#fde68a", core: "#ffffff", angle: -0.8, arc: 2.4, dur: 520 }); });
      at(2350, () => {
        snd("mega"); flash("#fff7d6", 0.95, 500 * T); shake(16, 650);
        [1.4, 1.0, 0.65].forEach((k, i) => ring(tgt.x, tgt.y, { r1: R * k, w: 12 - i * 3, color: i ? "#fde68a" : "#ffffff", dur: 750, delay: i * 80 }));
        burst(tgt.x, tgt.y, { n: full ? 70 : 20, palette: FIRE, speed: [100, 460], life: 1000, size: [5, 13], shape: "soft", grow: 1.4, drag: 1.5 });
        emitter({ dur: 700, rate: full ? 5 : 2, spawn: () => particle(tgt.x + rnd(-30, 30), tgt.y, { angle: -Math.PI / 2, spread: 0.5, speed: [180, 380], life: 900, size: [8, 16], palette: FIRE, shape: "soft", grow: 1.6, drag: 1.2 }) });
      });
      at(3350, finish);
    }
    cineTag = false; // 之後由計時器加的東西，在 at() 裡重新標記
    return new Promise((res) => { resolveFn = res; });
  }
  // 計時器裡加的粒子也要算在大招演出裡（方便跳過時清掉）
  const DV_CHANT = () => (window.DV && DV.CHANT) || ["……", "……", "……", "星誓爆裂！"];

  // ---------------- 對外的功能 ----------------
  const FX = {
    settings,
    get busy() { return performance.now() < busyUntil; },
    // 規則那邊的通知：只有在收集中（玩家剛按下技能）才記下來
    push(ev) { if (queue) queue.push(ev); },
    begin() { queue = []; },
    end(result, done) { const evs = queue || []; queue = null; return play(evs, result, done); },
    cancel() { queue = null; },
    // 地圖上的小聲音（走路、寶箱…），只看音效設定
    sound: (name, o) => snd(name, o),
    potion(v) { const me = (snapshot(), posMe()); snd("holy"); if (vis()) { floatText(me.x, me.y - 30, "+" + v, "heal"); burst(me.x, me.y, { n: hi() ? 12 : 4, color: ["#4ade80", "#bbf7d0"], angle: -Math.PI / 2, spread: 1, speed: [30, 90], life: 700, size: [3, 5], shape: "plus" }); } },
    save: saveSettings,
    // 給之後做彩蛋 Boss、新技能用的畫圖零件
    _count: () => items.length,
    cinematic,
    prim: { slash, lineFx, ring, burst, particle, emitter, magicCircle, bolt, projectile, stream, hoverBlade, flyBlade, flash, shake, hexShield, pillar, aura, clock, floatText, warnCircle, castFlourish },
    CAST,
  };

  // ---------------- 設定視窗 ----------------
  const FX_DESC = { off: "不播放技能特效，畫面最簡單（跟原本一樣）。", low: "簡單的刀光、爆炸和傷害數字，節奏比較快，不會震動畫面。", high: "完整演出：刀光殘影、一圈一圈畫出來的魔法陣、粒子條紋、龍息、畫面震動和閃光。" };
  const SFX_DESC = { off: "不播放音效。", low: "簡潔版：短短的、單層的聲音，只保留打擊和重要提示。", high: "最高強度：多層合成、殘響、左右聲道跟著目標位置，超凡和神話技能有重低音。" };
  function renderSettings() {
    document.querySelectorAll("#setFx button").forEach((b) => b.classList.toggle("on", b.dataset.v === settings.fx));
    document.querySelectorAll("#setSfx button").forEach((b) => b.classList.toggle("on", b.dataset.v === settings.sfx));
    $("setFxDesc").textContent = FX_DESC[settings.fx];
    $("setSfxDesc").textContent = SFX_DESC[settings.sfx];
    $("setShake").checked = !!settings.shake; $("setShake").disabled = settings.fx !== "high";
    $("setVol").value = Math.round(settings.vol * 100); $("setVolText").textContent = Math.round(settings.vol * 100) + "%";
    $("setVol").disabled = settings.sfx === "off";
    $("setCombo").textContent = `目前：特效「${{ off: "關閉", low: "簡潔", high: "華麗" }[settings.fx]}」＋ 音效「${{ off: "關閉", low: "簡潔", high: "最高強度" }[settings.sfx]}」`;
  }
  // 試看：在設定視窗裡的小舞台播放技能
  const DEMO_HITS = { combo: 3, phantom: 6, thousand: 11, sparks: 3, shadowdance: 7, shuriken: 2 };
  function demo(id) {
    const me = $("pvMe").getBoundingClientRect(), tg = $("pvTarget").getBoundingClientRect();
    const fake = { me: { x: me.left + me.width / 2, y: me.top + me.height / 2 }, t: { x: tg.left + tg.width / 2, y: tg.top + tg.height / 2 } };
    const st = $("pvStage").getBoundingClientRect();
    snap = { enemies: { demo: { ...fake.t, el: $("pvTarget"), alive: true } }, me: fake.me, box: st };
    const def = CAST[id] || CAST._default, sc = hi() ? 1 : 0.6, c = { me: fake.me, t: fake.t, tE: snap.enemies.demo, all: [snap.enemies.demo], center: fake.t };
    if (vis()) { safe(() => castFlourish(c.me, id, 1, def.end)); safe(() => def.run(c)); }
    soundsOf(def, c, id).forEach(([ms, fn]) => later(fn, ms * sc));
    const n = DEMO_HITS[id] || (["shield", "fortress", "heal", "enchant", "sanctuary", "thornwall", "starcharm"].includes(id) ? 0 : 1);
    for (let i = 0; i < n; i++) {
      const time = (def.impact + i * (def.stagger || 60)) * sc, ev = { k: "hit", uid: "demo", dmg: Math.round(rnd(8, 20)) * (i === n - 1 && n > 3 ? 3 : 1), crit: i === n - 1 && Math.random() < 0.6 };
      if (def.perHit) later(() => vis() && safe(() => def.perHit(c, ev, i, fake.t)), time - (def.lead || 0) * sc);
      later(() => hitFx(ev, { def }), time);
    }
  }
  FX.openSettings = () => { renderSettings(); $("settingsModal").classList.add("open"); };
  function bindSettings() {
    if (!$("settingsModal")) return;
    $("setFx").addEventListener("click", (e) => { const b = e.target.closest("button[data-v]"); if (!b) return; settings.fx = b.dataset.v; saveSettings(); renderSettings(); });
    $("setSfx").addEventListener("click", (e) => { const b = e.target.closest("button[data-v]"); if (!b) return; settings.sfx = b.dataset.v; saveSettings(); renderSettings(); if (settings.sfx !== "off") later(() => snd("coin"), 30); });
    $("setShake").onchange = () => { settings.shake = $("setShake").checked; saveSettings(); };
    $("setVol").oninput = () => { settings.vol = +$("setVol").value / 100; saveSettings(); $("setVolText").textContent = $("setVol").value + "%"; };
    $("setVol").onchange = () => snd("hit", { crit: true });
    $("setClose").onclick = () => $("settingsModal").classList.remove("open");
    $("pvBtns").addEventListener("click", (e) => { const b = e.target.closest("button[data-demo]"); if (b) demo(b.dataset.demo); });
    $("setReset").onclick = () => { Object.assign(settings, DEFAULTS); saveSettings(); renderSettings(); };
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindSettings); else bindSettings();

  window.FX = FX;
})();
