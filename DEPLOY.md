# 日常星航｜部署說明

這個專案有兩種部署方式，用的是**同一份程式**：

| | Cloudflare Pages（原本的） | 一般伺服器（Node.js） |
|---|---|---|
| 網頁 | 專案裡的檔案 | 同一份檔案 |
| 後端 | `functions/` | 同一份 `functions/`，由 `server/index.mjs` 執行 |
| 資料庫 | Cloudflare KV（`LIFE_KV`） | 伺服器上的 `data/kv.log` |
| 設定 | Cloudflare 後台的 Variables and Secrets | 環境變數，或 `.env` 檔 |
| 部署 | `git push` 自動部署 | 看下面的方式 A／B／C |

兩邊的資料**不互通**：在一般伺服器上的帳號要重新註冊。

---

## 需要什麼
- **Node.js 18 以上**（建議 22 LTS），**不用 `npm install`**，沒有任何套件；或者
- **Docker**（不用另外裝 Node.js）

## 先在自己電腦試跑
```powershell
cd D:\Documents\Desktop\HAQUASO
Copy-Item .env.example .env      # 第一次才要；打開 .env 填需要的值（全部空白也能跑）
npm start
```
看到「🚀 日常星航 伺服器版啟動了」之後，打開 http://localhost:8080/prototype/hex/ 。
在 localhost 上，管理員按鈕會直接顯示（方便測試）。按 `Ctrl + C` 停止。

## 設定（環境變數）
| 名稱 | 必填？ | 說明 |
|---|---|---|
| `PORT` | | 連接埠，預設 8080（雲端平台通常會自動給） |
| `PUBLIC_URL` | 建議 | 對外網址，例如 `https://voyage.example.com` |
| `DATA_DIR` | | 資料資料夾，預設 `./data`（Docker 裡是 `/data`） |
| `ADMIN_USERS` | | 管理員帳號，逗號隔開，例如 `siesta,mira` |
| `OPENAI_API_KEY` | | AI 說書；沒填就用內建故事 |
| `BREVO_API_KEY` 或 `RESEND_API_KEY`、`MAIL_FROM` | | 忘記密碼的寄信 |
| `ADMIN_EMAIL` | | 收申訴通知 |
| `TRUST_PROXY` | | `auto`（預設）／`1`／`0`，見「HTTPS」 |

⚠️ **金鑰只放在 `.env` 或平台後台，絕對不要寫進程式或 commit 到 GitHub。** `.gitignore` 要有 `.env` 和 `data/`。

---

## 方式 A：直接用 Node.js（Linux 主機、VPS）
```bash
git clone https://github.com/Siestally/HAQUASO.git && cd HAQUASO
cp .env.example .env && nano .env
npm start
```
要讓它關掉終端機也繼續跑、當機自動重開，用 PM2：
```bash
npm install -g pm2
pm2 start server/index.mjs --name daily-voyage
pm2 save && pm2 startup     # 開機自動啟動
```
更新程式：`git pull && pm2 restart daily-voyage`

## 方式 B：Docker
```bash
cp .env.example .env        # 填好值
docker compose up -d --build
docker compose logs -f      # 看紀錄
```
沒有 compose 的話：
```bash
docker build -t daily-voyage .
docker run -d -p 8080:8080 --env-file .env -v daily-voyage-data:/data --restart unless-stopped --name daily-voyage daily-voyage
```
資料存在 volume `daily-voyage-data`，重建容器也不會不見。

## 方式 C：雲端平台（Render、Railway、Zeabur、Fly.io 等）
- 啟動指令：`npm start`（或直接用專案裡的 Dockerfile）
- 環境變數：在平台後台設定上面那張表的值
- ⚠️ **一定要掛「永久磁碟」（Persistent Disk／Volume），並把 `DATA_DIR` 設成磁碟的路徑。**
  很多平台每次重新部署都會清空檔案，沒掛磁碟的話，所有帳號和存檔都會不見。
- 健康檢查網址：`/healthz`

---

## HTTPS（正式上線一定要）
放在 nginx 或 Caddy 後面，由它們處理 HTTPS。Caddy 最簡單（自動申請憑證）：
```
voyage.example.com {
  reverse_proxy 127.0.0.1:8080
}
```
nginx：
```nginx
location / {
  proxy_pass http://127.0.0.1:8080;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```
- `TRUST_PROXY=auto`（預設）會相信從本機／內網連進來的 `X-Forwarded-*`，nginx、Caddy、Docker、多數雲端平台都不用改。
- 記得設 `PUBLIC_URL=https://你的網域`。
- 伺服器的 8080 不要直接對外開放，只讓 nginx／Caddy 連。

## 備份與還原
- 所有資料都在 `DATA_DIR/kv.log` 這一個檔案（Docker：volume 裡的 `/data/kv.log`）。
- **備份**：直接複製這個檔案（伺服器跑著的時候也可以）。
  ```bash
  cp data/kv.log backup-$(date +%F).log
  docker compose cp daily-voyage:/data/kv.log ./backup.log   # Docker
  ```
- **還原**：先停伺服器，把備份放回 `kv.log`，再啟動。

## 注意事項
- **只能開一個伺服器程式**讀寫同一個 `data` 資料夾（不要開多個 PM2 instance、不要 scale 到多台）。幾百、幾千個玩家，一台就夠了。
- 這個檔案資料庫沒有 Cloudflare KV 免費版「一天 1,000 次寫入」的限制。
- 換成一般伺服器之後，`prototype/hex/legal.html` 的隱私權政策裡「Cloudflare：網站主機與資料儲存」那一行要改成你實際用的主機。

## 檔案說明
| 檔案 | 作用 |
|---|---|
| `server/index.mjs` | 主程式：網頁、後端網址、代理設定 |
| `server/functions.mjs` | `functions/` 的網址規則（跟 Cloudflare Pages 一樣） |
| `server/kv.mjs` | 檔案資料庫（跟 Cloudflare KV 一樣的用法） |
| `server/static.mjs` | 靜態檔案、`_headers` 安全標頭、擋掉不該公開的檔案 |
| `server/env.mjs` | 讀 `.env` |
| `package.json` | `npm start` |
| `functions/package.json` | 讓 Node.js 把 `functions/` 當成 ES module 讀（Cloudflare 不受影響） |
| `Dockerfile`、`docker-compose.yml`、`.dockerignore` | Docker 部署 |
| `.env.example` | 設定範例（不含任何金鑰） |
