# Saaz engineering standard

8 Nov 2026. Permanent. Applies to every change to Saaz, by James, Allan or any AI agent. CLAUDE.md points here.

Goal: change Saaz confidently. Every change is checked by machines before it reaches people, a bug gets a test so it can't come back, a release can be rolled back in a minute, and the data can be restored.

Labels: Certain (checked, source named), Likely, Guess.

## 1. Where Saaz stood on 8 Nov 2026 (before this change)

| Area | Found | Source |
|---|---|---|
| Tests | 47 test files plus audits and studies: database rules, API over HTTP, Edge Functions in Deno, browser journeys at phone and laptop widths, pentest, scale study. Strong. All run by hand on the local stack | tests/README.md (Certain) |
| CI/CD | None. No `.github/` folder. `ship.sh` builds and pushes straight to `main`; GitHub Pages publishes whatever is pushed | tools/ship.sh, repo (Certain) |
| Unit tests | None for browser code or Edge Function logic | repo (Certain) |
| Lint, types | None automated. First lint run found 15 issues, one a real crash (`os` missing in browser_csp_test.py) | ruff, 8 Nov (Certain) |
| Dependencies | No pinned Python versions, no lockfile. Pillow 12.3.0 had 39 known vulnerabilities (used by tools and tests only, not the site) | pip-audit, 8 Nov (Certain) |
| Security scanning | Manual pentests (7 Nov) and Supabase advisor checks. No secret scan, no dependency audit | project-docs (Certain) |
| Monitoring | None. Nobody is told if the site or database goes down | (Certain) |
| Client errors | Shown to the person and printed to the browser console only. Not collected anywhere | app-core.js S.friendly (Certain) |
| Backups | None. The Supabase organisation is on the Free plan, which has no automatic backups | Supabase connector `get_organization` plan "free"; Supabase docs, Database Backups (Certain) |
| Photos | Not in any backup (Storage files sit outside the database) | Supabase docs (Certain) |
| Rollback | Only by hand with git | (Certain) |
| Environments | Local stack (tests) and live. No staging | (Certain) |
| Live database vs repo | Matches exactly: 216 functions (code compared without comments), 488 columns, 27 row-security rules. Part 29 is live | read-only queries, 8 Nov 06:00 UTC (Certain) |
| Live Edge Functions vs repo | Behind. `ask-saaz` live is version 1 from 7 Nov, before the pentest fix: it still trusts the first forwarded address, so someone can dodge the Ask Saaz caps (cost risk). `invite-user` live imports `supabase-js@2` unpinned and allows any origin | Supabase connector `get_edge_function` (Certain) |
| Postgres version | Local tests on 16, live on 17.11 | `get_project`, psql (Certain) |
| Performance | Scale study: the car list downloads every live car; slow past about 1,000 cars | Saaz_ScaleStudy_2026-11-05.md (Certain) |
| Advisor | Leaked password protection off. 3 report helpers without fixed search_path (on purpose, part 21). Definer functions callable by visitors: all 29 are on the agreed list in db_security_test | Supabase advisor, 8 Nov (Certain) |

## 2. What is in place now

```
push / pull request ──► CI (.github/workflows/ci.yml)
                          1. Static gate (tools/ci/static.sh, ~3 min)
                             pinned packages, npm lockfile, vendored versions, ruff, JS parse + deno lint,
                             Edge Function lint + type check, workflow lint, every DB part tested, secret scan,
                             pip-audit + npm audit, unit tests (node + deno), production build + link check,
                             docs/ matches src/, weight budgets, security policy on every page
                          2. Build once: the site from this commit, stamped, with a manifest of every file's sha256
                             (artifact "site", kept 90 days)
                          3. Six test groups in parallel on Postgres 17 (tests/run_suites.py)
                             db · edge · browser-a · browser-b · browser-c · audit (perf + overflow)
main passes CI ──────► Deploy (.github/workflows/deploy.yml)
                          download that run's "site" → manifest check (same commit, no file changed)
                          → GitHub Pages (optional approval) → live check: that stamp, pages, assets, HTTPS, database
push / weekly ───────► CodeQL (codeql.yml): JS/TS, Python and workflow security scan → Security tab
weekly ──────────────► Dependabot: one pull request per ecosystem with updates; CI runs on each
every 30 minutes ────► Monitor (monitor.yml): the live check, with timings. A failure emails James
every Monday ────────► SLO report (slo.yml): availability vs 99.5%, error budget, deploys, change failure rate,
                          lead time, time to restore, all from GitHub's run history
every night ─────────► Backup (backup.yml): encrypted dump → kept 30 days → restore drill → schema drift
```

