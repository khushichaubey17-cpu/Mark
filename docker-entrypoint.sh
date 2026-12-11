#!/bin/sh
# Bring up Postgres, bring the schema up to date, then hand over to the API.
#
# Runs as root so it can chown a freshly mounted volume; Postgres runs as
# postgres and the API as node, neither of them privileged.
set -eu

log() { echo "[boot] $*"; }

PORT="${PORT:-8778}"
PGDATA="${PGDATA:-/var/lib/postgresql/data}"
POSTGRES_USER="${POSTGRES_USER:-dudeai}"
POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-dudeai}"
POSTGRES_DB="${POSTGRES_DB:-dudeai}"
PGSOCK=/run/postgresql
# How long to wait for a postgres that an image from before the data-directory
# lock may still be running on this volume (see claim_data_dir).
TAKEOVER_WAIT="${TAKEOVER_WAIT:-90}"
LOCK_MARKER=.dudeai-volume-lock
STANDBY_PID=
WAIT_PID=
POSTGRES_STARTED=0

# An external database wins over the built-in one. Detected rather than
# configured, so pasting a DATABASE_URL into Coolify is all it takes.
case "${EMBEDDED_POSTGRES:-auto}" in
  1|true|yes|on)  EMBEDDED=1 ;;
  0|false|no|off) EMBEDDED=0 ;;
  *)
    if [ -n "${DATABASE_URL:-}" ] || [ -n "${PGHOST:-}" ]; then EMBEDDED=0; else EMBEDDED=1; fi
    ;;
esac

# Where the database files live, and whether they outlive this container.
#
# The image inherits VOLUME /var/lib/postgresql/data from postgres:16-alpine, so
# with nothing mounted there Docker gives every new container a fresh anonymous
# volume: the app runs fine, and every redeploy starts with an empty database
# while the old one sits orphaned on the host. The mount table tells them
# apart - a named volume, a host directory, or an anonymous volume (a name of
# 64 hex characters). The API reports it, and the UI warns when it is not safe.
detect_storage() {
  found=$(awk -v t="$PGDATA" '
    $5 == "/" || $5 == t || index(t, $5 "/") == 1 {
      if (length($5) >= best) { best = length($5); mp = $5; root = $4 }
    }
    END { if (mp != "") print mp " " root }' /proc/self/mountinfo 2>/dev/null || true)
  DATA_MOUNT=${found%% *}
  data_root=${found#* }
  DATA_VOLUME=
  if [ -z "$found" ]; then
    DATA_STORAGE=unknown
  elif [ "$DATA_MOUNT" = "/" ]; then
    DATA_STORAGE=container
  else
    DATA_VOLUME=$(printf '%s\n' "$data_root" | sed -n 's#.*/volumes/\([^/]*\)/_data$#\1#p')
    if [ -z "$DATA_VOLUME" ]; then
      DATA_STORAGE=bind
      DATA_VOLUME=$data_root
    elif printf '%s\n' "$DATA_VOLUME" | grep -Eq '^[0-9a-f]{64}$'; then
      DATA_STORAGE=anonymous
    else
      DATA_STORAGE=named
    fi
  fi
  export DATA_STORAGE DATA_VOLUME DATA_MOUNT

  case "$DATA_STORAGE" in
    named) log "data: persistent volume '$DATA_VOLUME' at $DATA_MOUNT - survives redeploys" ;;
    bind)  log "data: host directory $DATA_VOLUME at $DATA_MOUNT - survives redeploys" ;;
    anonymous|container)
      log "WARNING: $PGDATA is not on a persistent volume ($DATA_STORAGE)."
      log "WARNING: the next redeploy starts with an EMPTY database - every lead and sweep gone."
      log "WARNING: download a backup (Settings > System), then add Persistent Storage in Coolify with destination $PGDATA."
      ;;
    *) log "data: cannot tell whether $PGDATA survives a redeploy" ;;
  esac
}

start_standby() {
  [ -z "$STANDBY_PID" ] || return 0
  su-exec node node scripts/standby.js &
  STANDBY_PID=$!
}

stop_standby() {
  [ -n "$STANDBY_PID" ] || return 0
  kill -TERM "$STANDBY_PID" 2>/dev/null || true
  wait "$STANDBY_PID" 2>/dev/null || true
  STANDBY_PID=
}

