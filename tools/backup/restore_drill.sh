#!/bin/bash
# restore_drill.sh: prove a backup restores. Restores into throwaway databases on the LOCAL test Postgres (never production),
# then checks every table came back with its rows and that the marketplace answers a visitor's query.
#   BACKUP_PASSPHRASE=<passphrase if encrypted>  bash tools/backup/restore_drill.sh <backup dir>
# Needs the local Postgres from tests/stack/fresh.sh (socket /var/tmp/saazpg, port 5433) with the same or newer major version.
set -euo pipefail
B="${1:?Usage: restore_drill.sh <backup dir>}"; HERE="$(cd "$(dirname "$0")" && pwd)"; STUB="$HERE/../../tests/stack/stub.sql"
P="psql -h /var/tmp/saazpg -p 5433 -U postgres -X -q"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
(cd "$B" && sha256sum -c --quiet SHA256SUMS) || { echo "Checksums don't match: the backup is damaged."; exit 1; }
for f in app.dump auth.dump counts.tsv; do
  if [ -f "$B/$f.gpg" ]; then
    : "${BACKUP_PASSPHRASE:?The backup is encrypted: set BACKUP_PASSPHRASE}"
    gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 -d -o "$W/$f" "$B/$f.gpg" 3<<<"$BACKUP_PASSPHRASE"
  else cp "$B/$f" "$W/$f"; fi
done
$P -c "drop database if exists restore_drill with (force)" -c "create database restore_drill" 2>/dev/null
# Same order as a real recovery into a new Supabase project: accounts first (the app's tables point at auth.users), then the app
$P -d restore_drill -c "create schema auth; create schema storage"
# Accounts in two steps: tables, rows, keys and indexes now; their triggers and policies after the app (they call app functions)
pg_restore -l "$W/auth.dump" | grep -vE " (TRIGGER|POLICY|ROW SECURITY) " > "$W/auth.first"; pg_restore -l "$W/auth.dump" | grep -E " (TRIGGER|POLICY|ROW SECURITY) " > "$W/auth.last" || true
pg_restore -h /var/tmp/saazpg -p 5433 -U postgres -d restore_drill --no-owner --no-privileges -L "$W/auth.first" "$W/auth.dump" 2> "$W/auth.err" || true
$P -d restore_drill -v ON_ERROR_STOP=1 -f "$HERE/drill_prelude.sql" > /dev/null 2>&1
pg_restore -h /var/tmp/saazpg -p 5433 -U postgres -d restore_drill --no-owner --no-privileges "$W/app.dump" 2> "$W/app.err" || true
pg_restore -h /var/tmp/saazpg -p 5433 -U postgres -d restore_drill --no-owner --no-privileges -L "$W/auth.last" "$W/auth.dump" 2>> "$W/auth.err" || true
python3 - "$W" <<'PY'
import subprocess, sys
W = sys.argv[1]; bad = []
def q(db, s): return subprocess.run(["psql", "-h", "/var/tmp/saazpg", "-p", "5433", "-U", "postgres", "-d", db, "-XAtc", s], capture_output=True, text=True)
want = dict(l.split("\t") for l in open(f"{W}/counts.tsv").read().splitlines() if l)
SHAPE = {"#policies": "select count(*) from pg_policies where schemaname in ('public','build')",
  "#triggers": "select count(*) from pg_trigger g join pg_class c on c.oid = g.tgrelid join pg_namespace n on n.oid = c.relnamespace where not g.tgisinternal and n.nspname in ('public','build')",
  "#functions": "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','build')",
  "#links": "select count(*) from pg_constraint c join pg_namespace n on n.oid = c.connamespace where n.nspname in ('public','build') and c.contype = 'f'"}
for t, n in sorted(want.items()):
    r = q("restore_drill", SHAPE.get(t) or f"select count(*) from {t}")
    got = int(r.stdout.strip()) if r.returncode == 0 and r.stdout.strip().isdigit() else None
    if got is None: bad.append(f"{t}: missing after restore ({r.stderr.strip()[:120]})")
    elif got < int(n): bad.append(f"{t}: {got} back of {n}")
errs = [l for f in ("auth.err", "app.err") for l in open(f"{W}/{f}").read().splitlines() if "error:" in l.lower()]
# Supabase's own storage internals (its trigger functions, prefixes table) aren't in the backup: a new Supabase project has them.
# Errors that only name those are expected here and listed for information; everything else fails the drill.
storage_internal = [e for e in errs if "storage." in e and "does not exist" in e]
errs = [e for e in errs if e not in storage_internal]
# Errors that only mean the stand-in already has the object (the schema, an extension) are expected; anything else is shown
unexpected = [e for e in errs if not any(x in e for x in ("already exists", "must be owner of extension", "extension \"", "schema \"public\""))]
fk = q("restore_drill", "select count(*) from pg_constraint c join pg_namespace n on n.oid = c.connamespace where n.nspname = 'public' and c.contype = 'f'").stdout.strip()
r = q("restore_drill", "set role anon; select count(*) >= 0 from public.browse_listings()")
smoke = r.returncode == 0
print(f"Restore drill: {len([k for k in want if not k.startswith('#')])} tables and {len([k for k in want if k.startswith('#')])} shape counts checked, {len(bad)} problems, {fk} links between tables restored, {len(errs)} restore messages ({len(unexpected)} unexpected), visitor query {'works' if smoke else 'FAILED: ' + r.stderr.strip()[:200]}")
for b in bad + unexpected[:20]: print("  " + b)
for e in storage_internal[:10]: print("  expected (Supabase storage internals): " + e.split("ERROR:")[-1].strip())
sys.exit(1 if bad or unexpected or not smoke else 0)
PY
