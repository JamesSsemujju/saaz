"""Part 30 goals (8 Nov 2026): what "Let Saaz guide you" keeps. Only known answers are kept, answers merge so the guide can be
left and picked up, a null clears one answer, reset starts over, history keeps the last 20 goal changes. Each person reads and
changes only their own goals; visitors can't; the table can't be read or written directly. Goals never change roles or rights.
Admins see totals only, with groups under 3 hidden. Usage: python3 tests/db_goals_test.py   (fresh database)"""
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
def user(email):   # an account with a live session (require_user checks it, part 12)
    u = su("insert into auth.users (email, raw_user_meta_data) values (%s,'{\"name\":\"T\"}') returning id", (email,))[0][0]
    SESS[u] = str(su("insert into auth.sessions (user_id) values (%s) returning id", (u,))[0][0]); return u
def as_(uid, q, a=()):
    cur.execute("reset role")
    cur.execute("select set_config('request.jwt.claims', %s, false)", (json.dumps({"sub": str(uid), "role": "authenticated", "session_id": SESS[uid]}) if uid else "",))
    cur.execute("set role " + ("authenticated" if uid else "anon"))
    try: cur.execute(q, a or None); r = cur.fetchall() if cur.description else None; return r
    finally: cur.execute("reset role")
def err(uid, q, a=()):
    try: as_(uid, q, a); return None
    except psycopg2.Error as e: return e.pgerror or str(e)
def save(uid, p): return as_(uid, "select public.save_goals(%s::jsonb)", (json.dumps(p),))[0][0]
def mine(uid): return as_(uid, "select public.my_goals()")[0][0]

A, B = user("goal-a@x.test"), user("goal-b@x.test")
check("no goals yet: my_goals is empty", mine(A) is None)
roles_before = as_(A, "select public.my_roles()")[0][0]
g = save(A, {"buying": True, "buyer": {"stage": "deciding", "uses": ["family", "upcountry", "hack"], "budget_max": 60000000, "priorities": ["price", "mileage", "economy"],
                                        "bodies": ["SUV", "<script>", "Station wagon"], "region": "Kampala", "inspected_only": True, "is_admin": True}, "step": "b_budget"})
b = g["buyer"]
check("known answers kept, unknown ones and bad values dropped", b == {"stage": "deciding", "uses": ["family", "upcountry"], "budget_max": 60000000, "priorities": ["price", "mileage"],
      "bodies": ["SUV", "Station wagon"], "region": "Kampala", "inspected_only": True}, b)
check("goal and the step to resume at are kept", g["buying"] is True and g["selling"] is False and g["step"] == "b_budget", g)
g = save(A, {"selling": True, "seller": {"stage": "preparing", "make": "Toyota", "model": "Harrier", "year": 2015, "mileage": 78000, "ready": ["photos", "nope"], "condition": "good"}})
check("both goals under one account; earlier buyer answers untouched", g["buying"] and g["selling"] and g["buyer"]["budget_max"] == 60000000 and g["seller"]["ready"] == ["photos"], g)
g = save(A, {"buyer": {"region": None, "budget_min": 80000000}})
check("a null clears one answer; a minimum above the maximum is dropped", "region" not in g["buyer"] and "budget_min" not in g["buyer"], g["buyer"])
g = save(A, {"seller": {"year": 1800, "mileage": -5, "make": "x" * 41}})
check("numbers and words out of range are ignored, the old values stay", g["seller"]["year"] == 2015 and g["seller"]["mileage"] == 78000 and g["seller"]["make"] == "Toyota", g["seller"])
check("finished is set once and kept", save(A, {"finished": True})["finished_at"] is not None and save(A, {"finished": False})["finished_at"] is not None)
h = mine(A)["history"]
check("history records goal and stage changes, newest first", len(h) >= 2 and h[0]["selling"] is True and h[0]["seller_stage"] == "preparing", h)
for i in range(25): save(A, {"buyer": {"stage": ["ready", "exploring"][i % 2]}})
check("history keeps the last 20 changes", len(mine(A)["history"]) == 20, len(mine(A)["history"]))
check("a save that changes no goal or stage adds no history", (lambda n: (save(A, {"buyer": {"budget_max": 50000000}}), len(mine(A)["history"]))[1] == n)(len(mine(A)["history"])))
check("my_roles is the same after choosing to sell: goals give no rights", as_(A, "select public.my_roles()")[0][0] == roles_before)
check("goals don't touch profiles, admins or garages", su("select count(*) from admins where user_id=%s", (A,))[0][0] == 0 and su("select count(*) from garage_members where user_id=%s", (A,))[0][0] == 0)

# Privacy and access
check("someone else sees only their own (empty) goals", mine(B) is None)
save(B, {"buying": True})
check("their save makes their own row, mine is unchanged", mine(B)["buying"] and mine(A)["seller"]["make"] == "Toyota")
check("visitors can't read goals", err(None, "select public.my_goals()") is not None)
check("visitors can't save goals", err(None, "select public.save_goals('{\"buying\":true}'::jsonb)") is not None)
check("the table can't be read directly", err(A, "select * from public.user_goals") is not None and err(None, "select * from public.user_goals") is not None)
check("the table can't be written directly", err(A, "update public.user_goals set selling = true") is not None and err(A, "insert into public.user_goals (user_id) values (%s)", (B,)) is not None)
check("the answer cleaner can't be called from outside", err(A, "select public.goals_clean('buyer','{}'::jsonb)") is not None)
check("a save of nothing is refused", err(A, "select public.save_goals(null)") is not None)

# Reset
g = save(B, {"buyer": {"stage": "ready", "makes": ["Toyota", "Subaru"]}, "finished": True})
g = save(B, {"reset": True, "buying": False, "selling": False, "step": None})
check("start over clears answers, step and finished", g["buyer"] == {} and g["seller"] == {} and g["step"] is None and g["finished_at"] is None and not g["buying"], g)

# Admin totals
ADM = user("goal-admin@saaz.test"); su("insert into admins (user_id, name, role) values (%s,'Adm','admin')", (ADM,))
for i in range(3):
    u = user(f"goal-buyer{i}@x.test"); save(u, {"buying": True, "buyer": {"stage": "deciding", "bodies": ["SUV"], "budget_max": 50000000}})
c = admin_session.claims(cur, ADM); cur.execute("reset role"); cur.execute("select set_config('request.jwt.claims', %s, false)", (c,)); cur.execute("set role authenticated")
cur.execute("select public.admin_goal_summary()"); s = cur.fetchone()[0]; cur.execute("reset role")
check("admin totals: people, buyers, sellers (B started over, so B is not counted)", s["people"] == 4 and s["buying"] == 4 and s["selling"] == 1, s)
check("admin totals: groups of 3 or more shown, smaller ones hidden", s["bodies"].get("SUV", 0) >= 3 and "Station wagon" not in s["bodies"] and s["seller_stage"] == {}, s)
check("admin totals carry no names, emails or ids", not any(k in json.dumps(s) for k in ("@x.test", str(A), "goal-a")), s)
check("a buyer can't read the totals", err(A, "select public.admin_goal_summary()") is not None)
print(f"\n{ok} passed, {bad} failed"); sys.exit(1 if bad else 0)
