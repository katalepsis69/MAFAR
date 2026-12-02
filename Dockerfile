FROM oven/bun:1-slim
WORKDIR /app

COPY app/package.json app/bun.lock ./
RUN bun install --frozen-lockfile

COPY app/ ./
RUN bun run build

ENV MAFAR_SERVE_DIST=1 \
    MAFAR_TRUST_PROXY=1 \
    MAFAR_COOKIE_SECURE=1 \
    MAFAR_DB=/app/data/mafar.db \
    MAFAR_FILES_DIR=/app/data/uploads \
    MAFAR_BACKUP_DIR=/tmp/mafar-backups

EXPOSE 4310
# shortcut: SnapDeploy free containers are stateless, so seed demo accounts if DB is missing.
CMD ["sh", "-c", "[ -f \"$MAFAR_DB\" ] || bun run scripts/seed.ts; exec bun run src/server/index.ts --serve"]
