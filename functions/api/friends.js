// =====================================================================
// 好友系統（Cloudflare Pages Function）
//   GET  /api/friends → { friends:[{username, profile, summary}], incoming:[…], outgoing:[…] }
//   POST /api/friends   { action, username }
//     action = request（送出邀請）| accept（接受）| decline（拒絕）| cancel（收回邀請）| remove（刪除好友）
// 雙方都同意才會成為好友；只有好友看得到你的摘要（破關次數、這週回報時數…）
// KV：friends:<帳號> → { friends:[], incoming:[], outgoing:[] }
// 好友摘要 summary:<帳號> 是伺服器在 data.js 存檔時自己算的，玩家沒辦法直接改
// 需要登入（Cookie dv_session），見 ../_lib/session.js
// =====================================================================
import { json, getSession, rejectCrossSite } from "../_lib/session.js";
const MAX_FRIENDS = 100, MAX_PENDING = 50;
async function getRel(env, u) {
  const raw = await env.LIFE_KV.get("friends:" + u);
  const r = raw ? JSON.parse(raw) : {};
  return { friends: r.friends || [], incoming: r.incoming || [], outgoing: r.outgoing || [] };
}
const putRel = (env, u, r) => env.LIFE_KV.put("friends:" + u, JSON.stringify(r));
const drop = (arr, x) => arr.filter((y) => y !== x);
async function profileOf(env, u) {
  const raw = await env.LIFE_KV.get("user:" + u);
  return raw ? JSON.parse(raw).profile : null;
}

export async function onRequest({ request, env }) {
  if (!env.LIFE_KV) return json({ error: "伺服器還沒有綁定 LIFE_KV（KV namespace）" }, 500);
  const bad = rejectCrossSite(request);
  if (bad) return bad;
  const session = await getSession(request, env);
  if (!session) return json({ error: "請先登入" }, 401);
  const me = session.username;

  if (request.method === "GET") {
    const rel = await getRel(env, me);
    const friends = await Promise.all(rel.friends.map(async (u) => {
      const s = await env.LIFE_KV.get("summary:" + u);
      return { username: u, profile: await profileOf(env, u), summary: s ? JSON.parse(s) : null };
    }));
    const people = async (list) => Promise.all(list.map(async (u) => ({ username: u, profile: await profileOf(env, u) })));
    return json({ friends, incoming: await people(rel.incoming), outgoing: await people(rel.outgoing) });
  }

  if (request.method !== "POST") return json({ error: "不支援這個方法" }, 405);
  let body;
  try { body = await request.json(); } catch { return json({ error: "請求格式錯誤" }, 400); }
  const action = String(body.action || "");
  const other = String(body.username || "").trim().toLowerCase().replace(/^@/, "");
  if (!/^[a-z0-9_]{3,20}$/.test(other)) return json({ error: "帳號格式不對" }, 400);
  if (other === me) return json({ error: "不能加自己為好友 😆" }, 400);
  if (!(await env.LIFE_KV.get("user:" + other))) return json({ error: "找不到這個帳號" }, 404);

  const mine = await getRel(env, me), theirs = await getRel(env, other);
  let msg = "";
  if (action === "request") {
    if (mine.friends.includes(other)) return json({ error: "你們已經是好友了" }, 409);
    if (mine.incoming.includes(other)) { // 對方也邀請過你 → 直接成為好友
      mine.incoming = drop(mine.incoming, other); theirs.outgoing = drop(theirs.outgoing, me);
      mine.friends.push(other); theirs.friends.push(me); msg = "對方也邀請過你，你們成為好友了！";
    } else {
      if (mine.outgoing.length >= MAX_PENDING || theirs.incoming.length >= MAX_PENDING) return json({ error: "邀請太多了，先處理一下現有的邀請" }, 429);
      if (!mine.outgoing.includes(other)) mine.outgoing.push(other);
      if (!theirs.incoming.includes(me)) theirs.incoming.push(me);
      msg = "已送出好友邀請，等對方接受";
    }
  } else if (action === "accept") {
    if (!mine.incoming.includes(other)) return json({ error: "沒有這個邀請" }, 404);
    if (mine.friends.length >= MAX_FRIENDS) return json({ error: "好友已經滿 100 個了" }, 429);
    mine.incoming = drop(mine.incoming, other); theirs.outgoing = drop(theirs.outgoing, me);
    if (!mine.friends.includes(other)) mine.friends.push(other);
    if (!theirs.friends.includes(me)) theirs.friends.push(me);
    msg = "成為好友了！";
  } else if (action === "decline") {
    mine.incoming = drop(mine.incoming, other); theirs.outgoing = drop(theirs.outgoing, me); msg = "已拒絕邀請";
  } else if (action === "cancel") {
    mine.outgoing = drop(mine.outgoing, other); theirs.incoming = drop(theirs.incoming, me); msg = "已收回邀請";
  } else if (action === "remove") {
    mine.friends = drop(mine.friends, other); theirs.friends = drop(theirs.friends, me); msg = "已刪除好友";
  } else return json({ error: "不支援這個動作" }, 400);

  await putRel(env, me, mine);
  await putRel(env, other, theirs);
  return json({ ok: true, message: msg });
}
