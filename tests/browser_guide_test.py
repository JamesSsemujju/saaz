"""Let Saaz guide you and For you (8 Nov 2026), complete journeys in Chromium, checked on the screen AND in the database:
 1 a visitor who knows what they want, then signs up (answers move to the account)   2 a buyer who can't decide
 3 someone just looking who skips every question                                     4 leaving the guide and coming back (device)
 5 a seller ready to list (plan, real prices, listing form filled in)                 6 a seller still preparing, who leaves and
   picks up on another device                                                          7 buy and sell under one account
 8 an existing user: not forced into the guide, lands as before; then changes goals and answers, history kept
 9 answers that match nothing: close cars, then nothing at all and "Ask Saaz to find it"   10 permissions unchanged
Usage: python3 tests/browser_guide_test.py <site url> <width>   (fresh database)"""
import sys, os, psycopg2
from playwright.sync_api import sync_playwright
SITE, W = sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 390
db = psycopg2.connect(host="/var/tmp/saazpg", port=5433, user="postgres", dbname="sb"); db.autocommit = True; cur = db.cursor()
def sql(q, a=()): cur.execute("reset role"); cur.execute(q, a or None); return cur.fetchall() if cur.description else None
ok = bad = 0
def check(n, c, x=""):
    global ok, bad
    if c: ok += 1; print("PASS", n, f"@{W}")
    else: bad += 1; print("FAIL", n, f"@{W}", str(x)[:300])

# Cars on sale: a mix of bodies, prices and places; some inspected, two not (open marketplace style)
SEL = sql("insert into auth.users (email, raw_user_meta_data) values ('guide-seller@x.test','{\"name\":\"Gs\"}') returning id")[0][0]
G = sql("insert into garages (name, business_type, country, region, address, phone, registration_no, status) values ('Guide Garage','garage','UG','Kampala','Plot 1','+256700000000','R1','certified') returning id")[0][0]
CARS = [("Honda", "Fit", "Hatchback", 30000000, "Wakiso", "Automatic", 60000, 2016, "1.3", True), ("Toyota", "Harrier", "SUV", 45000000, "Kampala", "Automatic", 120000, 2013, "2.0", True),
        ("Subaru", "Forester", "SUV", 58000000, "Jinja", "Automatic", 70000, 2017, "2.0", False), ("Toyota", "Fielder", "Station wagon", 66000000, "Kampala", "Manual", 90000, 2018, "1.5", True),
        ("Toyota", "Land Cruiser Prado", "SUV", 140000000, "Kampala", "Automatic", 40000, 2019, "2.8", True), ("Toyota", "Hilux", "Pickup", 85000000, "Mbarara", "Manual", 110000, 2016, "2.4", True),
        ("Nissan", "Note", "Hatchback", 22000000, "Kampala", "Automatic", 130000, 2012, "1.2", False)]
for i, (mk, md, body, price, region, gb, km, yr, eng, insp) in enumerate(CARS):
    v = sql("insert into vehicles (vin, make, model) values (%s,%s,%s) returning id", ("GUIDE%012d" % i, mk, md))[0][0]
    l = sql("""insert into listings (vehicle_id, seller_id, country, region, status, make, model, year, fuel, gearbox, body, colour, engine, mileage, plate, currency, price, description, photos,
               logbook_name_matches, owner_authorised, live_at) values (%s,%s,'UG',%s,'live',%s,%s,%s,'Petrol',%s,%s,'White',%s,%s,%s,'UGX',%s,'Clean car.',array['a.webp'],true,true,now() - make_interval(mins => %s)) returning id""",
            (v, SEL, region, mk, md, yr, gb, body, eng, km, "UGD %03dA" % i, price, i))[0][0]
    if insp:
        r = sql("""insert into reviews (listing_id, vehicle_id, garage_id, status, verdict, score, issued_at, valid_until, garage_name, in_person)
                   values (%s,%s,%s,'issued','pass',85,now(),current_date + 50,'Guide Garage',true) returning id""", (l, v, G))[0][0]
        sql("update listings set current_review_id=%s where id=%s", (r, l))
