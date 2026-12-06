// =====================================================================
// 日常星航｜大頭貼照片（Cloudflare Pages Function）
//   GET    /api/avatar?u=<帳號>&v=<版本>  → 圖片（只有本人、好友、送邀請給你的人看得到）
//   PUT    /api/avatar   { image: "data:image/jpeg;base64,..." } → { user }  上傳 / 換照片
//   DELETE /api/avatar   {}                                       → { user }  移除照片，改回表情符號
// 前端會先把照片裁成正方形、縮小到 160×160 再上傳，所以一張大約 10～20 KB。
// KV：avatar:<帳號> → { type, b64, at }；user:<帳號>.profile.photo = 照片版本（上傳時間），0 = 沒有照片
// =====================================================================
import { json, getSession, rejectCrossSite, publicUser } from "../_lib/session.js";

const MAX_BYTES = 150_000;   // 解碼後最多 150 KB
const DAILY_LIMIT = 30;      // 一天最多換 30 次照片
const MAGIC = {
  jpeg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  png: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  webp: (b) => String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP",
};

async function canSee(env, me, target) {
  if (me === target) return true;
  const raw = await env.LIFE_KV.get("friends:" + me);
  const r = raw ? JSON.parse(raw) : {};
  return (r.friends || []).includes(target) || (r.incoming || []).includes(target);
}

export async function onRequest({ request, env }) {
  if (!env.LIFE_KV) return json({ error: "伺服器還沒有綁定 LIFE_KV（KV namespace）" }, 500);
  const bad = rejectCrossSite(request);
  if (bad) return bad;
  const me = await getSession(request, env);
  if (!me) return json({ error: "請先登入" }, 401);

  // ---------- 看照片 ----------
  if (request.method === "GET") {
    const u = String(new URL(request.url).searchParams.get("u") || "").toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(u)) return json({ error: "帳號格式不對" }, 400);
    if (!(await canSee(env, me.username, u))) return json({ error: "只有好友看得到這張照片" }, 403);
    const raw = await env.LIFE_KV.get("avatar:" + u);
    if (!raw) return json({ error: "沒有照片" }, 404);
    const { type, b64 } = JSON.parse(raw);
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return new Response(bytes, {
      headers: {
        "Content-Type": "image/" + type,
        // 網址裡有版本號，換照片網址就會變，所以可以放心快取；private = 只存在自己的瀏覽器
        "Cache-Control": "private, max-age=604800",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  }

  const user = me.user;
  user.profile = user.profile || {};

  // ---------- 上傳照片 ----------
  if (request.method === "PUT") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "請求格式錯誤" }, 400); }
    const m = String(body.image || "").match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!m) return json({ error: "只接受 JPG、PNG 或 WebP 圖片" }, 400);
    let bytes;
    try { bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)); } catch { return json({ error: "圖片資料壞掉了" }, 400); }
    if (bytes.length > MAX_BYTES) return json({ error: "照片太大了（最多 150 KB）" }, 413);
    if (!MAGIC[m[1]](bytes)) return json({ error: "這不是正確的圖片檔" }, 400);
    const limitKey = "limit:avatar:" + me.username;
    const n = Number(await env.LIFE_KV.get(limitKey)) || 0;
    if (n >= DAILY_LIMIT) return json({ error: "今天換照片太多次了，明天再試" }, 429);
    await env.LIFE_KV.put(limitKey, String(n + 1), { expirationTtl: 86400 });
    await env.LIFE_KV.put("avatar:" + me.username, JSON.stringify({ type: m[1], b64: m[2], at: Date.now() }));
    user.profile.photo = Date.now();
    await env.LIFE_KV.put("user:" + me.username, JSON.stringify(user));
    return json({ user: publicUser(user, env) });
  }

  // ---------- 移除照片 ----------
  if (request.method === "DELETE") {
    await env.LIFE_KV.delete("avatar:" + me.username);
    user.profile.photo = 0;
    await env.LIFE_KV.put("user:" + me.username, JSON.stringify(user));
    return json({ user: publicUser(user, env) });
  }

  return json({ error: "不支援這個方法" }, 405);
}
