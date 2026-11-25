# Saaz go-live checklist (26 Nov 2026)

One list for taking Saaz from "Preview, not trading" to open to the public. It replaces the release checklist in `testing-and-release.md` and the "For James" lists in `Saaz_SecurityChecklist_2026-10-30.md` and `Saaz_EngineeringStandard_2026-11-08.md` section 11, which still assume GitHub Pages. The release gates in the engineering standard section 7 still apply to every release after launch.

Production is the Cloudflare Worker `saaz`, serving `main` at https://saaz.jayssemujju.workers.dev/. GitHub Pages is not enabled and is not production.

Status: **DONE** (checked, evidence given), **OPEN** (known gap, work to do), **DECISION** (James chooses first), **UNKNOWN** (not checked yet; how to check is given).
Blocks: **Yes** means do not open to the public until it is DONE.

Evidence was collected on 25 Nov 2026 by Claude, read-only, unless the line says otherwise. Re-check anything older than a week before launch.

## A. The live site works

| # | Item | Status | Blocks | Owner | Evidence or next step |
|---|---|---|---|---|---|
| A1 | `main` builds and deploys on Cloudflare | DONE | Yes | Claude | `main` f53c288 (PR #4). Cloudflare build 395e8ab5 succeeded; live `config.js` shows build `2026-11-25 21:33`, base `/`. |
| A2 | Every page, script, style and link loads | DONE | Yes | Claude | 153 internal references on 7 pages (/, cars, app, how it works, finance, garages, help): all HTTP 200. Chrome: 984 CSS rules, 0 failed requests. |
| A3 | Works on a phone-sized screen | DONE | Yes | Claude | 375px: renders, no sideways scroll. The home page body is blank for a moment before the hero shows (Likely the reveal animation). |
| A4 | Works on a real phone over mobile data (MTN, Airtel) | OPEN | Yes | James | Not tested. Open the home page, a car page and sign-in on an Android phone on mobile data; note anything slow or blank. |
| A5 | Safari and iPhone | OPEN | No | James | Not tested (security checklist, remaining risks). |
| A6 | Plain `http://` redirects to `https://` | OPEN | Yes | DECISION | `http://saaz.jayssemujju.workers.dev/` answers 200, no redirect. "Always Use HTTPS" only works on a domain in the Cloudflare account (Cloudflare docs). Choose: custom domain (recommended) or a small redirect Worker. |
| A7 | Public address (custom domain) | DECISION | Yes | James | Launching on `*.workers.dev` works but looks temporary, and A6 needs a domain. If a domain is added, B1 and B2 change to it. |
| A8 | Monitoring watches production | OPEN | Yes | Claude | PR #5 points `live_check.py` at Cloudflare; merge pending. Today Monitor checks the dead Pages URL, so outages go unseen. After merge: 14 of 15 checks pass, A6 is the one failing. |

## B. Accounts and email

| # | Item | Status | Blocks | Owner | Evidence or next step |
|---|---|---|---|---|---|
| B1 | Supabase Site URL points at production | OPEN | Yes | James | Supabase, Authentication, URL Configuration shows Site URL `https://jamesssemujju.github.io/saaz/app/`, a dead address. Confirmation and password-reset emails send people there. Change to `https://saaz.jayssemujju.workers.dev/app/` (or the A7 domain). |
| B2 | Redirect URLs allow production only | OPEN | Yes | James | One entry: `https://jamesssemujju.github.io/saaz/app/**`. Replace with the production address. |
| B3 | Email templates and sender (SMTP) | UNKNOWN | Yes | James | Open in `testing-and-release.md` since 17 Oct. Check Authentication, Emails: the 4 templates are pasted and a custom SMTP sender is set. The built-in sender is rate limited and not for production use. |
| B4 | "Confirm email" on | UNKNOWN | Yes | James | Turn on once B3 works. |
| B5 | Leaked password protection | OPEN | No | DECISION | Advisor: "Leaked Password Protection Disabled". Needs Supabase Pro (engineering standard risk 7). Server enforces 8 characters meanwhile. |
| B6 | Sign-up, confirm, sign in, reset, with an outside Gmail | OPEN | Yes | James | After B1 to B4. On a phone. |

## C. Data safety

| # | Item | Status | Blocks | Owner | Evidence or next step |
|---|---|---|---|---|---|
| C1 | Nightly database backup runs | OPEN | Yes | James | Every Backup run fails: "Add the SUPABASE_DB_URL secret". The repo has no Actions secrets. Add `SUPABASE_DB_URL` and `BACKUP_PASSPHRASE` (engineering standard section 11, step 3), run Backup, check it is green. Claude never sees the values. |
| C2 | A backup has been restored once | OPEN | Yes | Claude | After C1: confirm the Backup run's restore step passed. |
| C3 | Car photos backed up | OPEN | No | DECISION | Not backed up (engineering standard risk 4). |
| C4 | Supabase project not paused | DONE | Yes | Claude | Project `dkxyvlkhpnajbpethwqb` status ACTIVE_HEALTHY, Postgres 17. Free plan projects can pause after a week idle (risk 8); C1 Likely keeps it active. |

## D. Database and functions

| # | Item | Status | Blocks | Owner | Evidence or next step |
|---|---|---|---|---|---|
| D1 | Database parts 2 to 31 live | DONE | Yes | Claude | Read-only check of a function from each part in the live database: present for 2 to 19 and 21 to 31. |
| D2 | Part 20 (sellers can only use their own photos) | OPEN | Yes | James | `check_listing_photos` is not live; the file says "NOT APPLIED to the live project". Without it a seller can put another seller's photos on a car. Review, run in the SQL Editor, then the checks at its end. |
| D3 | Part 32 (car stories) | OPEN | No | James | `car_story` and `admin_save_car_story` are not live. The site already calls `car_story` on Saaz-owned car pages and fails quietly; the admin screen says "Run database part 32 first." Run it, or accept no stories at launch. |
| D4 | Edge Functions match the repo | UNKNOWN | Yes | Claude | Live `ask-saaz` v2 and `invite-user` v5 were updated 8 Nov 06:41 and 06:43 UTC, minutes after the last repo change to them (83f2970, 06:39 UTC). Likely current, which would close engineering standard risk 3. Confirm by comparing the deployed source. |
| D5 | Security advisor reviewed | OPEN | No | Claude | 0 errors. Warnings: 3 functions without a fixed search path (`rpt_status_group`, `rpt_price_band`, `rpt_age_band`), 31 SECURITY DEFINER functions callable by visitors and 143 by signed-in users (mostly the app's own API, by design; confirm none is open by mistake), 23 tables with RLS on and no policy (closed to the API, which is the intent). |
| D6 | `pg_cron` for garage time-outs | UNKNOWN | No | James | Open since 17 Oct (F-10). |

## E. Release control

| # | Item | Status | Blocks | Owner | Evidence or next step |
|---|---|---|---|---|---|
| E1 | Only builds that passed CI reach production | OPEN | Yes | Claude, James | Built in `feat/ci-gated-cloudflare-deploy`: CI builds once with base /, Deploy publishes that build with `wrangler.deploy.jsonc` after every suite passes. Live only after James adds `CLOUDFLARE_API_TOKEN` and sets Cloudflare's production deploy command to `npx wrangler versions upload`. |
| E2 | `main` protected | OPEN | Yes | DECISION | `protected=false`. GitHub: "Upgrade to GitHub Pro or make this repository public to enable this feature." Pro is Likely the cheapest route. Then: PR required, required checks, no force push, no deletion. |
| E3 | Roll back in a minute | OPEN | Yes | Claude | Runbook updated for Cloudflare (Deploy with an earlier `ci_run`, or Cloudflare Deployments, Rollback). Try it once after E1 is live. |
| E4 | CodeQL runs on every change | DONE | No | Claude | Private repo: scans run and fail the job on high or critical findings (PR #4). Bump the action to v4 before December 2026. |
| E5 | Flaky test fixed | OPEN | No | Claude | `browser_reports_2_test` fails when it runs across Kampala midnight (Likely). |

## F. Real-world journeys (on the live site, on a phone, over mobile data)

| # | Journey | Status | Blocks | Owner |
|---|---|---|---|---|
| F1 | Buyer: browse, open a car, read the inspection report | OPEN | Yes | James |
| F2 | Seller: sign up, list a car with photos | OPEN | Yes | James |
| F3 | Garage: accept the invite, inspect, issue the report | OPEN | Yes | James |
| F4 | One car from listing to sold | OPEN | Yes | James |
| F5 | Verify a report by its code | OPEN | Yes | James |
| F6 | Ask Saaz answers and does not run up cost | OPEN | No | James |

## G. Business decisions before trading

| # | Decision | Status | Blocks |
|---|---|---|---|
| G1 | Buyer inspections (F-11), enquiries (F-13), import desk and finance scope (F-12) | DECISION | Yes |
| G2 | Launch wording, and when the "Preview. Saaz is not trading yet" line comes down (F-22) | DECISION | Yes |
| G3 | Mobile money: how money moves, if at all, at launch | DECISION | Yes |

## Order of work

1. Merge PR #5 (A8). Claude.
2. B1, B2 (minutes, dashboard). James.
3. C1 (secrets), then C2. James, then Claude.
4. A7 and A6 decision; E1 and E2 decisions. James.
5. D2, then D4 check. James, then Claude.
6. B3, B4, then B6. James.
7. E1, E2, E3 built and tested. Claude.
8. F1 to F6 on a phone. James.
9. G1 to G3, then remove the Preview line.

Launch when every "Blocks: Yes" line is DONE, with evidence.
