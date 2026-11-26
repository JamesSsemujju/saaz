#!/bin/bash
# static.sh: the fast gate. No database, no browser. Runs in CI on every change and in ship.sh before anything is pushed.
# Each step prints one line. Any failure stops the gate with a non-zero exit.
#   bash tools/ci/static.sh            all steps
#   SKIP_AUDIT=1 bash tools/ci/static.sh   skip the two vulnerability audits (they need the internet)
set -uo pipefail
cd "$(dirname "$0")/../.."
FAIL=0
step() { local name="$1"; shift; local out; if out=$("$@" 2>&1); then echo "PASS  $name${out:+: $(echo "$out" | tail -1)}"; else echo "FAIL  $name"; echo "$out" | tail -40 | sed 's/^/      /'; FAIL=1; fi; }
DENO="${DENO:-$(command -v deno || echo /tmp/denobin/deno)}"; export NO_COLOR=1

# 1. Dependencies: exact versions, lockfile in step with package.json
step "Python packages pinned exactly" bash -c '! grep -vE "^\s*(#|$)" tests/requirements.txt | grep -vE "^[A-Za-z0-9_.-]+==[0-9][^ ]*$"'
step "npm lockfile matches package.json" bash -c 'cd tests/unit && npm ci --ignore-scripts --no-audit --no-fund --silent && echo "npm ci ok"'
step "vendored code matches its pinned versions" python3 tools/ci/vendor_check.py

# 2. Lint and types
step "Python lint (ruff: real errors only)" ruff check .
step "browser scripts parse" bash -c 'for f in src/scripts/*.js; do node --check "$f" || exit 1; done; echo "$(ls src/scripts/*.js | wc -l) files"'
step "browser scripts lint (deno lint, bug rules)" "$DENO" lint -q src/scripts --ignore=src/scripts/supabase.js,src/scripts/qrcode.min.js \
     --rules-exclude=no-var,no-inner-declarations,no-window,no-window-prefix,no-empty,no-unused-vars
step "Edge Functions lint" "$DENO" lint -q supabase/functions
step "Edge Functions type check" bash -c "for f in supabase/functions/*/index.ts; do \"$DENO\" check -q \"\$f\" || exit 1; done; echo typed"

step "GitHub workflows lint (actionlint)" bash -c "actionlint -shellcheck= .github/workflows/*.yml && echo \"\$(ls .github/workflows/*.yml | wc -l) workflows\""
step "SLO and manifest arithmetic" bash -c "python3 tools/ci/slo_report.py --self-test && python3 tools/ci/manifest.py --self-test | tail -1"
step "CodeQL SARIF gate" python3 tools/ci/sarif_gate.py --self-test

# 3. Every database part is applied by the test database, or listed here with the reason it isn't
step "every database part is tested" python3 - <<'EOF'
import pathlib, re, sys
parts = {p.stem.replace("marketplace_", "") for p in pathlib.Path("supabase").glob("marketplace_*.sql")}
applied = set(re.search(r"for f in ([^;]+); do", pathlib.Path("tests/stack/reset.sh").read_text()).group(1).split())
EXEMPT = {  # part: why the test database doesn't apply it
  "10b_pin_admin_authenticator": "pins one live admin's authenticator by email; live data, run by hand",
  "12_rollback_require_user": "emergency rollback for part 12, not a forward change",
  "20_photo_owner": "db_photo_owner_test applies it inside its own transaction",
  "24b_send_outbox_schedule": "needs pg_cron and pg_net, which the local Postgres lacks",
  "run_in_sql_editor_2026-10-17": "old bundle of parts 1 to 6", "run_in_sql_editor_2026-10-17b": "old bundle of parts 7 and 8",
  "run_in_sql_editor_2026-10-18": "old bundle of parts 9 and 10"}
missing = sorted(parts - applied - set(EXEMPT)); ghost = sorted(applied - parts)
if missing or ghost: sys.exit(f"Not applied by tests/stack/reset.sh: {missing}. Listed there but no file: {ghost}")
print(f"{len(applied)} parts applied, {len(EXEMPT)} exempt with a reason")
EOF

# 4. Security
step "no secrets in the repository" python3 tools/ci/secret_scan.py
step "vibe security audit patterns (secrets, weak hashing, injection, CORS, redirects, debug logs, error leaks, test keys, gitignore)" bash -c "python3 tools/ci/vibe_audit.py --self-test >/dev/null && python3 tools/ci/vibe_audit.py"
step "sleep ratchet (no test file gains a hard-coded wait) and quarantine rules" bash -c "python3 tools/ci/sleep_ratchet.py && python3 tests/run_suites.py --self-test"
if [ -z "${SKIP_AUDIT:-}" ]; then
  step "Python packages: no known vulnerabilities" pip-audit -r tests/requirements.txt --progress-spinner off
  step "npm and vendored code: no known vulnerabilities" bash -c 'cd tests/unit && npm audit --audit-level=low'
else echo "SKIP  vulnerability audits (SKIP_AUDIT set). CI always runs them."; fi

# 5. Unit tests (no stack needed)
step "unit tests: browser helpers" node --test "tests/unit/*.test.mjs"
step "unit tests: Edge Functions" "$DENO" test -q --allow-env --allow-read tests/unit_edge/

# 6. Production build: builds, every internal link resolves, layout tokens, security policy on every page
step "production build" python3 build.py
step "build output is committed (docs/ matches src/)" bash -c 'if [ -d .git ] && [ -z "${SAAZ_SKIP_DOCS_DIFF:-}" ]; then git diff --quiet -- docs ":!docs/assets/config.js" ":!docs/preview/assets/config.js" || { git diff --stat -- docs | tail -5; echo "docs/ differs from a fresh build: run python3 build.py and commit docs/"; exit 1; }; fi; echo "in step"'
step "Cloudflare build (wrangler.jsonc, base /)" python3 tools/ci/cloudflare_check.py
step "no stylesheet takes another's class names" python3 tools/ci/css_names.py
step "weight budgets" python3 tools/ci/budgets.py
step "security policy on every page" bash -c 'n=0; for f in $(find docs -name "*.html"); do grep -q "Content-Security-Policy" "$f" || { echo "no CSP: $f"; exit 1; }; n=$((n+1)); done; echo "$n pages"'

step "live check URL handling" python3 tools/ci/live_check.py --self-test
step "email templates link to production" python3 tools/make_email_templates.py --check

if [ $FAIL = 0 ]; then echo "Static gate passed."; else echo "Static gate FAILED. Fix the lines marked FAIL."; fi
exit $FAIL
