#!/usr/bin/env bash
# ==========================================================================
# Medium Format — deploy the REAL app (NestJS API + back-office SPA + storefront
# SPA) to the VPS stack, alongside the static prototype.
#
#   mediumformat.info/            → React storefront   (this script)
#   mediumformat.info/backoffice/ → React back-office  (this script)
#   office. and pos.mediumformat.info → the same back-office at / (this script)
#   peers.mediumformat.info       → sites/peers (this script)
#   mediumformat.info/prototype/  → static prototype   (sync.sh)
#   mediumformat.info/api/v1/…    → NestJS API         (this script)
#
# What it does:
#   1. Builds the back-office locally with --base=/backoffice/ and again with
#      --base=/ for its own hosts,
#      and the storefront locally with --base=/ (root)
#   2. Rsyncs the API build context (workspace subset) to ${STACK_DIR}/app-src
#   3. Rsyncs the back-office dist into ${STACK_DIR}/site/backoffice/
#   4. Rsyncs the storefront dist into ${STACK_DIR}/site/ (root) — preserves
#      backoffice/ and prototype/ subdirs.
#   5. Ships docker-compose.yml + Caddyfile
#   6. Creates ${STACK_DIR}/api.env on first run (generated secrets; DealPOS
#      creds + feed token copied from the local root .env)
#   7. docker compose up -d --build, then seeds the admin user
#
# Usage:  ./deploy/docker/deploy-app.sh
# ==========================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

if [ -f deploy/docker/stack.env ]; then
  set -a; . deploy/docker/stack.env; set +a
else
  echo "ERROR: deploy/docker/stack.env not found." >&2; exit 1
fi
: "${SSH_HOST:?}"; : "${SSH_USER:?}"; : "${SSH_PORT:=22}"; : "${STACK_DIR:=/opt/mediumformat}"
SSH=(ssh -p "$SSH_PORT" "${SSH_USER}@${SSH_HOST}")

echo ">> [1/6] Building back-office (base=/backoffice/) and storefront (base=/)"
pnpm --filter @mf/backoffice exec vite build --base=/backoffice/ >/dev/null
OFFICE_DIST="$(mktemp -d)"
trap 'rm -rf "$OFFICE_DIST"' EXIT
pnpm --filter @mf/backoffice exec vite build --base=/ --outDir "$OFFICE_DIST" --emptyOutDir >/dev/null
chmod 755 "$OFFICE_DIST"   # mktemp makes it 700; rsync -a would carry that to the server
pnpm --filter @mf/storefront exec vite build >/dev/null

echo ">> [2/6] Syncing API build context -> ${STACK_DIR}/app-src"
"${SSH[@]}" "mkdir -p '${STACK_DIR}/app-src/packages' '${STACK_DIR}/app-src/apps' '${STACK_DIR}/site/backoffice' '${STACK_DIR}/site/office' '${STACK_DIR}/site/peers' '${STACK_DIR}/site/prototype'"
RS=(rsync -az --delete -e "ssh -p ${SSH_PORT}")
"${RS[@]}" package.json pnpm-lock.yaml pnpm-workspace.yaml deploy/docker/Dockerfile.api \
  "${SSH_USER}@${SSH_HOST}:${STACK_DIR}/app-src/"
"${RS[@]}" --exclude node_modules --exclude dist packages/shared \
  "${SSH_USER}@${SSH_HOST}:${STACK_DIR}/app-src/packages/"
"${RS[@]}" --exclude node_modules --exclude dist --exclude .env apps/api \
  "${SSH_USER}@${SSH_HOST}:${STACK_DIR}/app-src/apps/"

echo ">> [3/6] Syncing back-office dist -> ${STACK_DIR}/site/backoffice"
"${RS[@]}" apps/backoffice/dist/ "${SSH_USER}@${SSH_HOST}:${STACK_DIR}/site/backoffice/"
"${RS[@]}" "$OFFICE_DIST/" "${SSH_USER}@${SSH_HOST}:${STACK_DIR}/site/office/"
"${RS[@]}" sites/peers/ "${SSH_USER}@${SSH_HOST}:${STACK_DIR}/site/peers/"