# One container per data directory.
#
# Coolify starts the new container before it stops the old one, both on the same
# volume. Two postgres servers on one data directory corrupt it, and postgres
# cannot see the other one: its postmaster.pid names a PID in another
# container's PID namespace. A kernel lock on the directory can - every
# container on the host shares it, and it is released the moment its holder
# exits, however it exits. Waiting happens in the background so a stop signal
# still gets through.
claim_data_dir() {
  exec 9<"$PGDATA"
  if ! flock -n 9; then
    log "another container still has $PGDATA - waiting for it to stop (a stand-in answers on :$PORT meanwhile)"
    start_standby
    flock 9 &
    WAIT_PID=$!
    if wait "$WAIT_PID"; then
      log "the previous container has let go of $PGDATA"
    else
      log "could not lock $PGDATA (the filesystem may not support it) - starting without the guard"
    fi
    WAIT_PID=
  fi

  # An image from before this lock never takes it. If such a container is still
  # running postgres here, its postmaster.pid is still there; the file goes when
  # that postgres shuts down cleanly. A crash leaves it behind too, so this waits
  # only so long - and only until a container of this version has run here once.
  if [ -f "$PGDATA/postmaster.pid" ] && [ ! -f "$PGDATA/$LOCK_MARKER" ]; then
    log "postmaster.pid is here and no container of this version has run on $PGDATA yet - waiting up to ${TAKEOVER_WAIT}s for an older one to stop"
    start_standby
    waited=0
    while [ -f "$PGDATA/postmaster.pid" ] && [ "$waited" -lt "$TAKEOVER_WAIT" ]; do
      sleep 2 &
      WAIT_PID=$!
      wait "$WAIT_PID" || true
      WAIT_PID=
      waited=$((waited + 2))
    done
    if [ -f "$PGDATA/postmaster.pid" ]; then
      log "postmaster.pid is still there after ${TAKEOVER_WAIT}s - treating it as left behind by a crash"
    else
      log "the older container's postgres has stopped"
    fi
  fi
  stop_standby
}

start_postgres() {
  mkdir -p "$PGDATA" "$PGSOCK"
  chown postgres:postgres "$PGDATA" "$PGSOCK"
  chmod 0700 "$PGDATA"

  claim_data_dir

  if [ ! -s "$PGDATA/PG_VERSION" ]; then
    log "initialising a new cluster in $PGDATA"
    pwfile=$(mktemp)
    printf '%s' "$POSTGRES_PASSWORD" > "$pwfile"
    chown postgres "$pwfile"
    su-exec postgres initdb -D "$PGDATA" -U "$POSTGRES_USER" \
      --auth-local=trust --auth-host=scram-sha-256 --pwfile="$pwfile" \
      --encoding=UTF8 --no-locale >/dev/null
    rm -f "$pwfile"
  fi

  log "starting postgres"
  su-exec postgres pg_ctl -D "$PGDATA" -w -t 60 -l "$PGDATA/postgres.log" \
    -o "-c listen_addresses=127.0.0.1 -c port=5432 -c unix_socket_directories=$PGSOCK -c max_connections=${PG_MAX_CONNECTIONS:-50} -c shared_buffers=${PG_SHARED_BUFFERS:-128MB}" \
    start || { tail -n 40 "$PGDATA/postgres.log" 2>/dev/null; exit 1; }
  POSTGRES_STARTED=1
  # From here on every container on this volume takes the lock, so a leftover
  # postmaster.pid can only mean a crash.
  touch "$PGDATA/$LOCK_MARKER"
  chown postgres:postgres "$PGDATA/$LOCK_MARKER"

  # Flags beat any PG* vars in the environment, so a stray PGPORT from the
  # app's config cannot send these at the wrong socket.
  psql_local() { su-exec postgres psql -h "$PGSOCK" -p 5432 -U "$POSTGRES_USER" "$@"; }

  if ! psql_local -d postgres -tAc \
      "select 1 from pg_database where datname = '$POSTGRES_DB'" | grep -q 1; then
    log "creating database $POSTGRES_DB"
    su-exec postgres createdb -h "$PGSOCK" -p 5432 -U "$POSTGRES_USER" \
      -O "$POSTGRES_USER" "$POSTGRES_DB"
  fi

  # knexfile.js falls back to these when DATABASE_URL is unset, which keeps the
  # password out of a URL that would otherwise need escaping.
  export PGHOST=127.0.0.1 PGPORT=5432 \
         PGUSER="$POSTGRES_USER" PGPASSWORD="$POSTGRES_PASSWORD" PGDATABASE="$POSTGRES_DB"
}

stop_postgres() {
  [ "$EMBEDDED" = "1" ] && [ "$POSTGRES_STARTED" = "1" ] || return 0
  log "stopping postgres"
  su-exec postgres pg_ctl -D "$PGDATA" -w -t 30 -m fast stop >/dev/null 2>&1 || true
}

# ---------- Sellbird (optional): the foreign-clients email engine ----------
#
# SELLBIRD_EMBEDDED=true runs it beside the API on a volume at /data/sellbird
# (add Persistent Storage in Coolify with that destination). The API reaches
# its dashboard on this container's loopback, so no extra service or network
# is needed. A tarball of another Sellbird home dropped in as
# /data/sellbird/import.tgz is unpacked once on boot, then deleted.
SELLBIRD_HOME_DIR="${SELLBIRD_HOME_DIR:-/data/sellbird}"
SELLBIRD_PID=

sellbird_enabled() {
  case "${SELLBIRD_EMBEDDED:-0}" in 1|true|yes|on) return 0 ;; *) return 1 ;; esac
}

