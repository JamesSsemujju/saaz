"""Part 28, Ask Saaz (7 Nov 2026), on a fresh database: search_cars (every filter, only cars on sale, order, limit),
search_catalog (the words the model may use), ai_allow (switch, per-person and per-day caps, Edge Function only),
request_import (signed in, needs a mobile, daily cap, admins told) and the admin list."""
import json, psycopg2, admin_session
conn = psycopg2.connect(host="/var/tmp/saazpg", port=5433, user="postgres", dbname="sb"); conn.autocommit = True; cur = conn.cursor()
ok = bad = 0
def su(q, a=()): cur.execute("reset role; select set_config('request.jwt.claims','',false)"); cur.execute(q, a or None); return cur.fetchall() if cur.description else None
def as_(uid, q, a=(), role=None):
    cur.execute("reset role; select set_config('request.jwt.claims',%s,false)", (admin_session.claims(cur, uid) if uid else "",)); cur.execute("set role " + (role or ("authenticated" if uid else "anon")))
    try: cur.execute(q, a or None); return cur.fetchall() if cur.description else None
    finally: cur.execute("reset role")
def err(uid, q, a=(), role=None):
    try: as_(uid, q, a, role); return None
    except psycopg2.Error as e: return e.diag.message_primary or "error"
def check(n, c, x=""):
    global ok, bad
    if c: ok += 1; print("PASS", n)
    else: bad += 1; print("FAIL", n, str(x)[:300])
def user(e, n): return su("insert into auth.users (email, raw_user_meta_data) values (%s,%s) returning id", (e, json.dumps({"name": n, "country": "UG"})))[0][0]
A = user("admin@saaz.test", "Ann Admin"); su("insert into admins (user_id, name, role) values (%s,'Ann Admin','admin')", (A,))
S = user("seller@x.test", "Sam Seller"); B = user("buyer@x.test", "Bea Buyer")
CARS = [("Toyota", "Harrier", "SUV", "Petrol", "Automatic", "Kampala", 2016, 85000, 95_000_000, "live"),
        ("Toyota", "Land Cruiser Prado", "SUV", "Diesel", "Automatic", "Wakiso", 2014, 120000, 160_000_000, "live"),
        ("Toyota", "Premio", "Saloon", "Petrol", "Automatic", "Kampala", 2012, 90000, 38_000_000, "live"),
        ("Subaru", "Forester", "SUV", "Petrol", "Manual", "Mukono", 2013, 110000, 42_000_000, "reserved"),
        ("Honda", "Fit", "Hatchback", "Petrol", "Automatic", "Kampala", 2010, 140000, 18_000_000, "live"),
        ("Nissan", "X-Trail", "SUV", "Petrol", "Automatic", "Kampala", 2015, 70000, 55_000_000, "draft")]
for i, (mk, md, bd, fu, gb, rg, yr, km, pr, st) in enumerate(CARS):
    v = su("insert into vehicles (vin, make, model) values (%s,%s,%s) returning id", ("JTASK%012d" % i, mk, md))[0][0]
    su("""insert into listings (vehicle_id, seller_id, country, region, status, make, model, year, fuel, gearbox, body, colour, engine, mileage, plate, currency, price,
          description, photos, logbook_name_matches, owner_authorised, live_at) values (%s,%s,'UG',%s,%s,%s,%s,%s,%s,%s,%s,'White','2.0',%s,%s,'UGX',%s,'Clean car, one owner, full service history.',
          array['a.webp'],true,true,now() - make_interval(hours => %s))""", (v, S, rg, st, mk, md, yr, fu, gb, bd, km, "UAS %03dA" % i, pr, i))
def find(p, uid=None): return as_(uid, "select search_cars(%s::jsonb)", (json.dumps(p),))[0][0]
def models(r): return [c["model"] for c in r["cars"]]

