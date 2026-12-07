// =====================================================================
// 帳號系統（前端）
// 有後端（Cloudflare Pages Functions + KV）時用「雲端帳號」：換電腦登入也看得到自己的紀錄。
// 沒有後端時（例如直接雙擊打開 index.html）自動改用「本機帳號」：資料只存在這台電腦的瀏覽器。
// main.js 只需要呼叫 Account.start(callback)，登入完成後會拿到 { user, data }。
// =====================================================================
(function () {
  const TOKEN_KEY = "lifeRPG-token";       // 舊版把登入 token 存在這裡；新版改用 HttpOnly Cookie，讀到就搬過去後刪掉
  const LOCAL_ACC = "lifeRPG-accounts";
  const LOCAL_SESSION = "lifeRPG-session";
  const GAME_KEY = "lifeRPG-hex-v5";       // 舊版（只有一個存檔）
  const SLOT_KEY = "lifeRPG-game";         // 新版：每個存檔欄位一個 key，例如 lifeRPG-game-world:帳號
  const REC_KEY = "lifeRPG-records";
  const DAYS_KEY = "lifeRPG-days";         // 每日摘要（年度星圖），雲端帳號以伺服器算的為準
  const SUM_KEY = "lifeRPG-summary";       // 本機帳號的好友摘要
  const REL_KEY = "lifeRPG-rel";           // 本機帳號的好友關係

  const AVATARS = [
    ["🧙‍♂️", "男巫師"], ["🧙‍♀️", "女巫師"], ["🧙", "巫師"], ["🧝‍♂️", "男精靈"], ["🧝‍♀️", "女精靈"], ["🧝", "精靈"],
    ["🦸‍♂️", "男英雄"], ["🦸‍♀️", "女英雄"], ["🦸", "英雄"], ["🥷", "忍者"], ["🧑‍🚀", "太空人"], ["🧑‍🎤", "搖滾歌手"], ["🦊", "狐狸"], ["🐼", "熊貓"],
  ];
  const GENDERS = [["male", "男"], ["female", "女"], ["private", "不願透露"], ["other", "其他性別"]];
  const DEFAULT_AVATAR = { male: "🧙‍♂️", female: "🧙‍♀️", private: "🧙", other: "🧙" };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  const A = {
    mode: "local", reason: "", user: null, AVATARS, GENDERS, esc,
    genderLabel(p) { if (!p) return ""; if (p.gender === "other") return p.genderText || "其他性別"; return (GENDERS.find((g) => g[0] === p.gender) || [, ""])[1]; },
  };

  // ---------- 大頭貼照片 ----------
  // 雲端帳號：profile.photo = 照片版本（數字），圖片放在 /api/avatar；本機帳號：profile.photo = 圖片資料（data:image/...）
  A.photoURL = (profile, username) => {
    const ph = profile && profile.photo;
    if (!ph) return null;
    if (typeof ph === "string") return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(ph) ? ph : null;
    return A.mode === "cloud" && /^[a-z0-9_]{3,20}$/.test(username || "") ? `/api/avatar?u=${username}&v=${Math.floor(Number(ph)) || 0}` : null;
  };
  // 大頭貼的 HTML：有照片顯示照片，沒有就顯示角色外觀的表情符號（照片讀不到時會自動換回表情符號）
  A.avatarHTML = (profile, username, opts = {}) => {
    const emoji = esc((profile && profile.avatar) || "🧙");
    const url = opts.noPhoto ? null : A.photoURL(profile, username);
    return url ? `<img class="av-img" src="${esc(url)}" alt="" data-emoji="${emoji}" draggable="false">` : `<span class="av-emoji">${emoji}</span>`;
  };
  document.addEventListener("error", (e) => {
    const t = e.target;
    if (!t || !t.classList || !t.classList.contains("av-img")) return;
    const s = document.createElement("span"); s.className = "av-emoji"; s.textContent = t.dataset.emoji || "🧙";
    t.replaceWith(s);
  }, true);
  // 選好的照片 → 裁成正方形、縮成 160×160 的 JPG（大約 10～20 KB）
  async function resizePhoto(file) {
    if (!file) throw new Error("沒有選到檔案");
    if (file.type && !/^image\//.test(file.type)) throw new Error("請選擇圖片檔（JPG、PNG…）");
    if (file.size > 15e6) throw new Error("照片太大了（超過 15 MB）");
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      try { await img.decode(); } catch (e) { throw new Error("讀不了這張照片，請換成 JPG 或 PNG"); }
      const w = img.naturalWidth, h = img.naturalHeight, s = Math.min(w, h), N = 160;
      if (!s) throw new Error("讀不了這張照片，請換成 JPG 或 PNG");
      const c = document.createElement("canvas"); c.width = c.height = N;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#1c1730"; ctx.fillRect(0, 0, N, N); // 透明背景補上深色
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, (w - s) / 2, (h - s) / 2, s, s, 0, 0, N, N);
      return c.toDataURL("image/jpeg", 0.85);
    } finally { URL.revokeObjectURL(url); }
  }

  // ---------- 呼叫後端 ----------
  // 登入狀態放在 HttpOnly Cookie，瀏覽器會自動帶上，JavaScript 碰不到 token
  let legacyToken = null; // 只有從舊版升級的那一次會用到
  const EXPIRED_MSG = "登入已失效，請重新登入（可能在別的裝置改了密碼、重設了密碼，或按了「登出所有裝置」）";
  async function api(path, method = "GET", body, keepalive) {
    const text = body ? JSON.stringify(body) : undefined;
    const res = await fetch(path, {
      method, credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...(legacyToken ? { Authorization: "Bearer " + legacyToken } : {}) },
      body: text,
      keepalive: !!keepalive && !!text && new TextEncoder().encode(text).length < 60000, // 關閉分頁時也送得出去（瀏覽器限制 64 KB，中文一個字算 3 位元組）
    });
    let data = {};
    try { data = await res.json(); } catch (e) { throw new Error("伺服器沒有回應 JSON"); }
    // 已經登入的帳號突然被說「沒登入」：登入失效了（別的裝置改了密碼、按了「登出所有裝置」、帳號被刪除，或伺服器資料被重設）
    if (res.status === 401 && A.mode === "cloud" && A.user && !A.user.guest && !/\/api\/auth\/(login|register|forgot|reset|appeal|logout)/.test(path)) {
      if (!A.expired) { A.expired = true; A.onExpired && A.onExpired(); }
      throw Object.assign(new Error(EXPIRED_MSG), { status: 401, expired: true });
    }
    if (!res.ok) throw Object.assign(new Error(data.error || "發生錯誤"), { status: res.status });
    return data;
  }
  // 判斷有沒有雲端後端可以用；Cookie 還有效的話，順便拿到登入中的帳號
  let cookieUser = null;
  async function detect() {
    if (location.protocol === "file:") { A.mode = "local"; A.reason = "直接打開檔案時沒有伺服器"; return; }
    try {
      const res = await fetch("/api/auth/me", { credentials: "same-origin" });
      const type = res.headers.get("content-type") || "";
      if (!type.includes("json")) { A.mode = "local"; A.reason = "找不到帳號伺服器"; return; }
      if (res.status === 500) { A.mode = "local"; A.reason = "伺服器還沒綁定 LIFE_KV"; return; }
      A.mode = "cloud";
      if (res.ok) cookieUser = (await res.json()).user || null;
    } catch (e) { A.mode = "local"; A.reason = "連不到伺服器"; }
  }
  const dropLegacyToken = () => { legacyToken = null; try { localStorage.removeItem(TOKEN_KEY); } catch (e) {} };

  // ---------- 本機帳號（沒有後端時） ----------
  async function sha(text) {
    if (window.crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
      return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
    }
    let h = 0; for (const c of text) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0; return "weak" + h;
  }
  const local = {
    async register(username, password, profile) {
      const accs = lsGet(LOCAL_ACC, {});
      if (accs[username]) throw new Error("這台電腦已經有這個帳號了");
      const salt = Math.random().toString(36).slice(2);
      accs[username] = { username, salt, hash: await sha(salt + password), profile, createdAt: Date.now() };
      lsSet(LOCAL_ACC, accs); lsSet(LOCAL_SESSION, username);
      return { username, profile };
    },
    async login(username, password) {
      const u = lsGet(LOCAL_ACC, {})[username];
      if (!u || u.hash !== (await sha(u.salt + password))) throw new Error("帳號或密碼錯誤");
      lsSet(LOCAL_SESSION, username);
      return { username, profile: u.profile };
    },
    restore() {
      const name = lsGet(LOCAL_SESSION, null);
      if (name === "guest") return { username: "guest", profile: { nickname: "訪客", gender: "private", genderText: "", avatar: "🧙" }, guest: true };
      const u = name && lsGet(LOCAL_ACC, {})[name];
      return u ? { username: u.username, profile: u.profile } : null;
    },
    updateProfile(profile) {
      if (A.user.guest) { A.user.profile = profile; return A.user; }
      const accs = lsGet(LOCAL_ACC, {}); accs[A.user.username].profile = profile;
      try { localStorage.setItem(LOCAL_ACC, JSON.stringify(accs)); } catch (e) { throw new Error("這台電腦的瀏覽器儲存空間滿了，照片存不進去"); }
      return { username: A.user.username, profile };
    },
  };

  // ---------- 對外功能 ----------
  function validate(username, password) {
    if (!/^[a-z0-9_]{3,20}$/.test(username)) throw new Error("帳號只能用 3～20 個英文小寫、數字或底線");
    if (password.length < 6) throw new Error("密碼至少 6 個字");
  }
  const EMAIL_RE = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,}$/i;
  A.register = async (username, password, profile, email, consent = {}) => {
    username = username.trim().toLowerCase(); validate(username, password);
    if (!consent.agree) throw new Error("請先勾選同意服務條款和隱私權政策");
    if (!consent.guardian) throw new Error("請勾選確認：已滿 18 歲，或已取得家長／法定代理人同意");
    email = String(email || "").trim().toLowerCase();
    if (A.mode === "cloud" && !EMAIL_RE.test(email)) throw new Error("請填寫正確的電子郵件（忘記密碼時要用）");
    if (email && !EMAIL_RE.test(email)) throw new Error("電子郵件格式不對");
    if (A.mode === "cloud") { const r = await api("/api/auth/register", "POST", { username, password, email, profile, agree: true, guardian: true }); dropLegacyToken(); A.user = r.user; }
    else A.user = await local.register(username, password, profile);
    return A.user;
  };
  // ---------- 我的資料：下載、清除這台裝置、刪除帳號（個資法的權利） ----------
  const myLocalKeys = () => { // 這個帳號存在這台裝置的資料（不動到別的帳號）
    const out = [], me = A.user && A.user.username;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (me && key.endsWith(":" + me) && (key.startsWith("lifeRPG-") || key.startsWith("dv-"))) out.push(key);
    }
    return out;
  };
  function download(name, obj) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  A.exportData = async () => {
    const day = new Date().toISOString().slice(0, 10), name = `daily-voyage-${A.user.username}-${day}.json`;
    if (A.mode === "cloud" && !A.user.guest) { if (timer) await flushCloud(false); download(name, await api("/api/auth/export")); return; } // 先把最新進度送上去再匯出
    const local = {}; for (const key of myLocalKeys()) local[key] = lsGet(key, null);
    const acc = (lsGet(LOCAL_ACC, {})[A.user.username]) || {};
    download(name, { note: "這是你存在這台裝置上的「日常星航」資料（訪客／本機帳號只存在這台裝置）。", exportedAt: new Date().toISOString(),
      account: { username: A.user.username, profile: A.user.profile, createdAt: acc.createdAt ? new Date(acc.createdAt).toISOString() : null }, data: local });
  };
  A.clearLocal = async () => {
    if (A.mode === "cloud" && !A.user.guest && timer) await flushCloud(false); // 雲端帳號：先把進度送上去，清掉本機才不會少
    for (const key of myLocalKeys()) localStorage.removeItem(key);
    if (!A.user.guest && A.mode !== "cloud") { const accs = lsGet(LOCAL_ACC, {}); delete accs[A.user.username]; lsSet(LOCAL_ACC, accs); }
    try { localStorage.removeItem(LOCAL_SESSION); } catch (e) {}
    if (A.mode === "cloud" && !A.user.guest) { try { await api("/api/auth/logout", "POST", {}); } catch (e) {} }
    location.reload();
  };
  A.deleteAccount = async (password) => {
    if (A.user.guest) return A.clearLocal();
    if (A.mode === "cloud") {
      const r = await api("/api/auth/delete", "POST", { password });
      clearTimeout(timer); timer = null; pending = {}; // 帳號已經刪了，還沒上傳的也不用送了
      for (const key of myLocalKeys()) localStorage.removeItem(key);
      try { localStorage.removeItem(LOCAL_SESSION); } catch (e) {}
      return r;
    }
    const u = lsGet(LOCAL_ACC, {})[A.user.username];
    if (!u || u.hash !== (await sha(u.salt + password))) throw new Error("密碼不對，帳號沒有刪除");
    for (const key of myLocalKeys()) localStorage.removeItem(key);
    const accs = lsGet(LOCAL_ACC, {}); delete accs[A.user.username]; lsSet(LOCAL_ACC, accs);
    try { localStorage.removeItem(LOCAL_SESSION); } catch (e) {}
    return { ok: true, message: "帳號和這台裝置上的資料都已經刪除了。" };
  };
  // 忘記密碼：寄出帳號名稱和重設連結（只有雲端帳號可以）
  A.forgot = async (identifier) => {
    if (A.mode !== "cloud") throw new Error("本機帳號的資料只存在這台電腦，沒辦法寄信找回。部署到 Cloudflare 後改用雲端帳號就可以了。");
    if (!String(identifier || "").trim()) throw new Error("請輸入帳號或電子郵件");
    return api("/api/auth/forgot", "POST", { identifier, returnPath: location.pathname });
  };
  // 用信裡的連結設定新密碼，成功後直接登入
  A.resetPassword = async (token, password) => {
    if (password.length < 6) throw new Error("密碼至少 6 個字");
    const r = await api("/api/auth/reset", "POST", { token, password });
    dropLegacyToken(); A.user = r.user;
    return r;
  };
  A.appeal = async (username, email, message) => {
    if (A.mode !== "cloud") throw new Error("目前是本機模式，申訴需要連到伺服器。請部署到 Cloudflare 後再試。");
    return api("/api/auth/appeal", "POST", { username, email, message });
  };
  A.login = async (username, password) => {
    username = username.trim().toLowerCase();
    if (A.mode === "cloud") { const r = await api("/api/auth/login", "POST", { username, password }); dropLegacyToken(); A.user = r.user; }
    else A.user = await local.login(username, password);
    return A.user;
  };
  A.guest = () => { lsSet(LOCAL_SESSION, "guest"); A.mode = "local"; A.user = local.restore(); return A.user; };
  A.logout = async () => {
    A.beforeFlush && A.beforeFlush();
    flushLocal();
    if (A.mode === "cloud" && timer) await flushCloud(false); // 先把還沒上傳的進度送出去，再登出（不然登出後就送不上去了）
    if (A.mode === "cloud" && !(A.user && A.user.guest)) { try { await api("/api/auth/logout", "POST", {}); } catch (e) {} }
    try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(LOCAL_SESSION); } catch (e) {}
    location.reload();
  };
  // 登出所有裝置：其他裝置的登入全部失效，這台會換一個新的登入（不用重新輸入密碼）
  A.logoutAll = async () => {
    if (A.mode !== "cloud" || !A.user || A.user.guest) throw new Error("只有雲端帳號可以登出所有裝置");
    const r = await api("/api/auth/logout-all", "POST", {});
    if (r.user) A.user = r.user;
    return r;
  };
  A.updateProfile = async (profile, email, photo) => {
    if (A.mode === "cloud" && !A.user.guest) {
      if (photo === null) A.user = (await api("/api/avatar", "DELETE", {})).user;
      else if (photo) A.user = (await api("/api/avatar", "PUT", { image: photo })).user;
      const body = { profile };
      if (email !== undefined && email !== (A.user.email || "")) body.email = email;
      A.user = (await api("/api/auth/me", "PATCH", body)).user;
    } else {
      const old = A.user.profile && A.user.profile.photo;
      profile.photo = photo === undefined ? old || "" : photo || "";
      A.user = local.updateProfile(profile);
    }
    return A.user;
  };
  const k = (name) => `${name}:${A.user.username}`;
  const slotKey = (slot) => `${SLOT_KEY}-${slot}:${A.user.username}`;
  function localGames() {
    const games = {}, suffix = ":" + A.user.username, prefix = SLOT_KEY + "-";
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key.startsWith(prefix) && key.endsWith(suffix)) games[key.slice(prefix.length, -suffix.length)] = lsGet(key, null);
      }
    } catch (e) {}
    const legacy = lsGet(k(GAME_KEY), null);
    if (legacy && !games.legacy) games.legacy = legacy;
    return games;
  }
  // 讀這個帳號的資料：{ games: { 存檔欄位: 遊戲狀態 }, records: 每天的回報紀錄 }
  A.loadData = async () => {
    const cached = { games: localGames(), records: lsGet(k(REC_KEY), []), days: lsGet(k(DAYS_KEY), {}) };
    if (A.mode !== "cloud" || A.user.guest) return cached;
    try {
      const d = await api("/api/data");
      const cloudGames = d.games || {}, games = { ...cached.games, ...cloudGames }, newer = {};
      // 這台電腦的存檔比雲端還新（例如登入失效那段時間玩的）：用這台的，並補傳上去
      for (const [slot, g] of Object.entries(cached.games)) if (cloudGames[slot] && ahead(g, cloudGames[slot])) { games[slot] = g; newer[slot] = g; }
      const cloudRec = d.records || [];
      let records = cloudRec.length ? cloudRec : cached.records;
      const ids = new Set(cloudRec.map((r) => r.id)), recent = Date.now() - 2 * 86400e3;
      const extra = (cached.records || []).filter((r) => r && r.id && !ids.has(r.id) && r.ts > recent); // 只補最近兩天、雲端沒有的回報
      if (extra.length) records = [...cloudRec, ...extra].sort((a, b) => a.ts - b.ts);
      if (Object.keys(newer).length || extra.length) {
        setTimeout(() => A.save({ ...(extra.length ? { records } : {}), ...(Object.keys(newer).length ? { games: newer } : {}) }), 0);
        A.recovered = extra.length + Object.keys(newer).length;
      }
      return { games, records, days: { ...(cached.days || {}), ...(d.days || {}) } };
    } catch (e) { return cached; }
  };
  // 比較兩份存檔誰的進度比較多（日期 → 輪數 → 破關 → 樓層 → 行動次數）；只有這台電腦「明確比較新」才用它
  const progressKey = (g) => [String(g.date || ""), g.run || 0, g.clears || 0, g.won ? 1 : 0, g.floor || 0, (g.stepsUsed || 0) + (g.reports || 0) + (g.battlesWon || 0) + (g.battlesLost || 0)];
  function ahead(a, b) {
    if (!a || !b) return false;
    const x = progressKey(a), y = progressKey(b);
    for (let i = 0; i < x.length; i++) { if (x[i] > y[i]) return true; if (x[i] < y[i]) return false; }
    return false;
  }
  // 存資料：part = { games?: { 欄位: 狀態 }, records?: [...], days?: {...}, summary?: {...} }
  // 本機：0.3 秒內的多次存檔合併成一次寫入；雲端的節奏見下面
  let timer = null, timerAt = 0, pending = {}, localTimer = null, localPending = {};
  // 雲端上傳的節奏（Cloudflare KV 免費版每天只能寫入 1,000 次，要省著用）：
  //   回報紀錄：1.5 秒內上傳（玩家真實生活的資料最重要，而且一天只有幾筆）
  //   重要進度（換樓層、破關、新的一輪、學到新技能、拿到星源技能）：1.5 秒內上傳
  //   一般進度（走格子、打怪）：一段時間內的變化合成一次，最多每 25 秒上傳一次
  //   關閉分頁、切到別的 App、登出時：馬上上傳
  // 本機存檔一直都是即時的（0.3 秒內），同一台裝置重新整理不會少進度。
  const QUICK_MS = 1500, FIRST_MS = 8000, BATCH_MS = 25000;
  let lastCloudAt = 0;
  const sentMilestone = {};
  const milestone = (g) => (g ? [g.run, g.floor, g.won ? 1 : 0, g.clears, (g.legacy || []).length, g.p && g.p.skills ? g.p.skills.length : 0, g.date].join("|") : "");
  function schedule(ms) { // 已經排了更早的就不動；這次比較急就提早
    const at = Date.now() + ms;
    if (timer && timerAt <= at) return;
    clearTimeout(timer); timerAt = at;
    timer = setTimeout(() => flushCloud(false), ms);
  }
  function flushLocal() {
    clearTimeout(localTimer); localTimer = null;
    const part = localPending; localPending = {};
    if (!A.user) return;
    if (part.games) for (const [slot, g] of Object.entries(part.games)) lsSet(slotKey(slot), g);
    if (part.records !== undefined) lsSet(k(REC_KEY), part.records);
    if (part.days) lsSet(k(DAYS_KEY), part.days);
    if (part.summary && !A.user.guest) lsSet(k(SUM_KEY), { ...lsGet(k(SUM_KEY), {}), ...part.summary, updatedAt: Date.now() });
  }
  async function flushCloud(keepalive) {
    clearTimeout(timer); timer = null; timerAt = 0;
    const body = pending; pending = {};
    if (!Object.keys(body).length) return;
    lastCloudAt = Date.now();
    for (const [slot, g] of Object.entries(body.games || {})) sentMilestone[slot] = milestone(g);
    body.tz = new Date().getTimezoneOffset(); // 伺服器用來算「今天」「這週」
    try {
      const r = await api("/api/data", "PUT", body, keepalive);
      A.onSync && A.onSync(true);
      if (r && r.adjusted && r.adjusted.length) A.onAdjust && A.onAdjust(r.adjusted); // 伺服器修正了不合理的資料
    } catch (e) {
      if (e.expired) return; // 上面已經跳出「登入已失效」的提示了
      if (e.status === 401) A.onSync && A.onSync(false, EXPIRED_MSG);
      else A.onSync && A.onSync(false, e.message);
    }
  }
  A.save = (part) => {
    if (!A.user) return;
    if (part.games) localPending.games = { ...(localPending.games || {}), ...part.games };
    if (part.records !== undefined) localPending.records = part.records;
    if (part.days) localPending.days = part.days; // 每日摘要只存本機：雲端的由伺服器自己從紀錄算
    if (part.summary) localPending.summary = { ...(localPending.summary || {}), ...part.summary };
    if (!localTimer) localTimer = setTimeout(flushLocal, 300);
    if (A.mode !== "cloud" || A.user.guest) return;
    if (part.games) pending.games = { ...(pending.games || {}), ...part.games };
    if (part.records !== undefined) pending.records = part.records;
    if (part.summary) pending.summary = { ...(pending.summary || {}), ...part.summary };
    let urgent = part.records !== undefined;
    for (const [slot, g] of Object.entries(part.games || {})) {
      const m = milestone(g);
      if (sentMilestone[slot] === undefined) sentMilestone[slot] = m; // 這次登入的第一筆：當作基準
      else if (m !== sentMilestone[slot]) urgent = true;
    }
    schedule(urgent ? QUICK_MS : Math.max(FIRST_MS, lastCloudAt + BATCH_MS - Date.now()));
  };
  // 關閉分頁、切到背景時，馬上把還沒存的資料存起來
  const flushAll = () => { A.beforeFlush && A.beforeFlush(); flushLocal(); if (A.mode === "cloud" && timer) flushCloud(true); }; // beforeFlush：畫面還沒更新的那一步也一起存
  addEventListener("pagehide", flushAll);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushAll(); });

  // ---------- 好友 ----------
  // 雲端帳號：走 /api/friends；本機帳號：同一台電腦上的其他本機帳號也能互加（方便測試）
  const relOf = (u) => { const r = lsGet(`${REL_KEY}:${u}`, {}); return { friends: r.friends || [], incoming: r.incoming || [], outgoing: r.outgoing || [] }; };
  const drop = (arr, x) => arr.filter((y) => y !== x);
  A.friends = {
    available: () => !!A.user && !A.user.guest,
    async list() {
      if (A.mode === "cloud") return api("/api/friends");
      const me = A.user.username, rel = relOf(me), accs = lsGet(LOCAL_ACC, {});
      const person = (u) => ({ username: u, profile: accs[u] ? accs[u].profile : { nickname: u, avatar: "🧙" } });
      return {
        friends: rel.friends.map((u) => ({ ...person(u), summary: lsGet(`${SUM_KEY}:${u}`, null) })),
        incoming: rel.incoming.map(person), outgoing: rel.outgoing.map(person),
      };
    },
    async act(action, username) {
      username = String(username || "").trim().toLowerCase().replace(/^@/, "");
      if (A.mode === "cloud") return api("/api/friends", "POST", { action, username });
      const me = A.user.username, accs = lsGet(LOCAL_ACC, {});
      if (!/^[a-z0-9_]{3,20}$/.test(username)) throw new Error("帳號格式不對");
      if (username === me) throw new Error("不能加自己為好友 😆");
      if (!accs[username]) throw new Error("這台電腦上找不到這個本機帳號");
      const mine = relOf(me), theirs = relOf(username);
      let message = "";
      if (action === "request") {
        if (mine.friends.includes(username)) throw new Error("你們已經是好友了");
        if (mine.incoming.includes(username)) { mine.incoming = drop(mine.incoming, username); theirs.outgoing = drop(theirs.outgoing, me); mine.friends.push(username); theirs.friends.push(me); message = "對方也邀請過你，你們成為好友了！"; }
        else { if (!mine.outgoing.includes(username)) mine.outgoing.push(username); if (!theirs.incoming.includes(me)) theirs.incoming.push(me); message = "已送出好友邀請，等對方接受"; }
      } else if (action === "accept") { mine.incoming = drop(mine.incoming, username); theirs.outgoing = drop(theirs.outgoing, me); if (!mine.friends.includes(username)) mine.friends.push(username); if (!theirs.friends.includes(me)) theirs.friends.push(me); message = "成為好友了！"; }
      else if (action === "decline") { mine.incoming = drop(mine.incoming, username); theirs.outgoing = drop(theirs.outgoing, me); message = "已拒絕邀請"; }
      else if (action === "cancel") { mine.outgoing = drop(mine.outgoing, username); theirs.incoming = drop(theirs.incoming, me); message = "已收回邀請"; }
      else if (action === "remove") { mine.friends = drop(mine.friends, username); theirs.friends = drop(theirs.friends, me); message = "已刪除好友"; }
      lsSet(`${REL_KEY}:${me}`, mine); lsSet(`${REL_KEY}:${username}`, theirs);
      return { ok: true, message };
    },
  };

  // =====================================================================
  // 登入 / 註冊 / 忘記密碼 / 重設密碼 / 申訴 / 編輯角色 畫面
  // =====================================================================
  let formMode = "login", chosenAvatar = null, onDone = null, resetToken = null;
  let photoDraft; // undefined = 沒改、字串 = 新照片、null = 移除照片
  const MODES = {
    //          顯示哪些區塊                                標題                送出按鈕
    login:    { show: ["acCred"],                         title: "🚀 日常星航",  btn: "登入" },
    register: { show: ["acCred", "acEmailRow", "acCreate"], title: "🚀 日常星航",  btn: "建立帳號，開始冒險" },
    edit:     { show: ["acEmailRow", "acCreate"],         title: "✏️ 編輯角色",  btn: "儲存" },
    forgot:   { show: ["acForgot"],                       title: "🔑 找回帳號",  btn: "寄信給我" },
    reset:    { show: ["acReset"],                        title: "🔑 設定新密碼", btn: "更新密碼並登入" },
    appeal:   { show: ["acAppeal"],                       title: "📮 帳號申訴",  btn: "送出申訴" },
  };
  function renderAvatarGrid(selected) {
    $("acAvatars").innerHTML = AVATARS.map(([a, label]) =>
      `<button type="button" class="av ${a === selected ? "on" : ""}" data-av="${a}" title="${label}"><span>${a}</span><small>${label}</small></button>`).join("");
  }
  function currentGender() { const r = document.querySelector('input[name="acGender"]:checked'); return r ? r.value : "private"; }
  function setMode(m) {
    formMode = m;
    const cfg = MODES[m];
    ["acCred", "acEmailRow", "acCreate", "acForgot", "acReset", "acAppeal"].forEach((id) => ($(id).hidden = !cfg.show.includes(id)));
    $("acTabs").hidden = !(m === "login" || m === "register");
    document.querySelectorAll("#acTabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === m));
    $("acTitle").textContent = cfg.title;
    $("acSubtitle").hidden = m !== "login" && m !== "register";
    $("acSubmit").textContent = cfg.btn;
    $("acLinks").hidden = m !== "login";
    $("acBack").hidden = !(m === "forgot" || m === "appeal" || m === "reset");
    $("acGuest").hidden = m === "edit" || m === "reset";
    $("acCancel").hidden = m !== "edit";
    $("acSecurity").hidden = !(m === "edit" && A.mode === "cloud" && A.user && !A.user.guest);
    $("acConsent").hidden = m !== "register";
    $("acData").hidden = !(m === "edit" && A.user);
    if (m === "edit" && A.user) {
      $("acDeleteBox").querySelector("summary").textContent = A.user.guest ? "⚠️ 刪除訪客資料" : "⚠️ 刪除帳號";
      $("acDelPw").hidden = !!A.user.guest; $("acDelPw").previousElementSibling.hidden = !!A.user.guest;
      $("acClearLocal").hidden = !!A.user.guest; // 訪客：清除這台裝置 = 刪除，用下面那顆就好
      $("acDelPw").value = ""; $("acDeleteBox").open = false;
    }
    $("acLegal").hidden = !(m === "login" || m === "register");
    $("acPhotoRow").hidden = !(m === "edit" && A.user && !A.user.guest);
    $("acPhotoLater").hidden = m !== "register";
    $("acPassword").autocomplete = m === "login" ? "current-password" : "new-password";
    $("acEmailHint").textContent = m === "edit"
      ? (A.mode === "cloud" ? "（忘記密碼時會寄到這裡，不會公開）" : "（本機帳號用不到信箱）")
      : (A.mode === "cloud" ? "（必填：忘記密碼時會寄到這裡，不會公開）" : "（選填：本機帳號沒辦法寄信，部署後才用得到）");
    $("acError").textContent = ""; $("acOk").textContent = "";
  }
  function fillProfile(p) {
    $("acNick").value = p.nickname || "";
    const r = document.querySelector(`input[name="acGender"][value="${p.gender}"]`); if (r) r.checked = true;
    $("acGenderText").value = p.genderText || "";
    $("acGenderTextRow").hidden = p.gender !== "other";
    chosenAvatar = p.avatar; renderAvatarGrid(p.avatar);
  }
  // 照片預覽：新選的照片 > 原本的照片 > 角色外觀
  function renderPhotoPrev() {
    const cur = A.user ? A.photoURL(A.user.profile, A.user.username) : null;
    const url = photoDraft === null ? null : photoDraft || cur;
    const emoji = chosenAvatar || (A.user && A.user.profile.avatar) || "🧙";
    $("acPhotoPrev").innerHTML = url ? `<img class="av-img" src="${esc(url)}" alt="" data-emoji="${esc(emoji)}">` : `<span class="av-emoji">${esc(emoji)}</span>`;
    $("acPhotoDel").hidden = !url;
    $("acPhotoBtn").textContent = url ? "📷 換一張照片" : "📷 上傳自己的照片";
  }
  function readProfile() {
    const gender = currentGender();
    return {
      nickname: $("acNick").value.trim().slice(0, 12) || $("acUser").value.trim() || "冒險者",
      gender, genderText: gender === "other" ? $("acGenderText").value.trim().slice(0, 12) : "",
      avatar: chosenAvatar || DEFAULT_AVATAR[gender],
    };
  }
  async function submit() {
    switch (formMode) {
      case "login": await A.login($("acUser").value, $("acPassword").value); return finish();
      case "register": await A.register($("acUser").value, $("acPassword").value, readProfile(), $("acEmail").value, { agree: $("acAgree").checked, guardian: $("acGuardian").checked }); return finish();
      case "edit": {
        await A.updateProfile(readProfile(), A.mode === "cloud" ? $("acEmail").value.trim().toLowerCase() : undefined, photoDraft);
        photoDraft = undefined;
        $("accountModal").classList.remove("open"); A.onProfile && A.onProfile(A.user); return;
      }
      case "forgot": { const r = await A.forgot($("acIdent").value); $("acOk").textContent = "📬 " + r.message; return; }
      case "reset": {
        if ($("acNewPw").value !== $("acNewPw2").value) throw new Error("兩次輸入的密碼不一樣");
        const r = await A.resetPassword(resetToken, $("acNewPw").value);
        history.replaceState(null, "", location.pathname + location.search.replace(/[?&]reset=[a-f0-9]+/, "").replace(/^&/, "?"));
        $("acOk").textContent = "✅ " + (r.message || "密碼已更新");
        setTimeout(finish, 900); return;
      }
      case "appeal": {
        const r = await A.appeal($("apUser").value.trim(), $("apEmail").value.trim(), $("apMsg").value.trim());
        $("acOk").textContent = "📮 " + r.message; $("apMsg").value = ""; return;
      }
    }
  }
  function bindForm() {
    $("acTabs").addEventListener("click", (e) => { const b = e.target.closest("button[data-tab]"); if (b) setMode(b.dataset.tab); });
    document.querySelectorAll("#acForm [data-go]").forEach((b) => (b.onclick = () => {
      setMode(b.dataset.go);
      if (b.dataset.go === "forgot") $("acIdent").value = $("acUser").value;
      if (b.dataset.go === "appeal") $("apUser").value = $("acUser").value;
    }));
    $("acGenderRow").addEventListener("change", () => {
      const g = currentGender();
      $("acGenderTextRow").hidden = g !== "other";
      if (!chosenAvatar) renderAvatarGrid(DEFAULT_AVATAR[g]); // 還沒自己挑過頭像，就跟著性別換預設
    });
    $("acAvatars").addEventListener("click", (e) => { const b = e.target.closest(".av"); if (!b) return; chosenAvatar = b.dataset.av; renderAvatarGrid(chosenAvatar); if (formMode === "edit") renderPhotoPrev(); });
    $("acPhotoBtn").onclick = () => $("acPhotoFile").click();
    $("acPhotoFile").onchange = async () => {
      const f = $("acPhotoFile").files[0]; $("acPhotoFile").value = "";
      if (!f) return;
      $("acError").textContent = ""; $("acOk").textContent = "";
      try { photoDraft = await resizePhoto(f); renderPhotoPrev(); $("acOk").textContent = "📷 照片準備好了，按「儲存」才會換上"; }
      catch (err) { $("acError").textContent = "⚠️ " + err.message; }
    };
    $("acPhotoDel").onclick = () => { photoDraft = null; renderPhotoPrev(); $("acOk").textContent = "按「儲存」後改回角色外觀"; };
    $("acGuest").onclick = () => { A.guest(); finish(); };
    const msg = (ok, text) => { $("acError").textContent = ok ? "" : "⚠️ " + text; $("acOk").textContent = ok ? text : ""; };
    $("acExport").onclick = async () => {
      $("acExport").disabled = true;
      try { await A.exportData(); msg(true, "⬇️ 已經下載你的資料（JSON 檔）。"); } catch (err) { msg(false, err.message); }
      $("acExport").disabled = false;
    };
    $("acClearLocal").onclick = async () => {
      const cloud = A.mode === "cloud" && !A.user.guest;
      if (!confirm(cloud ? "要清除這台裝置上的資料並登出嗎？\n（雲端帳號的資料還在伺服器，重新登入就會回來；要徹底刪除請用「刪除帳號」）"
        : "要清除這台裝置上的資料嗎？\n本機帳號的資料只存在這台裝置，清除後就沒辦法復原。")) return;
      await A.clearLocal();
    };
    $("acDelete").onclick = async () => {
      const guest = A.user.guest;
      if (!guest && !$("acDelPw").value) return msg(false, "請先輸入密碼確認");
      if (!confirm(guest ? "確定要刪除這台裝置上的訪客資料嗎？沒辦法復原。" : "最後確認：要永久刪除帳號和所有資料嗎？這個動作沒辦法復原。")) return;
      $("acDelete").disabled = true;
      try {
        const r = await A.deleteAccount($("acDelPw").value);
        msg(true, "✅ " + ((r && r.message) || "已經刪除。"));
        setTimeout(() => location.reload(), 1800);
      } catch (err) { msg(false, err.message); $("acDelete").disabled = false; }
    };
    $("acCancel").onclick = () => $("accountModal").classList.remove("open");
    $("acLogoutAll").onclick = async () => {
      if (!confirm("確定要登出所有裝置嗎？\n（這台會保持登入；其他裝置最久約 1 分鐘內會被登出）")) return;
      $("acError").textContent = ""; $("acOk").textContent = ""; $("acLogoutAll").disabled = true;
      try { const r = await A.logoutAll(); $("acOk").textContent = "✅ " + r.message; }
      catch (err) { $("acError").textContent = "⚠️ " + err.message; }
      $("acLogoutAll").disabled = false;
    };
    $("acForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      $("acError").textContent = ""; $("acOk").textContent = ""; $("acSubmit").disabled = true;
      try { await submit(); } catch (err) { $("acError").textContent = "⚠️ " + err.message; }
      $("acSubmit").disabled = false;
    });
  }
  async function finish() {
    $("accountModal").classList.remove("open");
    const data = await A.loadData();
    onDone && onDone({ user: A.user, data });
  }
  A.editProfile = () => {
    photoDraft = undefined;
    setMode("edit"); fillProfile(A.user.profile); renderPhotoPrev();
    $("acEmail").value = A.user.email || "";
    $("acEmailRow").hidden = A.mode !== "cloud" || !!A.user.guest; // 本機帳號、訪客用不到信箱
    $("accountModal").classList.add("open");
  };

  // 入口：判斷模式 → 從信裡的重設連結進來？→ 試著自動登入 → 不行就顯示登入畫面
  A.start = async (cb) => {
    onDone = cb;
    bindForm();
    await detect();
    $("acModeNote").innerHTML = A.mode === "cloud"
      ? "☁️ <b>雲端帳號</b>：換電腦、換手機登入也看得到你的紀錄。"
      : `💻 <b>本機帳號</b>：資料只存在這台電腦的瀏覽器（${esc(A.reason)}）。部署到 Cloudflare 並綁定 LIFE_KV 後會自動變成雲端帳號。`;
    const m = location.search.match(/[?&]reset=([a-f0-9]{64})/);
    if (m && A.mode === "cloud") {
      resetToken = m[1];
      setMode("reset"); $("accountModal").classList.add("open"); return;
    }
    if (A.mode === "cloud") {
      if (cookieUser) { A.user = cookieUser; dropLegacyToken(); return finish(); }
      // 從舊版升級：localStorage 裡還有 token → 用它登入一次，伺服器會改發 Cookie，然後把舊 token 刪掉
      const old = lsGet(TOKEN_KEY, null);
      if (old && /^[a-f0-9]{64}$/.test(old)) {
        legacyToken = old;
        try { A.user = (await api("/api/auth/me")).user; dropLegacyToken(); return finish(); } catch (e) { dropLegacyToken(); }
      }
      if (lsGet(LOCAL_SESSION, null) === "guest") { A.mode = "local"; A.user = local.restore(); return finish(); }
    } else {
      const u = local.restore();
      if (u) { A.user = u; return finish(); }
    }
    setMode("login"); fillProfile({ gender: "private", avatar: null });
    chosenAvatar = null; renderAvatarGrid(DEFAULT_AVATAR.private);
    $("accountModal").classList.add("open");
  };

  window.Account = A;
})();