start_sellbird() {
  sellbird_enabled || return 0
  mkdir -p "$SELLBIRD_HOME_DIR"

  log "sellbird: starting (dashboard on 127.0.0.1:5555 in this container, tunnel port 5556)"
  (
    # One Sellbird per volume: during a redeploy the new container waits here
    # until the old one is gone, so two never send from the same mailbox, and
    # an import never lands under a running one.
    exec 8>"$SELLBIRD_HOME_DIR/.leados-sellbird.lock"
    flock 8
    # A Sellbird that stops must be restarted, not end this loop.
    set +e
    if [ -f "$SELLBIRD_HOME_DIR/import.tgz" ]; then
      log "sellbird: unpacking import.tgz into $SELLBIRD_HOME_DIR"
      if tar xzf "$SELLBIRD_HOME_DIR/import.tgz" -C "$SELLBIRD_HOME_DIR"; then
        rm -f "$SELLBIRD_HOME_DIR/import.tgz"
      else
        mv "$SELLBIRD_HOME_DIR/import.tgz" "$SELLBIRD_HOME_DIR/import.failed.tgz"
        log "sellbird: import.tgz could not be unpacked - kept as import.failed.tgz"
      fi
    fi
    chown -R sellbird:sellbird "$SELLBIRD_HOME_DIR"
    while :; do
      su-exec sellbird env -i HOME=/home/sellbird \
        PATH=/home/sellbird/.local/bin:/opt/sellbird-venv/bin:/usr/local/bin:/usr/bin:/bin \
        PYTHONPATH=/opt/sellbird SELLBIRD_HOME="$SELLBIRD_HOME_DIR" USE_BUILTIN_RIPGREP=0 \
        SELLBIRD_AUTOSTART="${SELLBIRD_AUTOSTART:-true}" \
        CLAUDE_CODE_OAUTH_TOKEN="${CLAUDE_CODE_OAUTH_TOKEN:-}" TZ="${TZ:-UTC}" LANG=C.UTF-8 \
        /opt/sellbird-venv/bin/python /opt/sellbird/entrypoint.py dashboard
      log "sellbird: stopped ($?) - restarting in 10s"
      sleep 10
    done
  ) &
  SELLBIRD_PID=$!

  # The API talks to it over loopback with the dashboard's own token: the
  # imported one when an import is pending, so wait for that first.
  token_file="$SELLBIRD_HOME_DIR/data/dashboard-token"
  waited=0
  while [ -f "$SELLBIRD_HOME_DIR/import.tgz" ] && [ "$waited" -lt 120 ]; do
    sleep 2
    waited=$((waited + 2))
  done
  waited=0
  while [ ! -s "$token_file" ] && [ "$waited" -lt 60 ]; do
    sleep 2
    waited=$((waited + 2))
  done
  if [ -s "$token_file" ]; then
    SELLBIRD_TOKEN=$(cat "$token_file")
    export SELLBIRD_TOKEN
  else
    log "sellbird: no dashboard token after ${waited}s - the Sellbird tab stays offline until a restart"
  fi
  export SELLBIRD_URL=http://127.0.0.1:5555
  export SELLBIRD_DASHBOARD_URL="${SELLBIRD_DASHBOARD_URL:-http://127.0.0.1:5565}"
  unset SELLBIRD_HOST_HEADER
  [ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}" ] || log "sellbird: CLAUDE_CODE_OAUTH_TOKEN is not set - it cannot write emails until it is"
}

stop_sellbird() {
  [ -n "$SELLBIRD_PID" ] || return 0
  kill -TERM "$SELLBIRD_PID" 2>/dev/null || true
  for pid in $(ps -o pid,user 2>/dev/null | awk 'NR > 1 && $2 == "sellbird" { print $1 }'); do
    kill -TERM "$pid" 2>/dev/null || true
  done
  SELLBIRD_PID=
}

# Stopped before the API was up: still waiting for the volume, or migrating.
early_exit() {
  log "stopping before the API started"
  [ -z "$WAIT_PID" ] || kill "$WAIT_PID" 2>/dev/null || true
  stop_standby
  stop_sellbird
  stop_postgres
  exit 0
}
trap early_exit TERM INT

if [ "$EMBEDDED" = "1" ]; then
  detect_storage
  start_postgres
else
  log "using the database from ${DATABASE_URL:+DATABASE_URL}${DATABASE_URL:-PGHOST=$PGHOST}"
fi
export EMBEDDED_PG="$EMBEDDED"

# Migrations every boot, seed only into an empty database.
su-exec node node scripts/bootstrap-db.js

start_sellbird

log "starting the API on :$PORT"
su-exec node "$@" &
APP_PID=$!

shutdown() {
  kill -TERM "$APP_PID" 2>/dev/null || true
  wait "$APP_PID" 2>/dev/null || true
  stop_sellbird
  stop_postgres
  exit 0
}
trap shutdown TERM INT

set +e
wait "$APP_PID"
STATUS=$?
set -e
stop_sellbird
stop_postgres
exit "$STATUS"
