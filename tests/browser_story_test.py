"""9 Nov 2026, part 32: the story of a Saaz car, on the local stack. Staff mark a part of the car by dragging on its photo and
write what the film says; buyers see no marks, only a line telling them to move over (or tap) any part; the hidden area sits
exactly on the part even when the photo is cropped to fit; the caption shows the point and a link to that moment in the film;
other photos and other sellers' cars carry nothing; text is shown as text.
Usage: python3 tests/browser_story_test.py <site url> <width>   (fresh database; it adds its own people, cars and photos)"""
import sys, os, io, time, datetime, base64, hashlib, hmac, struct, psycopg2
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import admin_session
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
SITE, W = sys.argv[1], int(sys.argv[2])
db = psycopg2.connect(host="/var/tmp/saazpg", port=5433, user="postgres", dbname="sb"); db.autocommit = True; cur = db.cursor()
def sql(q, a=()): cur.execute("reset role"); cur.execute(q, a or None); return cur.fetchall() if cur.description else None
ok = bad = 0
def check(n, c, x=""):
    global ok, bad
    if c: ok += 1; print("PASS", f"{n} @{W}")
    else: bad += 1; print("FAIL", f"{n} @{W}", str(x)[:400])
def totp(secret):
    k = base64.b32decode(secret); h = hmac.new(k, struct.pack(">Q", int(time.time()) // 30), hashlib.sha1).digest(); o = h[-1] & 15
    return "%06d" % ((struct.unpack(">I", h[o:o + 4])[0] & 0x7fffffff) % 1000000)

# Photos: 3:2, wider than the 4:3 frame, so the page crops the sides. A red block marks the "grille" at x .30-.50, y .40-.60.
STORE = os.path.join(os.environ.get("SAAZ_TEST", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "sbtest")), "storage", "car-photos", "saaz")
os.makedirs(STORE, exist_ok=True)
for name, col in (("t0", (70, 80, 90)), ("t1", (90, 100, 110))):
    im = Image.new("RGB", (1200, 800), col)
    if name == "t0": ImageDraw.Draw(im).rectangle([360, 320, 600, 480], fill=(220, 30, 30))
    im.save(os.path.join(STORE, name + ".webp"), "WEBP", quality=90)
now = datetime.datetime.now(datetime.timezone.utc)
A = sql("insert into auth.users (email, raw_user_meta_data) values ('story-admin@saaz.test','{\"name\":\"Ann\"}') returning id")[0][0]
sql("insert into admins (user_id, name, role) values (%s,'Ann','admin')", (A,))
SEL = sql("insert into auth.users (email, raw_user_meta_data) values ('story-seller@x.test','{\"name\":\"Sam\"}') returning id")[0][0]
SECRET = "JBSWY3DPEHPK3PXP"; admin_session.claims(cur, A); cur.execute("reset role"); sql("update auth.mfa_factors set secret=%s", (SECRET,))
def car(saaz, i, photos):
    vid = sql("insert into vehicles (vin, make, model, saaz_owned) values (%s,'Rolls-Royce','Wraith',%s) returning id", ("SCABRS%011d" % i, saaz))[0][0]
    return sql("""insert into listings (vehicle_id, seller_id, saaz_owned, country, region, status, make, model, year, fuel, gearbox, body, colour, engine, mileage, plate, currency, price,
              description, photos, logbook_name_matches, owner_authorised, live_at) values (%s,%s,%s,'UG','Kampala','live','Rolls-Royce','Wraith',2016,'Petrol','Automatic','Coupe','Grey','6.6',41000,%s,'UGX',950000000,
              'Clean',%s,true,true,%s) returning id, ref""", (vid, None if saaz else SEL, saaz, "UBR %03dR" % i, photos, now))[0]
SAAZ, SAAZ_REF = car(True, 1, ["saaz/t0.webp", "saaz/t1.webp"])
OTHER, OTHER_REF = car(False, 2, ["saaz/t1.webp"])
FILM = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
errors = []
with sync_playwright() as p:
    br = p.chromium.launch()
    def page(touch=False):
        ctx = br.new_context(viewport={"width": W, "height": 900}, has_touch=touch, is_mobile=touch and W < 768)
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e))); return pg
    def go(pg, h, sel="#view", t=20000): pg.goto("about:blank"); pg.goto(SITE + h); pg.wait_for_selector(sel, timeout=t); pg.wait_for_timeout(900)

    # Another seller's car: nothing at all
    v = page(); go(v, "#/car/" + OTHER_REF, "[data-ref=car-gallery]")
    check("another seller's car shows no story, hint or film", v.locator(".cs-area, [data-ref=story-hint], [data-ref=car-film]").count() == 0)

    # Staff write the story: drag across the red block on photo 1
    ad = page(); go(ad, "#/signin", "input[name=email]"); ad.check("input[name=as][value=seller]"); ad.fill("input[name=email]", "story-admin@saaz.test"); ad.fill("input[name=password]", "demo1234"); ad.click("form button"); ad.wait_for_timeout(1500)
    go(ad, "#/admin/verify", "input[name=password]"); ad.fill("input[name=password]", "demo1234"); ad.click("#pf button"); ad.wait_for_selector("input[name=code]", timeout=20000)
    ad.fill("input[name=code]", totp(SECRET)); ad.click("#cf button"); ad.wait_for_timeout(1800)
    go(ad, "#/admin/car/" + str(OTHER), "#dec")
    check("the editor is not offered for another seller's car", ad.locator("[data-ref=story-editor]").count() == 0)
    go(ad, "#/admin/car/" + str(SAAZ), "[data-ref=story-canvas] img")
    ad.wait_for_function("() => { const i = document.querySelector('[data-ref=story-canvas] img'); return i && i.complete && i.naturalWidth > 0 }", timeout=20000)
    ad.fill("#stf input[name=video_url]", FILM); ad.fill("#stf input[name=headline]", "The Wraith, up close"); ad.fill("#stf textarea[name=intro]", "Filmed in Kampala.")
    ad.locator("[data-ref=story-canvas] img").scroll_into_view_if_needed(); ad.wait_for_timeout(200)
    r = ad.locator("[data-ref=story-canvas] img").bounding_box()
    ad.mouse.move(r["x"] + r["width"] * .30, r["y"] + r["height"] * .40); ad.mouse.down(); ad.mouse.move(r["x"] + r["width"] * .40, r["y"] + r["height"] * .5, steps=4)
    ad.mouse.move(r["x"] + r["width"] * .50, r["y"] + r["height"] * .60, steps=4); ad.mouse.up(); ad.wait_for_timeout(300)
    check("dragging on the photo marks a part and asks for its words", ad.locator(".st-row").count() == 1 and ad.locator(".st-boxes i").count() == 1)
    ad.fill(".st-row input[data-k=title]", "Grille <img src=x onerror=alert(1)>"); ad.fill(".st-row textarea[data-k=body]", "Hand-polished, shown in the film.")
    ad.fill(".st-row input[data-k=video_at]", "0:42"); ad.click("#st-save"); ad.wait_for_timeout(1800)
    pt = sql("select photo, x, y, w, h, title, video_at from car_story_points where listing_id=%s", (SAAZ,))
    check("saved: one point on photo 1, where it was drawn, at 0:42", len(pt) == 1 and pt[0][0] == "saaz/t0.webp" and abs(float(pt[0][1]) - .30) < .02 and abs(float(pt[0][2]) - .40) < .02
          and abs(float(pt[0][3]) - .20) < .02 and pt[0][6] == 42, pt)
    check("the story is saved with its film and headline", sql("select video_url, headline from car_stories where listing_id=%s", (SAAZ,)) == [(FILM, "The Wraith, up close")])
    go(ad, "#/admin/car/" + str(SAAZ), "[data-ref=story-canvas] img")
    ad.fill(".st-row input[data-k=video_at]", "soon"); ad.click("#st-save"); ad.wait_for_timeout(500)
    check("a film time that isn't minutes:seconds is caught before saving", "minutes:seconds" in ad.inner_text("#st-err"))

    # Buyers: no marks, a hint, and the area on the part
    touch = W < 768
    b = page(touch); go(b, "#/car/" + SAAZ_REF, "[data-ref=story-hint]")
    hint = b.inner_text("[data-ref=story-hint]")
    check("a line tells the visitor to " + ("tap" if touch else "move over") + " any part of the car", ("Tap any part" if touch else "Move over any part") in hint, hint)
    look = b.evaluate("""() => { const a = document.querySelector('.cs-area'), s = getComputedStyle(a), af = getComputedStyle(a, '::after');
      return {bg: s.backgroundColor, shadow: s.boxShadow, border: s.borderTopWidth, after: af.content, text: a.textContent}; }""")
    check("no dot or mark is drawn on the car", look["bg"] in ("rgba(0, 0, 0, 0)", "transparent") and look["shadow"] == "none" and look["border"] == "0px" and look["after"] in ("none", "normal") and not look["text"], look)
    box = b.locator(".cs-area").bounding_box()
    shot = Image.open(io.BytesIO(b.screenshot(clip={"x": box["x"] + box["width"] * .25, "y": box["y"] + box["height"] * .25, "width": box["width"] * .5, "height": box["height"] * .5}))).convert("RGB")
    px = shot.resize((1, 1)).getpixel((0, 0))
    check("the hidden area sits on the part, even with the photo cropped to fit", px[0] > 150 and px[1] < 90 and px[2] < 90, (px, box))
    if touch: b.locator(".cs-area").tap()
    else: b.hover(".cs-area")
    b.wait_for_timeout(400)
    cap = b.locator(".cs-cap")
    check("the caption shows the part and what the film says", cap.is_visible() and "Hand-polished" in cap.inner_text() and "Grille <img src=x onerror=alert(1)>" in cap.inner_text(), cap.inner_text() if cap.count() else "")
    check("the part's name is shown as text, never run", b.locator(".cs-cap img").count() == 0)
    link = cap.locator("a")
    check("the caption links to that moment of the film", link.count() == 1 and link.get_attribute("href") == FILM + "&t=42" and "0:42" in link.inner_text() and link.get_attribute("rel") == "noopener", link.get_attribute("href") if link.count() else None)
    mb, cb = b.locator(".gallery .main").bounding_box(), cap.bounding_box()
    check("the caption stays inside the photo", cb["x"] >= mb["x"] - 1 and cb["y"] >= mb["y"] - 1 and cb["x"] + cb["width"] <= mb["x"] + mb["width"] + 1 and cb["y"] + cb["height"] <= mb["y"] + mb["height"] + 1, (cb, mb))
    film = b.inner_text("[data-ref=car-film]")
    check("the film sits with the details: headline, words and a link", "The Wraith, up close" in film and "Watch the film on YouTube" in film and b.locator("[data-ref=car-film] a").get_attribute("target") == "_blank", film)
    if not touch: b.mouse.move(5, 5); b.wait_for_timeout(300); check("moving away hides the caption", not cap.is_visible())
    b.click(".shots button[data-i='1']"); b.wait_for_timeout(500)
    check("photo 2 has no areas and says so", b.locator(".cs-area").count() == 0 and "Other photos" in b.inner_text("[data-ref=story-hint]"))
    b.click(".shots button[data-i='0']"); b.wait_for_timeout(500)
    check("back on photo 1 the area is there again", b.locator(".cs-area").count() == 1)
    check("no sideways scroll", not b.evaluate("document.documentElement.scrollWidth > innerWidth"))
    check("no script errors", not errors, errors[:3])
    br.close()
print(f"\n{ok} passed, {bad} failed"); sys.exit(1 if bad else 0)
