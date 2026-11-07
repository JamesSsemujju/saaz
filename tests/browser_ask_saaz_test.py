"""Ask Saaz in the browser (part 28) on the local stack, with the ask-saaz Edge Function running in Deno and a stand-in for
the Anthropic API (the stand-in answers instantly, so the times printed are Saaz's own, not the model's).
Usage: python3 tests/browser_ask_saaz_test.py <site url> <width>   (fresh database; needs deno; port 8000 free)
Covers: the home page link opens Buy cars with the box ready; asking shows the sentence, the tags and only cars that
exist; a follow-up refines; nothing exact shows similar cars, said plainly; signed out, importing asks you to sign in;
signed in, "Ask Saaz to import it" sends the request; the filters and full list still work below; no sideways scroll; no errors."""
import sys, os, json, time, threading, subprocess, base64, hmac, hashlib, urllib.request, psycopg2
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from playwright.sync_api import sync_playwright
SITE, W = sys.argv[1], int(sys.argv[2])
HERE = os.path.dirname(os.path.abspath(__file__)); FN = os.path.join(HERE, "..", "supabase", "functions", "ask-saaz", "index.ts"); DENO = os.environ.get("DENO", "deno")
db = psycopg2.connect(host="/var/tmp/saazpg", port=5433, user="postgres", dbname="sb"); db.autocommit = True; cur = db.cursor()
def sql(q, a=()): cur.execute(q, a or None); return cur.fetchall() if cur.description else None
B = sql("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ('askb@x.test','{\"name\":\"Bea Buyer\",\"country\":\"UG\"}',now()) returning id")[0][0]
sql("update profiles set mobile='+256772333444' where id=%s", (B,))
S = sql("insert into auth.users (email, raw_user_meta_data) values ('asks@x.test','{\"name\":\"S\"}') returning id")[0][0]
for i, (mk, md, bd, pr) in enumerate([("Toyota", "Harrier", "SUV", 95_000_000), ("Toyota", "RAV4", "SUV", 58_000_000), ("Honda", "Fit", "Hatchback", 18_000_000)]):
    v = sql("insert into vehicles (vin, make, model) values (%s,%s,%s) returning id", ("JTBRW%012d" % i, mk, md))[0][0]
    sql("""insert into listings (vehicle_id, seller_id, country, region, status, make, model, year, fuel, gearbox, body, colour, engine, mileage, plate, currency, price,
          description, photos, logbook_name_matches, owner_authorised, live_at) values (%s,%s,'UG','Kampala','live',%s,%s,2015,'Petrol','Automatic',%s,'White','2.0',80000,%s,'UGX',%s,
          'Clean car, one owner, full service history.',array['a.webp'],true,true,now())""", (v, S, mk, md, bd, "UBR %03dA" % i, pr))
ANSWERS = {"suv under 60m": {"reply": "Here are SUVs under UGX 60m.", "understood": ["SUV", "under UGX 60m"], "exact": {"body": "SUV", "price_max": 60000000}, "similar": {"body": "SUV"}},
           "cheaper": {"reply": "Cheaper SUVs, under UGX 40m.", "understood": ["SUV", "under UGX 40m"], "exact": {"body": "SUV", "price_max": 40000000}, "similar": {"price_max": 40000000}}}
class AI(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0)))); last = body["messages"][-1]["content"].lower()
        ans = next((v for k, v in ANSWERS.items() if k in last), {"reply": "I help find cars on Saaz.", "understood": [], "exact": {}, "similar": {}})
        b = json.dumps({"type": "message", "role": "assistant", "content": [{"type": "tool_use", "id": "t", "name": "show_cars", "input": ans}]}).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
srv = ThreadingHTTPServer(("127.0.0.1", 54411), AI); threading.Thread(target=srv.serve_forever, daemon=True).start()
def b64(b): return base64.urlsafe_b64encode(b).rstrip(b"=").decode()
h = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode()); p = b64(json.dumps({"role": "service_role", "exp": int(time.time()) + 3600}).encode())
SERVICE = h + "." + p + "." + b64(hmac.new(b"saaz-local-test-secret-saaz-local-test-secret", (h + "." + p).encode(), hashlib.sha256).digest())
env = dict(os.environ, SUPABASE_URL="http://127.0.0.1:54321", SUPABASE_SERVICE_ROLE_KEY=SERVICE, SAAZ_SITE_URL=SITE, ANTHROPIC_API_KEY="test", ANTHROPIC_BASE_URL="http://127.0.0.1:54411",
           NO_PROXY="127.0.0.1,localhost", no_proxy="127.0.0.1,localhost")
