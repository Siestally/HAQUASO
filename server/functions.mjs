// 跟 Cloudflare Pages Functions 一樣的「檔案就是網址」規則：
//   functions/api/data.js            → /api/data
//   functions/api/auth/[action].js   → /api/auth/任何一段（params.action）
//   functions/api/x/[[path]].js      → /api/x/後面全部（params.path 是陣列）
//   functions/api/index.js           → /api
// 檔案要 export onRequest（全部方法）或 onRequestGet / onRequestPost / ...（指定方法）。
// 底線開頭的資料夾、檔案（例如 _lib）是共用程式，不會變成網址。
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const cap = (m) => m[0] + m.slice(1).toLowerCase();

function walk(dir, base = dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name.startsWith("_") || ent.name.startsWith(".")) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, base, out);
    else if (/\.(m?js)$/.test(ent.name)) out.push(path.relative(base, full));
  }
  return out;
}

export async function loadFunctions(dir) {
  const routes = [];
  if (!fs.existsSync(dir)) return routes;
  for (const rel of walk(dir)) {
    const segs = rel.replace(/\.(m?js)$/, "").split(path.sep);
    if (segs[segs.length - 1] === "index") segs.pop();
    const parts = segs.map((s) => {
      let m = s.match(/^\[\[([A-Za-z0-9_]+)\]\]$/);
      if (m) return { kind: "rest", name: m[1] };
      m = s.match(/^\[([A-Za-z0-9_]+)\]$/);
      if (m) return { kind: "param", name: m[1] };
      return { kind: "lit", value: s };
    });
    const mod = await import(pathToFileURL(path.join(dir, rel)).href);
    const handlers = {};
    if (typeof mod.onRequest === "function") handlers.ANY = mod.onRequest;
    for (const m of METHODS) if (typeof mod["onRequest" + cap(m)] === "function") handlers[m] = mod["onRequest" + cap(m)];
    if (!Object.keys(handlers).length) continue;
    // 比對順序：固定文字越多越優先，[[...]] 最後
    const score = parts.reduce((a, p) => a * 4 + (p.kind === "lit" ? 3 : p.kind === "param" ? 2 : 1), 1) * 100 + parts.length;
    routes.push({ file: rel, path: "/" + segs.join("/"), parts, handlers, score });
  }
  routes.sort((a, b) => b.parts.length - a.parts.length || b.score - a.score);
  // 有 [[...]] 的排到最後面
  routes.sort((a, b) => (a.parts.some((p) => p.kind === "rest") ? 1 : 0) - (b.parts.some((p) => p.kind === "rest") ? 1 : 0));
  return routes;
}

export function matchRoute(routes, pathname) {
  let segs;
  try { segs = pathname.split("/").filter(Boolean).map(decodeURIComponent); } catch { return null; }
  for (const r of routes) {
    const params = {};
    let i = 0, ok = true;
    for (const p of r.parts) {
      if (p.kind === "rest") { if (i >= segs.length) { ok = false; break; } params[p.name] = segs.slice(i); i = segs.length; break; }
      if (i >= segs.length) { ok = false; break; }
      if (p.kind === "lit" && p.value !== segs[i]) { ok = false; break; }
      if (p.kind === "param") params[p.name] = segs[i];
      i++;
    }
    if (ok && i === segs.length) return { route: r, params };
  }
  return null;
}

export function pickHandler(route, method) {
  const h = route.handlers;
  return h[method] || (method === "HEAD" && h.GET) || h.ANY || null;
}

export function allowedMethods(route) {
  if (route.handlers.ANY) return METHODS.join(", ");
  const list = Object.keys(route.handlers);
  if (list.includes("GET") && !list.includes("HEAD")) list.push("HEAD");
  return list.join(", ");
}
