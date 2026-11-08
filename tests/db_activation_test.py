"""Part 31 (8 Nov 2026): activation steps and browser errors. Only listed step names are kept, the device id is stored hashed,
errors are scrubbed of emails, numbers and tokens and counted once per hour, nobody reads the tables directly, the report gives
totals only and is staff only, and the activation counts come out right from real saves, offers and listings.
Usage: python3 tests/db_activation_test.py   (fresh database)"""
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
def user(email, ago_days=0):
    u = su("insert into auth.users (email, raw_user_meta_data) values (%s,'{\"name\":\"T\"}') returning id", (email,))[0][0]
    su("update profiles set created_at = now() - make_interval(days => %s) where id = %s", (ago_days, u))
    SESS[u] = str(su("insert into auth.sessions (user_id) values (%s) returning id", (u,))[0][0]); return u
def as_(uid, q, a=()):
    cur.execute("reset role")
    cur.execute("select set_config('request.jwt.claims', %s, false)", (json.dumps({"sub": str(uid), "role": "authenticated", "session_id": SESS[uid]}) if uid else "",))
    cur.execute("set role " + ("authenticated" if uid else "anon"))
    try: cur.execute(q, a or None); return cur.fetchall() if cur.description else None
    finally: cur.execute("reset role")
def err(uid, q, a=()):
    try: as_(uid, q, a); return None
    except psycopg2.Error as e: return e.pgerror or str(e)
ev = lambda uid, name, dev, step=None, n=None: as_(uid, "select public.log_event(%s,%s,%s,%s)", (name, dev, step, n))
cnt = lambda q="true": su("select count(*) from app_events where " + q)[0][0]

# Events
ev(None, "signup_viewed", "dev-aaaa-1111")
check("a visitor's step is kept", cnt("name='signup_viewed'") == 1)
check("the device id is stored hashed, never as sent", cnt("who = 'dev-aaaa-1111'") == 0 and cnt("who = md5('saaz-ev:dev-aaaa-1111')") == 1)
ev(None, "nonsense", "dev-aaaa-1111"); ev(None, "visit", "x"); ev(None, "visit", "dev-<script>-1")
check("unknown names and bad device ids are dropped", cnt() == 1, cnt())
ev(None, "guide_step", "dev-aaaa-1111", "my phone 0772123456", 5000)
r = su("select step, n from app_events where name='guide_step'")[0]
check("a step not on the list and an out-of-range number are not kept", r == (None, None), r)
A = user("act-a@x.test")
ev(A, "guide_started", "dev-bbbb-2222")
check("a signed-in step is linked to the account", su("select user_id from app_events where name='guide_started'")[0][0] == A)

# Errors
le = lambda uid, p: as_(uid, "select public.log_client_error(%s::jsonb)", (json.dumps(p),))
le(None, {"message": "TypeError: x is undefined for ann@mail.com, call +256 772 123456, key eyJhbGciOiJIUzI1NiJ9.abcdefgh.ijk", "source": "https://saaz.example/assets/app-core.js?v=9", "line": 120, "release": "2026-11-08 10:00 abc1234", "page": "#/car/SZ-00012"})
e = su("select message, source, line, release, page, hits from client_errors")[0]
check("emails, phone numbers and tokens are blanked", "ann@" not in e[0] and "772" not in e[0] and "eyJ" not in e[0] and "[email]" in e[0] and "[number]" in e[0] and "[token]" in e[0], e[0])
check("source keeps the path only (no host, no query)", e[1] == "/assets/app-core.js", e[1])
check("only the route is kept, not the id after it", e[4] == "#/car", e[4])
check("line and build kept", e[2] == 120 and e[3] == "2026-11-08 10:00 abc1234", e)
for _ in range(4): le(A, {"message": "TypeError: x is undefined for ann@mail.com, call +256 772 123456, key eyJhbGciOiJIUzI1NiJ9.abcdefgh.ijk", "source": "https://saaz.example/assets/app-core.js?v=9", "line": 120, "release": "2026-11-08 10:00 abc1234", "page": "#/guide"})
check("the same error in the same hour is counted on one row", su("select count(*), max(hits) from client_errors")[0] == (1, 5), su("select count(*), max(hits) from client_errors"))
le(None, {"message": ""}); le(None, {"message": "word " * 1000, "release": "<b>"})
check("empty is ignored, long is cut, a bad build label is dropped", su("select count(*), max(length(message)) from client_errors")[0] == (2, 300) and su("select release from client_errors where length(message)=300")[0][0] == "")

