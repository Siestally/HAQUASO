#!/usr/bin/env node
// =====================================================================
// 日常星航｜一般伺服器版（Node.js 18 以上，不用安裝任何套件）
//
// 跟 Cloudflare Pages 版用的是「同一份」程式：
//   - 網頁：專案最外層的檔案（prototype/hex/ 等），套用 _headers 的安全標頭
//   - 後端：functions/ 裡的檔案，網址規則跟 Cloudflare Pages Functions 一樣
//   - 資料庫：Cloudflare KV 換成 DATA_DIR/kv.log（見 server/kv.mjs）
//
// 啟動：npm start（或 node server/index.mjs）
// 設定：環境變數，或專案最外層的 .env 檔（範例見 .env.example；.env 不要 commit）
//   PORT          網址的連接埠，預設 8080（雲端平台通常會自動給）
//   HOST          預設 0.0.0.0（所有網卡）；只想本機連就設 127.0.0.1
//   DATA_DIR      資料存放的資料夾，預設 ./data（Docker 裡是 /data）
//   PUBLIC_URL    對外的網址，例如 https://voyage.example.com（建議設定；沒設就看請求自己判斷）
//   TRUST_PROXY   auto（預設）：從本機／內網連進來的請求，相信 X-Forwarded-* 標頭（nginx、Docker、雲端平台）
//                 1：一律相信；0：一律不相信
//   HOME_PATH     最外層沒有 index.html 時，首頁要帶去哪裡，預設 /prototype/hex/
//   LOG_REQUESTS  1 = 每個請求都印一行紀錄
//   其他（跟 Cloudflare 版一樣）：OPENAI_API_KEY、OPENAI_MODEL、ADMIN_USERS、ADMIN_EMAIL、
//   BREVO_API_KEY、RESEND_API_KEY、MAIL_FROM、MAIL_FROM_NAME
// =====================================================================
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadDotEnv } from "./env.mjs";
import { FileKV } from "./kv.mjs";
import { loadFunctions, matchRoute, pickHandler, allowedMethods } from "./functions.mjs";
import { createStatic } from "./static.mjs";

const major = Number(process.versions.node.split(".")[0]);
if (major < 18) {
  console.error(`需要 Node.js 18 以上，現在是 ${process.version}。請到 https://nodejs.org 安裝 LTS 版本。`);
  process.exit(1);
}
if (!globalThis.crypto || !globalThis.crypto.subtle) globalThis.crypto = (await import("node:crypto")).webcrypto; // Node 18 沒有全域的 crypto

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fromDotEnv = loadDotEnv(path.join(ROOT, ".env"));
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || "0.0.0.0";
const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || "data");
const MAX_BODY = 8 * 1024 * 1024; // 存檔最多約 2 MB 字（中文一個字 3 bytes），留足空間
const TRUST = String(process.env.TRUST_PROXY || "auto").toLowerCase();
const LOG = process.env.LOG_REQUESTS === "1";
let PUBLIC = null;
if (process.env.PUBLIC_URL) {
  try { const u = new URL(process.env.PUBLIC_URL); PUBLIC = { proto: u.protocol.replace(":", ""), host: u.host }; }
  catch { console.error("PUBLIC_URL 格式不對，要像 https://voyage.example.com"); process.exit(1); }
}

const kv = new FileKV(DATA_DIR);
const env = { ...process.env, LIFE_KV: kv };
const routes = await loadFunctions(path.join(ROOT, "functions"));
const serveStatic = createStatic({ root: ROOT, dataDir: DATA_DIR, homePath: process.env.HOME_PATH ?? "/prototype/hex/" });