def goals(email): r = sql("select to_jsonb(g) from user_goals g join auth.users u on u.id=g.user_id where u.email=%s", (email,)); return r[0][0] if r else None
OLD = sql("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values (%s,'{\"name\":\"Olive Old\"}',now()) returning id", (f"old{W}@x.test",))[0][0]

with sync_playwright() as pw:
    br = pw.chromium.launch(); errors = []
    def new():
        ctx = br.new_context(viewport={"width": W, "height": 900 if W >= 1024 else 844}); pg = ctx.new_page()
        pg.on("pageerror", lambda e: errors.append(str(e))); return pg
    def go(pg, h, sel="#view", wait=None):
        pg.goto(SITE + h); pg.wait_for_selector(sel, timeout=20000); pg.wait_for_timeout(wait or 400)
    def q(pg): pg.wait_for_selector(".turn.current .guide-q", timeout=20000); return pg.inner_text(".turn.current .guide-q")
    def moved(pg, before): pg.wait_for_function("(b) => { const h = document.querySelector('.turn.current .guide-q'); return !h || h.innerText !== b || location.hash.indexOf('for-you') >= 0; }", arg=before, timeout=20000); pg.wait_for_timeout(250)
    def pick(pg, text):   # tap an answer under the current question; a single choice moves on by itself
        before = q(pg); pg.locator(".turn.current .choice", has_text=text).first.click(); moved(pg, before)
    def tick(pg, text): pg.locator(".turn.current .choice", has_text=text).first.click()
    def cont(pg, label="#gnext"): before = q(pg); pg.click(label); moved(pg, before)
    def skip(pg): cont(pg, "#gskipq")
    def type_(pg, text): before = q(pg); pg.fill("#gsay-in", text); pg.press("#gsay-in", "Enter"); moved(pg, before)
    def review(pg): pg.wait_for_selector("[data-ref=guide-review]", timeout=20000); return pg.inner_text("[data-ref=guide-review]")
    def finish(pg):   # the summary, Looks good, then the result in the thread, then For you
        review(pg); pg.click("#glooks"); pg.wait_for_selector("[data-ref=open-foryou]", timeout=20000); txt = pg.inner_text(".thread"); pg.click("[data-ref=open-foryou]"); foryou(pg); return txt
    def foryou(pg): pg.wait_for_url("**#/for-you", timeout=20000); pg.wait_for_selector("[data-ref=foryou]", timeout=20000); pg.wait_for_timeout(300)
    def cards(pg, sel): return [t.split("\n") for t in pg.locator(sel + " .car").all_inner_texts()]
    def names(pg, sel): return pg.locator(sel + " .car .car-name").all_inner_texts()
    def prices(pg, sel): return [int("".join(ch for ch in t if ch.isdigit())) for t in pg.locator(sel + " .car .car-price").all_inner_texts()]
    # The art direction (project-docs/Saaz_ArtDirection_2026-10-29.md), checked on every guide and For you screen (8 Nov 2026,
    # after the first version used pills, rounded boxes, a grey panel and circles): no pill, no grey panel, square options,
    # at most one solid navy bar in view. Car cards and the chat replies are the allowed containers.
    ART = """() => {
      const v = document.querySelector('#view'), out = {pills: [], grey: [], rounded: [], solid: 0};
      for (const e of v.querySelectorAll('*')) {
        if (e.closest('.car') || ['IMG','SVG','PATH','INPUT','I'].includes(e.tagName.toUpperCase()) || e.closest('.turn.me')) continue;
        const s = getComputedStyle(e), r = parseFloat(s.borderTopLeftRadius) || 0, h = e.getBoundingClientRect().height;
        const framed = s.borderTopStyle !== 'none' && parseFloat(s.borderTopWidth) > 0 || (s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'rgb(255, 255, 255)');
        if (framed && h > 0 && r >= h / 2 - 1 && r > 4) out.pills.push(e.className || e.tagName);
        else if (framed && r > 4) out.rounded.push(e.className || e.tagName);
        // a panel = an opaque background that isn't the page's own colour (navy is the chosen answer or the one solid bar)
        const bg = s.backgroundColor, page = getComputedStyle(document.body).backgroundColor;
        if (h > 0 && bg !== 'rgba(0, 0, 0, 0)' && bg !== page && bg !== 'rgb(6, 20, 27)' && !e.closest('.btn,.choice')) out.grey.push(e.className || e.tagName);
      }
      const inView = (e) => { const b = e.getBoundingClientRect(); return b.height > 0 && b.bottom > 0 && b.top < innerHeight; };
      out.solid = [...v.querySelectorAll('.btn:not(.text):not(.ghost):not(.go)')].filter(inView).length;
      return out; }"""
    def art(pg, label):
        a = pg.evaluate(ART)
        check(f"art direction on {label}: no pills, no rounded boxes, no grey panels, one solid bar at most",
              not a["pills"] and not a["rounded"] and not a["grey"] and a["solid"] <= 1, a)
    def goals_local(pg): return pg.evaluate("() => JSON.parse(localStorage.getItem('saaz-goals'))")
    def sideways(pg): return pg.evaluate("document.documentElement.scrollWidth > innerWidth + 1")
    def signup(pg, name, email, as_):
        pg.locator(f"input[name=as][value={as_}]").check(force=True); pg.fill("input[name=name]", name); pg.fill("input[name=email]", email)
        pg.fill("input[name=mobile]", "+256 700 123 456"); pg.fill("input[name=password]", "demo1234"); pg.click("form button")
    def signin(pg, email, as_="buyer"):
        go(pg, "#/signin", "input[name=email]"); pg.locator(f"input[name=as][value={as_}]").check(force=True)
        pg.fill("input[name=email]", email); pg.fill("input[name=password]", "demo1234"); pg.click("form button"); pg.wait_for_timeout(2000)

    # 1. A visitor who knows what they want
    v = new(); go(v, "#/", "[data-ref=guide-invite]")
    check("1 home invites the undecided: one line under the search", "Let Saaz guide you" in v.inner_text("[data-ref=guide-invite]"))
    v.click("[data-ref=guide-invite] a")
    check("1 the guide opens on the buying question (the goal came from the link)", "buying" in q(v) and "2 of" in v.inner_text(".guide-count").lower(), q(v))
    check("1 the goal shows in the strip of answers at the top", "I want to buy a car" in v.inner_text("[data-ref=guide-strip]"))
    before = q(v); v.fill("#gsay-in", "bananas"); v.press("#gsay-in", "Enter"); v.wait_for_selector(".turn.nope")
    check("1 a typed answer Saaz can't match is said plainly, nothing saved", "didn't catch that" in v.inner_text(".turn.nope") and q(v) == before)
    type_(v, "I know what I want")
    check("1 typed answers work; knowing what you want leads to the car, not to what it's for", "car do you have in mind" in q(v) and "I know what I want" in v.locator(".turn.me").last.inner_text(), q(v))
    tick(v, "Toyota"); type_(v, "Harrier")
    check("1 then the budget, with how many cars each band has", "budget" in q(v) and "on Saaz now" in v.inner_text(".turn.current"))
    pick(v, "UGX 40m to 70m"); pick(v, "Automatic"); pick(v, "Kampala")
    check("1 when to buy is asked of someone ready", "When would you like to buy" in q(v), q(v))
    pick(v, "Within a month")
    check("1 some cars aren't inspected, so the guide asks which to show", "aren't inspected" in q(v), q(v))
    pick(v, "Only cars with a Saaz inspection")
    rv = review(v); art(v, "the guide summary")
    check("1 the summary lists every answer with a way to change it", all(x in rv for x in ("Toyota, Harrier", "UGX 40m to UGX 70m", "Automatic", "Kampala", "Only cars with a Saaz inspection")) and v.locator("[data-ref=guide-review] [data-edit]").count() >= 8, rv)
    th = finish(v)
    check("1 the result in the thread says how Saaz narrowed it down", "In your budget: 3 left" in th and "Your make and model: 1 left" in th, th[-500:])
    check("1 For you: exactly the cars that fit every answer", names(v, "[data-ref=match-cars]") == ["2013 Toyota Harrier"], names(v, "[data-ref=match-cars]"))
    check("1 the answers show and each can be changed", all(x in v.inner_text("[data-ref=buyer-answers]") for x in ("Ready to buy", "UGX 40m to UGX 70m", "Toyota, Harrier", "Inspected only")))
    check("1 next steps for someone ready: report, save, offer", "Read the inspection report before you offer" in v.inner_text("[data-ref=next-steps]"))
    local = v.evaluate("() => JSON.parse(localStorage.getItem('saaz-goals'))")
    check("1 a visitor's answers are kept on the device, finished", local and local["finished_at"] and local["buyer"]["makes"] == ["Toyota"] and local["buyer"]["model"] == "Harrier", local)
    check("1 For you invites the visitor to keep this with an account", v.locator("[data-ref=foryou-signup]").count() == 1)
    check("1 no sideways scroll on For you", not sideways(v)); art(v, "For you (visitor)")
    v.click("[data-ref=foryou-signup] a"); v.wait_for_selector("input[name=name]")
    signup(v, "Vic Visitor", f"vic{W}@x.test", "buyer"); foryou(v)
    g = goals(f"vic{W}@x.test")
    check("1 after signing up: straight to For you, the answers are on the account", g and g["finished_at"] and g["buyer"].get("model") == "Harrier" and g["buyer"].get("budget_max") == 70000000, g)
    check("1 and no longer kept on the device", v.evaluate("() => localStorage.getItem('saaz-goals')") is None)
    check("1 the header has For you", v.locator("a[href='#/for-you']").count() >= 1)

    # 2. A buyer with a budget who can't decide
    d = new(); go(d, "#/guide?for=buy", ".guide-q")
    pick(d, "can't decide")
    check("2 can't decide: asked what the car will do", "mostly do" in q(d), q(d))
    tick(d, "Carrying the family"); tick(d, "Upcountry"); cont(d)
    pre = [b.get_attribute("data-v") for b in d.locator(".turn.current .choice.body[aria-pressed=true]").all()]
    check("2 body types picked from the uses: family and upcountry", set(pre) == {"SUV", "Station wagon", "Van", "Pickup"}, pre)
    art(d, "a guide question with body types")
    d.locator(".turn.current .choice.body[data-v=Van]").click(); cont(d)
    type_(d, "between 40 and 70 million")
    check("2 a typed budget is understood", goals_local(d)["buyer"].get("budget_min") == 40000000 and goals_local(d)["buyer"].get("budget_max") == 70000000, goals_local(d)["buyer"])
    tick(d, "Low mileage"); tick(d, "A Saaz inspection report"); tick(d, "A newer car")
    check("2 at most two priorities", d.locator(".turn.current .choice[aria-pressed=true]").count() == 2)
    cont(d); skip(d)
    pick(d, "Anywhere in Uganda"); pick(d, "No date yet"); pick(d, "All cars")
    th = finish(d)
    check("2 For you narrows it down by body type, side by side", d.locator("[data-ref=fit-groups] .fit-group").count() == 3, d.locator(".fit-group h3").all_inner_texts())
    check("2 SUVs in budget, lowest mileage first", names(d, ".fit-group[data-body=SUV]") == ["2017 Subaru Forester", "2013 Toyota Harrier"], names(d, ".fit-group[data-body=SUV]"))
    check("2 a type with none in budget says so (the pickup is 85m)", "None on sale in your budget" in d.inner_text(".fit-group.none"))
    allp = prices(d, "[data-ref=fit-groups]")
    check("2 every car shown is within the budget", allp and all(40000000 <= p <= 70000000 for p in allp), allp)
    check("2 next steps for someone deciding: Ask Saaz, what's selling", "Describe the car in your own words" in d.inner_text("[data-ref=next-steps]")); art(d, "For you (buyer deciding)")

    # 3. Just looking, skipping everything
    r = new(); go(r, "#/guide", ".guide-q")
    check("3 the guide starts with what brings you here", "What brings you to Saaz" in q(r))
    pick(r, "Just looking around")
    check("3 just looking: no question about being ready", "mostly do" in q(r), q(r))
    asked = []
    while r.locator("#gskipq").count() and not r.locator("[data-ref=guide-review]").count():
        asked.append(q(r)); skip(r)
    finish(r)
    check("3 never asked when they'll buy", not any("When would you like" in a for a in asked), asked)
    check("3 skipping everything still gives a useful page: every car, research steps", r.locator("[data-ref=match-cars] .car").count() == 7 and "How buying on Saaz works" in r.inner_text("[data-ref=next-steps]"), r.inner_text("[data-ref=foryou]")[:300])
    check("3 heading for someone researching", "A place to start" in r.inner_text("[data-ref=foryou-buy] h2"))

    # 4. Leave the guide and come back on the same device
    a = new(); go(a, "#/guide?for=buy", ".guide-q"); pick(a, "can't decide"); tick(a, "Long trips"); cont(a)
    where = q(a); a.goto("about:blank"); go(a, "#/guide", ".guide-q")
    check("4 coming back shows the conversation so far and the same question", q(a) == where and "Long trips" in a.inner_text(".thread"), (where, q(a)))
    a.locator(".strip-chip", has_text="Long trips").click(); a.wait_for_timeout(400)
    check("4 tapping an answer in the strip asks it again, with the answer still picked", "mostly do" in q(a) and a.locator(".turn.current .choice[aria-pressed=true]", has_text="Long trips").count() == 1)
    tick(a, "Town driving"); cont(a)
    check("4 after changing it, the conversation carries on where it was", q(a) == where and "Town driving" in a.inner_text("[data-ref=guide-strip]"), q(a))

    # 5. A seller ready to list
    s = new(); go(s, "#/signup", "input[name=name]"); signup(s, "Sam Seller", f"sam{W}@x.test", "seller"); s.wait_for_selector(".guide-q", timeout=20000)
    check("5 a new seller is welcomed into the guide, with a way to skip", "Welcome to Saaz" in s.inner_text("[data-ref=guide]") and s.locator("#gskip").count() == 1)
    check("5 the goal from sign-up isn't asked again", "selling" in q(s), q(s))
    pick(s, "Ready to list it now")
    type_(s, "Toyota Harrier 2015, 78,000 km")
    sg = goals(f"sam{W}@x.test")["seller"]
    check("5 the car typed in one line is understood: make, model, year, mileage", (sg.get("make"), sg.get("model"), sg.get("year"), sg.get("mileage")) == ("Toyota", "Harrier", 2015, 78000), sg)
    pick(s, "Good"); tick(s, "The VIN or chassis"); tick(s, "4 or more clear photos"); tick(s, "The logbook in my name"); cont(s)
    pick(s, "As soon as possible")
    finish(s)
    check("5 a plan to sell, with real prices for the same car", "Your plan to sell" in s.inner_text("[data-ref=foryou-sell] h2") and "On sale now: 1" in s.inner_text("[data-ref=price-check]"), s.inner_text("[data-ref=price-check]"))
    check("5 the checklist ticks what they have", s.locator("[data-ref=sell-checklist] li.done").count() == 3 and "done" in s.inner_text("[data-ref=sell-checklist] li[data-item=vin]").lower() and s.locator("[data-ref=sell-checklist] li[data-item=service].todo").count() == 1)
    check("5 ready: the main action is to start the listing", s.locator("[data-ref=start-listing]").count() == 1); art(s, "For you (seller plan)")
    s.click("[data-ref=start-listing]"); s.wait_for_selector("#vin", timeout=20000); s.fill("#vin", "JTEBU3FJ10K654321"); s.click("#vf button"); s.wait_for_selector("input[name=model]", timeout=20000)
    check("5 the listing form starts from the answers", s.input_value("input[name=model]") == "Harrier" and s.input_value("input[name=mileage]") == "78000", (s.input_value("input[name=model]"), s.input_value("input[name=mileage]")))

    # 6. A seller still preparing, who leaves and carries on on another device
    p = new(); go(p, "#/signup", "input[name=name]"); signup(p, "Pat Prep", f"pat{W}@x.test", "seller"); p.wait_for_selector(".guide-q", timeout=20000)
    pick(p, "Getting it ready"); skip(p); pick(p, "Needs work")
    where = q(p)
    p2 = new(); signin(p2, f"pat{W}@x.test", "buyer")
    check("6 not finished: signing in elsewhere isn't forced into the guide", "guide" not in p2.url and "for-you" not in p2.url, p2.url)
    go(p2, "#/guide", ".guide-q")
    check("6 the guide picks up on the other device, with the conversation so far", q(p2) == where and "What do you have ready" in where and "Needs work" in p2.inner_text(".thread"), (where, q(p2)))
    tick(p2, "4 or more clear photos"); cont(p2); pick(p2, "No date yet")
    finish(p2)
    check("6 preparing: no push into the form, a draft is optional", p2.locator("[data-ref=start-listing]").count() == 0 and p2.locator("[data-ref=start-draft]").count() == 1)
    check("6 the checklist shows what is still to do", p2.locator("[data-ref=sell-checklist] li[data-item=vin].todo").count() == 1 and p2.locator("[data-ref=sell-checklist] li[data-item=photos].done").count() == 1)
    adv = p2.inner_text("[data-ref=inspection-advice]")
    check("6 selling later: wait to book the inspection (reports last 60 days); needs work: price for it", "wait" in adv and "60 days" in adv and "Fixing small things" in adv, adv)

    # 7. Buy and sell under one account
    b = new(); go(b, "#/signup", "input[name=name]"); signup(b, "Bo Both", f"bo{W}@x.test", "both"); b.wait_for_selector(".guide-q", timeout=20000)
    seen = [q(b)]; pick(b, "Just want to know what it's worth"); seen.append(q(b)); type_(b, "Toyota Fielder"); seen.append(q(b))
    pick(b, "I know what I want"); skip(b); pick(b, "Up to UGX 20m")
    while not b.locator("[data-ref=guide-review]").count():
        if b.locator("#gskipq").count(): skip(b)
        else: pick(b, "All cars")
    finish(b)
    check("7 selling questions first, then buying, one account", "selling" in seen[0] and "buying" in seen[2], seen)
    check("7 For you has both: a buying part and a selling part", b.locator("[data-ref=foryou-buy]").count() == 1 and b.locator("[data-ref=foryou-sell]").count() == 1)
    check("7 curious seller: what it could sell for, no checklist", "What your car could sell for" in b.inner_text("[data-ref=foryou-sell] h2") and b.locator("[data-ref=sell-checklist]").count() == 0)
    check("7 one account for both", sql("select count(*) from auth.users where email=%s", (f"bo{W}@x.test",))[0][0] == 1)

    # 8. An existing user
    o = new(); signin(o, f"old{W}@x.test")
    check("8 an existing user with no answers lands as before, not in the guide", "guide" not in o.url and "for-you" not in o.url, o.url)
    go(o, "#/account", "[data-ref=account-goals]"); o.wait_for_timeout(800)
    check("8 their account offers the guide without forcing it", "Answer a few questions" in o.inner_text("[data-ref=account-goals]"))
    signin(v, f"vic{W}@x.test")   # a returning user with answers lands on For you
    check("8 a returning user with answers lands on For you", "#/for-you" in v.url, v.url)
    go(v, "#/account", "[data-ref=account-goals]"); v.wait_for_selector("#mygoals .row", timeout=10000)
    v.click("text=Change what you're here to do"); v.wait_for_selector(".guide-q")
    pick(v, "Both")
    check("8 adding selling carries on with only the selling questions, buying answers kept", "selling" in q(v) and goals(f"vic{W}@x.test")["buyer"].get("model") == "Harrier", q(v))
    pick(v, "Just want to know what it's worth"); skip(v)
    v.wait_for_selector("[data-ref=open-foryou]", timeout=20000); v.click("[data-ref=open-foryou]"); foryou(v)
    g = goals(f"vic{W}@x.test")
    check("8 the change is saved, with history", g["selling"] and g["buying"] and any(h.get("selling") for h in g["history"]), g["history"][:2])
    v.click("[data-ref=buyer-answers] a[href='#/guide?q=b_budget']"); v.wait_for_selector(".guide-q")
    check("8 changing one answer asks just that question", "budget" in q(v) and "changing one answer" in v.inner_text(".guide-count").lower())
    v.locator(".turn.current .choice", has_text="UGX 70m to 120m").click(); foryou(v)

    # 9. Answers that match nothing
    nm = v.inner_text("[data-ref=foryou-buy]")
    check("9 nothing fits: says so and shows cars that come close", "Nothing on Saaz fits all your answers" in nm and "2013 Toyota Harrier" in names(v, "[data-ref=close-cars]"), nm[:300])
    sql("update user_goals set buyer = buyer || '{\"makes\":[\"Mercedes-Benz\"],\"model\":\"G-Class\"}' where user_id=(select id from auth.users where email=%s)", (f"vic{W}@x.test",))
    v.goto("about:blank"); go(v, "#/for-you", "[data-ref=foryou]", 800)
    check("9 nothing close either: no empty grid, an offer to find it", v.locator("[data-ref=close-cars]").count() == 0 and v.locator("#askimport").count() == 1)
    v.click("#askimport"); v.wait_for_timeout(1500)
    imp = sql("select wanted from import_requests r join auth.users u on u.id=r.user_id where u.email=%s", (f"vic{W}@x.test",))
    check("9 Ask Saaz to find it sends an import request with what they want", imp and "Mercedes-Benz" in imp[0][0] and "G-Class" in imp[0][0], imp)

    # 10. Permissions and other roles unchanged
    go(v, "#/admin", "#view", 800)
    check("10 choosing to sell gives no Admin access", "Page not found" in v.inner_text("#view"))
    check("10 no admin or garage rows came from goals", sql("select count(*) from admins a join auth.users u on u.id=a.user_id where u.email like %s", (f"%{W}@x.test",))[0][0] == 0)
    sl = new(); signin(sl, f"sam{W}@x.test", "seller")
    check("10 signing in as a seller still opens My cars", "#/my/cars" in sl.url, sl.url)
    # Admin: what buyers want, as totals with no names (part 30), beside the import requests
    import base64, hmac, hashlib, struct, time
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import admin_session
    AD = sql("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values (%s,'{\"name\":\"Ada\"}',now()) returning id", (f"gadmin{W}@saaz.test",))[0][0]
    sql("insert into admins (user_id, name, role) values (%s,'Ada','admin')", (AD,)); admin_session.claims(cur, AD); sql("update auth.mfa_factors set secret='JBSWY3DPEHPK3PXP' where user_id=%s", (AD,))
    def totp():
        k = base64.b32decode("JBSWY3DPEHPK3PXP"); hh = hmac.new(k, struct.pack(">Q", int(time.time()) // 30), hashlib.sha1).digest(); o_ = hh[-1] & 15
        return "%06d" % ((struct.unpack(">I", hh[o_:o_ + 4])[0] & 0x7fffffff) % 1000000)
    ad = new(); signin(ad, f"gadmin{W}@saaz.test"); go(ad, "#/admin/verify", "input[name=password]"); ad.fill("input[name=password]", "demo1234"); ad.click("#pf button")
    ad.wait_for_selector("input[name=code]", timeout=20000); ad.fill("input[name=code]", totp()); ad.click("#cf button"); ad.wait_for_timeout(1800)
    go(ad, "#/admin/imports", "[data-ref=buyer-wants]", 600)
    bw = ad.inner_text("[data-ref=buyer-wants]")
    check("admin sees what buyers want as totals, no names or emails", "buying" in bw and "@" not in bw and "Vic" not in bw, bw)
    go(ad, "#/admin/activation", "[data-ref=activation]", 600); act = ad.inner_text("[data-ref=activation]")
    check("admin Activation: registration, guide, buyers, sellers and returning, with no names or emails",
          all(w in act for w in ("Registration completion", "Guide completion", "Buyers activated", "Sellers activated", "Returning")) and "@" not in act, act)
    go(ad, "#/admin/errors", "[data-ref=no-errors]", 600)
    check("admin Browser errors: none from these journeys", ad.locator("[data-ref=no-errors]").count() == 1)
    # One-form pages use the width (8 Nov 2026): on a laptop the form is on the left and something useful on the right;
    # on a phone the form comes first, and a photo-only side isn't shown (or downloaded)
    lay = new()
    for h, side_on_phone in (("#/signin", False), ("#/signup", True), ("#/verify", True), ("#/track", True)):
        lay.goto(SITE + h); lay.wait_for_selector("[data-ref=page-side]", state="attached", timeout=20000); lay.wait_for_timeout(900)
        box = lay.evaluate("""() => { const f = document.querySelector('.split > .narrow').getBoundingClientRect(), s = document.querySelector('[data-ref=page-side]').getBoundingClientRect();
          return {fr: f.right, fl: f.left, sl: s.left, st: s.top, fb: f.bottom, sw: s.width, sh: s.height, vw: innerWidth}; }""")
        if W >= 1024: check(f"{h}: form on the left, a side beside it using the rest of the width", box["sl"] > box["fr"] and box["sw"] > box["vw"] * 0.35 and box["fl"] < box["vw"] * 0.2, box)
        elif side_on_phone: check(f"{h}: on a phone the side comes after the form", box["sh"] > 0 and box["st"] >= box["fb"] - 1, box)
        else: check(f"{h}: on a phone the photo side isn't shown", box["sh"] == 0, box)
    go(lay, "#/verify", "#code"); lay.fill("#code", "NOPE-NOPE-NOPE"); lay.click("#f button"); lay.wait_for_timeout(1500)
    check("Verify: the answer appears in the side, beside the form", lay.locator("[data-ref=page-side] #out").count() == 1 and "What a check tells you" not in lay.inner_text("[data-ref=page-side]"))
    for pg_ in (d, s, p2):
        check("no sideways scroll on the guide or For you", not sideways(pg_))
    check("no script errors", not errors, errors[:3])
    # Activation steps (part 31): the journeys above leave named steps, and nothing personal is stored with them
    ev = dict(sql("select name, count(*) from app_events group by 1"))
    check("activation: sign-up opened, guide started, steps answered, guide finished, For you opened, visits",
          all(ev.get(n, 0) > 0 for n in ("signup_viewed", "guide_started", "guide_step", "guide_finished", "foryou_viewed", "visit")), ev)
    check("activation: guide steps are named questions only", not sql("select step from app_events where name='guide_step' and step is null"))
    check("activation: no device id is stored as sent", not sql("select 1 from app_events where who !~ '^[0-9a-f]{32}$'"))
    check("activation: no browser errors were recorded by these journeys", not sql("select message from client_errors"), sql("select message from client_errors"))
    br.close()
print(f"\n{ok} passed, {bad} failed"); sys.exit(1 if bad else 0)
