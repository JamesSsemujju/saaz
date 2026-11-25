"""Live check: is the Saaz site up, on HTTPS, serving the expected build, and can it reach its database?
Run by Deploy after publishing (--expect-build) and by Monitor every few hours. Read-only: GET and OPTIONS requests only,
nothing that writes, sends or costs money (Ask Saaz is checked for being deployed, never asked a question).
  python3 tools/ci/live_check.py [--site URL] [--expect-build "2026-11-08 10:12 abc1234"] [--wait 300] [--local]
--local skips the HTTPS checks (for the local stack at http://127.0.0.1:8777/saaz/)."""
import argparse, json, re, sys, time, urllib.error, urllib.parse, urllib.request
from html.parser import HTMLParser

ap = argparse.ArgumentParser()
ap.add_argument("--site", default="https://saaz.jayssemujju.workers.dev/"); ap.add_argument("--expect-build")  # --site default: production, the Cloudflare Worker serving main
ap.add_argument("--wait", type=int, default=0); ap.add_argument("--local", action="store_true")
ap.add_argument("--json", help="also write the result here (Monitor keeps it, see tools/ci/slo_report.py)")
ap.add_argument("--self-test", action="store_true", help="check the asset URL join for both site layouts, no network")
a = ap.parse_args(); SITE = a.site.rstrip("/") + "/"
if a.self_test:  # regression: assets were joined by splitting on /saaz/, which broke once production moved to / on Cloudflare
    for site, page, ref, want in [("https://x.workers.dev/", "app/", "/assets/saaz.css", "https://x.workers.dev/assets/saaz.css"),
                                  ("https://x.github.io/saaz/", "app/", "/saaz/assets/saaz.css", "https://x.github.io/saaz/assets/saaz.css"),
                                  ("http://127.0.0.1:8777/saaz/", "", "assets/a.js", "http://127.0.0.1:8777/saaz/assets/a.js"),
                                  ("https://x.workers.dev/", "app/", "app.js", "https://x.workers.dev/app/app.js")]:
        got = urllib.parse.urljoin(site + page, ref); assert got == want, f"{site}{page} + {ref}: {got}, expected {want}"
    print("live_check self-test: 4 checks passed"); sys.exit(0)
SLOW = 3.0  # seconds: any single answer slower than this fails the check (a phone on 3G waits far longer than the server)
results = []; timings = {}
def check(name, ok, detail=""):
    results.append((ok, name, detail)); print(("PASS " if ok else "FAIL ") + name + (f": {detail}" if detail else ""), flush=True)
def get(url, method="GET", headers=None, follow=True):
    req = urllib.request.Request(url, method=method, headers={"User-Agent": "saaz-live-check", **(headers or {})})
    opener = urllib.request.build_opener() if follow else urllib.request.build_opener(NoRedirect)
    t = time.time()
    try:
        r = opener.open(req, timeout=20); body = r.read(); return r.status, body.decode("utf-8", "replace"), time.time() - t, dict(r.headers)
    except urllib.error.HTTPError as e: return e.code, e.read().decode("utf-8", "replace"), time.time() - t, dict(e.headers)
    except Exception as e: return 0, str(e), time.time() - t, {}
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kw): return None
class Assets(HTMLParser):
    def __init__(self): super().__init__(); self.urls = []
    def handle_starttag(self, tag, attrs):
        d = dict(attrs)
        if tag == "script" and d.get("src"): self.urls.append(d["src"])
        if tag == "link" and d.get("rel") in ("stylesheet", "preload", "icon") and d.get("href"): self.urls.append(d["href"])

# 1. The build that is live (Pages can take a few minutes to show a new build everywhere)
# Backs off 5, 10, 20, 40, 60, 60... seconds instead of asking every 15: fewer requests while Pages is still publishing.
deadline = time.time() + a.wait; pause = 5
while True:
    code, cfg, secs, _ = get(SITE + "assets/config.js?nocache=" + str(int(time.time())))
    m = re.search(r"window\.SAAZ=(\{.*\});", cfg); conf = json.loads(m.group(1)) if m else {}
    if not a.expect_build or conf.get("build") == a.expect_build or time.time() > deadline: break
    time.sleep(min(pause, max(1, deadline - time.time()))); pause = min(pause * 2, 60)
check("config.js answers", code == 200 and bool(conf), f"HTTP {code}")
if a.expect_build: check("the live site serves the build just published", conf.get("build") == a.expect_build, f"live {conf.get('build')!r}, expected {a.expect_build!r}")
else: print(f"info live build: {conf.get('build')}")
check("config points at the real database, not a test stack", a.local or ("127.0.0.1" not in cfg and "localhost" not in cfg and conf.get("supabaseUrl", "").startswith("https://")))

# 2. Pages and every script and style they load
for path in ("", "app/", "how-it-works/"):
    code, html, secs, _ = get(SITE + path)
    check(f"page /{path} answers in time", code == 200 and secs < SLOW, f"HTTP {code} in {secs:.2f}s"); timings[f"page /{path}"] = round(secs * 1000)
    if code != 200: continue
    check(f"page /{path} carries the security policy", "Content-Security-Policy" in html)
    p = Assets(); p.feed(html)
    for u in sorted(set(p.urls)):
        if u.startswith(("http://", "https://", "//", "data:")): continue
        full = urllib.parse.urljoin(SITE + path, u)  # works for /saaz/ (Pages, local stack) and / (Cloudflare)
        c, _, s, _ = get(full)
        if c != 200 or s >= SLOW: check(f"asset {u} from /{path}", False, f"HTTP {c} in {s:.2f}s")
    check(f"page /{path}: all {len(set(p.urls))} scripts and styles load", not [r for r in results if not r[0] and r[1].startswith("asset ") and f"/{path}" in r[1]])

# 3. HTTPS only
if not a.local:
    code, _, _, h = get(SITE.replace("https://", "http://"), follow=False)
    check("plain http is sent to https", code in (301, 308) and h.get("Location", "").startswith("https://"), f"HTTP {code} -> {h.get('Location')}")

# 4. The database and sign-in service answer (read-only calls with the public key)
sb, key = conf.get("supabaseUrl", ""), conf.get("supabaseAnonKey", "")
if sb and key:
    H = {"apikey": key, "Authorization": "Bearer " + key}
    code, body, secs, _ = get(sb + "/rest/v1/rpc/search_catalog", headers=H)
    check("database answers a visitor's read (search_catalog)", code == 200 and secs < SLOW, f"HTTP {code} in {secs:.2f}s"); timings["database read"] = round(secs * 1000)
    code, body, secs, _ = get(sb + "/auth/v1/health", headers=H)
    check("sign-in service is healthy", code == 200, f"HTTP {code} in {secs:.2f}s"); timings["sign-in health"] = round(secs * 1000)
    if not a.local:
        code, body, secs, _ = get(sb + "/functions/v1/ask-saaz", method="OPTIONS", headers={"Origin": SITE.split("/saaz/")[0], "Access-Control-Request-Method": "POST"})
        check("Ask Saaz is deployed", code in (200, 204), f"HTTP {code}")
else:
    check("database settings present in config.js", False, "no supabaseUrl or key")

bad = [r for r in results if not r[0]]
print(f"\nLive check: {len(results) - len(bad)} of {len(results)} passed.")
print("timings (ms): " + ", ".join(f"{k} {v}" for k, v in timings.items()))
if a.json:
    with open(a.json, "w") as f: json.dump({"at": int(time.time()), "build": conf.get("build"), "ok": not bad, "failed": [r[1] for r in bad], "ms": timings}, f)
sys.exit(1 if bad else 0)