// ---------- 反向代理（nginx、Caddy、雲端平台）----------
const plainIp = (ip) => String(ip || "").replace(/^::ffff:/, "");
function isPrivate(ip) {
  ip = plainIp(ip);
  if (ip === "::1" || ip.startsWith("127.") || ip.startsWith("10.") || ip.startsWith("192.168.")) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return true;
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip)) return true; // 100.64.0.0/10（部分雲端平台的內網）
  if (/^f[cd][0-9a-f]{2}:/i.test(ip) || /^fe80:/i.test(ip)) return true;
  return false;
}
const trusted = (peer) => TRUST === "1" || TRUST === "true" || (TRUST === "auto" && isPrivate(peer));
const first = (v) => String(Array.isArray(v) ? v[0] : v || "").split(",")[0].trim();
const last = (v) => { const a = String(Array.isArray(v) ? v.join(",") : v || "").split(",").map((s) => s.trim()).filter(Boolean); return a[a.length - 1] || ""; };

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0, tooBig = false;
    req.on("data", (c) => {
      if (tooBig) return;
      size += c.length;
      if (size > MAX_BODY) { tooBig = true; chunks.length = 0; return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(tooBig ? null : Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function json(res, status, data, extra = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...extra });
  res.end(JSON.stringify(data));
}

async function handle(req, res) {
  if (!req.url || !req.url.startsWith("/")) return json(res, 400, { error: "網址格式錯誤" });
  const peer = req.socket.remoteAddress || "";
  const viaProxy = trusted(peer);
  const proto = PUBLIC ? PUBLIC.proto : (viaProxy && first(req.headers["x-forwarded-proto"])) || (req.socket.encrypted ? "https" : "http");
  const host = PUBLIC ? PUBLIC.host : (viaProxy && first(req.headers["x-forwarded-host"])) || req.headers.host || `localhost:${PORT}`;
  let url;
  try { url = new URL(req.url, `${proto}://${host}`); } catch { return json(res, 400, { error: "網址格式錯誤" }); }
  // 玩家的 IP（註冊、登入的次數限制用）：經過代理就用代理告訴我們的，否則用連線本身的
  // 用 X-Forwarded-For 的「最後一個」：那是最靠近我們的代理親眼看到的 IP，玩家自己塞的假 IP 只會在前面
  const ip = (viaProxy && (last(req.headers["x-forwarded-for"]) || first(req.headers["x-real-ip"]))) || plainIp(peer) || "unknown";

  if (url.pathname === "/healthz") { res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }); return res.end("ok"); }

  const hit = matchRoute(routes, url.pathname);
  if (!hit) return serveStatic(req, res, url);

  const handler = pickHandler(hit.route, req.method);
  if (!handler) return json(res, 405, { error: "不支援這個請求方法" }, { allow: allowedMethods(hit.route) });

  const headers = new Headers();
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const k = req.rawHeaders[i];
    if (/^(host|cf-connecting-ip|connection|transfer-encoding|keep-alive|upgrade)$/i.test(k)) continue; // CF-Connecting-IP 由這裡設定，不能讓玩家自己填
    try { headers.append(k, req.rawHeaders[i + 1]); } catch {}
  }
  headers.set("host", url.host);
  headers.set("cf-connecting-ip", ip);

  let body;
  if (req.method !== "GET" && req.method !== "HEAD") {
    body = await readBody(req);
    if (body === null) return json(res, 413, { error: "資料太大了" });
  }
  const request = new Request(url, { method: req.method, headers, body: body && body.length ? body : undefined });
  const ctx = {
    request, env, params: hit.params, data: {}, functionPath: hit.route.path,
    waitUntil: (p) => { Promise.resolve(p).catch((e) => console.error("[waitUntil]", e)); },
    passThroughOnException() {},
    next: () => Promise.reject(new Error("這個伺服器版不支援 next()")),
  };
  const r = await handler(ctx);
  if (!(r instanceof Response)) throw new Error(`${hit.route.file} 沒有回傳 Response`);

  const out = {};
  const hasGetSetCookie = typeof r.headers.getSetCookie === "function";
  const cookies = hasGetSetCookie ? r.headers.getSetCookie() : [];
  r.headers.forEach((v, k) => {
    if (k === "set-cookie") { if (!hasGetSetCookie) cookies.push(v); return; }
    out[k] = v;
  });
  if (cookies.length) out["set-cookie"] = cookies;
  const buf = req.method === "HEAD" || r.status === 204 || r.status === 304 ? null : Buffer.from(await r.arrayBuffer());
  if (buf) out["content-length"] = buf.length;
  res.writeHead(r.status, out);
  res.end(buf || undefined);
}

const server = http.createServer(async (req, res) => {
  const t0 = Date.now();
  if (LOG) res.on("finish", () => console.log(`${new Date().toISOString()} ${req.method} ${req.url} ${res.statusCode} ${Date.now() - t0}ms`));
  try {
    await handle(req, res);
  } catch (e) {
    console.error(`[錯誤] ${req.method} ${req.url}\n`, e);
    if (!res.headersSent) json(res, 500, { error: "伺服器發生錯誤，請稍後再試" });
    else res.end();
  }
});
server.headersTimeout = 30_000;
server.requestTimeout = 60_000;

server.on("error", (e) => {
  if (e.code === "EADDRINUSE") console.error(`連接埠 ${PORT} 已經被別的程式用了，換一個：PORT=8081 npm start（Windows：$env:PORT=8081; npm start）`);
  else console.error(e);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const has = (k) => !!process.env[k];
  const admins = String(process.env.ADMIN_USERS || "").split(",").map((s) => s.trim()).filter(Boolean).length;
  console.log("🚀 日常星航 伺服器版啟動了");
  console.log(`   網址：${PUBLIC ? `${PUBLIC.proto}://${PUBLIC.host}` : `http://localhost:${PORT}`}/prototype/hex/`);
  console.log(`   資料：${DATA_DIR}（目前 ${kv.map.size} 筆）`);
  console.log(`   後端：${routes.map((r) => r.path).join("、") || "（沒有）"}`);
  console.log(`   AI 說書：${has("OPENAI_API_KEY") ? "已設定" : "沒設定（會用內建故事）"}｜寄信：${!has("MAIL_FROM") || !(has("BREVO_API_KEY") || has("RESEND_API_KEY")) ? "沒設定（忘記密碼寄不出信）" : has("BREVO_API_KEY") ? "Brevo" : "Resend"}｜管理員：${admins} 位`);
  if (fromDotEnv.length) console.log(`   從 .env 讀到：${fromDotEnv.join("、")}`); // 只印名字，絕不印出值
  if (!PUBLIC) console.log("   提醒：正式上線請放在 HTTPS 後面，並設定 PUBLIC_URL");
});

// 關閉時：每次寫入都已經存到硬碟，這裡只要停止接新的請求
let closing = false;
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    if (closing) return;
    closing = true;
    console.log(`\n收到 ${sig}，關閉中…`);
    server.close(() => { kv.close(); process.exit(0); });
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
process.on("unhandledRejection", (e) => console.error("[未處理的錯誤]", e));
