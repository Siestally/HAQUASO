// =====================================================================
// 日常星航｜帳號資料存取（Cloudflare Pages Function）
//   GET /api/data → { games, records, days, clears, updatedAt }（days：每日摘要，見 rules.js 的 mergeDays）
//   PUT /api/data   { games?, records?, tz? }  → { ok, updatedAt, adjusted:[被修正的地方] }
//     games：遊戲進度（dualWorld 星域、dualDaily 今日星域），只覆蓋有送來的欄位
//     records：每天的回報紀錄（送來的清單 = 目前的紀錄；舊紀錄不能被改，只能刪）
//     tz：瀏覽器的時區（getTimezoneOffset()），用來算「今天」「這週」
//   送上來的資料都會經過 ../_lib/rules.js 檢查，不合理的會被修正。
//   好友看到的摘要（summary:<帳號>）由伺服器自己算，前端送來的 summary 不採用。
// 需要登入（Cookie dv_session）和 LIFE_KV 綁定，見 ../_lib/session.js
// =====================================================================
import { json, getSession, sessionCookie, rejectCrossSite, isAdmin } from "../_lib/session.js";
import { SLOTS, cleanRecords, cleanGame, buildSummary, cleanTz, mergeDays } from "../_lib/rules.js";

const MAX_BYTES = 2_000_000; // 一次最多送約 2 MB
const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) + s.charCodeAt(i)) | 0; return h >>> 0; };

export async function onRequest({ request, env }) {
  if (!env.LIFE_KV) return json({ error: "伺服器還沒有綁定 LIFE_KV（KV namespace）" }, 500);
  const bad = rejectCrossSite(request);
  if (bad) return bad;
  const me = await getSession(request, env);
  if (!me) return json({ error: "請先登入" }, 401);
  // 舊版用 Authorization 登入的，順便換成 Cookie
  const extra = me.via === "bearer" ? { "Set-Cookie": sessionCookie(request, me.token) } : {};
  const username = me.username;
  const key = "data:" + username;
  const raw = await env.LIFE_KV.get(key);
  const old = raw ? JSON.parse(raw) : { games: {}, records: [] };
  if (!isObj(old.games)) old.games = {};
  if (old.game && !old.games.legacy) old.games.legacy = old.game; // 舊版只有一個 game 欄位
  delete old.game;
  const meta = isObj(old.meta) ? old.meta : {};

  if (request.method === "GET")
    return json({ games: old.games, records: old.records || [], days: old.days || {}, clears: meta.clears, updatedAt: old.updatedAt || 0 }, 200, extra);

  if (request.method === "PUT") {
    const text = await request.text();
    if (text.length > MAX_BYTES) return json({ error: "資料太大了" }, 413);
    let body;
    try { body = JSON.parse(text); } catch { return json({ error: "請求格式錯誤" }, 400); }
    const now = Date.now(), tz = cleanTz(body.tz), notes = [];

    // 1. 回報紀錄
    meta.granted = Number(meta.granted) || 0;
    const grantedBefore = meta.granted;
    const { records, added } = cleanRecords(old.records, body.records, meta, now, tz, notes);
    meta.granted += added.reduce((a, r) => a + r.steps, 0);
    const days = mergeDays(old.days, records, tz); // 每日摘要（年度星圖），伺服器自己算

    // 2. 遊戲存檔：先檢查星域再檢查今日星域（星源技能在星域解鎖，今日星域要看星域的結果）
    const games = { ...old.games };
    if (isObj(body.games)) {
      const order = (s) => (s === "dualWorld" ? 0 : 1);
      for (const [slot, g] of Object.entries(body.games).sort((a, b) => order(a[0]) - order(b[0]))) {
        if (!SLOTS[slot]) continue; // 只接受 dualWorld、dualDaily
        const r = cleanGame(slot, g, old.games[slot], { now, tz, meta, records, grantedBefore, admin: isAdmin(env, username) }, notes);
        if (r.game) games[slot] = r.game;
        else notes.push(`${slot === "dualWorld" ? "星域" : "今日星域"}存檔沒有更新：${r.reject}`);
      }
    }

    // 3. 好友摘要：伺服器自己算。內容沒變就不寫（Cloudflare KV 免費版每天的寫入次數有限）
    const summary = buildSummary(games, records, meta, now, tz);
    if (isAdmin(env, username)) summary.admin = true; // 管理員可以用 Demo 步數，好友排行要看得出來
    const { updatedAt: _t, ...core } = summary;
    const sig = hash(JSON.stringify(core));
    // 排名相關的數字（破關、樓層、回報時數、連續天數、徽章）變了才馬上寫；
    // 只有「探索了幾格」這種走一步就變的數字，最多 10 分鐘寫一次（省 KV 寫入次數）
    const stable = hash(JSON.stringify(core, (k, v) => (k === "explored" ? undefined : v)));
    if (sig !== meta.sumSig && (stable !== meta.sumStable || now - (meta.sumAt || 0) > 10 * 60e3)) {
      meta.sumSig = sig; meta.sumStable = stable; meta.sumAt = now;
      await env.LIFE_KV.put("summary:" + username, JSON.stringify(summary));
    }
    await env.LIFE_KV.put(key, JSON.stringify({ games, records, days, meta, updatedAt: now }));
    return json({ ok: true, updatedAt: now, clears: meta.clears, adjusted: notes }, 200, extra);
  }

  return json({ error: "不支援這個方法" }, 405);
}
