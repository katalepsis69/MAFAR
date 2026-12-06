FROM litestream/litestream:0.5 AS litestream

FROM oven/bun:1-slim
WORKDIR /app

COPY --from=litestream /usr/local/bin/litestream /usr/local/bin/litestream
COPY litestream.yml /etc/litestream.yml

COPY app/package.json app/bun.lock ./
RUN bun install --frozen-lockfile

COPY app/ ./
RUN bun run build

ENV MAFAR_SERVE_DIST=1 \
    MAFAR_TRUST_PROXY=1 \
    MAFAR_COOKIE_SECURE=1 \
    MAFAR_DB=/app/data/mafar.db \
    MAFAR_FILES_DIR=/app/data/uploads \
    MAFAR_BACKUP_DIR=/tmp/mafar-backups \
    LITESTREAM_BUCKET=mafar-dms-data \
    LITESTREAM_ENDPOINT=https://s3.us-west-004.backblazeb2.com \
    LITESTREAM_REGION=us-west-004

EXPOSE 4310
# shortcut: abort on restore error so a transient S3/LTX failure never falls through to seed.ts and overwrites the replica.
CMD ["sh", "-c", "set -e; mkdir -p \"$(dirname \"$MAFAR_DB\")\"; if [ -n \"$LITESTREAM_BUCKET\" ] && [ -n \"$LITESTREAM_ACCESS_KEY_ID\" ] && [ -n \"$LITESTREAM_SECRET_ACCESS_KEY\" ]; then n=0; until litestream restore -if-replica-exists -config /etc/litestream.yml \"$MAFAR_DB\"; do n=$((n+1)); [ \"$n\" -lt 3 ] || exit 1; sleep 2; done; [ -f \"$MAFAR_DB\" ] || bun run scripts/seed.ts; exec litestream replicate -config /etc/litestream.yml -exec \"bun run src/server/index.ts --serve\"; else [ -f \"$MAFAR_DB\" ] || bun run scripts/seed.ts; exec bun run src/server/index.ts --serve; fi"]
