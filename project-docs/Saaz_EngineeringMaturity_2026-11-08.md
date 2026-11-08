# Saaz engineering maturity, delivery, reliability and activation

8 Nov 2026 (work dated 9 Nov in files where CI stamps it). Answers James's brief "Engineering maturity, delivery pipeline, production reliability and user activation". Builds on `Saaz_EngineeringStandard_2026-11-08.md`, which stays the binding rulebook; this file is the assessment, the decisions and the roadmap.

Labels: Certain (checked, source named), Likely, Guess. No reference document beyond the brief itself was found in the uploads (only the 3 Nov IT_Integration_Proposal.pdf and the Tourly video), so this works from the brief.

## 1. Maturity, now

Scale: 1 none, 2 by hand, 3 automated, 4 automated and measured, 5 measured and improving.

| Area | Before 8 Nov | Now | Evidence |
|---|---|---|---|
| Source control and branching | 2: one branch, pushed straight to main | 3: CI on every push and pull request; Deploy only after CI on main | ci.yml, deploy.yml (Certain) |
| CI | 1 | 4: static gate plus six parallel suite groups on Postgres 17; CI run #3 green on GitHub | James's screenshot, 8 Nov (Certain) |
| Build and artifact | 1: GitHub Pages served whatever was in docs/ | 4: built once per commit, manifest of sha256 per file, the tested artifact is what is published | ci.yml "Build once", tools/ci/manifest.py (Certain locally; Likely on GitHub until the first run) |
| Release and rollback | 2: by hand with git | 4: Deploy after green CI, live check after publishing, rollback = publish an earlier tested build | deploy.yml |
| Testing | 3: strong suites, run by hand | 4: 50 test files plus unit tests, about 2,400 checks, all in CI | run_suites.py, tests/README.md |
| Security in the pipeline | 2: manual pentests | 4: secret scan, pip-audit, npm audit, CodeQL, Dependabot, database authorization suites | static.sh, codeql.yml, dependabot.yml |
| Observability | 1: nothing | 3 now, 4 once part 31 runs: probes every 30 minutes with timings, weekly SLO and delivery report, browser errors collected | monitor.yml, slo.yml, part 31 |
| Backups and recovery | 1: Free plan, no backups | 3 once secrets are added: nightly encrypted dump, restore drill, drift check | backup.yml (waiting on James's two secrets) |
| Product activation | 1: not measured | 3 once part 31 runs: activation defined, steps recorded, Admin page | part 31, Admin, Activation |

## 2. Architecture now

```mermaid
flowchart LR
  subgraph Dev["James's laptop"]
    src[src/ and supabase/] --> ship[ship.sh: quick gate, commit, push]
  end
  ship --> gh[(GitHub repo, main)]
  gh --> ci[CI: static gate, build once, 6 suite groups]
  ci -- artifact site + manifest --> dep[Deploy: verify manifest, publish, live check]
  dep --> pages[GitHub Pages: static site]
  gh --> cq[CodeQL, Dependabot]
  pages -- HTTPS, anon key --> sb[(Supabase: Postgres 17, Auth, Storage, Edge Functions)]
  mon[Monitor every 30 min] --> pages & sb
  slo[SLO report weekly] --> ghapi[GitHub run history]
  bak[Backup nightly] -- read only --> sb
  sql[James: SQL Editor] -- reviewed parts --> sb
  ef[James: Edge Function deploy] --> sb
```

What is not automated, on purpose: database parts and Edge Functions reach production only through James (his rule). The pipeline tests them, never applies them.

## 3. Architecture proposed (next 3 to 6 months)

The same shape, with three additions, each when its trigger happens:

```mermaid
flowchart LR
  pr[Pull request] --> ci[CI + CodeQL] --> rev[Review by a second person] --> main[(main)]
  main --> art[Build once] --> stg[Staging: second free Supabase project + Pages preview] --> appr[James approves] --> prod[Production]
  prod --> obs[Probes, SLO, browser errors, activation] --> back[Weekly review: error budget and activation]
```

| Addition | Trigger | Why then |
|---|---|---|
| Pull requests with required checks and a reviewer | A second person commits (Allan or a contractor) | One person reviewing their own pull request is ceremony; the ruleset and CI already stop a red build reaching live |
| Staging (a second free Supabase project; database parts run there first by James) | Before the first part that changes or moves real data, or at 50 real listings, whichever is first | Today every part only adds; the restore drill already proves parts apply on a copy of live's schema |
| Supabase Pro (daily backups, point-in-time recovery, no pausing) | First paying customers or 200 accounts | USD 25 a month (Likely, Supabase pricing page; check before buying) buys recovery the Free plan can't give |

## 4. Gap analysis

| Brief asks for | Status | Note |
|---|---|---|
| Feature branches, PR checks, quality gate, protected branches, review | Partly | CI runs on every branch and pull request (Certain). Protection of main: James sets a ruleset (step 6 in the standard). Required reviews: deferred until there is a second reviewer |
| Build once, immutable, identified by SHA | Done | Artifact "site" per commit, manifest with commit and every file's sha256, verified before publishing |
| Staging then production with approval | Partly | Approval: one setting (Environments, github-pages, Required reviewers). Staging: proposed, trigger above |
| Docker, registry | Not used, by decision | See section 5 |
| GitOps, Argo CD | Not used, by decision | See section 5 |
| Unit, integration, e2e, regression, browser tests | Done | Section 6 |
| Containers, Terraform, Kubernetes | Not used, by decision | Section 5 |
| Observability, SLIs, SLOs, error budgets, alerts | Done for availability, delivery and browser errors | Section 7. API latency percentiles are not aggregated yet: each probe fails above 3 s instead |
| Rolling, blue-green, canary, shadow, feature flags | Atomic deploys plus flags | Section 8 |
| Shift-left security, SAST, DAST | Done except DAST | Section 9 |
| Activation milestones, goal-based onboarding, measurement | Done (needs part 31 run) | Section 10 |
| Automation, deterministic vs AI | Done | Section 11 |

## 5. Technology decisions

| Technology | Decision | Why |
|---|---|---|
| GitHub Actions | Use | Already the host; free on a public repository; runs everything here |
| Build-once artifact (Actions artifact plus manifest) | Use | The tested files are the published files. No registry needed for a static site |
| CodeQL | Use | Free for public repositories, covers JS/TS, Python and workflows. Findings in the Security tab |
| Dependabot | Use | Free, weekly grouped pull requests, CI runs on each |
| Semgrep, SonarQube | Not now | Overlap with CodeQL plus ruff and deno lint for this code size; another account to run. Revisit if CodeQL misses a class of bug found in a pentest |
| OWASP ZAP (DAST) | Not now | The site is static on GitHub Pages; the attack surface is the Supabase API, already attacked by pentest_test, api_security_test and browser_pentest_test with Saaz's own roles. ZAP's baseline scan would mostly report header findings Pages can't change. Revisit with staging (never scan production) |
| Trivy | Not used | It scans containers and images; Saaz ships none |
| Docker | Not for production | Nothing Saaz runs is a long-lived server: Pages serves files, Supabase runs the database and functions. A container would add a build step and a registry with nothing to run in it. The CI stack is installed directly (setup_stack.sh), which is faster on GitHub's runners than pulling images. Revisit if Saaz gets its own server (for example an SMS or payments worker) |
| Terraform | Not now | Infrastructure is two managed services set in their dashboards. Terraform's Supabase provider would put the project and its secrets in state files for a handful of settings. The settings that matter are written down instead (standard, section 11) and drift is checked nightly for the database. Revisit when there is staging plus production to keep identical |
| Kubernetes, microservices | No | One database, a static site and four small functions. Kubernetes would cost more to run than Saaz does today and add an outage path. Decision recorded so it isn't reopened without a new reason |
| Argo CD, GitOps | No | GitOps pulls cluster state from git; there is no cluster. Deploy already publishes only from git, which is the useful part |
| Feature flags | Use what exists | Admin, Settings switches (open_market, ai_search, promotions) are flags read at run time; section 8 |

## 6. Testing strategy

| Layer | What | Where | When |
|---|---|---|---|
| Unit | Browser helpers (escaping, matching, budget parsing), Edge Function logic, SLO and manifest arithmetic | tests/unit, tests/unit_edge, `--self-test` | Static gate, every push |
| Integration, database | Every rule as visitor, buyer, seller, garage, admin; parts applied in order on Postgres 17 | tests/db_* (now with db_activation_test, 29 checks) | CI group db |
| Integration, API | Over HTTP through PostgREST: security, rate limits, forged addresses | tests/api_* | CI group db |
| Edge Functions | In Deno against stand-ins for Anthropic and Africa's Talking | tests/edge_* | CI group edge |
| End to end, browser | Journeys at 390 and 1280 px, checking the database too | tests/browser_* | CI groups browser-a, b, c |
| Regression | Every fixed bug has a dated test (standard, section 3) | across suites | always |
| Performance | Budgets per file and first visit; 500-car list on a slowed phone | budgets.py, browser_perf_test | static gate, audit |
| Security | Pentest suites, XSS, CSP, secret scan, audits, CodeQL | as named | every push, weekly |
| Live | Live check after each deploy and every 30 minutes | live_check.py | Deploy, Monitor |

## 7. Observability

| Signal | How | Where to look |
|---|---|---|
| Availability and speed (SLI) | Share of probes where pages, every script and style, a database read and sign-in all answer correctly within 3 s | Monitor runs; SLO report |
| SLO | 99.5% of probes over 30 days. Error budget about 7 failed probes a month (3.5 hours) | slo.yml every Monday; fails and emails James when spent |
| Error budget policy | Budget spent: no feature releases until a fix for the cause has shipped and a week of probes is clean | standard |
| Deploy health | Live check after every deploy; change failure rate and lead time in the SLO report | Deploy, SLO report |
| Database health, backups | Nightly backup, restore drill, schema drift | Backup |
| Browser errors | Part 31: message, file, line, build, route; scrubbed; counted per hour | Admin, Browser errors |
| Auth failures, rate limits, Edge Function errors | Supabase logs (dashboard) | Not exported yet. Next step: a weekly read-only pull of 4xx and 5xx counts from the Supabase logs API into the SLO report (needs a management token as a GitHub secret; James's call) |
| External services (Anthropic, Africa's Talking) | ai_requests and outbox_runs tables | Admin, Outbox; not alerted yet |

Why these targets: 99.5% is what GitHub Pages and the Supabase Free plan can be expected to give together (each publishes higher, neither guarantees it on free plans; Likely). It is a starting objective, to be changed after 30 days of real probes, not a measured number yet.

No personal data in any log: live_check sends no account data; browser errors are scrubbed twice (browser and database); activation steps carry names from a fixed list.

## 8. Releases

| Strategy | Saaz | Note |
|---|---|---|
| Atomic switch (blue-green in effect) | Yes | GitHub Pages swaps the whole site at once; the previous build stays one Deploy run away |
| Rollback | Yes | Deploy, Run workflow, ci_run (standard, runbook) |
| Feature flags | Yes | Settings switches, read at run time, changes logged. New risky features ship behind one, off |
| Rolling, canary, shadow | No | Need several servers or traffic splitting; Pages serves everyone the same files. A canary for a risky feature is a flag turned on for staff first (the admin check already exists) |
| Data compatibility | Rule added | Database parts expand first and contract a release later, so any build from the last 90 days runs on the current database (standard, Roll back the site) |

## 9. Security

| Control | Status |
|---|---|
| SAST: CodeQL (JS/TS, Python, workflows), ruff, deno lint | On every push |
| Secrets: own scanner on repo and built site; GitHub push protection | Scanner on; push protection: James turns on (one setting) |
| Dependencies: pinned, audited, Dependabot | On |
| Access control, IDOR, privilege escalation, RLS | db_security_test (every function as each role, the visitor allow-list, fixed search_path), pentest_test, api_security_test |
| SQL injection | All database access through parameterised RPC; pentest_test sends injection strings into the search functions |
| XSS | S.esc everywhere, unit tested; browser_xss_test; CSP on every page |
| Sessions | browser_session_test, part 12 (sign-out everywhere, admin re-check) |
| Uploads | Own folder, file names, size, count (part 22) |
| DAST | Not run (section 5) |

New in part 31, checked the same way: the two new visitor functions only write, clean what they keep, are rate limited, and are on the agreed list in db_security_test with the reason.

## 10. Activation

### What "activated" means (first definitions, to be validated)

| Who | Activated when | Why this |
|---|---|---|
| Buyer | Saved a car or made an offer within 7 days of creating the account | The first act that shows intent to buy, and both are recorded already |
| Seller | Sent a car for inspection within 14 days | Nothing is sold without it; 14 days because photos and logbook take time |

Guess: these predict a sale. Check after 60 days: of accounts that bought or sold, how many hit the milestone first. If under 70%, change the definition.

### Onboarding

The guide ("Let Saaz guide you", part 30) is the goal-based onboarding: buyers, sellers or both, skippable, resumable, shaping For you. Part 31 records where it is left.

### Measured (Admin, Activation)

Registration completion (accounts from devices that opened Create account), guide completion and skips, where the guide is left (last question answered), buyers and sellers activated, median hours to the first step, returning (a second visit on another day). 7, 30 or 90 days. No names.

### Hypotheses to test once there are numbers

1. The guide raises buyer activation: compare activated rates of accounts that finished it with those that skipped.
2. Asking budget earlier lowers abandonment: the "where it was left" table will show if b_budget is the exit.
3. Sellers stall at photos: if seller activation is low, the For you plan's "photos" step is the first suspect.

## 11. Automation

| Work | Kind | How |
|---|---|---|
| Tests, builds, deploys, rollbacks, scans, backups, probes, SLO report | Deterministic | GitHub Actions |
| Dependency updates | Deterministic | Dependabot |
| Answering buyers' questions | AI, bounded | Ask Saaz (part 28): capped per person and per day, server-side |
| Code changes | AI assisted | Claude, under CLAUDE.md: tests with every change, never pushes or deploys, never touches live data |
| Decisions on data, money, releases | Human | James |

AI is not used where a fixed rule gives the right answer every time.

## 12. Roadmap

| Phase | What | State |
|---|---|---|
| 1. Reliable foundation | CI, build once, deploy after CI, rollback, backups, live check | Built. James: Pages source, backup secrets, ruleset |
| 2. Security in the pipeline | CodeQL, Dependabot, push protection, Edge Functions redeployed, leaked password protection | Built. James: three settings, two redeploys |
| 3. Observe | Probes every 30 min, SLO report, browser errors, Supabase log counts | Built except log counts. James: run part 31 |
| 4. Activation | Definitions, measurement, Admin page, the three hypotheses | Built. Review numbers after 30 days |
| 5. Staging and team flow | Second Supabase project, required reviews, approval on deploy | At the triggers in section 3 |

## 13. Evidence (this change, local workspace)

| Check | Result |
|---|---|
| db_activation_test (new) | 29 passed, 0 failed |
| db_security_test (visitor allow-list now includes part 31) | 83 passed, 0 failed |
| browser_guide_test 390 and 1280 (now also checks activation steps, Admin Activation and Browser errors) | 85 passed at each width |
| Also rerun: flow 390 and 1280 (185 each), session, CSP, pentest (browser and database), rate limits, navigation, admin preview, art direction, perf, goals, marketplace | all passed, 16 of 16 suites |
| text_overflow_audit (now includes Activation and Browser errors) | 0 spill problems |
| Static gate | passed (docs/ check skipped locally: no git history in this copy) |
| unit_js | 21 passed |
| manifest self-test (tampered file, added file, wrong commit refused) | 4 passed |
| SLO report self-test | 6 passed |
| actionlint on all 6 workflows | clean |
| live_check against the local stack with --json | 13 of 13, timings recorded |

Not checkable here: the new CI artifact job, Deploy's download and CodeQL run only on GitHub (Likely to pass: actionlint clean, same actions and versions already green in CI run #3, except download-artifact@v5 and codeql-action@v3 which are new to this repo). The first push will prove them.

## 14. Risks and next steps

1. Pages still serves docs/ from main until its source is switched to GitHub Actions: until then CI does not gate production (Certain).
2. No backup until the two secrets are added (Certain).
3. Live Edge Functions older than the repo (Certain, 8 Nov).
4. Activation and errors are not measured until part 31 runs (Certain).
5. If the repository is private, Monitor every 30 minutes uses most of the free Actions minutes; set it back to 3 hours (Likely public, since Pages on a free account needs a public repo).
6. Supabase log counts (auth failures, 5xx) are not in the SLO report yet.
7. Visitors are rate limited per network address (part 22). Mobile networks in Uganda put many phones behind one address (Likely), so at busy times some visitors' activation steps may be refused (200 an hour per address) and the counts undercount. Signed-in steps are counted per account and are not affected. Raise the limit in public.request_limits if the Activation page looks low against Supabase's request counts.
