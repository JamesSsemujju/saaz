# Saaz vibe security audit (11 Nov 2026)

The 30-point audit from Kedasha Kerr's Vibe Security Audit skill (LadyKerr/Vibe-Security-Skill, MIT, version 3.0), run on the
whole repository and, read-only, on the live Supabase project. The skill is now in the repo at `.claude/skills/vibe-security-audit`,
and its pattern checks run on every change (`tools/ci/vibe_audit.py`, in the static gate).

Labels: Certain (checked, source named), Likely.

## Detected stack

- **Site**: static pages and plain JavaScript, built by `build.py`, on GitHub Pages
- **Database and auth**: Supabase (Postgres 17, Supabase Auth with an authenticator for staff, row security, database functions)
- **Storage**: Supabase Storage, bucket `car-photos`
- **AI**: Anthropic, through the `ask-saaz` Edge Function only
- **SMS**: Africa's Talking, through the `send-outbox` Edge Function; email through Supabase Auth
- **Payments**: none (no money moves through Saaz)

## Score

**85 / 100: Good, minor issues.** Before today's fixes: 72 (gitignore coverage 8, secret rotation 5). 29 checks run, 1 not applicable.

## Open issues

| # | Issue | Severity | Fix |
|---|---|---|---|
| 24 | No way for a person to delete their account (Certain: no function, page or doc for it) | 6/10 | Needs a decision first: what Saaz must keep after deletion (deals, inspection reports, the audit trail). Then a "Delete my account" in Account that removes or anonymises the rest. Uganda's Data Protection and Privacy Act 2019 gives people rights over their data (Likely relevant; check with a lawyer) |
| Advisor | Leaked password protection is off (Certain, Supabase advisor, 11 Nov) | 7/10 | Not available on the Free plan: Supabase offers it on Pro and above (Certain, Supabase docs). Correction: this report first said it was one switch. On Free: a server-side minimum of 8 characters now, and a CAPTCHA (Cloudflare Turnstile, free) once the site supports it (see Saaz_AuthProtection_2026-11-11.md). Turn it on when Saaz moves to Pro |
| 2 | `qrcodejs` 1.0.0 is a 2015 republish of the original library by another account, never updated (Certain, npm registry: one version, 24,680 downloads last week) | 2/10 | Informational. It is vendored, pinned and checked against its version (`vendor_check.py`), and only draws QR codes on printed reports. Replace if a maintained one is needed |

## Fixed today

| # | Issue | Fix |
|---|---|---|
| 6 | `.gitignore` did not cover `.env`, `*.pem`, `*.key`, `credentials.json`, `service-account*.json`, `*.log` | Added, and the gate now fails if any goes missing |
| 26 | No written secret rotation | Runbook in the engineering standard: where each secret lives, the order to rotate it without downtime, what to check after |
| All patterns | Could come back unnoticed | `tools/ci/vibe_audit.py` runs the skill's 13 search patterns on every change; 7 matches are reviewed and listed with their reason (all in the local test stack); anything new fails CI |

## Passed

| # | Check | Evidence |
|---|---|---|
| 1 | Secrets exposure | No real key in the repo (Certain: skill patterns and `secret_scan.py`). Only the local test stack's own values, listed with reasons. Only the public anon key is shipped |
| 3 | Custom auth | Supabase Auth; staff need password plus authenticator, re-checked every 12 hours (parts 10, 12). The only SHA-1 is in tests computing authenticator codes, as RFC 6238 defines |
| 4 | Security self-review | Pentest suites (`pentest_test`, `browser_pentest_test`, `api_security_test`, `browser_xss_test`), CodeQL, all 10 CodeQL findings fixed 9 Nov |
| 5 | Injection | Every database call is a parameterised function call; no `eval` or built SQL in shipped code; the only `eval` is unit tests loading Saaz's own scripts; injection strings tested in `pentest_test` |
| 7, 17 | Dependency vulnerabilities | `pip-audit`: no known vulnerabilities; `npm audit`: 0 (Certain, 11 Nov). Dependabot weekly |
| 8 | Rate limiting | Every API write is limited per account or address (part 22, `api_rate_limit_test`) |
| 9, 16, 21 | Attack surface, server-side checks, consistent protection | No server routes: every action is a database function that checks the caller itself. Live: the 31 functions a visitor can call are exactly the agreed list in `db_security_test` (Certain, Supabase advisor, 11 Nov) |
| 10 | Row security | On for every table. 23 tables have no policies on purpose: they are reached only through checked functions (Certain, advisor INFO) |
| 11 | CORS | All three Edge Functions allow only Saaz's own origin (Certain, repo and live `ask-saaz` version 2) |
| 12 | Open redirects | `?next=` is checked against a fixed list (seller, garage, sellnew, both); links from data go through `S.safeHref` |
| 13 | Storage buckets | `car-photos` is public to read (listing photos are public by design); writes only into your own folder, names the app makes, 2 MB, images only, 300 per account (parts 4, 6, 22) |
| 14 | Debug statements | No logging of tokens, passwords or sessions in shipped code |
| 15 | Webhooks | None |
| 18 | Password reset | Supabase Auth recovery links, rate limited by Supabase (Likely, its defaults) |
| 19 | Error leakage | Edge Functions answer with plain sentences; details go to Supabase logs only |
| 20 | Sessions | Supabase tokens expire and refresh; sign out everywhere and staff re-check (part 12, `browser_session_test`) |
| 22 | AI cost controls | Per address and whole-site hourly and daily caps in the database (part 28); key only in Edge Function secrets; live `ask-saaz` has the forged-address fix (Certain, read 11 Nov) |
| 23 | Email | Supabase Auth email, no hand-rolled SMTP |
| 25 | Backups | Nightly encrypted dump with a restore drill (`backup.yml`); needs its two GitHub secrets |
| 27 | DDoS | GitHub Pages and Supabase both sit behind their own CDN (Likely) |
| 28 | Upload limits | 2 MB and image types at the bucket, 300 per account (parts 6, 22) |
| 29 | Audit log | `audit_log` for every staff and seller action (part 11) |
| 30 | Environment separation | No test keys in source; the local stack never reaches live |

## Not applicable

- Payment and webhook checks (no payments, no incoming webhooks).

## Useful from the author

- Her GitHub blog guide (14 Apr 2025) recommends four repository settings. Saaz has the first two from code; the last two are one click each for James: Dependabot (on, `.github/dependabot.yml`), CodeQL (on, `codeql.yml`), **secret scanning with push protection**, and **Copilot Autofix** for CodeQL findings (optional; Saaz fixes findings in review instead).
- Her audit asks for the attack surface in one place. For Saaz that is the agreed visitor list in `db_security_test.py` and the live advisor: keep checking both after every database part.