Full run in this workspace, 8 Nov 2026: 63 suite runs, 2,342 checks, 0 failed, 37 minutes (plus the overflow audit: 0 problems). Two suites needed fixing on the way: `browser_custom_audience_test` read a result after a fixed 1.3 s wait and failed now and then on a busy machine (now waits for the result), and `text_overflow_audit` needs the flow's accounts (now prepared first). The static gate passes; locally the docs/ check is skipped because this copy's git history is older than the files.

`ship.sh` runs a quick gate first (build, budgets, secrets, vendored versions; needs only python3) and refuses to commit if it fails.

Everything is free: GitHub Actions, GitHub Pages, apt.postgresql.org, PyPI, npm. No new paid service.

First run on GitHub, 8 Nov 2026: failed before any check, while installing. The pip package `actionlint-py` has no ready-made build, so installing it downloads actionlint from GitHub, and that download timed out (HTTP 504). Fixed at the cause: CI now gets every outside tool (deno, actionlint, PostgREST) through `tools/ci/fetch.sh`, which retries and checks a pinned checksum, and pip installs only ready-made builds (`PIP_ONLY_BINARY`). GitHub's own actions were moved to their Node 24 versions (checkout v5, setup-python v6, setup-node v5; Likely, confirmed only when the next run starts them).

Second run: the static gate and the database and Edge Function groups passed on GitHub, on Postgres 17 like live (Certain). The four browser groups stopped before any test: the site copy step expected a folder that only existed on the machine the tests were written on, and the log upload refused a folder path with "..". Both fixed; the site copy was reproduced and checked from an empty folder, as on a new machine.

CI run #12 (9 Nov 2026, first push with build once): every group passed except audit, where browser_perf_test crashed on its first API call with HTTP 503. PostgREST answers 503 while it is still loading the schema, and `fresh.sh` counted any answer as ready. It now waits for a 200 from PostgREST and from the sign-in stand-in (up to 30 s). Not a slowdown and no budget changed.

CodeQL, first scan (9 Nov 2026): 10 findings on main, all fixed with a test each. Real in shipped code: app-core.js kept a cache keyed by the address bar in a plain object, so "#__proto__" could reach an object's prototype (now a Map); app-guide.js built a regex from a car make (now plain text search; a make with brackets left part of itself in the model). build.py found inline scripts with a regex (now an HTML parser; the security policy it produces is byte-identical). In test code only: the local Supabase stand-in turned request paths into file paths and REST URLs unchecked (now kept inside its store and refused otherwise; api_security_test checks both); db_security_test printed planted private values when a check failed (now redacted); browser_csp_test matched a host by substring (now the parsed host).

## 3. Standing rules for every change

1. Read the existing code and what depends on it before changing it.
2. Write down the business rule being changed (in the part's header, the function's comment or the doc).
3. Make the change.
4. Unit tests for logic: `tests/unit/*.test.mjs` (browser helpers, jsdom) and `tests/unit_edge/` (Edge Function logic, Deno).
5. Integration tests where parts meet: `tests/db_*` (database rules as each role), `tests/api_*` (over HTTP), `tests/edge_*`.
6. Browser tests when a journey changes: `tests/browser_*`, at 390 and 1280 px. Check the data in the database, not just the screen.
7. Run the related suites: `python3 tests/run_suites.py --only <words>`; before handing over, `--all`.
8. Run the static gate: `bash tools/ci/static.sh`.
9. Fix every failure. A change is not done while anything is red.
10. Say what could not be checked and why, with its risk.

