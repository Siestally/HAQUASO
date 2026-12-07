// 靜態檔案（網頁、圖片、程式檔）：跟 Cloudflare Pages 一樣，從專案最外層開始對應網址。
// 也會讀 _headers 檔，把裡面的安全標頭（CSP 等）加到對應的網址上。
// 不會送出的東西：點開頭的檔案（.env、.git）、functions/、server/、資料夾 data/、node_modules/、
// 還有 _headers、package.json、Dockerfile 這類設定檔。
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const MIME = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".map": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8", ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8", ".md": "text/markdown; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".ico": "image/x-icon",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".m4a": "audio/mp4",
  ".mp4": "video/mp4", ".webm": "video/webm", ".pdf": "application/pdf", ".wasm": "application/wasm",
};
const COMPRESSIBLE = /^(text\/|application\/(json|javascript|xml|manifest\+json)|image\/svg\+xml)/;
const BLOCKED_DIRS = new Set(["functions", "server", "node_modules"]);
const BLOCKED_ROOT_FILES = new Set(["_headers", "_redirects", "_routes.json", "package.json", "package-lock.json",
  "Dockerfile", "docker-compose.yml", "compose.yml", "wrangler.toml", "wrangler.json"]);

// ---------- _headers ----------
export function parseHeadersFile(text) {
  const rules = [];
  let cur = null;
  for (const raw of String(text || "").split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    if (!/^\s/.test(raw)) { // 網址那一行（沒有縮排）
      const pat = raw.trim();
      cur = null;
      if (!pat.startsWith("/")) continue; // 指定網域的規則這裡用不到
      const re = new RegExp("^" + pat.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/:[A-Za-z]\w*/g, "[^/]+")).join(".*") + "$");
      cur = { re, set: [], detach: [] };
      rules.push(cur);
    } else if (cur) {
      const line = raw.trim();
      if (line.startsWith("!")) { cur.detach.push(line.slice(1).trim().toLowerCase()); continue; }
      const i = line.indexOf(":");
      if (i > 0) cur.set.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
    }
  }
  return rules;
}

function headersFor(rules, pathname) {
  const out = {};
  for (const r of rules) {
    if (!r.re.test(pathname)) continue;
    for (const [k, v] of r.set) {
      const key = k.toLowerCase();
      out[key] = out[key] && out[key] !== v ? out[key] + ", " + v : v; // 同一個標頭出現在好幾條規則：合在一起（Cloudflare 的做法）
    }
    for (const k of r.detach) delete out[k];
  }
  return out;
}

// ---------- 靜態檔案 ----------
export function createStatic({ root, dataDir, homePath = "/prototype/hex/" }) {
  root = path.resolve(root);
  const relData = path.relative(root, path.resolve(dataDir));
  const dataInside = relData && !relData.startsWith("..") && !path.isAbsolute(relData) ? relData.split(path.sep)[0] : null;
  let rules = [], rulesAt = 0;
  const loadRules = () => { // _headers 改了不用重開伺服器（每 5 秒最多重讀一次）
    if (Date.now() - rulesAt < 5000) return rules;
    rulesAt = Date.now();
    try { rules = parseHeadersFile(fs.readFileSync(path.join(root, "_headers"), "utf8")); } catch { rules = []; }
    return rules;
  };
  const gzCache = new Map(); // 壓縮過的檔案先留著（key = 路徑 + 修改時間 + 大小）
  let gzBytes = 0;

  // Windows 的檔名不分大小寫、結尾的點和空白會被忽略（"Data." 就是 data）、有 8.3 短檔名（NODE_M~1）、
  // 冒號是替代資料流，所以比對前先轉小寫、去掉結尾的點和空白，並擋掉 : 和 ~數字
  const norm = (s) => s.toLowerCase().replace(/[. ]+$/, "");
  const blockedDirs = new Set([...BLOCKED_DIRS, ...(dataInside ? [norm(dataInside)] : [])]);
  const blockedRoot = new Set([...BLOCKED_ROOT_FILES].map(norm));
  function blocked(segs) {
    if (segs.some((s) => s.startsWith(".") || /[\/\\\0:]|~\d/.test(s) || s !== s.trimEnd())) return true; // %2F 解碼後的 / 也擋
    if (blockedDirs.has(norm(segs[0] || ""))) return true;
    if (segs.length === 1 && (blockedRoot.has(norm(segs[0])) || /\.env/i.test(segs[0]))) return true;
    return false;
  }

  function statFile(p) { try { return fs.statSync(p); } catch { return null; } }

  function sendText(res, status, text, extra = {}) {
    res.writeHead(status, { "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff", ...extra });
    res.end(text);
  }

  function notFound(req, res) {
    const p = path.join(root, "404.html"), st = statFile(p);
    if (st && st.isFile()) {
      res.writeHead(404, { "content-type": MIME[".html"], ...headersFor(loadRules(), "/404.html") });
      return res.end(req.method === "HEAD" ? undefined : fs.readFileSync(p));
    }
    sendText(res, 404, "404：找不到這個頁面");
  }

  return function serveStatic(req, res, url) {
    if (req.method !== "GET" && req.method !== "HEAD") return sendText(res, 405, "這個網址只能用 GET", { allow: "GET, HEAD" });
    let segs;
    try { segs = url.pathname.split("/").filter(Boolean).map(decodeURIComponent); } catch { return sendText(res, 400, "網址格式錯誤"); }
    if (blocked(segs)) return notFound(req, res);
    let file = path.join(root, ...segs);
    if (path.relative(root, file).startsWith("..")) return notFound(req, res);
    let st = statFile(file);
    if (st && st.isDirectory()) {
      if (!url.pathname.endsWith("/")) { // /prototype/hex → /prototype/hex/（相對路徑的 css、js 才找得到）
        res.writeHead(308, { location: url.pathname + "/" + url.search });
        return res.end();
      }
      file = path.join(file, "index.html");
      st = statFile(file);
      if (!st && segs.length === 0 && homePath && homePath !== "/") { // 最外層沒有首頁 → 直接帶去遊戲
        res.writeHead(302, { location: homePath });
        return res.end();
      }
    } else if (!st && !path.extname(file)) { // /prototype/hex/legal → legal.html
      file += ".html";
      st = statFile(file);
    }
    if (!st || !st.isFile()) return notFound(req, res);

    const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
    const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    const headers = {
      "content-type": type,
      "cache-control": "public, max-age=0, must-revalidate", // 跟 Cloudflare Pages 一樣：每次都確認有沒有新版
      etag,
      "last-modified": st.mtime.toUTCString(),
      ...headersFor(loadRules(), url.pathname),
    };
    if (req.headers["if-none-match"] === etag) { res.writeHead(304, headers); return res.end(); }

    let body = null;
    const canGzip = COMPRESSIBLE.test(type) && st.size > 1024 && /\bgzip\b/.test(req.headers["accept-encoding"] || "");
    if (COMPRESSIBLE.test(type)) headers.vary = "Accept-Encoding";
    if (canGzip) {
      const key = file + "|" + st.mtimeMs + "|" + st.size;
      body = gzCache.get(key);
      if (!body) {
        body = zlib.gzipSync(fs.readFileSync(file), { level: 6 });
        if (gzBytes > 64 * 1024 * 1024) { gzCache.clear(); gzBytes = 0; }
        gzCache.set(key, body); gzBytes += body.length;
      }
      headers["content-encoding"] = "gzip";
    } else body = fs.readFileSync(file);
    headers["content-length"] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === "HEAD" ? undefined : body);
  };
}
