# syntax=docker/dockerfile:1

# All-in-one image: React build + Hono API + Postgres, one container, one port.
#
# Built for a single-service Coolify deployment. The only thing that has to
# survive a redeploy is the database, so mount a volume at
# /var/lib/postgresql/data and nothing else needs configuring.
#
# Point DATABASE_URL (or PGHOST) at a managed Postgres and the embedded server
# stays off - the same image then runs as a stateless web container.

# ---------- 1. build the frontend ----------
# vite is a devDependency, so this stage must install them whatever NODE_ENV
# says. Coolify injects every env var as a build ARG unless you untick it, and
# a leaked NODE_ENV=production turns `npm ci` into a silent omit-dev - the
# build then dies on `vite: not found`. --include=dev settles it here instead
# of in a checkbox someone has to remember.
FROM node:22-alpine AS web
ENV NODE_ENV=development
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --include=dev
COPY web/ ./
RUN npm run build

# ---------- 2. install the server's production deps ----------
# Explicitly omit-dev, for the mirror-image reason: not at the mercy of an
# injected NODE_ENV either way.
FROM node:22-alpine AS deps
WORKDIR /server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev

# ---------- 3. runtime ----------
# The postgres base gives us a correctly initialised postgres user, PGDATA and
# su-exec; node comes from apk. Every dependency here is pure JS, so the
# node_modules tree built above copies in cleanly.
FROM postgres:16-alpine

RUN apk add --no-cache nodejs tini curl \
 && mkdir -p /run/postgresql \
 && chown -R postgres:postgres /run/postgresql \
 && adduser -D -H -u 1001 node

# No POSTGRES_PASSWORD default here on purpose - a password baked into an image
# layer is a password in every copy of the image. The entrypoint falls back to
# "dudeai" when nothing supplies one, which is what .env is for in production.
ENV NODE_ENV=production \
    PORT=8778 \
    PGDATA=/var/lib/postgresql/data \
    POSTGRES_USER=dudeai \
    POSTGRES_DB=dudeai \
    WEB_DIST=/app/web/dist

WORKDIR /app/server

COPY --from=deps /server/node_modules ./node_modules
COPY server/package.json server/knexfile.js ./
COPY server/migrations ./migrations
COPY server/seeds ./seeds
COPY server/scripts ./scripts
COPY server/lead-migration ./lead-migration
COPY server/src ./src
COPY --from=web /web/dist /app/web/dist

# ---------- Sellbird, the foreign-clients email engine (optional) ----------
# Off unless SELLBIRD_EMBEDDED=true: then the entrypoint runs it beside the API
# in this container, on a volume at /data/sellbird. Sellbird (AGPL-3.0,
# github.com/ethanplusai/sellbird) is fetched at a pinned commit, unchanged,
# plus the LeadOS bridge (integrations/sellbird/bridge). Playwright is left
# out: Sellbird only uses it for LinkedIn automation, which stays off, and it
# has no Alpine build. The Claude CLI signs in with CLAUDE_CODE_OAUTH_TOKEN.
ARG SELLBIRD_REF=25ec83978b21d16ae20779d09bfea113f37f0ef8
RUN apk add --no-cache python3 git socat bash libgcc libstdc++ ripgrep \
 && adduser -D -u 1000 -h /home/sellbird sellbird \
 && git init -q /tmp/sellbird-src \
 && git -C /tmp/sellbird-src remote add origin https://github.com/ethanplusai/sellbird.git \
 && git -C /tmp/sellbird-src fetch -q --depth 1 origin "$SELLBIRD_REF" \
 && git -C /tmp/sellbird-src checkout -q FETCH_HEAD \
 && python3 -m venv /opt/sellbird-venv \
 && grep -viE '^(playwright|pystray|pillow)' /tmp/sellbird-src/requirements.txt > /tmp/sellbird-requirements.txt \
 && /opt/sellbird-venv/bin/pip install --no-cache-dir -q -r /tmp/sellbird-requirements.txt \
 && mkdir -p /opt/sellbird /opt/sellbird-venv/share/sellbird /data/sellbird \
 && cp -r /tmp/sellbird-src/sellbird /opt/sellbird/sellbird \
 && cp -r /tmp/sellbird-src/prompts /tmp/sellbird-src/skills /tmp/sellbird-src/sellbird.yaml /opt/sellbird-venv/share/sellbird/ \
 && ln -s /data/sellbird/.env /opt/sellbird/.env \
 && chown -R sellbird:sellbird /data/sellbird \
 && rm -rf /tmp/sellbird-src /tmp/sellbird-requirements.txt
RUN su sellbird -s /bin/bash -c 'curl -fsSL https://claude.ai/install.sh -o /tmp/claude-install.sh && bash /tmp/claude-install.sh && rm /tmp/claude-install.sh' \
 && su-exec sellbird env HOME=/home/sellbird PATH=/home/sellbird/.local/bin:/usr/bin:/bin USE_BUILTIN_RIPGREP=0 PYTHONPATH=/opt/sellbird \
      /opt/sellbird-venv/bin/python -c "from sellbird.claude_runtime import check_cli; print(check_cli())"
COPY integrations/sellbird/bridge /opt/sellbird-leados
RUN /opt/sellbird-venv/bin/pip install --no-cache-dir -q /opt/sellbird-leados
COPY integrations/sellbird/entrypoint.py /opt/sellbird/entrypoint.py
COPY integrations/sellbird/setup-embedded.sh /opt/sellbird/setup-embedded.sh

COPY docker-entrypoint.sh /usr/local/bin/app-entrypoint.sh
RUN chmod +x /usr/local/bin/app-entrypoint.sh

EXPOSE 8778

HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=5 \
  CMD curl -fsS "http://127.0.0.1:${PORT}/api/meta/health" || exit 1

ENTRYPOINT ["/sbin/tini", "--", "/usr/local/bin/app-entrypoint.sh"]
CMD ["node", "src/index.js"]