Test first (30 Nov 2026, from Matt Pocock's `tdd` skill, mattpocock/skills; James approved in a live chat):
- Agree the test points first. Before writing a test, list the public places it will watch (a database function called as a role, the API over HTTP, the page at 390 and 1280), each with one line on what it catches and what it misses. For a Build Assistant task they go in the acknowledged note; James can object before work starts. Never test private helpers or internal steps.
- Red first, for features as well as bugs. Every new test is seen failing on the old code (or before the change) and the report says so. A test that has never failed proves nothing.
- One behaviour at a time: one test, the least code that passes it, run it, then the next behaviour. Not all the tests first, not all the code first. Tidying waits for the review step (thermo-nuclear review before the zip).
- Expected values come from the spec or a worked example written as a literal (for example "UGX 128,000,000 (128 million)"), never recomputed the way the code computes them.
- Use the words in `project-docs/Saaz_Glossary_2026-11-30.md` (the glossary) for test names and messages.
Rule 6 above still holds: browser tests also check the data in the database. Matt Pocock's skill prefers checking through the app only; Saaz keeps both because the database is the source of truth for every rule.

Bugs: every fix comes with a test that fails on the old code and passes on the new one, dated in a comment. Then search for the same mistake elsewhere and fix those too (examples on 8 Nov: `inspChip` didn't escape its class like `chip` did; `clean()` kept a blank filter; the SQL side already handled it).

Security changes: include a test that proves the wrong person is refused (database or API level, never only the page).

Database changes: a new `supabase/marketplace_NN_*.sql` part, safe to run twice, added to `tests/stack/reset.sh`. The gate fails if a part isn't applied by the tests or listed with a reason. James runs it in the SQL Editor after review; nothing else writes to live.

No new abstraction or refactor unless the change needs it.

## 4. Tests

### Layers

| Layer | Where | Runs |
|---|---|---|
| Unit | tests/unit (node --test + jsdom), tests/unit_edge (deno test) | Static gate |
| Database rules | tests/db_* | CI db |
| API over HTTP | tests/api_*, tests/pentest_test.py | CI db |
| Edge Functions | tests/edge_* (Deno, stand-ins for Anthropic and Africa's Talking) | CI edge |
| Browser journeys | tests/browser_*, demo_journey.py | CI browser-a/b/c |
| Performance | tests/browser_perf_test.py, db_reports_speed_test.py, budgets.py | CI audit, db, static |
| Recovery | tools/backup/restore_drill.sh | Nightly |

### Critical journeys and where they are proved

| Journey | Suites |
|---|---|
| Seller sign-up and sign-in | browser_sell_test, browser_flow_test |
| Listing submitted | browser_sell_test, browser_flow_test, db_marketplace_test |
| Admin review and approval | browser_flow_test, browser_open_market_test, db_admin_listings_test |
| Approved car appears for buyers | browser_flow_test, browser_open_market_test |
| Buyer views a car, offers, deals | browser_flow_test, demo_journey, browser_ask_saaz_test |
| Inspection requested and assigned | db_inspections_test, browser_flow_test, browser_open_market_test |
| Inspector completes the inspection | browser_flow_test, demo_journey |
| Report generated and opened by the right people | db_inspections_test, db_marketplace_test, browser_flow_test |
| Each role sees only its own (seller, buyer, inspector, garage, admin) | db_security_test, api_security_test, db_access_test, pentest_test, demo_journey |
| Sign out, expired and revoked sessions, sign-out in another tab | browser_session_test (new) |

### Not covered by automation (and the risk)

- Real email delivery and real Supabase Auth. The stack uses a stand-in. Risk: an Auth setting change breaks sign-up unseen. Check after each Auth change by signing up on the live site.
- Real Storage policies. Stand-in table with Supabase's columns. Risk: low; the policies are the same SQL.
- Real Anthropic and Africa's Talking APIs. Stand-ins check the request shape. Risk: an API change; the live check confirms Ask Saaz is deployed but never asks it (it costs money).
- Visual changes. Failing browser tests save screenshots in CI; there is no pixel-by-pixel baseline yet (next steps).
- Postgres 17 locally: this workspace can only run 16. CI runs 17 like live. Until the first CI run passes, 17 is unproved (Likely fine: no version-specific SQL found).

### CI at scale: clones, waiting, required checks (11 Nov 2026)

Rules from a talk on CI when AI makes many more changes. Where Saaz stood, and what changed.

| Rule | Before (Certain, read in the repo) | Now |
|---|---|---|
| Shallow clones, more history only where needed | Already right: every checkout is depth 1, no job needs history | No change |
| No polling: use job dependencies and completion events | Deploy already waits on CI's completion event (`workflow_run`), suites wait with `needs:`. But Deploy's live check asked the site every 15 s, fixed | `live_check.py` backs off 5, 10, 20, 40, 60 s |
| Back off on rate limits | `fetch.sh` retried every 5 s, fixed. `slo_report.py` stopped at the first 403 or 429 from GitHub's API | `fetch.sh` uses curl's exponential backoff, which honours Retry-After. `slo_report.py` retries 403, 429 and 5xx, waits for Retry-After or the rate-limit reset, else 2, 4, 8... up to 60 s; a 404 fails at once. Self-tested in the static gate |
| Cap concurrency | A newer push to a branch did not cancel the older CI run (only pull requests did); CodeQL had no limit | CI and CodeQL cancel superseded runs on every branch except main. main always finishes, so Deploy has a result for every commit. Flake check runs at most 4 runners |
| Quarantine flaky tests, with an owner and a deadline | Every suite blocked the merge; a flaky one could only be fixed at once or switched off | `QUARANTINE` in `tests/run_suites.py`: owner, deadline (14 days at most) and reason. The suite still runs and shows "quarantined" in the summary, but doesn't block. After the deadline it blocks again. A bad entry blocks. Empty today |
| Prove a test before it is required | No way to run one suite many times | `run_suites.py --repeat N` runs it N times on fresh stacks. The Flake check workflow (by hand) runs it on up to 4 runners at once. Do this for every new browser suite before it joins CI |
| No shared data, hard-coded sleeps or real services | Shared data: each suite gets a fresh database (good). Real services: none, all stand-ins (good). Sleeps: 482 hard-coded waits in 34 test files (bad) | `sleep_ratchet.py` in the static gate: no file may gain one. Replace them with waits for the element, text or response when a file is touched, then `--update` to lower the allowance |

Mistakes Saaz had made (Certain): fixed-interval polling with no backoff in two places, no backoff on the GitHub API, superseded runs not cancelled on branches, no quarantine, and 482 hard-coded waits. The 482 are the largest risk of a flaky required check; they come down file by file, never up.

Found while applying these rules (Certain, reproduced):
- **Shared data in the test stack.** The Supabase stand-in kept changed passwords by email in memory, across suites. A suite that changed a password broke the next run's sign-in for the same email. Now kept by user id, which a fresh database changes. Proved with `--repeat 6`: 12 of 12 runs pass.
- **Fixed waits hid a race.** Removing the sleeps from `browser_auth_protection_test` showed a fast click could land before the form was wired. The test now waits until every form on the page is wired. It went from 34 s to 8 s and lost all 9 of its fixed waits (allowance now 473).
- **Waits must be functions.** Saaz's security policy forbids eval, so `wait_for_function` takes `"() => ..."`, never a bare expression (which fails silently against Saaz pages).

## 5. Performance budgets

| What | Budget | Measured 8 Nov | Where |
|---|---|---|---|
| First visit to the app (gzip) | 110 KB | 95.9 KB | tools/ci/budgets.py |
| Any one Saaz script (gzip) | 25 KB | 21.3 KB max | budgets.py |
| Styles (gzip) | 27 KB | 23 KB | budgets.py |
| Any image / video / page | 200 KB / 700 KB / 30 KB | 159 / 624 / 20 KB | budgets.py |
| Car list API, 500 cars | 250 ms | 39 ms | browser_perf_test |
| Ask Saaz search and catalogue | 120 ms | 3 ms | browser_perf_test |
| Admin, Cars list | 400 ms | 24 ms | browser_perf_test |
| Phone (4x CPU, 6.4 Mbit/s): home shows cars | 4.5 s | 2.4 s | browser_perf_test |
| Phone: Largest Contentful Paint, home | 4.0 s | 2.6 s | browser_perf_test |
| Phone: layout shift | 0.1 | 0.0 | browser_perf_test, browser_continuity_test |
| Phone: Buy cars from a link, 500 cars | 4.5 s | 2.1 s | browser_perf_test |
| Phone: bytes for Buy cars (local, uncompressed) | 1,100 KB | 921 KB | browser_perf_test |
| Admin module switch, slowest | 1.5 s | 31 ms | browser_perf_test |
| Each report, 20,000 cars | 2 s | 1.76 s | db_reports_speed_test |
| Live: any page, asset or API answer | 3 s | not measured here (proxy) | live_check.py |

A budget is raised only on purpose, in the same change, with the reason in the commit. A slowdown is fixed at its cause, not covered with a spinner. Known debt: the car list downloads every car (Scale study); fix before about 1,000 live cars.

## 6. Security in the pipeline

- Secrets: `tools/ci/secret_scan.py` on every change and on the built site. Only a token whose role is `anon` may be committed. Proven to catch a planted service key, Anthropic key and database password (8 Nov).
- Dependencies: exact pins (`tests/requirements.txt`, `tests/unit/package-lock.json`); `pip-audit` and `npm audit` must be clean. The vendored `supabase.js` and `qrcode.min.js` are pinned in package.json so the audit covers what is shipped; `vendor_check.py` keeps them in step.
- Authorization: proved server-side by db_security_test, api_security_test, pentest_test (every function as visitor, buyer, seller, other garage). Never by hiding buttons.
- Injection and XSS: browser_xss_test, browser_pentest_test; `S.esc` and `S.safeHref` unit-tested.
- Rate limits: api_rate_limit_test (including forged addresses, part 29).
- Uploads: db_security_test (own folder, names, 300 per account), part 22 limits.
- HTTPS and headers: live_check (http goes to https); the security policy is on every page (static gate, browser_csp_test). GitHub Pages can't send headers, so the policy is a meta tag and the app refuses to run in a frame.
- Production config: live_check fails if the live config points at a test stack.

## 7. Release gates

A release reaches people only when all hold. Deploy enforces the first five; the rest are checked by the person shipping.

1. Static gate passed (lint, types, unit tests, build, budgets, secrets, no known vulnerabilities).
2. Every test group passed on Postgres 17, including the critical journeys.
3. The build CI made and tested, published byte for byte (manifest check), never rebuilt.
4. Published by Deploy, never by hand (approval click if James turns it on).
5. Live check after publishing passed (right build, pages, assets, HTTPS, database).
6. Last night's Backup run is green (backup taken and restored).
7. Any database part in the release has been run in the SQL Editor, and the next Backup run's drift check is clean.
8. Any Edge Function change has been deployed (until drift for functions is automated, Claude checks with the read-only connector).

A check that cannot run is reported with the reason and the risk left. A failed or skipped check is never reported as passed.

## 8. Runbooks

### Ship
`bash ~/Desktop/Saaz/saaz/tools/ship.sh`. Quick gate, then commit and push. Watch Actions: CI, then Deploy. Done when Deploy is green.

### Roll back the site (about a minute)
GitHub, Actions, Deploy, Run workflow, ci_run = the id of the CI run whose Deploy was last green (the number at the end of that CI run's address). Deploy checks it was a green CI run of `main`, checks the build's manifest and publishes that exact tested build again, without touching `main`. Builds are kept 90 days. Then fix forward and ship again. Database changes are separate (next runbook). No part drops or renames a column (Certain, grep of parts 1 to 31), so an older site reads a newer database. Four functions were replaced with new arguments (parts 25 and 26): rolling the site back past those parts would break announcements and submitting a car. Rule from now on: a part keeps the old signature working for one release (expand, then contract), so any build from the last 90 days runs on the current database.

### Roll back a database part
Each part is written to be safe to re-run; a part that changes a function is undone by running the previous definition (the earlier part that created it, or a `marketplace_NN_rollback_*.sql` written for the occasion and tested locally first). Never edit live by hand: it shows up as drift.

### A deploy failed
1. Open the failed run, read the first FAIL line. CI keeps logs and screenshots (Artifacts, 14 days).
2. Reproduce locally: `python3 tests/run_suites.py --only <suite>`.
3. If the live site is affected, roll back first, then fix.
4. Add the test that would have caught it.

### Restore the database (disaster or a bad data change)
1. Stop the damage: switch the affected feature off in Admin settings if it has a switch.
2. Download the backup from GitHub, Actions, Backup, the run before the damage, Artifacts (saaz-db-*).
3. Prove it first: `BACKUP_PASSPHRASE=… bash tools/backup/restore_drill.sh <folder>` on the local stack.
4. One table or a few rows: decrypt, `pg_restore --data-only -t <table>` into a scratch database, copy the rows needed in the SQL Editor. James approves in a live conversation.
5. Whole database: create a new Supabase project, restore accounts (`auth.dump`, tables and rows), then the app (`app.dump`), then the account triggers and policies, in the order restore_drill.sh uses. Point `src/data/site.json` at it, ship. Photos are not in the backup (see risks).

### Rotate a secret (11 Nov 2026; at least once a year, and at once if one may have leaked)
Where each lives, and how to change it without downtime. Never paste one into a chat, a file or a commit.
1. Anthropic key (`ANTHROPIC_API_KEY`, Supabase, Edge Functions, Secrets): make a new key in the Anthropic console, set it in Supabase, ask Ask Saaz one question, then delete the old key.
2. Africa's Talking key (Edge Function secret for send-outbox): same order, test with one SMS to your own number.
3. Supabase service role and JWT secret: Supabase, Project Settings, API, roll. The anon key in `src/data/site.json` changes with it: update it, ship, and check Monitor goes green. Every session signs out.
4. Backup (`SUPABASE_DB_URL`, `BACKUP_PASSPHRASE`, GitHub secrets): reset the database password in Supabase, update the secret, run Backup. A new passphrase only applies to new backups; keep the old one until the 30 days of old backups expire.
5. GitHub token used by ship.sh: make a new fine-grained token (contents and workflows, this repo only), store it in the Mac keychain, delete the old one.
After any rotation: the next CI, Deploy, Monitor and Backup runs must be green.

### Something is down
Monitor emails on failure. Check status.supabase.com and githubstatus.com. If it is Saaz's own change, roll back.

## 9. Environments

| | Development and test | Production |
|---|---|---|
| Database | Local Postgres from the parts (CI and this workspace) | Supabase project dkxyvlkhpnajbpethwqb |
| Site | Local copy, pointed at the stand-ins | GitHub Pages |
| Data | Made up by each test, fresh per suite | Real |

Tests never touch production. Production is only read (backup, drift, live check). There is no staging copy of Supabase; a second free Supabase project could be one (decision for James).

## 10. Risks, in order

1. No backup exists until the Backup secrets are added (Certain). The Free plan has none.
2. Until Pages is switched to GitHub Actions, a push still goes live without CI (Certain).
3. Live Edge Functions are older than the repo: ask-saaz without the address fix (cost of Ask Saaz can be pushed up), invite-user with an unpinned library and any-origin calls (Certain).
4. Photos are not backed up (Certain). Next step: a nightly copy of the car-photos bucket.
5. Errors people hit in the browser are not collected until part 31 is run (Certain). Written and tested (db_activation_test, browser_guide_test).
6. The car list slows past about 1,000 live cars (Certain, Scale study).
7. Leaked password protection is off (Certain, advisor). It needs the Supabase Pro plan (Certain, Supabase docs, 11 Nov); until then the server enforces 8 characters and the risk stays.
8. Free projects can be paused after a week without activity (Likely, Supabase policy). The nightly Backup reads the database, which Likely counts as activity.
9. No staging copy of Supabase: a database part meets real data for the first time in production (Certain). Mitigated by the nightly restore drill and schema drift check; a second free project as staging is a decision for James.

## 11. What James does once (in this order)

1. Ship this zip with `ship.sh` (it carries `.github/`).
2. GitHub repo, Settings, Pages, Build and deployment, Source: GitHub Actions.
3. Settings, Secrets and variables, Actions: add `SUPABASE_DB_URL` (Supabase, Connect, Session pooler string with the password) and `BACKUP_PASSPHRASE` (invent one; keep it in your password manager). Then Actions, Backup, Run workflow, and check it goes green.
4. Redeploy `ask-saaz` and `invite-user` from `supabase/functions/*/index.ts`.
5. Supabase, Authentication, Attack Protection: the settings in `Saaz_AuthProtection_2026-11-11.md` (leaked password protection needs the Pro plan).
6. Settings, Rules, Rulesets, New branch ruleset for `main`: block force pushes and deletion. (Requiring pull requests and green checks before merging is in Saaz_EngineeringMaturity_2026-11-08.md, for when a second person commits.)
7. Settings, Code security: turn on secret scanning and push protection, and Dependabot alerts. Leave CodeQL "default setup" off: codeql.yml is the setup.
8. Optional: Settings, Environments, github-pages, Required reviewers: James. Each deploy then waits for his click.
9. Run part 31 (activation and browser errors) in the SQL Editor after reading it.
