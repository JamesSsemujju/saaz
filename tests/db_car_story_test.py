"""Part 32 (9 Nov 2026): the story of a Saaz car. Only Saaz-owned cars can have one; only staff save it; anyone reads it once
the car is on sale; drafts and other sellers' cars return nothing; points must sit on the car's own photos and inside them;
the film link must be a known video site over https; text is kept as text; points on a photo the car no longer has are hidden;
the tables can't be read or written directly. Usage: python3 tests/db_car_story_test.py   (fresh database)"""
import json, sys, os, psycopg2
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import admin_session
db = psycopg2.connect(host="/var/tmp/saazpg", port=5433, user="postgres", dbname="sb"); db.autocommit = True; cur = db.cursor()
ok = bad = 0
def check(n, c, x=""):
    global ok, bad
    if c: ok += 1; print("PASS", n)
    else: bad += 1; print("FAIL", n, str(x)[:300])
def su(q, a=()): cur.execute("reset role"); cur.execute(q, a or None); return cur.fetchall() if cur.description else None
SESS = {}
def user(email):
    u = su("insert into auth.users (email, raw_user_meta_data) values (%s,'{\"name\":\"T\"}') returning id", (email,))[0][0]
    SESS[u] = str(su("insert into auth.sessions (user_id) values (%s) returning id", (u,))[0][0]); return u
def as_(uid, q, a=(), claims=None):
    cur.execute("reset role")
    cur.execute("select set_config('request.jwt.claims', %s, false)", (claims or (json.dumps({"sub": str(uid), "role": "authenticated", "session_id": SESS[uid]}) if uid else ""),))
    cur.execute("set role " + ("authenticated" if uid else "anon"))
    try: cur.execute(q, a or None); return cur.fetchall() if cur.description else None
    finally: cur.execute("reset role")
def err(uid, q, a=(), claims=None):
    try: as_(uid, q, a, claims); return None
    except psycopg2.Error as e: return (e.pgerror or str(e)).split("\n")[0]

SEL = user("story-seller@x.test"); BUY = user("story-buyer@x.test"); ADM = user("story-admin@saaz.test")
su("insert into admins (user_id, name, role) values (%s,'Adm','admin')", (ADM,))
AC = admin_session.claims(cur, ADM); cur.execute("reset role")
def car(saaz, status, i):
    vid = su("insert into vehicles (vin, make, model, saaz_owned) values (%s,'Rolls-Royce','Wraith',%s) returning id", ("SCASTORY%09d" % i, saaz))[0][0]
    return su("""insert into listings (vehicle_id, seller_id, saaz_owned, country, region, status, make, model, year, fuel, gearbox, body, colour, engine, mileage, plate, currency, price,
              description, photos, logbook_name_matches, owner_authorised, live_at) values (%s,%s,%s,'UG','Kampala',%s,'Rolls-Royce','Wraith',2016,'Petrol','Automatic','Coupe','Grey','6.6',41000,%s,'UGX',950000000,
              'Clean',%s,true,true,now()) returning id""", (vid, None if saaz else SEL, saaz, status, "UBS %03dS" % i, ["saaz/front.webp", "saaz/rear.webp", "saaz/cabin.webp"]))[0][0]
SAAZ, DRAFT, OTHER = car(True, "live", 1), car(True, "draft", 2), car(False, "live", 3)
save = lambda lid, p: as_(ADM, "select public.admin_save_car_story(%s, %s::jsonb)", (lid, json.dumps(p)), AC)[0][0]
serr = lambda lid, p: err(ADM, "select public.admin_save_car_story(%s, %s::jsonb)", (lid, json.dumps(p)), AC)
read = lambda uid, lid: as_(uid, "select public.car_story(%s)", (lid,), AC if uid == ADM else None)[0][0]
P = lambda **k: {"photo": "saaz/front.webp", "x": .1, "y": .2, "w": .2, "h": .15, "title": "Headlights", "body": "Laser lights, shown at 0:42 in the film.", "video_at": 42, **k}

check("no story yet: nothing to read", read(None, SAAZ) is None)
s = save(SAAZ, {"video_url": "https://www.instagram.com/reel/ABC123xyz/", "headline": "The Wraith, up close", "intro": "Starlight headliner, coach doors.",
                "points": [P(), P(title="Spirit of Ecstasy", x=.45, y=.1, w=.1, h=.12, video_at=None), P(photo="saaz/cabin.webp", title="<img src=x onerror=alert(1)>", x=.3, y=.3)]})
