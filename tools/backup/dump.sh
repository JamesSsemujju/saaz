#!/bin/bash
# dump.sh: take a logical backup of the Saaz database. Used nightly by .github/workflows/backup.yml; James can run it too.
#   DB_URL=<Supabase "Session pooler" connection string>  BACKUP_PASSPHRASE=<long passphrase>  bash tools/backup/dump.sh <out dir>
# Never paste the connection string into a chat or a file in the repo. In CI it comes from the repository secret SUPABASE_DB_URL.
# Makes in <out dir>: app.dump (schemas public and build: tables, data, functions, policies), auth.dump (accounts: auth.users,
# auth.identities, and storage.objects, the photo records), counts.tsv (rows per table when the dump started), manifest.txt.
# With BACKUP_PASSPHRASE set, the dumps are encrypted (AES-256, gpg) and the plain files deleted.
# Not in here: the photo files themselves (Supabase Storage keeps them outside the database; see the engineering standard, Backups).
set -euo pipefail
: "${DB_URL:?Set DB_URL (the Session pooler connection string). Never commit it.}"
OUT="${1:?Usage: dump.sh <out dir>}"; mkdir -p "$OUT"
export PGCONNECT_TIMEOUT=20
psql "$DB_URL" -v ON_ERROR_STOP=1 -XAtF $'\t' -c "
  select n.nspname || '.' || c.relname, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind = 'r' and (n.nspname in ('public','build') or (n.nspname, c.relname) in (('auth','users'),('auth','identities'),('storage','buckets'),('storage','objects')))
  order by 1" > "$OUT/counts.tsv"
# The shape too, so the drill can prove nothing was lost on the way back: rules (policies), triggers, functions, links between tables
psql "$DB_URL" -v ON_ERROR_STOP=1 -XAtF $'\t' -c "
  select '#policies', count(*)::text from pg_policies where schemaname in ('public','build') union all
  select '#triggers', count(*)::text from pg_trigger g join pg_class c on c.oid = g.tgrelid join pg_namespace n on n.oid = c.relnamespace where not g.tgisinternal and n.nspname in ('public','build') union all
  select '#functions', count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','build') union all
  select '#links', count(*)::text from pg_constraint c join pg_namespace n on n.oid = c.connamespace where n.nspname in ('public','build') and c.contype = 'f'" >> "$OUT/counts.tsv"
pg_dump "$DB_URL" -Fc --no-owner --no-privileges -n public -n build -f "$OUT/app.dump"
pg_dump "$DB_URL" -Fc --no-owner --no-privileges -t auth.users -t auth.identities -t storage.buckets -t storage.objects -f "$OUT/auth.dump"
{ echo "taken_utc=$(date -u +%FT%TZ)"; echo "server=$(psql "$DB_URL" -XAtc 'show server_version')"; echo "pg_dump=$(pg_dump --version)";
  echo "tables=$(wc -l < "$OUT/counts.tsv")"; } > "$OUT/manifest.txt"
if [ -n "${BACKUP_PASSPHRASE:-}" ]; then
  for f in app.dump auth.dump counts.tsv; do
    gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 3 --symmetric --cipher-algo AES256 -o "$OUT/$f.gpg" "$OUT/$f" 3<<<"$BACKUP_PASSPHRASE"
    rm -f "$OUT/$f"
  done
fi
(cd "$OUT" && sha256sum ./* > SHA256SUMS)
echo "Backup in $OUT: $(ls "$OUT" | tr '\n' ' ')"