echo ">> [3b/6] Syncing storefront dist -> ${STACK_DIR}/site/ (root) — preserving backoffice/ + prototype/"
# --delete would otherwise wipe backoffice/ and prototype/ subdirs, so we
# protect them from the rsync tree walk. Storefront owns everything else at /srv.
rsync -az --delete \
  --filter="protect backoffice/" \
  --filter="protect office/" \
  --filter="protect peers/" \
  --filter="protect prototype/" \
  -e "ssh -p ${SSH_PORT}" \
  apps/storefront/dist/ "${SSH_USER}@${SSH_HOST}:${STACK_DIR}/site/"

echo ">> [4/6] Shipping compose + Caddyfile"
"${RS[@]}" deploy/docker/docker-compose.yml "${SSH_USER}@${SSH_HOST}:${STACK_DIR}/"
# Validate before it replaces the live file: a bad config must not be picked up
# by the next container restart and take the shop offline.
"${RS[@]}" deploy/docker/Caddyfile "${SSH_USER}@${SSH_HOST}:${STACK_DIR}/Caddyfile.new"
"${SSH[@]}" "cd '${STACK_DIR}' && docker run --rm -v '${STACK_DIR}/Caddyfile.new:/etc/caddy/Caddyfile:ro' caddy:2-alpine caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile >/dev/null && mv Caddyfile.new Caddyfile"

echo ">> [5/6] Ensuring ${STACK_DIR}/api.env"
# Value of KEY="…" in the local root .env; empty when the file or key is missing
# (CI runs without a .env — api.env on the VPS already holds the secrets).
envval() { { grep -o "$1=\"[^\"]*\"" .env 2>/dev/null || true; } | cut -d'"' -f2; }
DEALPOS_SUBDOMAIN=$(envval DEALPOS_SUBDOMAIN)
DEALPOS_CLIENT_ID=$(envval DEALPOS_CLIENT_ID)
DEALPOS_CLIENT_SECRET=$(envval DEALPOS_CLIENT_SECRET)
SOCIAL_FEED_TOKEN=$(envval SOCIAL_FEED_TOKEN)
"${SSH[@]}" "STACK_DIR='${STACK_DIR}' \
  DP_SUB='${DEALPOS_SUBDOMAIN}' DP_ID='${DEALPOS_CLIENT_ID}' DP_SECRET='${DEALPOS_CLIENT_SECRET}' FEED_TOKEN='${SOCIAL_FEED_TOKEN}' \
  bash -s" <<'REMOTE'
set -euo pipefail
ENVF="${STACK_DIR}/api.env"
if [ ! -f "$ENVF" ]; then
  PGPASS=$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32)
  JWT1=$(head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 48)
  JWT2=$(head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 48)
  cat > "$ENVF" <<EOF
POSTGRES_DB=mediumformat
POSTGRES_USER=mf
POSTGRES_PASSWORD=${PGPASS}
DATABASE_URL=postgresql://mf:${PGPASS}@db:5432/mediumformat
JWT_SECRET=${JWT1}
JWT_REFRESH_SECRET=${JWT2}
JWT_EXPIRES_IN=7d
JWT_REFRESH_EXPIRES_IN=30d
PORT=3001
NODE_ENV=production
CORS_ORIGIN=https://mediumformat.info
DEALPOS_SUBDOMAIN=${DP_SUB}
DEALPOS_CLIENT_ID=${DP_ID}
DEALPOS_CLIENT_SECRET=${DP_SECRET}
SOCIAL_FEED_TOKEN=${FEED_TOKEN}
EOF
  chmod 600 "$ENVF"
  echo "   created api.env (new secrets generated)"
else
  echo "   api.env exists — left untouched"
fi
REMOTE

