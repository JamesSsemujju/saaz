"""12 Nov 2026: six UX laws applied to Saaz, each proved in the browser (project-docs/Saaz_UXLaws_2026-11-12.md).
1 What needs the seller goes first: an offer to answer, an agreed deal, a garage that wrote, above everything else; demand and
  offer rules only once buyers can see the car; the car's record folds away (choice overload, and not hiding news).
2 The payment-scam warning is in the deal's history, styled like the other entries, for buyer and seller (banner blindness).
3 On a 360 x 740 phone the home Search button is on the first screen and the next section peeks in (closure).
4 Money fields echo the amount as "UGX 128,000,000 (128 million)" while typing (fill in what you know, fewer 10x mistakes).
5 Progress is one joined path; the step waited on is a ring, not the darkest bar; the deal page has its own path (connectedness).
6 A pop-up's backdrop leaves the page behind at about 2.5:1 (figure and ground).
No fixed waits: every step waits for what it expects.
Usage: python3 tests/browser_ux_laws_test.py <site url> <width>   (fresh database)"""
import sys, json, datetime, psycopg2
from playwright.sync_api import sync_playwright
SITE, W = sys.argv[1], int(sys.argv[2])
db = psycopg2.connect(host="/var/tmp/saazpg", port=5433, user="postgres", dbname="sb"); db.autocommit = True; cur = db.cursor()
def sql(q, a=()): cur.execute(q, a or None); return cur.fetchall() if cur.description else None
def user(e, n): return sql("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values (%s,%s,now()) returning id", (e, json.dumps({"name": n, "country": "UG"})))[0][0]
ok = bad = 0
def check(n, c, x=""):
    global ok, bad
    if c: ok += 1; print("PASS", f"{n} @{W}")
    else: bad += 1; print("FAIL", f"{n} @{W}", str(x)[:400])

SEL, BUY = user("uxsel@x.test", "Sam Seller"), user("uxbuy@x.test", "Bob Buyer")
def listing(status, plate, vin):
    v = sql("insert into vehicles (vin, make, model) values (%s,'Toyota','Harrier') returning id", (vin,))[0][0]
    return sql("""insert into listings (vehicle_id, seller_id, country, region, status, make, model, year, fuel, gearbox, body, colour, engine, mileage, plate, currency, price,
           description, photos, logbook_name_matches, owner_authorised, live_at) values (%s,%s,'UG','Kampala',%s,'Toyota','Harrier',2016,'Petrol','Automatic','SUV','Black','2.0',80000,%s,'UGX',100000000,
           'Clean car',%s,true,true,%s) returning id""", (v, SEL, status, plate, ["a.webp"], datetime.datetime.now(datetime.timezone.utc) if status in ("live", "reserved") else None))[0][0]
LIVE, WAIT, RES = listing("live", "UBX 101A", "JTUXLAWS000000001"), listing("awaiting_review", "UBX 102A", "JTUXLAWS000000002"), listing("reserved", "UBX 103A", "JTUXLAWS000000003")
D1 = sql("insert into deals (listing_id, buyer_id, amount, last_by, buyer_ok) values (%s,%s,90000000,'buyer',true) returning id", (LIVE, BUY))[0][0]
D3 = sql("insert into deals (listing_id, buyer_id, amount, last_by, buyer_ok, seller_ok, status) values (%s,%s,98000000,'seller',true,true,'agreed') returning id", (RES, BUY))[0][0]
G = sql("""insert into garages (name, business_type, country, region, address, phone, registration_no, status) values ('Lens Motors','garage','UG','Kampala','Plot 1','+256700000001','URSB-UX','certified') returning id""")[0][0]
sql("insert into conversations (listing_id, garage_id, garage_first_message_at, deadline) values (%s,%s,now(),now() + interval '1 day')", (WAIT, G))

