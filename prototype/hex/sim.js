// 自動模擬：node sim.js [局數] [一天回報次數]
// 例：node sim.js 1000        → 每種玩法各跑 1000 局
//     node sim.js 1000 12     → 假設一天回報 12 次
// 比較「會用技能的 AI」和「只會按攻擊的 AI」，確認遊戲不是無腦按攻擊就能贏
const Game = require("./logic.js");
const n = Number(process.argv[2]) || 1000;
const day = Number(process.argv[3]) || Game.BAL.dayReports;
const t0 = Date.now();
const smart = Game.simulate(n, { dayReports: day, policy: "smart" });
const spam = Game.simulate(n, { dayReports: day, policy: "spam" });
delete smart._winRate; delete spam._winRate;
console.log(`\n🤖 模擬 ${n} 局 × 2 種玩法（一天 ${day} 次回報），耗時 ${Date.now() - t0} ms\n`);
console.table({ "會用技能的 AI": smart, "只按攻擊的 AI": spam });
