// =====================================================================
// 帳號系統（Cloudflare Pages Function）
//   POST  /api/auth/register  { username, password, email, profile, agree, guardian }  → { user }＋登入 Cookie
//                             agree = 同意服務條款和隱私權政策；guardian = 已滿 18 歲或已取得家長同意（兩個都要 true）
//   POST  /api/auth/login     { username, password }                  → { user }＋登入 Cookie
//   POST  /api/auth/logout                                             登出這台裝置
//   POST  /api/auth/logout-all                                         登出所有裝置（這台會換一個新的登入）
//   GET   /api/auth/me        → { user }
//   PATCH /api/auth/me        { profile?, email? }                    → { user }
//   POST  /api/auth/forgot    { identifier, returnPath }   忘記密碼：寄一封信，裡面有帳號名稱和重設密碼連結
//   POST  /api/auth/reset     { token, password }          用信裡的連結設定新密碼 → { user }＋登入 Cookie
//   POST  /api/auth/appeal    { username?, email, message } 帳號申訴（連信箱都進不去的時候）
//   GET   /api/auth/export                                  下載我的資料（帳號、回報紀錄、存檔、好友、照片）
//   POST  /api/auth/delete    { password }                  刪除帳號和所有資料（個資法的刪除權）
//
// 【必要】Pages 專案 Settings → Bindings → KV namespace，變數名稱 LIFE_KV
// 【寄信用，選填】Settings → Variables and Secrets（類型選 Secret）：
//   用 Brevo（不一定要有網域，免費每天 300 封）：BREVO_API_KEY、MAIL_FROM（在 Brevo 驗證過的寄件信箱）
//   或用 Resend（需要自己的網域）：RESEND_API_KEY、MAIL_FROM（例如 日常星航 <noreply@你的網域>）
//   MAIL_FROM_NAME：寄件人名稱（選填，預設「日常星航」）
//   ADMIN_EMAIL：收到申訴時通知誰（選填）
//
// KV 裡的資料：
//   user:<帳號>      → { username, email, salt, hash, iters, profile, createdAt, pwChangedAt, revokedBefore }
//   email:<信箱>     → 帳號
//   session:<token>  → { u: 帳號, t: 登入時間 }（30 天後自動過期；改密碼或「登出所有裝置」後舊的登入全部失效）
//   登入憑證放在 HttpOnly Cookie（dv_session），網頁的 JavaScript 讀不到，細節見 ../../_lib/session.js
//   ⚠️ Cloudflare KV 寫入後，其他地區最久大約 60 秒才會同步，所以登出所有裝置後，其他裝置最多可能還能用 1 分鐘左右
//   reset:<token>    → 帳號（30 分鐘後過期，用一次就刪掉）
//   appeal:<id>      → 申訴內容（保留 90 天，可以在 Cloudflare 的 KV 頁面查看）
//   fail:/forgot:/limit: → 防止有人一直猜密碼或一直寄信
// =====================================================================
import { json, newToken, newSession, getSession, readToken, sessionCookie, clearCookie, rejectCrossSite, publicUser } from "../../_lib/session.js";

const enc = new TextEncoder();
const ITERS = 100000; // Cloudflare Workers 的 PBKDF2 上限是 100,000 次
const RESET_TTL = 60 * 30;
const CONSENT_VER = "2026-12-06"; // 隱私權政策、服務條款的版本（legal.html 的生效日期）；改版時一起更新
const AVATARS = ["🧙‍♂️", "🧙‍♀️", "🧙", "🧝‍♂️", "🧝‍♀️", "🧝", "🦸‍♂️", "🦸‍♀️", "🦸", "🥷", "🧑‍🚀", "🧑‍🎤", "🦊", "🐼"];
const GENDERS = ["male", "female", "private", "other"];
const EMAIL_RE = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,}$/i;

const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function hashPassword(password, saltB64, iters = ITERS) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: fromB64(saltB64), iterations: iters }, key, 256);
  return toB64(bits);
}
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
function cleanProfile(p = {}, username = "") {
  const gender = GENDERS.includes(p.gender) ? p.gender : "private";
  return {
    nickname: String(p.nickname || username).trim().slice(0, 12) || username,
    gender,
    genderText: gender === "other" ? String(p.genderText || "").trim().slice(0, 12) : "",
    avatar: AVATARS.includes(p.avatar) ? p.avatar : "🧙",
  };
}
// 信箱只露出前兩個字，例如 si•••@gmail.com
const maskEmail = (e) => (e ? e.replace(/^(.{1,2})[^@]*(@.*)$/, "$1•••$2") : "");