fn = subprocess.Popen([DENO, "run", "--allow-net", "--allow-env", "--allow-read", FN], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
for _ in range(120):
    try: urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:8000/", method="OPTIONS"), timeout=1); break
    except Exception: time.sleep(0.25)
ok = bad = 0
def check(n, c, x=""):
    global ok, bad
    if c: ok += 1; print("PASS", f"{n} @{W}")
    else: bad += 1; print("FAIL", f"{n} @{W}", str(x)[:400])
errors = []; SHOTS = os.environ.get("SHOTS"); tag = "Desktop" if W >= 1024 else "Phone"
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch()
        def page():
            ctx = br.new_context(viewport={"width": W, "height": 900}); pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e))); return pg
        def go(pg, hh): pg.goto("about:blank"); pg.goto(SITE + hh); pg.wait_for_timeout(1300)
        def asking(pg, text):
            n = pg.locator(".askturn").count(); pg.fill("#askq", text); t = time.time(); pg.click("#askf button")
            pg.wait_for_function("n => document.querySelectorAll('.askturn').length > n && !document.querySelector('.ask-wait')", arg=n, timeout=30000)
            return round((time.time() - t) * 1000)
        v = page(); go(v, "#/")
        v.click("[data-ref=quick-search] a:has-text('Ask Saaz')"); v.wait_for_timeout(1300)
        check("home: 'Describe it to Ask Saaz' opens Buy cars with the box ready", "#/browse" in v.url and v.evaluate("document.activeElement && document.activeElement.id") == "askq")
        ms = asking(v, "Family SUV under 60m, automatic")
        print(f"   from Ask to the answer on screen: {ms} ms (the stand-in model answers at once)")
        t = v.locator(".askturn").last.inner_text()
        check("the answer: what you asked, the sentence, the tags", "Family SUV under 60m" in t and "Here are SUVs under UGX 60m." in t and "suv · under ugx 60m" in t.lower(), t)
        cars = [c.get_attribute("data-ref-key") for c in v.locator(".askturn").last.locator(".car").all()]
        check("only cars that exist and match (the RAV4)", len(cars) == 1 and v.locator(".askturn").last.locator(".car-name").inner_text() == "2015 Toyota RAV4", cars)
        check("the answer is quick on Saaz's side (under 1.5 s with an instant model)", ms < 1500, ms)
        asking(v, "cheaper")
        t2 = v.locator(".askturn").last.inner_text()
        check("a follow-up refines; nothing exact, so cars like it, said plainly", "Nothing on Saaz matches exactly" in t2 and "Honda Fit" in t2, t2)
        check("signed out: importing asks you to sign in", v.locator(".askturn").last.locator("a:has-text('Sign in to ask Saaz to import it')").count() == 1)
        check("the filters and the full list are still there below", v.locator("#flt").count() == 1 and v.locator("[data-ref=results-grid] .car").count() == 3)
        check("the conversation stays when the filters change", (v.click("#flt .go"), v.wait_for_timeout(1200), v.locator(".askturn").count())[2] == 2)
        if SHOTS: v.screenshot(path=os.path.join(SHOTS, f"Saaz_AskSaaz_{tag}_2026-11-07.png"), full_page=False)
        check("no sideways scroll", v.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"))

        b = page(); go(b, "#/signin"); b.check("input[name=as][value=buyer]"); b.fill("input[name=email]", "askb@x.test"); b.fill("input[name=password]", "demo1234"); b.click("form button"); b.wait_for_timeout(1500)
        go(b, "#/browse"); asking(b, "suv under 60m"); asking(b, "cheaper")
        b.locator(".askturn").last.locator("[data-import]").click(); b.wait_for_timeout(1800)
        rq = sql("select wanted, mobile, filters from import_requests where user_id=%s", (B,))
        check("signed in: 'Ask Saaz to import it' sends what was asked, with the buyer's number", rq and "suv under 60m. cheaper" in rq[0][0].lower() and rq[0][1] == "+256772333444" and rq[0][2] == {"body": "SUV", "price_max": 40000000}, rq)
        check("and the page says so", "Saaz has your import request" in b.locator(".askturn").last.inner_text())
        check("no script errors", not errors, errors[:3])
        br.close()
finally:
    fn.terminate(); fn.wait()
print(f"\n{ok} passed, {bad} failed")
