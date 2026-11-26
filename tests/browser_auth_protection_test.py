"""11 Nov 2026: Supabase Attack Protection, end to end on the local stack, so James can switch it on without locking anyone out.
CAPTCHA (Cloudflare Turnstile): with no site key, nothing loads and sign-in works as before; with a key, every sign-in, sign-up,
reset and admin re-entry sends a fresh token, and the server (the local stand-in, set like Supabase with CAPTCHA on) refuses
anything without one; a check that fails or doesn't load says so plainly and frees the button. Reauthentication: a password
change asks for the emailed code, a wrong code starts over, the right one changes the password. The security policy allows
Cloudflare only when a key is set. Turnstile's real script can't be reached from the test machine, so a stand-in with the same
calls (render, remove) answers in its place; the page and the server are the real ones.
Usage: python3 tests/browser_auth_protection_test.py <site url> <width>   (fresh database)"""
import sys, os, re, json, psycopg2
from playwright.sync_api import sync_playwright
SITE, W = sys.argv[1], int(sys.argv[2])
STACK = os.environ.get("SAAZ_TEST", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "sbtest"))
MODE, NONCE = os.path.join(STACK, "auth_mode.json"), os.path.join(STACK, "auth_nonce.txt")
db = psycopg2.connect(host="/var/tmp/saazpg", port=5433, user="postgres", dbname="sb"); db.autocommit = True; cur = db.cursor()
def sql(q, a=()): cur.execute(q, a or None); return cur.fetchall() if cur.description else None
ok = bad = 0
def check(n, c, x=""):
    global ok, bad
    if c: ok += 1; print("PASS", f"{n} @{W}")
    else: bad += 1; print("FAIL", f"{n} @{W}", str(x)[:400])
def mode(**m):
    if m: json.dump(m, open(MODE, "w"))
    elif os.path.exists(MODE): os.remove(MODE)

# The security policy builder, straight from build.py (without running the whole build)
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "build.py")).read()
ns = {"base64": __import__("base64"), "hashlib": __import__("hashlib"), "re": re}
exec(src[src.index("class _InlineScripts"):src.index("def esc(s)")], ns)
on, off = ns["csp_meta"]("<script>x()</script>", "https://p.supabase.co", captcha=True), ns["csp_meta"]("<script>x()</script>", "https://p.supabase.co")
check("policy with a site key allows Cloudflare's script and frame, and nothing else new", "script-src 'self' 'sha256-" in on and " https://challenges.cloudflare.com" in on.split("script-src")[1].split(";")[0]
      and "frame-src https://challenges.cloudflare.com" in on and on.replace(" https://challenges.cloudflare.com", "").replace("; frame-src", "") .count("cloudflare") == 0, on)
check("policy without a key is unchanged: no Cloudflare anywhere", "cloudflare" not in off and "frame-src" not in off, off)

U = "keep@x.test"; sql("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values (%s,'{\"name\":\"Kim\",\"country\":\"UG\"}',now())", (U,))
# Counts renders in sessionStorage so the count survives moving between pages in the same tab
STUB = """window.turnstile = { render: function (el, o) { sessionStorage.tsN = (+sessionStorage.tsN || 0) + 1; var d = document.createElement('div'); d.textContent = 'Verified';
  d.setAttribute('data-ts', o.sitekey); el.appendChild(d); setTimeout(function () { window.__tsFail ? o['error-callback']() : o.callback('turnstile-test-ok'); }, 50); return 'w' + sessionStorage.tsN; },
  remove: function () {}, reset: function () {} };"""
