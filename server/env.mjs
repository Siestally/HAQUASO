// 讀取專案最外層的 .env 檔（KEY=VALUE 一行一個），放進 process.env。
// 已經在系統環境變數裡的值優先，不會被 .env 蓋掉（方便在 Docker、雲端平台的後台另外設定）。
// .env 裡放的是金鑰，絕對不要 commit 到 GitHub（.gitignore 要有 .env）。
import fs from "node:fs";

export function loadDotEnv(file) {
  let text;
  try { text = fs.readFileSync(file, "utf8"); } catch { return []; }
  const loaded = [];
  for (const raw of text.replace(/^﻿/, "").split(/\r?\n/)) { // ﻿：Windows 記事本存檔會在開頭多一個看不見的字元
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    const key = m[1];
    let val = m[2];
    if ((val.startsWith('"') && val.endsWith('"') && val.length >= 2) || (val.startsWith("'") && val.endsWith("'") && val.length >= 2)) val = val.slice(1, -1);
    else val = val.replace(/\s+#.*$/, "").trim();
    if (process.env[key] === undefined) { process.env[key] = val; loaded.push(key); }
  }
  return loaded;
}