r = find({})
check("visitors can search; only cars on sale (live and reserved), newest first", r["total"] == 5 and models(r)[0] == "Harrier" and "X-Trail" not in models(r), r["total"])
check("make, without case", find({"make": "toyota"})["total"] == 3)
check("model matches part of a name", models(find({"model": "land cruiser"})) == ["Land Cruiser Prado"])
check("body and gearbox", models(find({"body": "SUV", "gearbox": "manual"})) == ["Forester"])
check("price range", sorted(models(find({"price_min": 40_000_000, "price_max": 100_000_000}))) == ["Forester", "Harrier"])
check("year and mileage", models(find({"year_min": 2014, "mileage_max": 100000})) == ["Harrier"])
check("fuel and region", models(find({"fuel": "diesel", "region": "wakiso"})) == ["Land Cruiser Prado"])
check("sort by price, lowest first", models(find({"sort": "price_asc"}))[:2] == ["Fit", "Premio"])
check("limit (at most 24)", len(find({"limit": 2})["cars"]) == 2 and find({"limit": 2})["total"] == 5 and len(find({"limit": 999})["cars"]) == 5)
check("inspected only: none have a Saaz inspection here", find({"inspected": True})["total"] == 0)
check("nothing matches: total 0, no cars", find({"make": "Lamborghini"}) == {"total": 0, "cars": []})
check("cars carry the card fields (no seller id)", "seller_id" not in find({})["cars"][0] and "price" in find({})["cars"][0])
check("a percent sign can't widen the model search", find({"model": "%"})["total"] == 5 and find({"model": "%%%"})["total"] == 5)
c = as_(None, "select search_catalog()")[0][0]
check("catalogue: what is on sale, in words", c["cars"] == 5 and sorted(c["makes"]) == ["Honda", "Subaru", "Toyota"] and "Land Cruiser Prado" in c["makes"]["Toyota"]
      and sorted(c["bodies"]) == ["Hatchback", "SUV", "Saloon"] and c["price"] == {"min": 18_000_000, "max": 160_000_000} and c["on"] is True, c)
check("catalogue leaves out cars not on sale", "Nissan" not in c["makes"])

# ai_allow: the Edge Function only
check("visitors can't call ai_allow", err(None, "select ai_allow('x')") is not None)
check("signed-in people can't call ai_allow", err(B, "select ai_allow('x')") is not None)
def allow(who): return as_(None, "select ai_allow(%s)", (who,), role="service_role")[0][0]
check("the Edge Function is allowed", allow("p1") is None)
su("update settings set value='3'::jsonb where key='ai_per_hour'")
allow("p1"); allow("p1")
check("one person: capped per hour", allow("p1") == "person" and allow("p2") is None)
su("update settings set value='4'::jsonb where key='ai_per_day'")
check("everyone together: capped per day", allow("p3") == "day", su("select count(*) from ai_requests"))
su("update settings set value='false'::jsonb where key='ai_search'")
check("switched off: says off", allow("p9") == "off")
check("nobody reads the request log", err(B, "select count(*) from ai_requests") is not None)

# import requests
check("visitors can't ask to import", err(None, "select request_import('{\"wanted\":\"Lexus RX\"}'::jsonb)") is not None)
check("needs a mobile number", "mobile" in (err(B, "select request_import('{\"wanted\":\"Lexus RX 2018\"}'::jsonb)") or ""))
rid = as_(B, "select request_import(%s::jsonb)", (json.dumps({"wanted": "Lexus RX 2018 under 120m", "mobile": "+256 772 111222", "filters": {"make": "Lexus"}}),))[0][0]
check("a signed-in buyer asks Saaz to import a car", rid is not None)
check("admins are told, the buyer gets a confirmation", su("select count(*) from notifications where user_id=%s and kind='import_request'", (A,))[0][0] == 1
      and su("select count(*) from notifications where user_id=%s and kind='import_request'", (B,))[0][0] == 1)
for k in range(4): as_(B, "select request_import(%s::jsonb)", (json.dumps({"wanted": "Car %d" % k, "mobile": "0772111222"}),))
check("five a day at most", "5 import requests" in (err(B, "select request_import('{\"wanted\":\"One more\",\"mobile\":\"0772\"}'::jsonb)") or ""))
check("buyers can't read the requests table", err(B, "select count(*) from import_requests") is not None)
check("a buyer can't list requests", err(B, "select admin_import_requests()") is not None)
lst = as_(A, "select admin_import_requests()")[0][0]
check("an admin lists them with the buyer and number", len(lst) == 5 and any(x["wanted"].startswith("Lexus") and x["mobile"] == "+256 772 111222" and x["name"] == "Bea Buyer" for x in lst))
as_(A, "select admin_import_status(%s,'contacted')", (rid,))
check("an admin marks one as called (logged)", su("select status from import_requests where id=%s", (rid,))[0][0] == "contacted" and su("select count(*) from audit_log where entity='import_request' and action='status'")[0][0] == 1)
print(f"\n{ok} passed, {bad} failed")
