"""Sessions in the browser (8 Nov 2026, engineering standard): sign in, sign out, a session that ends on its own, a token
that expires and refreshes, sign-out in another tab, and role pages refused to the wrong person. Each check looks at what
the person sees AND at what is left behind (stored tokens, sessions in the database), because a page that looks signed out
while a token still works is not signed out.
Usage: python3 tests/browser_session_test.py <site url>   (fresh database, stack up)"""
import sys, json, time, base64, hmac, hashlib, urllib.request, urllib.error, psycopg2
from playwright.sync_api import sync_playwright
SITE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8777/saaz/"
AUTH = "http://127.0.0.1:54321/auth/v1"
db = psycopg2.connect(host="/var/tmp/saazpg", port=5433, user="postgres", dbname="sb"); db.autocommit = True; cur = db.cursor()
def sql(q, a=()): cur.execute(q, a or None); return cur.fetchall() if cur.description else None
BUYER = sql("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ('sess@x.test','{\"name\":\"Sess Buyer\"}',now()) returning id")[0][0]
ok = bad = 0
def check(n, c, x=""):
    global ok, bad
    if c: ok += 1; print("PASS", n)
    else: bad += 1; print("FAIL", n, str(x)[:300])
def sessions(): return sql("select count(*) from auth.sessions where user_id=%s", (BUYER,))[0][0]
def b64(b): return base64.urlsafe_b64encode(b).rstrip(b"=").decode()
def expired_token(uid, sid):
    h = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    p = b64(json.dumps({"sub": str(uid), "role": "authenticated", "aud": "authenticated", "exp": int(time.time()) - 60, "session_id": str(sid)}).encode())
    return h + "." + p + "." + b64(hmac.new(b"saaz-local-test-secret-saaz-local-test-secret", (h + "." + p).encode(), hashlib.sha256).digest())
def refresh(rt):
    req = urllib.request.Request(AUTH + "/token?grant_type=refresh_token", data=json.dumps({"refresh_token": rt}).encode(), method="POST", headers={"Content-Type": "application/json"})
    try: return urllib.request.urlopen(req, timeout=5).status
    except urllib.error.HTTPError as e: return e.code

with sync_playwright() as pw:
    br = pw.chromium.launch(); ctx = br.new_context(viewport={"width": 390, "height": 844}); pg = ctx.new_page()
    def go(h, wait=1300): pg.goto(SITE + h); pg.wait_for_timeout(wait)
    def load(h, wait=2500): pg.goto("about:blank"); go(h, wait)  # a real page load, not a hash change: the app starts from what is stored
    def view(): return pg.inner_text("#view")
    def token(p=None):
        return (p or pg).evaluate("() => { for (const k of Object.keys(localStorage)) if (/^sb-.*-auth-token/.test(k)) return JSON.parse(localStorage.getItem(k)); return null }")
    def sign_in():
        go("#/signin"); pg.locator("input[name=as][value=buyer]").check(force=True); pg.fill("input[name=email]", "sess@x.test"); pg.fill("input[name=password]", "demo1234")
        pg.click("form button"); pg.wait_for_timeout(1800)

    # 1. Signed out, a page that needs an account shows a sign-in option, never the page
    go("#/inbox")
    check("signed out: Inbox asks to sign in", "Sign in to see this page" in view(), view()[:200])
    # 2. Sign in
    sign_in(); go("#/inbox")
    t = token()
    check("signed in: Inbox opens, a session is stored and one session exists in the database",
          "Sign in to see this page" not in view() and t and t.get("refresh_token") and sessions() == 1, (view()[:120], sessions()))
    old_rt = t["refresh_token"] if t else ""
    # 3. Wrong role: a buyer gets no Admin page (same answer as a missing page) and no seller tools leak in
    go("#/admin")
    check("buyer opening Admin sees 'Page not found', nothing of Admin", "Page not found" in view() and "Users" not in view(), view()[:200])
    # 4. Sign out with the button
    go("#/browse"); pg.click("details.acct > summary, .acct summary, summary:has-text('Sess')", timeout=5000) if pg.locator("details summary").count() else None
    pg.wait_for_timeout(300); pg.click("#signout"); pg.wait_for_timeout(2200)
    check("sign out: lands on the public site root", pg.url.rstrip("/").split("#")[0] == SITE.rstrip("/") and "#/inbox" not in pg.url, pg.url)
    check("sign out: no Supabase token left in the browser", token() is None, token())
    check("sign out: every session of this account ended in the database (all devices)", sessions() == 0, sessions())
    check("sign out: the old refresh token is refused", refresh(old_rt) == 400, refresh(old_rt))
    go("#/inbox")
    check("sign out: Inbox asks to sign in again", "Sign in to see this page" in view(), view()[:200])
    pg.go_back(); pg.wait_for_timeout(1200)
    check("sign out: Back shows no private page", "sess@x.test" not in pg.inner_text("body") and "Sess Buyer" not in pg.inner_text("body"))

    # 5. The access token expired but the session is alive: it refreshes quietly and the person stays signed in
    sign_in(); t = token(); sid = sql("select id from auth.sessions where user_id=%s", (BUYER,))[0][0]
    pg.evaluate("""([tok]) => { for (const k of Object.keys(localStorage)) if (/^sb-.*-auth-token/.test(k)) {
        const s = JSON.parse(localStorage.getItem(k)); s.access_token = tok; s.expires_at = Math.floor(Date.now() / 1000) - 60; localStorage.setItem(k, JSON.stringify(s)); } }""", [expired_token(BUYER, sid)])
    load("#/inbox")
    t2 = token()
    check("expired token, live session: refreshed without asking, Inbox still opens",
          "Sign in to see this page" not in view() and t2 and t2.get("expires_at", 0) > time.time(), (view()[:120], t2 and t2.get("expires_at")))

    # 6. The session ended on the server (expired or revoked by Saaz) while the page was closed
    sql("delete from auth.sessions where user_id=%s", (BUYER,))
    pg.evaluate("""() => { for (const k of Object.keys(localStorage)) if (/^sb-.*-auth-token/.test(k)) {
        const s = JSON.parse(localStorage.getItem(k)); s.expires_at = Math.floor(Date.now() / 1000) - 60; localStorage.setItem(k, JSON.stringify(s)); } }""")
    load("#/inbox", 3500)
    body = pg.inner_text("body")
    check("ended session: no private page, the person is told to sign in again",
          "Sign in to see this page" in body or "session ended" in body.lower(), body[:300])
    check("ended session: the dead token is removed from the browser", token() is None, token())

    # 7. Signed out in another tab: this tab follows
    sign_in(); go("#/inbox")
    other = ctx.new_page(); other.goto(SITE + "#/browse"); other.wait_for_timeout(1500)
    if other.locator("details summary").count(): other.locator("details summary").first.click(); other.wait_for_timeout(300)
    other.click("#signout"); other.wait_for_timeout(2500)
    pg.wait_for_timeout(1500); go("#/inbox")
    check("signed out in another tab: this tab no longer opens private pages", "Sign in to see this page" in view() and token() is None, (view()[:150], token()))
    br.close()
print(f"\n{ok} passed, {bad} failed"); sys.exit(1 if bad else 0)
