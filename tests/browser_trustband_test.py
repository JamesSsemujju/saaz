"""9 Nov 2026, James: use the space under Sign in for trusted garages, reports and quick finds. On the local stack:
nothing to show leaves the band hidden; with data, three columns under the form on a laptop and one after another on a phone;
only certified garages, ordered by reports on cars for sale; only current reports, as issued; quick finds that lead to the
right filtered list; names escaped; the art direction (hairlines, no pills, no panels).
Usage: python3 tests/browser_trustband_test.py <site url> <width>   (fresh database; it adds its own garages and cars)"""
import sys, json, datetime, psycopg2
from playwright.sync_api import sync_playwright
SITE, W = sys.argv[1], int(sys.argv[2])
db = psycopg2.connect(host="/var/tmp/saazpg", port=5433, user="postgres", dbname="sb"); db.autocommit = True; cur = db.cursor()
def sql(q, a=()): cur.execute(q, a or None); return cur.fetchall() if cur.description else None
ok = bad = 0
def check(n, c, x=""):
    global ok, bad
    if c: ok += 1; print("PASS", n)
    else: bad += 1; print("FAIL", n, str(x)[:400])
errors = []
with sync_playwright() as p:
    br = p.chromium.launch()
    def new():
        pg = br.new_context(viewport={"width": W, "height": 900}).new_page(); pg.on("pageerror", lambda e: errors.append(str(e))); return pg
    def signin(pg): pg.goto("about:blank"); pg.goto(SITE + "#/signin"); pg.wait_for_selector("input[name=email]", timeout=20000); pg.wait_for_timeout(1500)

    pg = new(); signin(pg)
    check("nothing on Saaz yet: the band stays hidden", pg.locator("[data-ref=trust-band]").is_hidden())

    # Data: three certified garages, one applied, cars with current, expired and no reports
    now = datetime.datetime.now(datetime.timezone.utc)
    SEL = sql("insert into auth.users (email, raw_user_meta_data) values ('band-seller@x.test', %s) returning id", (json.dumps({"name": "Sam"}),))[0][0]
    MEM = sql("insert into auth.users (email, raw_user_meta_data) values ('band-mech@x.test', %s) returning id", (json.dumps({"name": "Mo"}),))[0][0]
    G = {}
    for name, st, yrs in (("Kato Motors", "certified", 12), ("Ntinda Auto <img src=x onerror=alert(1)>", "certified", 5), ("Quiet Garage", "certified", None), ("Applied Garage", "applied", 3)):
        G[name] = sql("""insert into garages (name, business_type, country, region, address, phone, registration_no, years, specialties, honest_declaration, status, certified_at)
                         values (%s,'garage','UG','Kampala','Plot 1','0700000000','REG1',%s,%s,true,%s,%s) returning id""",
                      (name, yrs, ["Engines", "Electrics", "Bodywork"], st, now if st == "certified" else None))[0][0]
    CARS = [("Toyota", "Harrier", "SUV", 96000000, "Kato Motors", "pass", 88, 30), ("Toyota", "Premio", "Saloon", 38000000, "Kato Motors", "conditional", 71, 30),
            ("Subaru", "Forester", "SUV", 60000000, "Ntinda Auto <img src=x onerror=alert(1)>", "pass", 80, 30), ("Mazda", "Demio", "Hatchback", 22000000, "Kato Motors", "fail", 40, -2),
            ("Nissan", "X-Trail", "SUV", 75000000, None, None, None, None)]
    for i, (mk, md, bd, pr, gname, verdict, score, days) in enumerate(CARS):
        vid = sql("insert into vehicles (vin, make, model) values (%s,%s,%s) returning id", ("JTBAND%011d" % i, mk, md))[0][0]
        lid = sql("""insert into listings (vehicle_id, seller_id, country, region, status, make, model, year, fuel, gearbox, body, colour, engine, mileage, plate, currency, price,
               description, photos, logbook_name_matches, owner_authorised, live_at) values (%s,%s,'UG','Kampala','live',%s,%s,2016,'Petrol','Automatic',%s,'White','1.5',80000,%s,'UGX',%s,'Clean',%s,true,true,%s) returning id""",
                  (vid, SEL, mk, md, bd, "UBB %03dB" % i, pr, ["a.webp"], now - datetime.timedelta(minutes=i)))[0][0]
        if gname:
            rid = sql("""insert into reviews (listing_id, vehicle_id, garage_id, member_id, status, verdict, score, garage_name, issued_at, valid_until)
                         values (%s,%s,%s,%s,'issued',%s,%s,%s,now(),current_date + %s) returning id""", (lid, vid, G[gname], MEM, verdict, score, gname, days))[0][0]
            sql("update listings set current_review_id = %s where id = %s", (rid, lid))

    signin(pg); pg.wait_for_selector("[data-ref=trust-band]:not([hidden])", timeout=20000)
    band = pg.inner_text("[data-ref=trust-band]")
    pg.wait_for_timeout(500); gar = pg.inner_text("[data-ref=band-garages]"); rep = pg.text_content("[data-ref=band-reports]"); qf = pg.inner_text("[data-ref=band-quick]")
    check("only certified garages are shown", "Kato Motors" in gar and "Quiet Garage" in gar and "Applied Garage" not in gar, gar)
    check("garages ordered by reports on cars for sale, with the count", gar.index("Kato Motors") < gar.index("Ntinda") < gar.index("Quiet Garage") and "2 reports on cars for sale" in gar, gar)
    check("a garage name is shown as text, never run", "<img src=x" in gar and pg.locator("[data-ref=trust-band] img").count() == 0)
    check("reports: current ones as issued (verdict, score, garage)", "Harrier" in rep and "88/100" in rep and "Pass with advice" in rep and "Kato Motors" in rep, rep)
    check("reports: an expired report and a car without one are not shown", "Demio" not in rep and "X-Trail" not in rep, rep)
    check("quick finds count the cars there are", "SUV\n3" in qf.replace("\t", "\n") and "Toyota\n2" in qf.replace("\t", "\n") and "All cars for sale\n5" in qf.replace("\t", "\n"), qf)
    check("nothing invented: no stars, quotes or customer names", not any(w in band for w in ("★", "“", "stars", "Sam", "Mo ")), band)

    lay = pg.evaluate("""() => { const b = document.querySelector('[data-ref=trust-band]').getBoundingClientRect(), f = document.querySelector('.split > .narrow form').getBoundingClientRect(),
      s = document.querySelector('.split').getBoundingClientRect(), cols = [...document.querySelectorAll('[data-ref=trust-band] > div')].map(c => c.getBoundingClientRect()),
      cs = getComputedStyle(document.querySelector('[data-ref=trust-band]'));
      return {top: b.top, splitBottom: s.bottom, left: b.left, right: b.right, sl: s.left, sr: s.right, cols: cols.map(c => [Math.round(c.left), Math.round(c.top), Math.round(c.width)]),
              fb: f.bottom, line: cs.borderTopWidth, sideways: document.documentElement.scrollWidth > innerWidth}; }""")
    check("the band sits under the form and photo, on the same edges", lay["top"] >= lay["splitBottom"] - 1 and abs(lay["left"] - lay["sl"]) < 2 and abs(lay["right"] - lay["sr"]) < 2, lay)
    if W >= 1024: check("laptop: three equal columns side by side", len(lay["cols"]) == 3 and len({c[1] for c in lay["cols"]}) == 1 and max(c[2] for c in lay["cols"]) - min(c[2] for c in lay["cols"]) < 3, lay["cols"])
    else: check("phone: the columns one after another, after the form", all(lay["cols"][i][1] < lay["cols"][i + 1][1] for i in range(len(lay["cols"]) - 1)) and lay["top"] > lay["fb"], lay)
    check("a hairline above the band, no sideways scroll", lay["line"] == "1px" and not lay["sideways"], lay)
    art = pg.evaluate("""() => [...document.querySelectorAll('[data-ref=trust-band] *')].filter(e => { const s = getComputedStyle(e);
      return parseFloat(s.borderTopLeftRadius) > 2 || (s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== getComputedStyle(document.body).backgroundColor); }).map(e => e.tagName + '.' + e.className)""")
    check("art direction: no pills, rounded boxes or panels in the band", not art, art)
    small = pg.evaluate("() => [...document.querySelectorAll('[data-ref=trust-band] a')].filter(a => a.getBoundingClientRect().height < 24).map(a => a.textContent)")
    check("every link is big enough to tap", not small, small)

    pg.click("[data-ref=band-quick] a[href='#/browse?body=SUV']"); pg.wait_for_timeout(2000)
    names = pg.evaluate("() => [...document.querySelectorAll('.car-name')].map(e => e.textContent)")
    check("a quick find opens Buy cars with that filter", "browse?body=SUV" in pg.url and len(names) == 3 and all(any(m in n for m in ("Harrier", "Forester", "X-Trail")) for n in names), names)
    signin(pg); pg.wait_for_selector("[data-ref=band-reports] a", timeout=20000); pg.click("[data-ref=band-reports] a >> nth=0"); pg.wait_for_timeout(1800)
    check("a report line opens that car", "#/car/SZ-" in pg.url and "Harrier" in pg.inner_text("#view"), pg.url)
    check("no script errors", not errors, errors[:3])
    br.close()
print(f"\n{ok} passed, {bad} failed"); sys.exit(1 if bad else 0)
