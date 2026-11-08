"""Performance budgets (8 Nov 2026, engineering standard). Fails when Saaz gets slower than agreed, so a slowdown is caught by
the change that causes it. Seeds 500 live cars (a realistic first year) and measures, on the local stack:
  - API: the visitor's car list, a filtered search, the search catalogue and an admin list (median of 5 calls)
  - Phone (390 px, CPU 4x slower, about 6.4 Mbit/s with 150 ms delay): home, Buy cars opened from a link, a car page.
    Time until real cars show, Largest Contentful Paint, layout shift, bytes downloaded
  - Laptop: an admin moving between Admin modules (Cars, Users, Garages, Reports, Audit) and back
Budgets come from measurements on 8 Nov 2026 with headroom (see BUDGET). The local stack doesn't compress or cache like GitHub
Pages and Supabase do, so these are worst-case numbers; real phones should be faster. Raising a budget is a decision recorded
in the commit. Usage: python3 tests/browser_perf_test.py <site url>   (fresh database)"""
import sys, os, json, time, statistics, base64, hmac, hashlib, struct, urllib.request, psycopg2
from PIL import Image
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import admin_session
SITE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8777/saaz/"
N = 500
BUDGET = {  # milliseconds unless named otherwise
    "api_browse": 250, "api_search": 120, "api_catalog": 120, "api_admin_cars": 400,
    "phone_home_cars": 4500, "phone_browse_cold": 4500, "phone_car_page": 3500,
    "phone_lcp": 4000, "phone_cls": 0.1,
    "phone_browse_kb": 1100,  # 921 KB on 8 Nov 2026, uncompressed: the whole car list (466 KB at 500 cars) comes down. Paging it (Scale study) cuts this
    "admin_switch": 1500,
}
db = psycopg2.connect(host="/var/tmp/saazpg", port=5433, user="postgres", dbname="sb"); db.autocommit = True; cur = db.cursor()
def sql(q, a=()): cur.execute("reset role"); cur.execute(q, a or None); return cur.fetchall() if cur.description else None
STORE = os.path.join(os.environ.get("SAAZ_TEST", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "sbtest")), "storage", "car-photos", "p")
os.makedirs(STORE, exist_ok=True)
for i in range(4): Image.new("RGB", (960, 720), (120 + i * 30, 150, 170)).save(os.path.join(STORE, f"p{i}.webp"), "WEBP", quality=70)
SEL = sql("insert into auth.users (email, raw_user_meta_data) values ('perf-seller@x.test','{\"name\":\"Perf Seller\"}') returning id")[0][0]
ADM = sql("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ('perf-admin@saaz.test','{\"name\":\"Perf Admin\"}',now()) returning id")[0][0]
sql("insert into admins (user_id, name, role) values (%s,'Perf Admin','admin')", (ADM,))
SECRET = "JBSWY3DPEHPK3PXP"; admin_session.claims(cur, ADM); sql("update auth.mfa_factors set secret=%s where user_id=%s", (SECRET, ADM))
sql("""insert into vehicles (vin, make, model) select 'PERF' || lpad(g::text, 13, '0'), (array['Toyota','Subaru','Honda','Nissan','Mazda'])[1 + g %% 5], 'Model ' || (g %% 9)
       from generate_series(1, %s) g""", (N,))
sql("""insert into listings (vehicle_id, seller_id, country, region, status, make, model, year, fuel, gearbox, body, colour, engine, mileage, plate, currency, price,
         description, photos, logbook_name_matches, owner_authorised, live_at)
       select v.id, %s, 'UG', (array['Kampala','Wakiso','Mukono','Entebbe'])[1 + g %% 4], 'live', v.make, v.model, 2008 + g %% 15, 'Petrol', 'Automatic',
         (array['Saloon','SUV','Hatchback','Wagon'])[1 + g %% 4], 'White', '1.8', 40000 + (g * 7919) %% 160000, 'UPF ' || lpad(g::text, 4, '0'), 'UGX',
         15000000 + ((g * 104729) %% 200) * 1000000, 'Clean car, one owner, full service history.', array['p/p' || (g %% 4) || '.webp'], true, true, now() - make_interval(mins => g)
       from generate_series(1, %s) g join vehicles v on v.vin = 'PERF' || lpad(g::text, 13, '0')""", (SEL, N))
sql("analyze")
REF = sql("select ref from listings order by live_at desc limit 1")[0][0]
ok = bad = 0; measured = {}
def check(name, value, key):
    global ok, bad
    limit = BUDGET[key]; measured[key] = value; good = value is not None and value <= limit
    if good: ok += 1
    else: bad += 1
    unit = "" if key == "phone_cls" else (" KB" if key.endswith("_kb") else " ms")
    print(("PASS " if good else "FAIL ") + f"{name}: {value}{unit} (budget {limit}{unit})", flush=True)

def b64(b): return base64.urlsafe_b64encode(b).rstrip(b"=").decode()
def anon(): h = b64(b'{"alg":"HS256","typ":"JWT"}'); p = b64(b'{"role":"anon"}'); return h + "." + p + "." + b64(hmac.new(b"saaz-local-test-secret-saaz-local-test-secret", (h + "." + p).encode(), hashlib.sha256).digest())
def api(fn, body):
    req = urllib.request.Request("http://127.0.0.1:54330/rpc/" + fn, data=json.dumps(body).encode(), headers={"Content-Type": "application/json", "Authorization": "Bearer " + anon()})
    times = []
    for _ in range(5):
        t = time.time(); urllib.request.urlopen(req, timeout=30).read(); times.append((time.time() - t) * 1000)
    return round(statistics.median(times))
