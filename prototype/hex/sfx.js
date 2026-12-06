// =====================================================================
// 日常星航 Daily Voyage｜音效（Web Audio 即時合成）
// 不用任何音檔：每個聲音都是用振盪器和雜訊即時「做」出來的，所以沒有版權問題、也不用下載。
//   SFX.configure({ level: "off" | "low" | "high", vol: 0～1 })
//     low  = 簡潔版：單層、短、小聲，只保留重要的聲音
//     high = 最高強度：多層合成、殘響、左右聲道跟著目標位置
//   SFX.play(名稱, { pan: -1～1, crit, power })
// 瀏覽器規定要在使用者第一次點擊或按鍵之後才能出聲，所以會在第一次互動時啟動。
// =====================================================================
(function () {
  "use strict";
  const SFX = { level: "low", vol: 0.6 };
  let ac = null, master = null, verbIn = null, noiseBuf = null;
  const last = {}; // 同一種聲音太密集時合併（例如萬刃歸一的十連擊）

  function init() {
    if (ac) return ac;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ac = new AC();
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    master = ac.createGain(); master.gain.value = gainFor();
    master.connect(comp); comp.connect(ac.destination);
    // 殘響：用衰減的雜訊做一個「房間」
    const len = Math.floor(ac.sampleRate * 2.2), ir = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    const verb = ac.createConvolver(); verb.buffer = ir;
    verbIn = ac.createGain(); verbIn.gain.value = 0.32;
    verbIn.connect(verb); verb.connect(master);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    return ac;
  }
  const gainFor = () => SFX.vol * (SFX.level === "high" ? 0.9 : 0.55);
  const unlock = () => { if (SFX.level === "off") return; if (init() && ac.state === "suspended") ac.resume(); };
  ["pointerdown", "keydown", "touchstart"].forEach((ev) => addEventListener(ev, unlock, { capture: true, passive: true }));

  SFX.configure = (o) => {
    Object.assign(SFX, o);
    if (master) master.gain.setTargetAtTime(gainFor(), ac.currentTime, 0.05);
  };

  // ---------- 基本零件 ----------
  function bus(pan, wet) {
    const g = ac.createGain();
    let node = g;
    if (ac.createStereoPanner && pan) { const p = ac.createStereoPanner(); p.pan.value = Math.max(-0.9, Math.min(0.9, pan)); g.connect(p); node = p; }
    node.connect(master);
    if (wet && SFX.level === "high") { const s = ac.createGain(); s.gain.value = wet; g.connect(s); s.connect(verbIn); }
    return g;
  }
  // 音調：f → f2 滑音，快速起音、指數衰減
  function tone({ f = 440, f2, type = "sine", dur = 0.2, gain = 0.3, at = 0, a = 0.005, pan = 0, wet = 0, detune = 0 }) {
    const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = detune;
    if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus(pan, wet)); o.start(t); o.stop(t + dur + 0.05);
  }
  // 雜訊：經過濾波器，頻率可以滑動（刀聲、風聲、爆炸都靠它）
  function noise({ dur = 0.2, gain = 0.3, at = 0, a = 0.004, type = "bandpass", f = 1200, f2, q = 1, pan = 0, wet = 0 }) {
    const t = ac.currentTime + at, src = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = noiseBuf; src.playbackRate.value = 0.8 + Math.random() * 0.4;
    fl.type = type; fl.Q.value = q; fl.frequency.setValueAtTime(f, t);
    if (f2) fl.frequency.exponentialRampToValueAtTime(Math.max(30, f2), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(fl); fl.connect(g); g.connect(bus(pan, wet)); src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }
  const chord = (notes, o) => notes.forEach((f, i) => tone({ ...o, f, at: (o.at || 0) + i * (o.step || 0) }));
  const rnd = (a, b) => a + Math.random() * (b - a);

  // ---------- 每一種聲音：[簡潔版, 最高強度版] ----------
  const LIB = {
    ui: [(o) => tone({ f: 900, dur: 0.05, gain: 0.08, pan: o.pan }), (o) => tone({ f: 1200, f2: 900, dur: 0.06, gain: 0.1, type: "triangle", pan: o.pan })],
    step: [null, (o) => noise({ dur: 0.07, gain: 0.07, type: "lowpass", f: 500, pan: o.pan })],
    // 刀：雜訊快速往下掃 + 金屬餘音
    slash: [
      (o) => noise({ dur: 0.12, gain: 0.22, f: 3000, f2: 900, q: 1.2, pan: o.pan }),
      (o) => { noise({ dur: 0.2, gain: 0.32, f: 5200, f2: 700, q: 1.4, pan: o.pan, wet: 0.2 });
        tone({ f: 2400, f2: 2300, dur: 0.35, gain: 0.05, type: "sine", at: 0.04, pan: o.pan, wet: 0.4 });
        tone({ f: 3610, dur: 0.28, gain: 0.03, at: 0.04, pan: o.pan, wet: 0.4 }); },
    ],
    heavy: [
      (o) => tone({ f: 140, f2: 50, dur: 0.22, gain: 0.35, pan: o.pan }),
      (o) => { LIB.slash[1](o); tone({ f: 130, f2: 38, dur: 0.4, gain: 0.55, at: 0.05, pan: o.pan }); noise({ dur: 0.35, gain: 0.25, type: "lowpass", f: 900, f2: 120, at: 0.05, pan: o.pan, wet: 0.3 }); },
    ],
    thrust: [
      (o) => noise({ dur: 0.09, gain: 0.2, type: "highpass", f: 2500, pan: o.pan }),
      (o) => { noise({ dur: 0.14, gain: 0.3, type: "highpass", f: 1800, f2: 5000, pan: o.pan }); tone({ f: 3000, dur: 0.25, gain: 0.04, at: 0.05, pan: o.pan, wet: 0.4 }); },
    ],
    fire: [
      (o) => noise({ dur: 0.35, gain: 0.25, type: "lowpass", f: 1400, f2: 300, pan: o.pan }),
      (o) => { noise({ dur: 0.7, gain: 0.35, type: "lowpass", f: 2400, f2: 260, a: 0.04, pan: o.pan, wet: 0.35 });
        for (let i = 0; i < 7; i++) noise({ dur: 0.03, gain: 0.12, type: "highpass", f: 3000, at: rnd(0.05, 0.6), pan: o.pan }); },
    ],
    boom: [
      (o) => tone({ f: 110, f2: 40, dur: 0.35, gain: 0.4, pan: o.pan }),
      (o) => { tone({ f: 95, f2: 28, dur: 0.8, gain: 0.7, pan: o.pan }); noise({ dur: 0.9, gain: 0.4, type: "lowpass", f: 1500, f2: 150, pan: o.pan, wet: 0.5 }); },
    ],
    thunder: [
      (o) => noise({ dur: 0.18, gain: 0.3, type: "highpass", f: 1500, pan: o.pan }),
      (o) => { noise({ dur: 0.07, gain: 0.5, type: "highpass", f: 1200, pan: o.pan }); noise({ dur: 1.3, gain: 0.35, type: "lowpass", f: 600, f2: 80, at: 0.05, a: 0.05, pan: o.pan, wet: 0.6 }); tone({ f: 70, f2: 35, dur: 0.9, gain: 0.35, at: 0.04 }); },
    ],
    ice: [
      (o) => tone({ f: 2600, dur: 0.25, gain: 0.08, pan: o.pan }),
      (o) => { [2093, 2637, 3136, 3951].forEach((f, i) => tone({ f: f * rnd(0.99, 1.01), dur: 0.6, gain: 0.06, at: i * 0.04, pan: o.pan, wet: 0.6 })); noise({ dur: 0.25, gain: 0.2, type: "highpass", f: 4000, f2: 2000, pan: o.pan }); },
    ],
    poison: [
      (o) => { tone({ f: 300, f2: 600, dur: 0.08, gain: 0.1, pan: o.pan }); tone({ f: 380, f2: 700, dur: 0.08, gain: 0.1, at: 0.08, pan: o.pan }); },
      (o) => { for (let i = 0; i < 6; i++) { const f = rnd(220, 480); tone({ f, f2: f * 2.2, dur: 0.09, gain: 0.1, at: i * rnd(0.04, 0.08), pan: o.pan, wet: 0.2 }); } },
    ],
    // 魔法陣：上行琶音 + 閃爍的高音
    magic: [
      (o) => chord([523, 659, 784], { dur: 0.25, gain: 0.07, type: "triangle", step: 0.05, pan: o.pan }),
      (o) => { chord([392, 523, 659, 784, 1047, 1319], { dur: 0.9, gain: 0.06, type: "triangle", step: 0.06, pan: o.pan, wet: 0.7 });
        noise({ dur: 0.9, gain: 0.08, type: "bandpass", f: 3000, f2: 7000, q: 6, a: 0.3, pan: o.pan, wet: 0.5 }); },
    ],
    holy: [
      (o) => chord([784, 1175], { dur: 0.5, gain: 0.08, step: 0.07, pan: o.pan }),
      (o) => { chord([523, 784, 1047, 1568], { dur: 1.4, gain: 0.06, step: 0.08, pan: o.pan, wet: 0.8 }); chord([2093, 2637], { dur: 0.8, gain: 0.025, step: 0.1, at: 0.3, wet: 0.8 }); },
    ],
    shield: [
      (o) => tone({ f: 660, dur: 0.3, gain: 0.08, type: "triangle", pan: o.pan }),
      (o) => { tone({ f: 220, f2: 330, dur: 0.6, gain: 0.12, type: "sawtooth", a: 0.05, pan: o.pan, wet: 0.4 }); chord([880, 1320], { dur: 0.7, gain: 0.05, step: 0.05, at: 0.1, wet: 0.6 }); },
    ],
    buff: [
      (o) => tone({ f: 400, f2: 800, dur: 0.25, gain: 0.1, type: "triangle", pan: o.pan }),
      (o) => { tone({ f: 200, f2: 900, dur: 0.5, gain: 0.12, type: "sawtooth", a: 0.08, pan: o.pan, wet: 0.4 }); chord([523, 659, 784], { dur: 0.6, gain: 0.05, at: 0.35, wet: 0.6 }); },
    ],
    hit: [
      (o) => tone({ f: o.crit ? 220 : 170, f2: 60, dur: 0.12, gain: o.crit ? 0.32 : 0.22, pan: o.pan }),
      (o) => { noise({ dur: 0.09, gain: 0.3, f: 1800, q: 0.8, pan: o.pan }); tone({ f: 180, f2: 55, dur: 0.18, gain: 0.35, pan: o.pan });
        if (o.crit) { tone({ f: 70, f2: 30, dur: 0.45, gain: 0.5, pan: o.pan }); tone({ f: 2800, dur: 0.4, gain: 0.05, at: 0.02, pan: o.pan, wet: 0.5 }); noise({ dur: 0.3, gain: 0.2, type: "lowpass", f: 2500, f2: 300, pan: o.pan, wet: 0.4 }); } },
    ],
    phit: [
      (o) => tone({ f: 120, f2: 50, dur: 0.15, gain: 0.25 }),
      (o) => { noise({ dur: 0.15, gain: 0.3, type: "lowpass", f: 900, f2: 200 }); tone({ f: 110, f2: 40, dur: 0.25, gain: 0.4 }); },
    ],
    dodge: [
      (o) => noise({ dur: 0.12, gain: 0.12, type: "highpass", f: 1500, f2: 4000, pan: o.pan }),
      (o) => noise({ dur: 0.2, gain: 0.2, type: "bandpass", f: 900, f2: 4500, q: 2, pan: o.pan, wet: 0.3 }),
    ],
    stun: [
      (o) => { tone({ f: 1800, f2: 2400, dur: 0.07, gain: 0.07, pan: o.pan }); tone({ f: 1800, f2: 2400, dur: 0.07, gain: 0.07, at: 0.1, pan: o.pan }); },
      (o) => { for (let i = 0; i < 3; i++) tone({ f: 1700, f2: 2600, dur: 0.08, gain: 0.08, at: i * 0.09, type: "triangle", pan: o.pan, wet: 0.3 }); },
    ],
    kill: [
      (o) => tone({ f: 600, f2: 150, dur: 0.25, gain: 0.12, type: "square", pan: o.pan }),
      (o) => { noise({ dur: 0.4, gain: 0.25, type: "highpass", f: 2500, f2: 800, pan: o.pan, wet: 0.4 }); tone({ f: 700, f2: 90, dur: 0.5, gain: 0.12, type: "square", pan: o.pan }); },
    ],
    summon: [
      (o) => tone({ f: 300, f2: 900, dur: 0.3, gain: 0.1, type: "triangle", pan: o.pan }),
      (o) => { noise({ dur: 0.6, gain: 0.2, type: "bandpass", f: 400, f2: 3000, q: 1.5, a: 0.2, pan: o.pan, wet: 0.5 }); LIB.magic[1](o); },
    ],
    breath: [
      (o) => noise({ dur: 0.6, gain: 0.3, type: "lowpass", f: 900, f2: 300 }),
      (o) => { noise({ dur: 1.3, gain: 0.45, type: "lowpass", f: 1800, f2: 200, a: 0.12, wet: 0.5 }); tone({ f: 80, f2: 45, dur: 1.2, gain: 0.3, type: "sawtooth" }); },
    ],
    charge: [
      (o) => tone({ f: 200, f2: 500, dur: 0.4, gain: 0.08, type: "sawtooth", pan: o.pan }),
      (o) => { tone({ f: 90, f2: 400, dur: 0.9, gain: 0.15, type: "sawtooth", a: 0.3, pan: o.pan, wet: 0.4 }); noise({ dur: 0.9, gain: 0.12, type: "bandpass", f: 300, f2: 2000, q: 3, a: 0.4, pan: o.pan }); },
    ],
    // 超凡、神話：額外的重低音和和弦
    epic: [
      (o) => tone({ f: 80, f2: 40, dur: 0.5, gain: 0.3 }),
      (o) => { tone({ f: 60, f2: 30, dur: 1.2, gain: 0.6 }); chord([196, 294, 392, 587], { dur: 1.6, gain: 0.05, type: "sawtooth", wet: 0.8 }); noise({ dur: 1.2, gain: 0.15, type: "bandpass", f: 200, f2: 6000, q: 1, a: 0.5, wet: 0.6 }); },
    ],
    coin: [
      (o) => { tone({ f: 988, dur: 0.08, gain: 0.08 }); tone({ f: 1319, dur: 0.25, gain: 0.08, at: 0.07 }); },
      (o) => { tone({ f: 988, dur: 0.1, gain: 0.1, type: "square" }); tone({ f: 1319, dur: 0.4, gain: 0.09, type: "square", at: 0.08, wet: 0.4 }); },
    ],
    levelup: [
      (o) => chord([523, 659, 784, 1047], { dur: 0.3, gain: 0.07, type: "triangle", step: 0.06 }),
      (o) => { chord([523, 659, 784, 1047, 1319], { dur: 0.7, gain: 0.08, type: "triangle", step: 0.07, wet: 0.6 }); tone({ f: 131, dur: 0.8, gain: 0.15, type: "triangle", wet: 0.3 }); },
    ],
    chest: [
      (o) => chord([1047, 1319, 1568], { dur: 0.2, gain: 0.07, step: 0.05 }),
      (o) => chord([784, 988, 1175, 1568, 1976], { dur: 0.5, gain: 0.07, type: "triangle", step: 0.05, wet: 0.6 }),
    ],
    win: [
      (o) => chord([523, 659, 784, 1047], { dur: 0.35, gain: 0.09, type: "triangle", step: 0.1 }),
      (o) => { chord([523, 659, 784], { dur: 0.25, gain: 0.1, type: "square", step: 0.12 }); chord([1047, 1319, 1568], { dur: 1.2, gain: 0.08, type: "triangle", at: 0.38, wet: 0.7 }); tone({ f: 131, dur: 1.4, gain: 0.2, type: "triangle", at: 0.38 }); },
    ],
    lose: [
      (o) => chord([392, 330, 262], { dur: 0.35, gain: 0.08, type: "triangle", step: 0.15 }),
      (o) => { chord([392, 311, 262, 196], { dur: 0.6, gain: 0.08, type: "sawtooth", step: 0.18, wet: 0.6 }); tone({ f: 98, f2: 60, dur: 1.2, gain: 0.2, at: 0.3 }); },
    ],
    // 大招：暗影凝聚的低鳴、超大爆炸、門、詠唱的和聲、翻書聲
    drone: [
      (o) => tone({ f: 110, f2: 330, dur: 1.2, gain: 0.12, type: "triangle", a: 0.4 }),
      (o) => { tone({ f: 48, f2: 110, dur: 2.5, gain: 0.25, type: "sawtooth", a: 1.2, wet: 0.5 }); tone({ f: 36, f2: 55, dur: 2.5, gain: 0.35, a: 1 });
        noise({ dur: 2.4, gain: 0.18, type: "bandpass", f: 150, f2: 2400, q: 4, a: 1.6, wet: 0.6 }); chord([196, 233, 294], { dur: 2.4, gain: 0.03, type: "sawtooth", a: 1.2, wet: 0.8 }); },
    ],
    mega: [
      (o) => { tone({ f: 90, f2: 25, dur: 0.8, gain: 0.5 }); noise({ dur: 0.9, gain: 0.35, type: "lowpass", f: 1600, f2: 120 }); },
      (o) => { tone({ f: 70, f2: 18, dur: 2.2, gain: 0.9 }); tone({ f: 140, f2: 30, dur: 1.2, gain: 0.4, type: "square" });
        noise({ dur: 2.8, gain: 0.55, type: "lowpass", f: 2600, f2: 70, wet: 0.8 }); noise({ dur: 0.25, gain: 0.5, type: "highpass", f: 2000 });
        for (let i = 0; i < 10; i++) noise({ dur: 0.04, gain: 0.15, type: "highpass", f: 3000, at: rnd(0.2, 1.6) }); },
    ],
    door: [
      (o) => tone({ f: 120, f2: 70, dur: 0.4, gain: 0.2, type: "sawtooth" }),
      (o) => { for (let i = 0; i < 6; i++) tone({ f: 150 - i * 9, f2: 120 - i * 9, dur: 0.12, gain: 0.06, type: "sawtooth", at: i * 0.11, wet: 0.4 });
        tone({ f: 60, f2: 40, dur: 0.6, gain: 0.35, at: 0.7, wet: 0.6 }); noise({ dur: 0.8, gain: 0.08, type: "bandpass", f: 800, f2: 300, at: 0.7, wet: 0.8 }); },
    ],
    choir: [
      (o) => chord([220, 277, 330], { dur: 1, gain: 0.05, type: "triangle", a: 0.3 }),
      (o) => { [220, 277, 330, 440, 554].forEach((f, i) => { tone({ f, dur: 2.8, gain: 0.04, type: "sawtooth", a: 0.9, detune: -8, wet: 0.9, at: i * 0.12 }); tone({ f, dur: 2.8, gain: 0.03, type: "sawtooth", a: 0.9, detune: 9, wet: 0.9, at: i * 0.12 }); });
        noise({ dur: 2.6, gain: 0.05, type: "bandpass", f: 700, f2: 1400, q: 8, a: 1.2, wet: 0.8 }); },
    ],
    page: [
      (o) => noise({ dur: 0.06, gain: 0.1, type: "highpass", f: 3000 }),
      (o) => { for (let i = 0; i < 3; i++) noise({ dur: 0.05, gain: 0.12, type: "highpass", f: 2500 + i * 600, at: i * 0.06 }); },
    ],
    portal: [
      (o) => tone({ f: 300, f2: 1200, dur: 0.4, gain: 0.1, type: "triangle" }),
      (o) => { noise({ dur: 1, gain: 0.25, type: "bandpass", f: 200, f2: 5000, q: 2, a: 0.3, wet: 0.6 }); chord([392, 587, 784, 1175], { dur: 1, gain: 0.05, step: 0.1, wet: 0.7 }); },
    ],
  };

  SFX.play = (name, o = {}) => {
    if (SFX.level === "off" || !LIB[name]) return;
    if (!init()) return;
    if (ac.state === "suspended") ac.resume();
    const now = performance.now();
    if (last[name] && now - last[name] < 35) return; // 太密集就合併
    last[name] = now;
    const fn = LIB[name][SFX.level === "high" ? 1 : 0];
    if (fn) try { fn(o); } catch (e) { /* 聲音出錯不影響遊戲 */ }
  };
  SFX.names = Object.keys(LIB);
  window.SFX = SFX;
})();
