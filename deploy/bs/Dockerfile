# 投行 AI 投资云 · B/S 服务端镜像
# 运行环境：Linux + Node 24 + PostgreSQL 16 客户端 + Python/PyMuPDF（PDF 预览依赖）
FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    TZ=Asia/Shanghai \
    DEBIAN_FRONTEND=noninteractive

# 数据库客户端必须与数据库大版本一致（备份用 pg_dump/pg_restore），因此加 PostgreSQL 官方源
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl gnupg tzdata \
 && curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc -o /etc/apt/trusted.gpg.d/pgdg.asc \
 && . /etc/os-release \
 && echo "deb https://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends postgresql-client-16 python3 python3-pip \
 && pip3 install --no-cache-dir --break-system-packages pymupdf \
 && apt-get purge -y gnupg \
 && apt-get autoremove -y \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund || npm install --omit=dev --no-audit --no-fund
RUN npm cache clean --force

COPY . .

RUN mkdir -p /app/data /app/uploads /app/backups /app/logs \
 && chmod +x /app/deploy/bs/entrypoint.sh /app/scripts/restore-backup.sh

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/api/health || exit 1

ENTRYPOINT ["/bin/sh", "/app/deploy/bs/entrypoint.sh"]
CMD ["node", "server.js"]
