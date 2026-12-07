// 檔案版的 KV 資料庫：跟 Cloudflare KV 一樣的用法（get / put / delete / list），
// 讓 functions/ 裡的程式不用改就能在一般伺服器上跑。
//
// 存法：DATA_DIR/kv.log，每次寫入在檔案最後加一行（append-only），
//   {"k":"user:abc","v":"...","e":到期時間(毫秒，0 = 不會到期)}   ← 寫入
//   {"k":"user:abc","d":1}                                       ← 刪除
// 啟動時從頭讀一遍就能還原；檔案太大時重新整理成只剩最新的值（先寫到 .tmp 再換掉，當機也不會壞）。
// 當機時最後一行可能只寫一半，讀的時候會跳過那一行。
// 全部資料都放在記憶體裡（幾百、幾千個玩家都沒問題），只能開「一個」伺服器程式讀寫同一個資料夾。
import fs from "node:fs";
import path from "node:path";

const COMPACT_MIN_BYTES = 8 * 1024 * 1024; // log 至少 8 MB 而且是有效資料的 3 倍以上，才重新整理

export class FileKV {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, "kv.log");
    this.map = new Map(); // key → { v: 值, e: 到期時間, b: 1 = 二進位(base64), m: metadata, s: 這筆在檔案裡佔的位元組 }
    this.logBytes = 0;
    this.liveBytes = 0;
    fs.mkdirSync(dir, { recursive: true });
    this.#load();
    this.compact();
    this.sweeper = setInterval(() => this.#sweep(), 10 * 60e3); // 每 10 分鐘清掉過期的資料（登入、驗證碼這些）
    this.sweeper.unref();
  }

  #load() {
    let text = "";
    try { text = fs.readFileSync(this.file, "utf8"); } catch (e) { if (e.code !== "ENOENT") throw e; }
    let bad = 0;
    for (const line of text.split("\n")) {
      if (!line) continue;
      let r;
      try { r = JSON.parse(line); } catch { bad++; continue; } // 當機時寫到一半的那行
      if (!r || typeof r.k !== "string") { bad++; continue; }
      if (r.d) this.map.delete(r.k);
      else this.map.set(r.k, { v: String(r.v), e: r.e || 0, b: r.b ? 1 : 0, m: r.m, s: 0 });
    }
    if (bad) console.warn(`[kv] 跳過 ${bad} 行讀不懂的資料（通常是上次當機時寫到一半）`);
  }

  static #record(k, x) {
    const r = { k, v: x.v };
    if (x.e) r.e = x.e;
    if (x.b) r.b = 1;
    if (x.m !== undefined) r.m = x.m;
    return r;
  }

  #append(rec) {
    const line = JSON.stringify(rec) + "\n";
    fs.appendFileSync(this.file, line); // 同步寫入：回應玩家之前資料就已經在硬碟上
    const n = Buffer.byteLength(line);
    this.logBytes += n;
    return n;
  }

  #maybeCompact() {
    if (this.logBytes > COMPACT_MIN_BYTES && this.logBytes > this.liveBytes * 3) this.compact();
  }

  // 重新整理 log：只留每個 key 最新、還沒過期的值
  compact() {
    const now = Date.now();
    const tmp = this.file + ".tmp";
    const fd = fs.openSync(tmp, "w");
    let bytes = 0, chunk = "";
    try {
      for (const [k, x] of this.map) {
        if (x.e && x.e <= now) { this.map.delete(k); continue; }
        const line = JSON.stringify(FileKV.#record(k, x)) + "\n";
        x.s = Buffer.byteLength(line);
        bytes += x.s;
        chunk += line;
        if (chunk.length > 1 << 20) { fs.writeSync(fd, chunk); chunk = ""; }
      }
      if (chunk) fs.writeSync(fd, chunk);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    try { fs.renameSync(tmp, this.file); }
    catch { fs.copyFileSync(tmp, this.file); fs.unlinkSync(tmp); } // Windows 偶爾換不了名（防毒軟體鎖住檔案）就用複製的
    this.logBytes = bytes;
    this.liveBytes = bytes;
  }

  #sweep() {
    const now = Date.now();
    for (const [k, x] of this.map) if (x.e && x.e <= now) { this.map.delete(k); this.liveBytes -= x.s || 0; }
    this.#maybeCompact();
  }

  #live(key) {
    const x = this.map.get(key);
    if (!x) return null;
    if (x.e && x.e <= Date.now()) { this.map.delete(key); this.liveBytes -= x.s || 0; return null; }
    return x;
  }

  async get(key, opts) {
    const type = typeof opts === "string" ? opts : (opts && opts.type) || "text";
    const x = this.#live(String(key));
    if (!x) return null;
    const buf = () => (x.b ? Buffer.from(x.v, "base64") : Buffer.from(x.v, "utf8"));
    if (type === "json") return JSON.parse(x.b ? buf().toString("utf8") : x.v);
    if (type === "arrayBuffer") { const b = buf(); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
    if (type === "stream") return new Blob([buf()]).stream();
    return x.b ? buf().toString("utf8") : x.v;
  }

  async getWithMetadata(key, opts) {
    const x = this.#live(String(key));
    return { value: x ? await this.get(key, opts) : null, metadata: x && x.m !== undefined ? x.m : null };
  }

  async put(key, value, opts = {}) {
    key = String(key);
    if (!key) throw new Error("KV 的 key 不能是空的");
    let v, b = 0;
    if (typeof value === "string") v = value;
    else if (value instanceof ArrayBuffer) { v = Buffer.from(value).toString("base64"); b = 1; }
    else if (ArrayBuffer.isView(value)) { v = Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString("base64"); b = 1; }
    else v = String(value);
    let e = 0;
    if (opts.expiration) e = Number(opts.expiration) * 1000; // 秒 → 毫秒
    else if (opts.expirationTtl) e = Date.now() + Number(opts.expirationTtl) * 1000;
    const x = { v, e, b, m: opts.metadata };
    const old = this.map.get(key);
    x.s = this.#append(FileKV.#record(key, x));
    this.liveBytes += x.s - (old ? old.s || 0 : 0);
    this.map.set(key, x);
    this.#maybeCompact();
  }

  async delete(key) {
    key = String(key);
    const old = this.map.get(key);
    if (!old) return;
    this.map.delete(key);
    this.liveBytes -= old.s || 0;
    this.#append({ k: key, d: 1 });
    this.#maybeCompact();
  }

  async list({ prefix = "", limit = 1000, cursor } = {}) {
    const now = Date.now();
    const names = [...this.map.keys()].filter((k) => k.startsWith(prefix) && !(this.map.get(k).e && this.map.get(k).e <= now)).sort();
    const start = cursor ? Number(cursor) || 0 : 0;
    const end = Math.min(names.length, start + Math.max(1, Math.min(1000, limit)));
    const keys = names.slice(start, end).map((name) => {
      const x = this.map.get(name), o = { name };
      if (x.e) o.expiration = Math.floor(x.e / 1000);
      if (x.m !== undefined) o.metadata = x.m;
      return o;
    });
    return end < names.length ? { keys, list_complete: false, cursor: String(end) } : { keys, list_complete: true };
  }

  close() { clearInterval(this.sweeper); }
}