errors = []
with sync_playwright() as p:
    br = p.chromium.launch()
    def until(pg, js, t=15000):
        try: pg.wait_for_function("() => (" + js + ")", timeout=t)   # a function, not a bare expression: Saaz's policy forbids eval
        except Exception: pass   # the check that follows reports what was on screen
    def page(w=W, h=900):
        pg = br.new_context(viewport={"width": w, "height": h}).new_page(); pg.on("pageerror", lambda e: errors.append(str(e))); return pg
    def go(pg, h, sel):
        pg.goto("about:blank"); pg.goto(SITE + h); pg.wait_for_selector(sel, timeout=20000)
    def signin(pg, email):
        go(pg, "#/signin", "input[name=email]")
        until(pg, "[].every.call(document.querySelectorAll('#view form'), function (f) { return !!f.onsubmit; })")
        pg.fill("input[name=email]", email); pg.fill("input[name=password]", "demo1234"); pg.click("#f button:not([type=button])")
        until(pg, "!location.hash.startsWith('#/signin')")
    top = lambda pg, sel: pg.evaluate("s => { const e = document.querySelector(s); return e ? e.getBoundingClientRect().top + scrollY : null; }", sel)
    h2top = lambda pg, text: pg.evaluate("t => { const e = [...document.querySelectorAll('#view h2')].find(h => h.textContent.trim() === t); return e ? e.getBoundingClientRect().top + scrollY : null; }", text)

    # 1 and 4 and 5: the seller's live car with an offer waiting
    s = page(); signin(s, "uxsel@x.test")
    go(s, "#/my/cars/" + str(LIVE), "[data-ref=needs-you]")
    needs = s.inner_text("[data-ref=needs-you]")
    check("an offer to answer is listed under Waiting for you", "Offer UGX 90,000,000" in needs and "accept, counter or decline" in needs, needs)
    n, o, d = top(s, "[data-ref=needs-you]"), h2top(s, "Offers"), h2top(s, "Demand")
    check("Waiting for you comes before Offers and Demand", n is not None and o is not None and d is not None and n < o < d, (n, o, d))
    check("a live car shows demand and offer rules", d is not None and s.locator("#rules").count() == 1)
    check("the car's history is folded away", s.locator("details.fold:not([open]) >> text=History of this car").count() == 1)
    steps = s.evaluate("() => [...document.querySelectorAll('.progress li')].map(l => l.className + ':' + l.textContent)")
    check("progress: three steps done, the deal is the step waited on, nothing ahead is done", steps == ["done:Listed", "done:Saaz inspection", "done:Approved", "now:Deal agreed", ":Sold"], steps)
    path = s.evaluate("""() => { const ol = document.querySelector('.progress'), li = ol.querySelectorAll('li'), b = (e, p) => getComputedStyle(e, p);
      return { gap: b(ol).columnGap, firstLeft: b(li[0], '::before').left, lastRight: b(li[li.length - 1], '::before').right, w: li[0].getBoundingClientRect().width,
               nowDot: b(li[3], '::after').backgroundColor, doneDot: b(li[0], '::after').backgroundColor }; }""")
    check("progress is one joined line from the first step to the last", path["gap"] in ("0px", "normal") and abs(float(path["firstLeft"][:-2]) - path["w"] / 2) < 1.5 and abs(float(path["lastRight"][:-2]) - path["w"] / 2) < 1.5, path)
    check("the step waited on is a ring, done steps are filled", path["nowDot"] != path["doneDot"], path)
    s.fill("#pricef input[name=price]", "128000000")
    until(s, "/128 million/.test((document.querySelector('#pricef [data-ref=money-echo]') || {}).textContent || '')")
    echo = s.inner_text("#pricef [data-ref=money-echo]") if s.locator("#pricef [data-ref=money-echo]").count() else ""
    check("a price echoes as UGX with the amount in words", echo == "UGX 128,000,000 (128 million)", echo)
    s.fill("#pricef input[name=price]", "12800000"); until(s, "/12\\.8 million/.test(document.querySelector('#pricef [data-ref=money-echo]').textContent)")
    check("one zero fewer is plain at once", "(12.8 million)" in s.inner_text("#pricef [data-ref=money-echo]"), s.inner_text("#pricef [data-ref=money-echo]"))

    # 1: before buyers can see it: no demand, no offer rules; the garage that wrote is first; the inspection list stays open
    go(s, "#/my/cars/" + str(WAIT), "[data-ref=needs-you]")
    check("waiting for a garage: no demand numbers and no offer rules yet", h2top(s, "Demand") is None and s.locator("#rules").count() == 0)
    check("a garage that wrote is listed under Waiting for you", "Lens Motors has messaged you" in s.inner_text("[data-ref=needs-you]"), s.inner_text("[data-ref=needs-you]"))
    check("the inspection list stays open while an inspection is under way", s.locator("details.fold[open] >> text=Every inspection of this car").count() == 1)
    s.click("[data-jump=garage]")
    near = "(t => t >= 0 && t < 160)(document.querySelector('#garage').getBoundingClientRect().top)"   # under the sticky header, at the top
    until(s, near)
    check("tapping it brings the garage conversation up", s.evaluate("() => " + near), s.evaluate("document.querySelector('#garage').getBoundingClientRect().top"))
    go(s, "#/my/cars/" + str(RES), "[data-ref=needs-you]")
    check("an agreed deal is listed: arrange the viewing", "Deal agreed at UGX 98,000,000" in s.inner_text("[data-ref=needs-you]"), s.inner_text("[data-ref=needs-you]"))

    # 2 and 5: the deal page, both sides
    go(s, "#/deals/" + str(D1), "[data-ref=deal-safety]")
    check("seller: the scam warning is in the deal's history", "mobile money" in s.inner_text("[data-ref=deal-safety]") and s.locator(".timeline [data-ref=deal-safety]").count() == 1)
    b = page(); signin(b, "uxbuy@x.test")
    go(b, "#/deals/" + str(D1), "[data-ref=deal-safety]")
    t = b.inner_text("[data-ref=deal-safety]")
    check("buyer, negotiating: no deposit before seeing the car, never a personal mobile money number", "deposit" in t and "personal mobile money number" in t, t)
    check("it links to the five checks", b.get_attribute("[data-ref=deal-safety] a", "href").endswith("safety/"))
    check("it is styled like the other entries, not a coloured banner", b.evaluate("getComputedStyle(document.querySelector('[data-ref=deal-safety]')).backgroundColor") in ("rgba(0, 0, 0, 0)", "transparent"))
    steps = b.evaluate("() => [...document.querySelectorAll('[data-ref=deal-path] li')].map(l => l.className + ':' + l.textContent)")
    check("the deal path: an offer made, both agreeing is next", steps == ["done:Offer", "now:Both agree", ":See the car and pay", ":Sold"], steps)
    go(b, "#/deals/" + str(D3), "[data-ref=deal-safety]")
    t = b.inner_text("[data-ref=deal-safety]")
    check("agreed: check the chassis number and the logbook before money changes hands", "chassis number" in t and "logbook" in t and "personal mobile money number" in t, t)
    check("agreed: seeing the car and paying is the step now", b.evaluate("document.querySelector('[data-ref=deal-path] li.now').textContent") == "See the car and pay")

    # 6: the pop-up backdrop
    b.evaluate("() => Saaz.popup('Check', '<p>Test</p>', [{ text: 'OK', primary: true, click: function (c) { c(); } }])")
    b.wait_for_selector("dialog.pop[open]")
    bg = b.evaluate("getComputedStyle(document.querySelector('dialog.pop'), '::backdrop').backgroundColor")
    check("the pop-up dims the page behind to about 2.5:1 (72% shade)", bg.replace(" ", "").endswith(",0.72)"), bg)

    # 3: home on a small phone (only once: the phone size is the point)
    if W == 390:
        for w, h in ((360, 740), (390, 844)):
            v = page(w, h); go(v, "#/", "#hs .go")
            m = v.evaluate("() => ({ btn: document.querySelector('#hs .go').getBoundingClientRect().bottom, next: document.querySelector('[data-ref=latest-cars]').getBoundingClientRect().top, vh: innerHeight })")
            check(f"home {w}x{h}: Search is on the first screen", m["btn"] <= m["vh"], m)
            check(f"home {w}x{h}: the next section's edge shows on the first screen", m["next"] < m["vh"], m)
    check("no script errors", not errors, errors[:3])
    br.close()
print(f"\n{ok} passed, {bad} failed"); sys.exit(1 if bad else 0)