check("staff save a Saaz car's story; it comes back with its points in order", s["headline"] == "The Wraith, up close" and [p["title"] for p in s["points"]][:2] == ["Headlights", "Spirit of Ecstasy"], s)
check("a point keeps its area, text and film time", s["points"][0]["video_at"] == 42 and float(s["points"][0]["w"]) == .2 and s["points"][1]["video_at"] is None, s["points"][:2])
check("text is kept as text (the page escapes it)", s["points"][2]["title"] == "<img src=x onerror=alert(1)>")
v = read(None, SAAZ)
check("a visitor reads the story of a Saaz car on sale", v and len(v["points"]) == 3 and v["video_url"].startswith("https://www.instagram.com/"), v)
check("a buyer reads it too", read(BUY, SAAZ)["headline"] == "The Wraith, up close")
check("the read carries no staff ids", "updated_by" not in json.dumps(v) and str(ADM) not in json.dumps(v))

# Only Saaz cars
check("another seller's car can't have a story", "Saaz cars only" in (serr(OTHER, {"headline": "x"}) or ""), serr(OTHER, {"headline": "x"}))
su("insert into car_stories (listing_id, headline) values (%s, 'sneaked in')", (OTHER,))
check("and even a row put there by hand is never shown for it", read(None, OTHER) is None)
save(DRAFT, {"headline": "Coming soon", "points": [P()]})
check("a draft Saaz car's story is hidden from visitors and buyers", read(None, DRAFT) is None and read(BUY, DRAFT) is None)
check("staff see the draft's story", read(ADM, DRAFT)["headline"] == "Coming soon")

# Who may save
check("a visitor can't save a story", err(None, "select public.admin_save_car_story(%s, '{}'::jsonb)", (SAAZ,)) is not None)
check("a buyer can't save a story", err(BUY, "select public.admin_save_car_story(%s, '{}'::jsonb)", (SAAZ,)) is not None)
check("the seller of another car can't either", err(SEL, "select public.admin_save_car_story(%s, '{}'::jsonb)", (SAAZ,)) is not None)
for t in ("car_stories", "car_story_points"):
    check(f"{t}: no direct read or write", err(None, f"select * from public.{t}") is not None and err(BUY, f"select * from public.{t}") is not None and err(BUY, f"delete from public.{t}") is not None)

# Validation
check("a point on a photo the car doesn't have is refused", "photo is not on this car" in (serr(SAAZ, {"points": [P(photo="someone/else.webp")]}) or ""))
check("an area outside the photo is refused", "inside the photo" in (serr(SAAZ, {"points": [P(x=.9, w=.3)]}) or ""))
check("a point needs a title", "title" in (serr(SAAZ, {"points": [P(title="  ")]}) or ""))
check("a film time out of range is refused", "film time" in (serr(SAAZ, {"points": [P(video_at=99999)]}) or ""))
for bad_url in ("http://www.instagram.com/reel/x", "https://evil.example/watch", "javascript:alert(1)", "https://www.instagram.com/reel/a b"):
    check(f"film link refused: {bad_url}", "film link" in (serr(SAAZ, {"video_url": bad_url}) or ""))
check("YouTube, TikTok and short links are accepted", all(save(SAAZ, {"video_url": u, "points": []}) is not None for u in
      ("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42", "https://youtu.be/dQw4w9WgXcQ", "https://www.tiktok.com/@saaz_automotive/video/123")))
check("a refused save changes nothing", (lambda before: (serr(SAAZ, {"headline": "x" * 121}), read(None, SAAZ))[1] == before)(read(None, SAAZ)))
check("at most 40 points", "40" in (serr(SAAZ, {"points": [P()] * 41}) or ""))

# Photos change
save(SAAZ, {"headline": "H", "points": [P(), P(photo="saaz/rear.webp", title="Rear lights")]})
su("update listings set photos = array['saaz/front.webp'] where id = %s", (SAAZ,))
check("points on a photo the car no longer has are not shown", [p["title"] for p in read(None, SAAZ)["points"]] == ["Headlights"])
check("saving is recorded in the audit log", su("select count(*) from audit_log where entity_id = %s and action = 'story saved'", (str(SAAZ),))[0][0] >= 3)
print(f"\n{ok} passed, {bad} failed"); sys.exit(1 if bad else 0)