check("API: visitor's car list (browse_listings)", api("browse_listings", {"p_country": "UG"}), "api_browse")
check("API: Ask Saaz search (search_cars, make and price)", api("search_cars", {"p": {"make": "Toyota", "price_max": 60000000}}), "api_search")
check("API: search catalogue", api("search_catalog", {}), "api_catalog")
c = admin_session.claims(cur, ADM); t = []
for _ in range(5):
    cur.execute("select set_config('request.jwt.claims', %s, false)", (c,)); cur.execute("set role authenticated"); s = time.time(); cur.execute("select count(*) from admin_listings('')"); cur.fetchall(); t.append((time.time() - s) * 1000); cur.execute("reset role")
check("API: Admin, Cars list (admin_listings)", round(statistics.median(t)), "api_admin_cars")

def totp(secret):
    k = base64.b32decode(secret); hh = hmac.new(k, struct.pack(">Q", int(time.time()) // 30), hashlib.sha1).digest(); o = hh[-1] & 15
    return "%06d" % ((struct.unpack(">I", hh[o:o + 4])[0] & 0x7fffffff) % 1000000)
PHONE_NET = {"offline": False, "latency": 150, "downloadThroughput": 800_000, "uploadThroughput": 93_750}
VITALS = """() => { window.__lcp = 0; window.__cls = 0;
  new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({type: 'largest-contentful-paint', buffered: true});
  new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({type: 'layout-shift', buffered: true}); }"""
with sync_playwright() as pw:
    br = pw.chromium.launch()
    def phone():
        ctx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=1); pg = ctx.new_page()
        cdp = ctx.new_cdp_session(pg); cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4}); cdp.send("Network.enable"); cdp.send("Network.emulateNetworkConditions", PHONE_NET)
        got = {"bytes": 0}; cdp.on("Network.loadingFinished", lambda e: got.__setitem__("bytes", got["bytes"] + e.get("encodedDataLength", 0)))
        pg.add_init_script(VITALS.replace("() => {", "(() => {", 1) + ")()"); return ctx, pg, got
    # Home: until real cars show
    ctx, pg, got = phone(); t = time.time(); pg.goto(SITE + "#/"); pg.wait_for_selector("[data-ref=latest-cars] .car", timeout=60000)
    check("phone: home shows cars", round((time.time() - t) * 1000), "phone_home_cars"); pg.wait_for_timeout(1500)
    check("phone: home Largest Contentful Paint", round(pg.evaluate("window.__lcp")), "phone_lcp")
    check("phone: home layout shift", round(pg.evaluate("window.__cls"), 3), "phone_cls"); ctx.close()
    # Buy cars opened from a link (WhatsApp): cold start
    ctx, pg, got = phone(); t = time.time(); pg.goto(SITE + "#/browse")
    pg.wait_for_function("() => { const v = document.querySelector('#view'), g = document.querySelector('[data-ref=results-grid]'); return v && !v.classList.contains('is-busy') && g && g.querySelector('.car'); }", timeout=60000)
    check(f"phone: Buy cars from a link, {N} cars", round((time.time() - t) * 1000), "phone_browse_cold"); pg.wait_for_timeout(800)
    check("phone: bytes downloaded for Buy cars (uncompressed locally)", round(got["bytes"] / 1024), "phone_browse_kb")
    check("phone: Buy cars layout shift", round(pg.evaluate("window.__cls"), 3), "phone_cls"); ctx.close()
    # A car page from a link
    ctx, pg, got = phone(); t = time.time(); pg.goto(SITE + "#/car/" + REF); pg.wait_for_selector("[data-ref=inspection-card], .price", timeout=60000)
    check("phone: car page from a link", round((time.time() - t) * 1000), "phone_car_page"); ctx.close()
    # Admin: moving between modules (laptop)
    ctx = br.new_context(viewport={"width": 1280, "height": 900}); a = ctx.new_page()
    a.goto(SITE + "#/signin"); a.locator("input[name=as][value=buyer]").check(force=True); a.fill("input[name=email]", "perf-admin@saaz.test"); a.fill("input[name=password]", "demo1234"); a.click("form button"); a.wait_for_timeout(1500)
    a.goto(SITE + "#/admin/verify"); a.wait_for_timeout(800); a.fill("input[name=password]", "demo1234"); a.click("#pf button"); a.wait_for_timeout(1200)
    a.fill("input[name=code]", totp(SECRET)); a.click("#cf button"); a.wait_for_timeout(1800)
    READY = "() => { const v = document.querySelector('#view'), m = v && v.querySelector('.adminmain'); return v && !v.classList.contains('is-busy') && m && m.innerText.trim().length > 20 && !/Loading/.test(m.innerText); }"
    worst = 0; seen = []
    for page in ["cars", "users", "garages", "reports", "audit", "cars", "users"]:
        t = time.time(); a.goto(SITE + "#/admin/" + page); a.wait_for_function(READY, timeout=30000); ms = round((time.time() - t) * 1000)
        seen.append(f"{page} {ms}"); worst = max(worst, ms)
    print("     admin pages: " + ", ".join(seen))
    if not a.evaluate("() => !!(window.Saaz && Saaz.isAdmin())"): print("FAIL the admin session was not set up, so the Admin timings mean nothing"); bad += 1
    check("laptop: slowest Admin module switch (Cars, Users, Garages, Reports, Audit and back)", worst, "admin_switch")
    br.close()
print(json.dumps(measured))
print(f"\n{ok} passed, {bad} failed"); sys.exit(1 if bad else 0)
