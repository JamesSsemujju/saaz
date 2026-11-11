# Supabase Auth: Attack Protection settings (11 Nov 2026)

Two pages (Certain, Supabase docs): Attack Protection (`/dashboard/project/dkxyvlkhpnajbpethwqb/auth/protection`) holds CAPTCHA; Sign In / Providers, Email (`/dashboard/project/dkxyvlkhpnajbpethwqb/auth/providers?provider=Email`) holds password length, requirements, leaked passwords, secure email change and reauthentication. James sets these;
Claude has no access to the dashboard. Each setting below says what Saaz's site does today, so nothing turned on breaks sign-in.

| Setting | Set it to | Why |
|---|---|---|
| Prevent use of leaked passwords | Can't on the Free plan | Supabase offers it on Pro and above (Certain, Supabase docs, Password security). Turn it on the day Saaz moves to Pro |
| Minimum password length | **8** | The site already asks for 8 (every password field, `minlength='8'`); the server only enforced Supabase's default of 6, so a script could set a 6-character password. 8 closes that |
| Password requirements | Leave as it is (no required characters) | The site doesn't tell people about character rules, so a stricter server rule would refuse passwords with an unexplained error. Change it together with the site's hint text |
| Secure email change | **On** (Supabase's default) | A new email must be confirmed from both the old and the new address |
| Require reauthentication when changing password | **Leave off until this release is live** | Built 11 Nov: Account, Change password now asks for the emailed code when Supabase wants one (app-notify.js). Tested on the local stack with it on and off (`browser_auth_protection_test`). Turn it on only after the release carrying it is live |
| Bot and abuse protection (CAPTCHA) | **Leave off until both steps below are done** | Built 11 Nov: every sign-in, sign-up, reset and resend sends a Cloudflare Turnstile token when the site has a site key. Without a key the site behaves as before. Turning CAPTCHA on in Supabase before the site has the key locks everyone out (tested: refused with a plain message) |

## Turning on CAPTCHA, in this order

1. Create a free Turnstile widget at Cloudflare for `jamesssemujju.github.io`. Put its **site key** (public) in `src/data/site.json` as `turnstileSiteKey`, ship, and check sign-in still works. The page's security policy then allows Cloudflare.
2. Only then, in Supabase Attack Protection, choose Turnstile, paste the **secret key** there (never in the repo or a chat), and save. Sign in again to check.

Rate limits (Authentication, Rate Limits) stay at Supabase's defaults; Saaz's own database writes have their own limits (part 22).

## After changing

Sign up a test account with a 7-character password: it must be refused (the site's form stops it first; the server now refuses it too). Sign in with an existing account: it must work. Change the email on a test account: both addresses get a link.