// 登入成功：回傳使用者資料，登入憑證放進 HttpOnly Cookie（不放在回應內容裡，JavaScript 拿不到）
async function loggedIn(request, env, user, extra = {}) {
  const token = await newSession(env, user.username);
  return json({ user: publicUser(user, env), ...extra }, 200, { "Set-Cookie": sessionCookie(request, token) });
}
// 簡單的次數限制：key 在 ttl 秒內最多 max 次
async function overLimit(env, key, max, ttl) {
  const n = Number(await env.LIFE_KV.get(key)) || 0;
  if (n >= max) return true;
  await env.LIFE_KV.put(key, String(n + 1), { expirationTtl: ttl });
  return false;
}

// ---------- 寄信 ----------
const mailReady = (env) => !!((env.BREVO_API_KEY || env.RESEND_API_KEY) && env.MAIL_FROM);
// 只列出「缺哪個設定的名字」，不會透露設定的內容，方便在 Cloudflare 後台檢查
const mailMissing = (env) => [!(env.BREVO_API_KEY || env.RESEND_API_KEY) && "BREVO_API_KEY", !env.MAIL_FROM && "MAIL_FROM"].filter(Boolean).join("、");
async function sendMail(env, to, subject, html) {
  const name = env.MAIL_FROM_NAME || "日常星航";
  if (env.BREVO_API_KEY) {
    const from = String(env.MAIL_FROM).replace(/^.*<([^>]+)>.*$/, "$1");
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": env.BREVO_API_KEY, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sender: { name, email: from }, to: [{ email: to }], subject, htmlContent: html }),
    });
    if (!r.ok) throw new Error("Brevo " + r.status + " " + (await r.text()).slice(0, 200));
    return;
  }
  if (env.RESEND_API_KEY) {
    const from = String(env.MAIL_FROM).includes("<") ? env.MAIL_FROM : `${name} <${env.MAIL_FROM}>`;
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, html }),
    });
    if (!r.ok) throw new Error("Resend " + r.status + " " + (await r.text()).slice(0, 200));
    return;
  }
  throw new Error("沒有設定寄信服務");
}
const mailBox = (inner) => `<div style="font-family:'Noto Sans TC','Microsoft JhengHei',sans-serif;max-width:520px;margin:auto;padding:24px;background:#1c1730;color:#ece6ff;border-radius:14px">
  <h2 style="margin:0 0 4px">🚀 日常星航</h2><p style="margin:0 0 14px;color:#a59bc4;font-size:12px">Daily Voyage</p>${inner}
  <p style="color:#a59bc4;font-size:12px;margin-top:24px">如果這不是你本人申請的，直接忽略這封信就好，你的帳號不會有任何改變。</p>
  <p style="color:#a59bc4;font-size:11px;margin-top:12px;border-top:1px solid #3a3156;padding-top:10px">這是日常星航的系統通知信，只在你申請找回密碼或送出申訴時寄出；我們不寄廣告或電子報，所以沒有需要取消訂閱的郵件。<br>經營者：台師大三姊妹團隊・聯絡：lly.0831owo@gmail.com</p></div>`;