# Pass OpenRouter creds through when set locally (AI assist); append once if missing
OPENROUTER_API_KEY=$(envval OPENROUTER_API_KEY)
OPENROUTER_BASE_URL=$(envval OPENROUTER_BASE_URL)
if [ -n "$OPENROUTER_API_KEY" ] && [ "$OPENROUTER_API_KEY" != "sk-or-..." ]; then
  "${SSH[@]}" "grep -q OPENROUTER_API_KEY '${STACK_DIR}/api.env' || printf 'OPENROUTER_API_KEY=%s\nOPENROUTER_BASE_URL=%s\n' '$OPENROUTER_API_KEY' '$OPENROUTER_BASE_URL' >> '${STACK_DIR}/api.env'"
fi

# Discogs personal access token (release editor's Get details / Get media)
DISCOGS_TOKEN=$(envval DISCOGS_TOKEN)
if [ -n "$DISCOGS_TOKEN" ]; then
  "${SSH[@]}" "grep -q '^DISCOGS_TOKEN=' '${STACK_DIR}/api.env' || printf 'DISCOGS_TOKEN=%s\n' '$DISCOGS_TOKEN' >> '${STACK_DIR}/api.env'"
fi

# Google sign-in for staff: GOOGLE_CLIENT_ID/SECRET from the environment (CI: repository
# secrets) or the local .env. When both are set they replace the lines in api.env. The values go
# over SSH stdin, so they never show up in a command line or the log.
GOOGLE_CLIENT_ID=${GOOGLE_CLIENT_ID:-$(envval GOOGLE_CLIENT_ID)}
GOOGLE_CLIENT_SECRET=${GOOGLE_CLIENT_SECRET:-$(envval GOOGLE_CLIENT_SECRET)}
if [ -n "$GOOGLE_CLIENT_ID" ] && [ -n "$GOOGLE_CLIENT_SECRET" ]; then
  printf 'GOOGLE_CLIENT_ID=%s\nGOOGLE_CLIENT_SECRET=%s\n' "$GOOGLE_CLIENT_ID" "$GOOGLE_CLIENT_SECRET" \
    | "${SSH[@]}" "f='${STACK_DIR}/api.env'; t=\$(mktemp); cat > \$t
        if grep -qxFf \$t \"\$f\" && [ \$(grep -cxFf \$t \"\$f\") = 2 ]; then echo '   Google sign-in: api.env already up to date'
        else sed -i '/^GOOGLE_CLIENT_ID=/d;/^GOOGLE_CLIENT_SECRET=/d' \"\$f\" && cat \$t >> \"\$f\" && echo '   Google sign-in: client written to api.env'; fi
        rm -f \$t"
else
  echo "   Google sign-in: no GOOGLE_CLIENT_ID/SECRET given, api.env left as is"
fi

echo ">> [6/6] docker compose up -d --build (first build takes a few minutes)"
"${SSH[@]}" "cd '${STACK_DIR}' && (docker network inspect dd-ecosystem >/dev/null 2>&1 || docker network create dd-ecosystem >/dev/null) && docker compose up -d --build && docker compose ps --format 'table {{.Name}}\t{{.Status}}'"

# The Caddyfile is a single-file bind mount and Caddy's admin API is off, so the
# running container keeps the old file until it restarts.
"${SSH[@]}" "cd '${STACK_DIR}' && if docker exec mediumformat-web cat /etc/caddy/Caddyfile | cmp -s - Caddyfile; then echo '   Caddyfile unchanged'; else docker compose restart web; fi"

echo ">> Seeding admin user (idempotent)"
"${SSH[@]}" "docker exec mediumformat-api npx prisma db seed" || echo "   (seed skipped/failed — check manually)"

echo ">> Done. Verify:"
echo "   - https://mediumformat.info/            (storefront)"
echo "   - https://mediumformat.info/backoffice/"
echo "   - https://office.mediumformat.info/ and https://pos.mediumformat.info/ (once DNS + tunnel point here)"
echo "   - https://peers.mediumformat.info/"
echo "   - https://mediumformat.info/prototype/  (design reference)"
echo "   - https://mediumformat.info/api/v1/auth/login"
