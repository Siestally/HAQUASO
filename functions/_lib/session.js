// =====================================================================
// 日常星航｜共用的登入工具（auth、data、friends 三個 Function 都用這份）
// 這個檔案沒有 onRequest，所以不會變成網址，只是被 import 的工具。
//
// 登入憑證放在 HttpOnly Cookie（dv_session）：
//   - 網頁上的 JavaScript 讀不到它，就算被插入惡意程式碼也偷不走登入狀態
//   - SameSite=Lax + 檢查 Origin：別的網站沒辦法冒用你的登入送出請求（CSRF）
//   - 舊版存在 localStorage 的 token 還能用一次（Authorization: Bearer），登入後會換成 Cookie
//
// KV 裡的資料：
//   session:<token> → { u: 帳號, t: 登入時間 }（30 天後自動過期）
//   user:<帳號>.pwChangedAt   改密碼的時間：比它早的登入全部失效
//   user:<帳號>.revokedBefore 按「登出所有裝置」的時間：比它早的登入全部失效
// 注意：Cloudflare KV 寫入後，其他地區最久大約 60 秒才會看到新資料，
//       所以「登出所有裝置」或改密碼後，其他裝置最多可能還能用 1 分鐘左右。
// =====================================================================
export const COOKIE = "dv_session";
export const SESSION_TTL = 60 * 60 * 24 * 30; // 30 天

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });

export function newToken() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

function readCookie(request, name) {
  const raw = request.headers.get("Cookie") || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return "";
}
// 先看 Cookie，沒有的話再看舊版的 Authorization: Bearer
export function readToken(request) {
  const c = readCookie(request, COOKIE);
  if (/^[a-f0-9]{64}$/.test(c)) return { token: c, via: "cookie" };
  const auth = request.headers.get("Authorization") || "";
  const b = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (/^[a-f0-9]{64}$/.test(b)) return { token: b, via: "bearer" };
  return null;
}

// 回傳 { user, username, token, via }，沒登入或登入已失效就回傳 null
export async function getSession(request, env) {
  const t = readToken(request);
  if (!t) return null;
  const v = await env.LIFE_KV.get("session:" + t.token);
  if (!v) return null;
  let s;
  try { s = v.startsWith("{") ? JSON.parse(v) : { u: v, t: 0 }; } catch { return null; }
  const raw = await env.LIFE_KV.get("user:" + s.u);
  if (!raw) return null;
  const user = JSON.parse(raw);
  const since = Math.max(user.pwChangedAt || 0, user.revokedBefore || 0);
  if (since && (s.t || 0) < since) return null; // 改過密碼或按過「登出所有裝置」
  return { user, username: s.u, token: t.token, via: t.via };
}

export async function newSession(env, username) {
  const token = newToken();
  await env.LIFE_KV.put("session:" + token, JSON.stringify({ u: username, t: Date.now() }), { expirationTtl: SESSION_TTL });
  return token;
}

// https 才加 Secure（本機用 http://localhost 測試時也能登入）
const secure = (request) => (new URL(request.url).protocol === "https:" ? "; Secure" : "");
export const sessionCookie = (request, token) =>
  `${COOKIE}=${token}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL}${secure(request)}`;
export const clearCookie = (request) =>
  `${COOKIE}=; Path=/api; HttpOnly; SameSite=Lax; Max-Age=0${secure(request)}`;

// 防 CSRF：會改資料的請求，必須來自同一個網站，而且是 JSON
export function rejectCrossSite(request) {
  const m = request.method;
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") return null;
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return json({ error: "不接受來自其他網站的請求" }, 403);
  if ((request.headers.get("Sec-Fetch-Site") || "") === "cross-site") return json({ error: "不接受來自其他網站的請求" }, 403);
  const type = request.headers.get("Content-Type") || "";
  if (!type.includes("application/json")) return json({ error: "請用 JSON 格式送出" }, 415);
  return null;
}

// ---------------- 管理員 ----------------
// Cloudflare 環境變數 ADMIN_USERS：管理員的帳號名稱，多個用逗號隔開（例如 siestally,partner）。
// 用帳號名稱而不是信箱判斷：信箱沒有驗證，別人註冊時填你的信箱也不會變成管理員。
// 目前管理員只多了「設定 → 🛠️ 管理員工具」（星源技能試打），不能改任何存檔。
export const isAdmin = (env, username) =>
  String((env && env.ADMIN_USERS) || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean).includes(String(username || "").toLowerCase());
// 回傳給前端的使用者資料（不含密碼雜湊、鹽）
export const publicUser = (u, env) => ({
  username: u.username, email: u.email || "", profile: u.profile, createdAt: u.createdAt,
  ...(isAdmin(env, u.username) ? { admin: true } : {}),
});