export async function onRequest({ request, env, params }) {
  if (!env.LIFE_KV) return json({ error: "伺服器還沒有綁定 LIFE_KV（KV namespace）" }, 500);
  const action = params.action;
  const method = request.method;
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const bad = rejectCrossSite(request); // 防 CSRF：只接受同一個網站送來的 JSON
  if (bad) return bad;
  let body = {};
  if (method === "POST" || method === "PATCH") {
    try { body = await request.json(); } catch { return json({ error: "請求格式錯誤" }, 400); }
  }

  // ---------- 註冊 ----------
  if (action === "register" && method === "POST") {
    const username = String(body.username || "").trim().toLowerCase();
    const password = String(body.password || "");
    const email = String(body.email || "").trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(username)) return json({ error: "帳號只能用 3～20 個英文小寫、數字或底線" }, 400);
    if (password.length < 6 || password.length > 100) return json({ error: "密碼至少 6 個字" }, 400);
    if (!EMAIL_RE.test(email)) return json({ error: "請填寫正確的電子郵件（忘記密碼時要用）" }, 400);
    if (body.agree !== true) return json({ error: "請先勾選同意服務條款和隱私權政策" }, 400);
    if (body.guardian !== true) return json({ error: "請勾選確認：已滿 18 歲，或已取得家長／法定代理人同意" }, 400);
    if (await overLimit(env, "limit:register:" + ip, 10, 3600)) return json({ error: "註冊太頻繁了，請稍後再試" }, 429);
    if (await env.LIFE_KV.get("user:" + username)) return json({ error: "這個帳號已經有人用了" }, 409);
    if (await env.LIFE_KV.get("deleted:" + username)) return json({ error: "這個帳號名稱剛被刪除，30 天內不能再註冊，請換一個" }, 409);
    if (await env.LIFE_KV.get("email:" + email)) return json({ error: "這個信箱已經註冊過帳號了，可以用「忘記密碼」找回" }, 409);
    const salt = toB64(crypto.getRandomValues(new Uint8Array(16)));
    const user = { username, email, salt, iters: ITERS, hash: await hashPassword(password, salt), profile: cleanProfile(body.profile, username), createdAt: Date.now(),
      consent: { ver: CONSENT_VER, at: Date.now(), guardian: true } }; // 同意了哪一版條款、什麼時候（含未成年家長同意的確認）
    await env.LIFE_KV.put("user:" + username, JSON.stringify(user));
    await env.LIFE_KV.put("email:" + email, username);
    return loggedIn(request, env, user);
  }

  // ---------- 登入 ----------
  if (action === "login" && method === "POST") {
    const username = String(body.username || "").trim().toLowerCase();
    const password = String(body.password || "");
    const fails = Number(await env.LIFE_KV.get("fail:" + username)) || 0;
    if (fails >= 10) return json({ error: "錯誤太多次了，請 15 分鐘後再試，或用「忘記密碼」" }, 429);
    const raw = await env.LIFE_KV.get("user:" + username);
    const user = raw ? JSON.parse(raw) : null;
    const ok = user && safeEqual(await hashPassword(password, user.salt, user.iters || ITERS), user.hash);
    if (!ok) {
      await env.LIFE_KV.put("fail:" + username, String(fails + 1), { expirationTtl: 900 });
      return json({ error: "帳號或密碼錯誤" }, 401);
    }
    await env.LIFE_KV.delete("fail:" + username);
    return loggedIn(request, env, user);
  }

  // ---------- 忘記密碼：寄出帳號名稱 + 重設連結 ----------
  if (action === "forgot" && method === "POST") {
    if (!mailReady(env)) return json({ error: `伺服器還沒設定寄信功能（缺少：${mailMissing(env)}），暫時無法用信箱找回。可以先送出「帳號申訴」。` }, 503);
    const id = String(body.identifier || "").trim().toLowerCase();
    const generic = { ok: true, message: "如果這個帳號或信箱存在，我們已經寄出一封信。請到信箱查看（也看看垃圾信匣），連結 30 分鐘內有效。" };
    if (!id || id.length > 200) return json({ error: "請輸入帳號或信箱" }, 400);
    if (await overLimit(env, "limit:forgot:" + ip, 10, 3600)) return json({ error: "太頻繁了，請稍後再試" }, 429);
    const username = id.includes("@") ? await env.LIFE_KV.get("email:" + id) : id;
    const raw = username && (await env.LIFE_KV.get("user:" + username));
    const user = raw ? JSON.parse(raw) : null;
    // 不管有沒有這個帳號都回一樣的話，避免被拿來查誰有註冊
    if (!user || !user.email) return json(generic);
    if (await overLimit(env, "forgot:" + username, 3, 1800)) return json(generic);
    const token = newToken();
    await env.LIFE_KV.put("reset:" + token, username, { expirationTtl: RESET_TTL });
    const path = /^\/[a-zA-Z0-9/_\-.]{0,100}$/.test(body.returnPath || "") && !String(body.returnPath).includes("//") ? body.returnPath : "/prototype/hex/";
    const link = `${new URL(request.url).origin}${path}?reset=${token}`;
    try {
      await sendMail(env, user.email, "【日常星航】找回帳號與重設密碼", mailBox(`
        <p>嗨，${esc(user.profile.nickname)}！我們收到了找回帳號的申請。</p>
        <p>你的帳號是：<b style="font-size:18px;color:#ffcc4d">${esc(user.username)}</b></p>
        <p>如果也忘記了密碼，點下面的按鈕設定新密碼（30 分鐘內有效，只能用一次）：</p>
        <p style="text-align:center;margin:22px 0"><a href="${link}" style="background:#a78bfa;color:#14111f;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:700">🔑 重設密碼</a></p>
        <p style="font-size:12px;color:#a59bc4;word-break:break-all">按鈕沒反應的話，複製這個網址到瀏覽器打開：<br>${link}</p>`));
    } catch (e) {
      return json({ error: "寄信失敗了，請稍後再試，或送出帳號申訴" }, 502);
    }
    return json(generic);
  }

  // ---------- 用信裡的連結重設密碼 ----------
  if (action === "reset" && method === "POST") {
    const token = String(body.token || "");
    const password = String(body.password || "");
    if (!/^[a-f0-9]{64}$/.test(token)) return json({ error: "連結無效" }, 400);
    if (password.length < 6 || password.length > 100) return json({ error: "密碼至少 6 個字" }, 400);
    const username = await env.LIFE_KV.get("reset:" + token);
    if (!username) return json({ error: "連結已經過期或用過了，請重新申請「忘記密碼」" }, 400);
    const raw = await env.LIFE_KV.get("user:" + username);
    if (!raw) return json({ error: "找不到這個帳號" }, 404);
    const user = JSON.parse(raw);
    user.salt = toB64(crypto.getRandomValues(new Uint8Array(16)));
    user.iters = ITERS;
    user.hash = await hashPassword(password, user.salt);
    user.pwChangedAt = Date.now();
    await env.LIFE_KV.put("user:" + username, JSON.stringify(user));
    await env.LIFE_KV.delete("reset:" + token);
    await env.LIFE_KV.delete("fail:" + username);
    return loggedIn(request, env, user, { message: "密碼已更新，其他裝置的登入都已登出（最久約 1 分鐘後生效）" });
  }

  // ---------- 帳號申訴 ----------
  if (action === "appeal" && method === "POST") {
    const email = String(body.email || "").trim().toLowerCase();
    const message = String(body.message || "").trim();
    const username = String(body.username || "").trim().toLowerCase().slice(0, 20);
    if (!EMAIL_RE.test(email)) return json({ error: "請留下可以聯絡你的電子郵件" }, 400);
    if (message.length < 10) return json({ error: "請多描述一點狀況（至少 10 個字）" }, 400);
    if (await overLimit(env, "limit:appeal:" + ip, 5, 3600)) return json({ error: "申訴太頻繁了，請稍後再試" }, 429);
    const id = `${Date.now()}-${newToken().slice(0, 6)}`;
    const appeal = { id, username, email, message: message.slice(0, 1000), ip, ua: (request.headers.get("User-Agent") || "").slice(0, 200), at: new Date().toISOString() };
    await env.LIFE_KV.put("appeal:" + id, JSON.stringify(appeal), { expirationTtl: 60 * 60 * 24 * 90 });
    if (env.ADMIN_EMAIL && mailReady(env)) {
      try {
        await sendMail(env, env.ADMIN_EMAIL, `【日常星航】新的帳號申訴 ${username ? "@" + username : ""}`, mailBox(`
          <p><b>申訴編號：</b>${esc(id)}</p><p><b>帳號：</b>${esc(username || "（沒填）")}</p><p><b>聯絡信箱：</b>${esc(email)}</p>
          <p><b>內容：</b></p><p style="white-space:pre-wrap;background:#0d0b16;padding:10px;border-radius:8px">${esc(appeal.message)}</p>`));
      } catch (e) { /* 通知失敗不影響申訴本身，資料已經存進 KV */ }
    }
    return json({ ok: true, id, message: `已收到你的申訴（編號 ${id}），我們會寄信到 ${maskEmail(email)} 回覆你。` });
  }

  // ---------- 登出這台裝置（就算登入已經失效也會清掉 Cookie） ----------
  if (action === "logout" && method === "POST") {
    const t = readToken(request);
    if (t) await env.LIFE_KV.delete("session:" + t.token);
    return json({ ok: true }, 200, { "Set-Cookie": clearCookie(request) });
  }

  // ---------- 以下都需要登入 ----------
  const me = await getSession(request, env);
  if (!me) return json({ error: "請先登入" }, 401, readToken(request) ? { "Set-Cookie": clearCookie(request) } : {});

  // ---------- 登出所有裝置：比現在早的登入全部失效，這台裝置換一個新的登入 ----------
  if (action === "logout-all" && method === "POST") {
    const u = me.user;
    u.revokedBefore = Date.now();
    await env.LIFE_KV.put("user:" + u.username, JSON.stringify(u));
    await env.LIFE_KV.delete("session:" + me.token);
    return loggedIn(request, env, u, { ok: true, message: "已登出所有裝置。其他裝置最久大約 1 分鐘內會被登出（Cloudflare KV 同步需要時間）。" });
  }
  // 舊版用 Authorization 登入的，第一次呼叫 me 時換成 Cookie
  if (action === "me" && method === "GET")
    return json({ user: publicUser(me.user, env) }, 200, me.via === "bearer" ? { "Set-Cookie": sessionCookie(request, me.token) } : {});
  if (action === "me" && method === "PATCH") {
    const u = me.user;
    if (body.profile) {
      const photo = u.profile && u.profile.photo; // 照片只能從 /api/avatar 改，這裡保留原本的
      u.profile = cleanProfile({ ...u.profile, ...body.profile }, u.username);
      if (photo) u.profile.photo = photo;
    }
    if (body.email !== undefined) {
      const email = String(body.email || "").trim().toLowerCase();
      if (!EMAIL_RE.test(email)) return json({ error: "電子郵件格式不對" }, 400);
      if (email !== u.email) {
        const owner = await env.LIFE_KV.get("email:" + email);
        if (owner && owner !== u.username) return json({ error: "這個信箱已經被其他帳號使用了" }, 409);
        if (u.email) await env.LIFE_KV.delete("email:" + u.email);
        await env.LIFE_KV.put("email:" + email, u.username);
        u.email = email;
      }
    }
    await env.LIFE_KV.put("user:" + u.username, JSON.stringify(u));
    return json({ user: publicUser(u, env) });
  }
  // ---------- 下載我的資料（個資法：請求製給複製本） ----------
  if (action === "export" && method === "GET") {
    const u = me.user, get = async (k) => { const v = await env.LIFE_KV.get(k); return v ? JSON.parse(v) : null; };
    const data = await get("data:" + u.username), avatar = await get("avatar:" + u.username);
    return json({
      note: "這是你在「日常星航 Daily Voyage」的全部資料。密碼只以雜湊保存，所以不包含在內。",
      exportedAt: new Date().toISOString(),
      account: { username: u.username, email: u.email || "", profile: u.profile, createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : null, consent: u.consent || null },
      records: (data && data.records) || [],
      daySummary: (data && data.days) || {}, // 每日摘要（年度星圖用，每天各分類的總分鐘）
      games: (data && data.games) || {},
      friends: (await get("friends:" + u.username)) || { friends: [], incoming: [], outgoing: [] },
      friendSummary: await get("summary:" + u.username),
      photo: avatar ? { type: avatar.type, base64: avatar.b64 } : null,
    }, 200, { "Cache-Control": "no-store" });
  }

  // ---------- 刪除帳號（個資法：請求刪除）：要再輸入一次密碼 ----------
  if (action === "delete" && method === "POST") {
    const u = me.user;
    if (!safeEqual(await hashPassword(String(body.password || ""), u.salt, u.iters || ITERS), u.hash)) return json({ error: "密碼不對，帳號沒有刪除" }, 401);
    const name = u.username;
    // 1. 從每個好友、邀請對象的名單裡拿掉自己
    const relRaw = await env.LIFE_KV.get("friends:" + name);
    const rel = relRaw ? JSON.parse(relRaw) : {};
    const others = new Set([...(rel.friends || []), ...(rel.incoming || []), ...(rel.outgoing || [])]);
    for (const o of others) {
      const raw = await env.LIFE_KV.get("friends:" + o);
      if (!raw) continue;
      const r = JSON.parse(raw), drop = (a) => (a || []).filter((x) => x !== name);
      await env.LIFE_KV.put("friends:" + o, JSON.stringify({ friends: drop(r.friends), incoming: drop(r.incoming), outgoing: drop(r.outgoing) }));
    }
    // 2. 刪掉自己所有的資料
    const keys = ["user:" + name, "data:" + name, "summary:" + name, "friends:" + name, "avatar:" + name, "fail:" + name];
    if (u.email) keys.push("email:" + u.email);
    for (const k of keys) await env.LIFE_KV.delete(k);
    await env.LIFE_KV.delete("session:" + me.token);
    // 3. 30 天內不能用同一個名稱再註冊（其他裝置的舊登入要等 30 天才會自然過期，避免被新帳號接手）
    await env.LIFE_KV.put("deleted:" + name, String(Date.now()), { expirationTtl: 60 * 60 * 24 * 30 });
    return json({ ok: true, message: "帳號和所有資料都已經刪除了。謝謝你陪日常星航走過這段旅程。" }, 200, { "Set-Cookie": clearCookie(request) });
  }
  return json({ error: "找不到這個功能" }, 404);
}