try:
    with sync_playwright() as p:
        br = p.chromium.launch(); errors = []
        def page(key=None, load=True):
            # With a key, the built page's policy would list Cloudflare (proved above from build.py). Serving a rewritten page from
            # the test makes Chromium treat it as a public site and block its calls to the local stack, so the policy is bypassed instead.
            ctx = br.new_context(viewport={"width": W, "height": 900}, bypass_csp=bool(key)); pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.cf = []
            def cf(route):
                pg.cf.append(route.request.url)
                if load: route.fulfill(status=200, content_type="application/javascript", body=STUB)
                else: route.abort()
            ctx.route("https://challenges.cloudflare.com/**", cf)
            if key:   # the site built with a key: config carries it
                def cfg(route):
                    r = route.fetch(); route.fulfill(response=r, body=r.text().replace('"turnstile": ""', '"turnstile": "%s"' % key))
                ctx.route("**/assets/config.js*", cfg)
            return pg
        # No fixed waits: each step waits for what it expects (a new page, an error, a toast), up to 15 s
        def until(pg, js):
            try: pg.wait_for_function("() => (" + js + ")", timeout=15000)   # a function, not a bare expression: Saaz's policy forbids eval
            except Exception: pass   # the check that follows reports what was on screen
        def go(pg, h, sel):   # ready = the element is there and every form on the page is wired (else a fast click submits natively)
            pg.goto("about:blank"); pg.goto(SITE + h); pg.wait_for_selector(sel, timeout=20000)
            pg.wait_for_function("() => [].every.call(document.querySelectorAll('#view form'), function (f) { return !!f.onsubmit; })", timeout=20000)
        LEFT_OR_ERR = "!location.hash.startsWith('#/signin') || (document.querySelector('#err') || {}).textContent"
        def signin(pg, pw="demo1234"):
            go(pg, "#/signin", "input[name=email]"); pg.fill("input[name=email]", U); pg.fill("input[name=password]", pw); pg.click("#f button:not([type=button])"); until(pg, LEFT_OR_ERR)

        # 1. Today (no site key): nothing from Cloudflare, sign-in as before
        mode(); a = page(); signin(a)
        check("no key: sign-in works and nothing is loaded from Cloudflare", "#/signin" not in a.url and not a.cf, (a.url, a.cf))

        # 2. Key set, Supabase still without CAPTCHA (the safe order: ship the key first)
        b = page("1x00000000000000000000AA"); signin(b)
        check("key set, Supabase not yet checking: sign-in works and a token was made", "#/signin" not in b.url and b.evaluate("+sessionStorage.tsN || 0") == 1, (b.url, b.cf))

        # 3. Supabase checking CAPTCHA
        mode(captcha=True)
        c = page("1x00000000000000000000AA"); signin(c)
        check("CAPTCHA on: sign-in with the token works", "#/signin" not in c.url, c.url)
        n0 = c.evaluate("+sessionStorage.tsN || 0")
        go(c, "#/signup", "input[name=name]"); c.fill("input[name=name]", "Pat New"); c.fill("input[name=email]", "pat.new@x.test"); c.fill("input[name=password]", "demo1234")
        if c.locator("input[name=mobile]").count(): c.fill("input[name=mobile]", "+256700000000")
        c.click("#f button:not([type=button])"); until(c, "!location.hash.startsWith('#/signup') || (document.querySelector('#err') || {}).textContent || /Check your email/.test(document.body.innerText)")
        check("CAPTCHA on: creating an account works", sql("select count(*) from auth.users where email='pat.new@x.test'")[0][0] == 1, c.inner_text("#view")[:200])
        # Regression 26 Nov 2026: "name@company" (no .com) passed the browser's check and the popup said a link was on its way
        go(c, "#/forgot", "input[name=email]"); nr = c.evaluate("+sessionStorage.tsN || 0"); c.fill("input[name=email]", "pat@company"); c.click("#f button")
        check("an address with no domain ending is refused before anything is sent", "full email address" in c.evaluate("document.querySelector('#f input[name=email]').validationMessage")
              and "Check your email" not in c.inner_text("body") and c.evaluate("+sessionStorage.tsN || 0") == nr, c.inner_text("body")[:200])
        c.fill("input[name=email]", U); c.click("#f button"); until(c, "/Check your email|didn't pass/.test(document.body.innerText)")
        check("CAPTCHA on: the reset email is sent", "Check your email" in c.inner_text("body"))
        check("each attempt draws a new check (one token per attempt)", c.evaluate("+sessionStorage.tsN || 0") >= n0 + 2, c.evaluate("+sessionStorage.tsN || 0"))
        f = page("1x00000000000000000000AA"); go(f, "#/signin", "input[name=email]"); f.evaluate("window.__tsFail = true")
        f.fill("input[name=email]", U); f.fill("input[name=password]", "demo1234"); f.click("#f button:not([type=button])"); until(f, LEFT_OR_ERR)
        check("a check that fails says so and frees the button", "security check didn't pass" in f.inner_text("#err") and f.locator("#f button:not([type=button])").is_enabled(), f.inner_text("#err"))
        g = page("1x00000000000000000000AA", load=False); signin(g)
        check("a check that can't load says so plainly", "Couldn't load the security check" in g.inner_text("#err") and g.locator("#f button:not([type=button])").is_enabled(), g.inner_text("#err"))
        h = page(); signin(h)
        check("wrong order (CAPTCHA on, site without a key): refused with a plain message, not a crash", "security check didn't pass" in h.inner_text("#err") and "#/signin" in h.url, h.inner_text("#err"))
        mode()

        # 4. Reauthentication before a password change
        mode(reauth=True)
        r = page(); signin(r); go(r, "#/account", "#pw")
        r.fill("#pw input[name=password]", "newpass88"); r.fill("#pw input[name=again]", "newpass88"); r.click("#pw button"); until(r, "document.querySelector('#pw input[name=nonce]')")
        check("a password change asks for the emailed code", r.locator("#pw input[name=nonce]").count() == 1 and U in r.inner_text("#pwerr"), r.inner_text("#pwerr"))
        r.fill("#pw input[name=nonce]", "000000"); r.fill("#pw input[name=password]", "newpass88"); r.fill("#pw input[name=again]", "newpass88"); r.click("#pw button"); until(r, "/isn't right/.test(document.querySelector('#pwerr').textContent)")
        check("a wrong code is refused and the next press starts over", "isn't right" in r.inner_text("#pwerr") and r.locator("#pw input[name=nonce]").count() == 0, r.inner_text("#pwerr"))
        r.fill("#pw input[name=password]", "newpass88"); r.fill("#pw input[name=again]", "newpass88"); r.click("#pw button"); until(r, "document.querySelector('#pw input[name=nonce]')")
        r.fill("#pw input[name=nonce]", open(NONCE).read().strip()); r.fill("#pw input[name=password]", "newpass88"); r.fill("#pw input[name=again]", "newpass88"); r.click("#pw button"); until(r, "/Password changed/.test(document.body.innerText) || (!document.querySelector('#pw input[name=nonce]') && document.querySelector('#pwerr').textContent)")
        check("the right code changes the password", r.locator("#pw input[name=nonce]").count() == 0 and r.inner_text("#pwerr") == "", r.inner_text("#pwerr"))
        mode()
        s2 = page(); signin(s2, "newpass88")
        check("signing in with the new password works", "#/signin" not in s2.url, s2.url)
        check("no script errors", not errors, errors[:3])
        br.close()
finally:
    mode()
print(f"\n{ok} passed, {bad} failed"); sys.exit(1 if bad else 0)
