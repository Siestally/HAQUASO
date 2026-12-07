# 日常星航｜一般伺服器版的 Docker 映像
#   建立：docker build -t daily-voyage .
#   執行：docker run -d -p 8080:8080 --env-file .env -v daily-voyage-data:/data --name daily-voyage daily-voyage
# 資料存在 /data（一定要掛 volume，不然重建容器資料就不見了）
FROM node:22-alpine
WORKDIR /app
COPY . .
RUN mkdir -p /data && chown node:node /data
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0 DATA_DIR=/data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- "http://127.0.0.1:$PORT/healthz" >/dev/null || exit 1
CMD ["node", "server/index.mjs"]
