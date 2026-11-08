#!/bin/bash
# setup_stack.sh: install what the local test stack needs on a fresh Ubuntu 24.04 machine (GitHub runner).
# Postgres 17 (same major version as the live Supabase database), PostgREST 12.2.3, Deno 2.1.4, Chromium for Playwright.
# Versions are exact so every run tests against the same thing. Free sources only: apt.postgresql.org, GitHub releases, PyPI.
set -euo pipefail
PG_MAJOR="${PG_MAJOR:-17}"; PGRST_VERSION="${PGRST_VERSION:-12.2.3}"; DENO_VERSION="${DENO_VERSION:-2.1.4}"
if ! [ -x "/usr/lib/postgresql/$PG_MAJOR/bin/pg_ctl" ]; then
  sudo apt-get install -y -qq postgresql-common > /dev/null
  sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y > /dev/null
  sudo apt-get install -y -qq "postgresql-$PG_MAJOR" "postgresql-client-$PG_MAJOR" > /dev/null
fi
sudo systemctl stop postgresql 2>/dev/null || true   # the packaged server isn't used; the tests start their own on a socket
if ! [ -x /tmp/pgrst/postgrest ]; then
  mkdir -p /tmp/pgrst
  curl -fsSL "https://github.com/PostgREST/postgrest/releases/download/v$PGRST_VERSION/postgrest-v$PGRST_VERSION-linux-static-x64.tar.xz" | tar -xJ -C /tmp/pgrst
fi
if ! command -v deno > /dev/null; then
  curl -fsSL -o /tmp/deno.zip "https://github.com/denoland/deno/releases/download/v$DENO_VERSION/deno-x86_64-unknown-linux-gnu.zip"
  sudo unzip -oq /tmp/deno.zip -d /usr/local/bin && rm /tmp/deno.zip
fi
python3 -m playwright install --with-deps chromium > /dev/null
echo "Stack tools: $(/usr/lib/postgresql/$PG_MAJOR/bin/postgres --version), $(/tmp/pgrst/postgrest --version | head -1), $(deno --version | head -1)"
