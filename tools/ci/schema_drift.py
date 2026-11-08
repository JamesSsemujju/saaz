"""Schema drift: does the live database match the repo's database parts? Read-only on both sides.
Compares the live database (DB_URL) with a fresh local database built from every supabase/marketplace_*.sql part that the tests
apply (tests/stack/fresh.sh). Reports functions whose code differs, functions, tables, columns and row-security rules that exist
on one side only. Typical reasons: a part written but not run live yet (expected until James runs it), or a change made by hand
in the dashboard (never expected: it has no test).
  DB_URL=<Session pooler string> python3 tools/ci/schema_drift.py
Function code is compared without comments and spacing: the live copies have their -- comments stripped (seen 8 Nov 2026:
12 functions differed only by comments), so only real code changes count.
Exit 1 when anything differs that isn't listed in tools/ci/drift_expected.txt (one name per line, # for comments)."""
import json, os, pathlib, subprocess, sys

LOCAL = "postgresql://postgres@/sb?host=/var/tmp/saazpg&port=5433"
Q = r"""select json_build_object(
  'functions', (select json_object_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', md5(regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '\s+', '', 'g')))
                from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','build') and p.prokind = 'f'),
  'columns', (select json_object_agg(c.table_schema || '.' || c.table_name || '.' || c.column_name, c.data_type)
              from information_schema.columns c where c.table_schema in ('public','build')),
  'policies', (select json_object_agg(schemaname || '.' || tablename || ': ' || policyname, cmd) from pg_policies where schemaname in ('public','build')),
  'rls', (select json_object_agg(n.nspname || '.' || c.relname, c.relrowsecurity) from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname in ('public','build') and c.relkind = 'r'))"""

def snap(url):
    r = subprocess.run(["psql", url, "-XAtc", Q], capture_output=True, text=True, timeout=120)
    if r.returncode: sys.exit(f"Could not read {'the live' if url != LOCAL else 'the local'} database: {r.stderr.strip()[:300]}")
    return {k: v or {} for k, v in json.loads(r.stdout).items()}

live_url = os.environ.get("DB_URL") or sys.exit("Set DB_URL (read-only use).")
live, repo = snap(live_url), snap(LOCAL)
exp_file = pathlib.Path(__file__).with_name("drift_expected.txt")
expected = {l.split("#")[0].strip() for l in exp_file.read_text().splitlines()} - {""} if exp_file.exists() else set()
lines, unexpected = [], 0
for kind in ("functions", "columns", "policies", "rls"):
    L, R = live[kind], repo[kind]
    for k in sorted(set(L) | set(R)):
        if k in L and k in R and L[k] == R[k]: continue
        what = ("only in the repo (not run live yet?)" if k not in L else "only live (made by hand? no test covers it)" if k not in R
                else "code differs between live and repo" if kind == "functions" else f"live {L[k]}, repo {R[k]}")
        ok = k in expected
        unexpected += not ok
        lines.append(f"{'expected ' if ok else 'DRIFT    '} {kind[:-1] if kind != 'rls' else 'row security'} {k}: {what}")
print("\n".join(lines) if lines else "No drift: the live database matches the repo's parts.")
print(f"\nSchema drift: {len(lines)} differences, {unexpected} unexpected.")
if os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as g:
        g.write(f"### Schema drift: {len(lines)} differences, {unexpected} unexpected\n\n```\n" + "\n".join(lines[:200]) + "\n```\n")
sys.exit(1 if unexpected else 0)