# Access
for who, uid in (("visitor", None), ("account", A)):
    check(f"{who}: can't read events or errors directly", err(uid, "select * from app_events") is not None and err(uid, "select * from client_errors") is not None)
    check(f"{who}: can't write them directly", err(uid, "insert into app_events (who, name) values ('x','visit')") is not None)
    check(f"{who}: can't read the reports", err(uid, "select admin_activation_report(30)") is not None and err(uid, "select admin_client_errors(7)") is not None)
check("the scrubber can't be called from outside", err(None, "select scrub_text('a', 5)") is not None)
check("both writers are rate limited (part 22 table)", su("select count(*) from request_limits where path in ('/rpc/log_event','/rpc/log_client_error')")[0][0] == 2)

# Activation numbers from real actions
SEL = user("act-seller@x.test", 20)
vid = su("insert into vehicles (vin, make, model) values ('JTACT0000000001','Toyota','Harrier') returning id")[0][0]
L = su("""insert into listings (vehicle_id, seller_id, country, region, status, make, model, year, fuel, gearbox, body, colour, engine, mileage, plate, currency, price,
          description, photos, logbook_name_matches, owner_authorised, live_at, submitted_at) values (%s,%s,'UG','Kampala','live','Toyota','Harrier',2015,'Petrol','Automatic','SUV','White','2.0',80000,'UBP 901P','UGX',60000000,'Clean',%s,true,true,now(),now() - interval '19 days') returning id""",
       (vid, SEL, ["a.webp"]))[0][0]
B1 = user("act-b1@x.test", 10); B2 = user("act-b2@x.test", 10); B3 = user("act-b3@x.test", 10)
su("insert into saves (listing_id, user_id, created_at) select %s, id, created_at + interval '5 hours' from profiles where id = %s", (L, B1))
su("insert into saves (listing_id, user_id, created_at) select %s, id, created_at + interval '9 days' from profiles where id = %s", (L, B2))   # too late
su("insert into user_goals (user_id, buying, finished_at) values (%s, true, now()), (%s, true, null)", (B3, B1))
for dev, days in (("dev-ret-0001", (1, 3)), ("dev-one-0002", (2,))):
    for d in days: su("insert into app_events (who, name, at) values (md5('saaz-ev:' || %s), 'visit', now() - make_interval(days => %s))", (dev, d))
ev(None, "guide_started", "dev-left-0003"); ev(None, "guide_step", "dev-left-0003", "b_stage"); ev(None, "guide_step", "dev-left-0003", "b_budget")
ev(A, "guide_step", "dev-bbbb-2222", "intent"); ev(A, "guide_finished", "dev-bbbb-2222")
ADM = user("act-admin@saaz.test"); su("insert into admins (user_id, name, role) values (%s,'Adm','admin')", (ADM,))
c = admin_session.claims(cur, ADM); cur.execute("reset role"); cur.execute("select set_config('request.jwt.claims', %s, false)", (c,)); cur.execute("set role authenticated")
cur.execute("select admin_activation_report(30)"); R = cur.fetchone()[0]
cur.execute("select admin_client_errors(7)"); E = cur.fetchone()[0]; cur.execute("reset role")
check("accounts created in the window, staff not counted", R["accounts_created"] == 5, R)   # A, SEL, B1-B3, and not ADM
check("buyer activated: saved within 7 days (B1 yes, B2 too late)", R["buyers"]["activated_7d"] == 1 and R["buyers"]["new"] == 3, R["buyers"])
check("time to first buyer action is measured", R["buyers"]["median_hours_to_first"] is not None, R["buyers"])
check("seller activated: sent a car within 14 days", R["sellers"]["activated_14d"] == 1, R["sellers"])
check("guide: started, finished and where it was left", R["guide"]["started"] == 2 and R["guide"]["finished"] == 1 and R["guide"]["left_after"] == {"b_budget": 1}, R["guide"])
check("goals finished counted", R["goals_finished"] == 1, R)
check("returning: two visits on different days", R["visitors"] == 2 and R["returning"] == 1, R)
check("report carries no emails or account ids", not any(s in json.dumps(R) for s in ("@x.test", str(A), str(B1))))
check("errors report: grouped, most frequent first", E and E[0]["hits"] == 5, E)
check("a report window is kept in range", (lambda: (cur.execute("reset role"), cur.execute("select set_config('request.jwt.claims', %s, false)", (c,)), cur.execute("set role authenticated"),
      cur.execute("select admin_activation_report(9999)->>'days'"), cur.fetchone()[0], cur.execute("reset role"))[4])() == "180")
print(f"\n{ok} passed, {bad} failed"); sys.exit(1 if bad else 0)
