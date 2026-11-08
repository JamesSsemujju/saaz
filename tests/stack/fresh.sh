#!/bin/bash
# fresh.sh: start whatever part of the local stack is down, then give the next suite a fresh database.
# Postgres (socket /var/tmp/saazpg, port 5433), the Supabase stand-in (54321), PostgREST (54330), the site (8777).
# Works on a laptop, in this workspace and on a GitHub runner. Settings (all optional):
#   SAAZ_TEST  folder with the stack files and srv/ (default: this folder)
#   SAAZ_REPO  the repo (default: two folders up)
#   PG_BIN     folder with pg_ctl (default: the newest /usr/lib/postgresql/*/bin)
#   PGDATA     cluster folder (default /var/tmp/pgdata; made on first run)
#   PGRST      PostgREST binary (default /tmp/pgrst/postgrest)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
T="${SAAZ_TEST:-$HERE}"; R="${SAAZ_REPO:-$(cd "$HERE/../.." && pwd)}"
# The stack folder always gets this commit's stand-ins (fakesb.py, stub.sql, reset.sh), never stale copies
if [ "$(cd "$T" 2>/dev/null && pwd)" != "$HERE" ]; then mkdir -p "$T"; cp "$HERE"/*.py "$HERE"/*.sql "$HERE"/*.conf "$HERE"/*.sh "$T"/; fi
PG_BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
PGDATA="${PGDATA:-/var/tmp/pgdata}"; PGRST="${PGRST:-/tmp/pgrst/postgrest}"; SOCK=/var/tmp/saazpg
as_pg() { if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
pg_up() { psql -h $SOCK -p 5433 -U postgres -tAc "select 1" >/dev/null 2>&1; }

if ! pg_up; then
  mkdir -p $SOCK; [ "$(id -u)" = 0 ] && chown postgres $SOCK
  if [ ! -f "$PGDATA/PG_VERSION" ]; then
    mkdir -p "$PGDATA"; [ "$(id -u)" = 0 ] && chown postgres "$PGDATA"
    as_pg "$PG_BIN/initdb -D $PGDATA -U postgres -A trust -E UTF8 --locale=C.UTF-8 >/dev/null"
  fi
  rm -f "$PGDATA/postmaster.pid"
  as_pg "$PG_BIN/pg_ctl -D $PGDATA -o '-k $SOCK -p 5433 -c listen_addresses=' -l /var/tmp/pg.log -w start >/dev/null"
fi
pg_up || { echo "Postgres did not start. See /var/tmp/pg.log"; exit 1; }

# (Re)start the Supabase stand-in when it is down or its code changed since it started
if pgrep -f "python3 fakesb.py" >/dev/null && [ -f "$T/.fakesb.sum" ] && [ "$(cat "$T/.fakesb.sum")" = "$(md5sum < "$T/fakesb.py")" ]; then :; else
  pkill -f "python3 fakesb.py" 2>/dev/null || true; sleep 0.3; md5sum < "$T/fakesb.py" > "$T/.fakesb.sum"
  (cd "$T" && setsid nohup python3 fakesb.py > fakesb.log 2>&1 &); fi
pgrep -f "http.server 8777" >/dev/null || { mkdir -p "$T/srv"; (cd "$T/srv" && setsid nohup python3 -m http.server 8777 --bind 127.0.0.1 > /dev/null 2>&1 &); }

# Fresh database with every part, fresh PostgREST (it caches the schema), empty photo store
# reset.sh's exit code is grep's (1 when a part prints nothing), so success is judged by its output: no ERROR, and the last part's table exists
(cd "$T" && SAAZ_TEST="$T" SAAZ_REPO="$R" timeout 180 bash "$HERE/reset.sh") > /tmp/saaz-reset.log 2>&1 || true
if grep -q "ERROR\|FATAL\|could not" /tmp/saaz-reset.log || ! psql -h $SOCK -p 5433 -U postgres -d sb -tAc "select to_regclass('public.listings')" | grep -q listings; then echo "A database part failed to apply:"; grep -B2 -A3 "ERROR" /tmp/saaz-reset.log | head -40; exit 1; fi
pkill -x postgrest 2>/dev/null || true; sleep 0.5
(cd "$T" && setsid nohup "$PGRST" "$HERE/pgrst.conf" > pgrst.log 2>&1 &)
rm -rf "$T/storage"/*
# Ready means a 200, not just an answer: PostgREST answers 503 while it is still loading the schema (CI run #12, 9 Nov 2026:
# browser_perf_test's first API call got that 503). Up to 30 seconds.
for _ in $(seq 1 120); do curl -sf -o /dev/null http://127.0.0.1:54330/ && curl -sf -o /dev/null http://127.0.0.1:54321/auth/v1/health && exit 0; sleep 0.25; done
echo "PostgREST or the Supabase stand-in did not answer. See $T/pgrst.log and $T/fakesb.log"; exit 1
