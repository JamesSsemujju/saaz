"""The ask-saaz Edge Function (part 28) run in Deno against the local stack and a stand-in for the Anthropic API.
Usage: python3 tests/edge_ask_saaz_test.py   (needs deno; fresh database after tests/stack/reset.sh; port 8000 free)
The stand-in answers like the model would (a show_cars tool call), so this checks Saaz's side: without a key it says so;
the request carries the key, the model, low effort, one forced tool call and the catalogue of what is on sale; the
model's filters are cleaned before they reach the database; nothing exact -> the similar filters run and it says so;
follow-ups send the history and the last filters; a model that refuses forcing is asked again; a failing model gives a
plain message; caps answer 429; Saaz's own time (everything but the model) stays small. Prints the timings."""
import json, os, subprocess, sys, time, threading, base64, hmac, hashlib, urllib.request, psycopg2
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
HERE = os.path.dirname(os.path.abspath(__file__)); FN = os.path.join(HERE, "..", "supabase", "functions", "ask-saaz", "index.ts")
DENO = os.environ.get("DENO", "deno")
db = psycopg2.connect(host="/var/tmp/saazpg", port=5433, user="postgres", dbname="sb"); db.autocommit = True; cur = db.cursor()
def sql(q, a=()): cur.execute(q, a or None); return cur.fetchall() if cur.description else None
ok = bad = 0
def check(n, c, x=""):
    global ok, bad
    if c: ok += 1; print("PASS", n)
    else: bad += 1; print("FAIL", n, str(x)[:400])

S = sql("insert into auth.users (email, raw_user_meta_data) values ('es@x.test','{\"name\":\"S\"}') returning id")[0][0]
for i, (mk, md, bd, pr) in enumerate([("Toyota", "Harrier", "SUV", 95_000_000), ("Toyota", "RAV4", "SUV", 58_000_000), ("Honda", "Fit", "Hatchback", 18_000_000)]):
    v = sql("insert into vehicles (vin, make, model) values (%s,%s,%s) returning id", ("JTEDG%012d" % i, mk, md))[0][0]
    sql("""insert into listings (vehicle_id, seller_id, country, region, status, make, model, year, fuel, gearbox, body, colour, engine, mileage, plate, currency, price,
          description, photos, logbook_name_matches, owner_authorised, live_at) values (%s,%s,'UG','Kampala','live',%s,%s,2015,'Petrol','Automatic',%s,'White','2.0',80000,%s,'UGX',%s,
          'Clean car, one owner, full service history.',array['a.webp'],true,true,now())""", (v, S, mk, md, bd, "UED %03dA" % i, pr))

# Stand-in for the Anthropic Messages API: answers by the last user message
SEEN = []; MODE = {"refuse_forced": False, "fail": False}
ANSWERS = {
    "suv under 60m": {"reply": "Here are SUVs under UGX 60m.", "understood": ["SUV", "under UGX 60m"], "exact": {"body": "SUV", "price_max": 60000000}, "similar": {"body": "SUV"}},
    "lamborghini": {"reply": "Looking for a Lamborghini.", "understood": ["Lamborghini"], "exact": {"make": "Lamborghini"}, "similar": {"body": "SUV", "price_min": 90000000}},
    "cheaper": {"reply": "Cheaper SUVs.", "understood": ["SUV", "under UGX 40m"], "exact": {"body": "SUV", "price_max": 40000000}, "similar": {"price_max": 40000000}},
    "bad filters": {"reply": "x" * 900, "understood": ["a"] * 30, "exact": {"make": "Toyota", "price_max": "lots", "drop_table": "x", "sort": "random", "year_min": -5, "inspected": "yes"}, "similar": {}},
}
class AI(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
        SEEN.append({"path": self.path, "key": self.headers.get("x-api-key"), "ver": self.headers.get("anthropic-version"), "body": body})
        if MODE["fail"]: return self.out(500, {"type": "error", "error": {"type": "api_error", "message": "x"}})
        if MODE["refuse_forced"] and body.get("tool_choice", {}).get("type") == "tool":
            return self.out(400, {"type": "error", "error": {"type": "invalid_request_error", "message": "tool_choice forcing is not supported with this thinking setting"}})
        last = body["messages"][-1]["content"].lower()
        ans = next((v for k, v in ANSWERS.items() if k in last), {"reply": "I help find cars on Saaz.", "understood": [], "exact": {}, "similar": {}})
        self.out(200, {"id": "msg_x", "type": "message", "role": "assistant", "model": body["model"], "stop_reason": "tool_use",
                       "content": [{"type": "tool_use", "id": "toolu_1", "name": "show_cars", "input": ans}]})
    def out(self, code, obj):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
srv = ThreadingHTTPServer(("127.0.0.1", 54410), AI); threading.Thread(target=srv.serve_forever, daemon=True).start()

def b64(b): return base64.urlsafe_b64encode(b).rstrip(b"=").decode()
h = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode()); p = b64(json.dumps({"role": "service_role", "exp": int(time.time()) + 3600}).encode())
SERVICE = h + "." + p + "." + b64(hmac.new(b"saaz-local-test-secret-saaz-local-test-secret", (h + "." + p).encode(), hashlib.sha256).digest())
def start(env_extra):
    env = dict(os.environ, SUPABASE_URL="http://127.0.0.1:54321", SUPABASE_SERVICE_ROLE_KEY=SERVICE, SAAZ_SITE_URL="http://localhost:8777/saaz/",
               NO_PROXY="127.0.0.1,localhost", no_proxy="127.0.0.1,localhost", ANTHROPIC_BASE_URL="http://127.0.0.1:54410", **env_extra)
    if "ANTHROPIC_API_KEY" not in env_extra: env.pop("ANTHROPIC_API_KEY", None)
    pr = subprocess.Popen([DENO, "run", "--allow-net", "--allow-env", "--allow-read", FN], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    for _ in range(120):
        try: urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:8000/", method="OPTIONS"), timeout=1); return pr
        except Exception: time.sleep(0.25)
    return pr
def ask(body, ip="10.0.0.1"):
    r = urllib.request.Request("http://127.0.0.1:8000/", data=json.dumps(body).encode(), method="POST", headers={"Content-Type": "application/json", "X-Forwarded-For": ip})
    t = time.time()
    try: res = urllib.request.urlopen(r, timeout=60); return res.status, json.loads(res.read()), (time.time() - t) * 1000
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read()), (time.time() - t) * 1000

pr = start({})
try:
    s, r, _ = ask({"message": "suv under 60m"})
    check("without a key: says it isn't set up, asks nobody", s == 200 and r == {"configured": False} and not SEEN, r)
finally: pr.terminate(); pr.wait()

pr = start({"ANTHROPIC_API_KEY": "test-key-123"})
try:
    s, r, ms = ask({"message": "Family SUV under 60m please"})
    sent = SEEN[-1]
    check("the model is asked with the key and API version", sent["key"] == "test-key-123" and sent["ver"] == "2023-06-01" and sent["path"] == "/v1/messages")
    check("fastest model, low effort, one forced tool call", sent["body"]["model"] == "claude-haiku-5-5" and sent["body"]["output_config"] == {"effort": "low"}
          and sent["body"]["tool_choice"] == {"type": "tool", "name": "show_cars"} and sent["body"]["tools"][0]["name"] == "show_cars", sent["body"].get("tool_choice"))
    check("the model sees what is on sale (catalogue) and the money rules", '"Toyota"' in sent["body"]["system"] and "RAV4" in sent["body"]["system"] and "60000000" in sent["body"]["system"])
    check("answer: the model's sentence, the tags, only cars that exist", s == 200 and r["reply"] == "Here are SUVs under UGX 60m." and r["understood"] == ["SUV", "under UGX 60m"]
          and r["total"] == 1 and r["cars"][0]["model"] == "RAV4" and r["similar"] is False, r)
    print("   timings: round trip %d ms; inside: %s" % (ms, r["ms"]))
    check("Saaz's own time (all but the model) under 300 ms", r["ms"]["total"] - r["ms"]["model"] < 300, r["ms"])

    s, r, _ = ask({"message": "cheaper", "history": [{"role": "user", "text": "Family SUV under 60m please"}, {"role": "assistant", "text": "Here are SUVs under UGX 60m."}], "filters": {"body": "SUV", "price_max": 60000000}})
    sent = SEEN[-1]["body"]
    check("a follow-up sends the conversation and the last filters", [m["role"] for m in sent["messages"]] == ["user", "assistant", "user"] and '"price_max":60000000' in sent["system"], sent["messages"])
    check("the follow-up's own filters are used (no SUV under 40m, so cars like it: the Fit)", r["filters"] == {"body": "SUV", "price_max": 40000000} and r["similar"] is True and r["cars"][0]["model"] == "Fit", r)
    s, r, _ = ask({"message": "A Lamborghini"})
    check("nothing exact -> similar cars, marked similar", r["similar"] is True and r["total"] == 1 and r["cars"][0]["model"] == "Harrier", r)

    s, r, _ = ask({"message": "bad filters"})
    check("the model's filters are cleaned: unknown keys, bad numbers, bad sort and types dropped", r["filters"] == {"make": "Toyota"}, r["filters"])
    check("its sentence and tags are kept short", len(r["reply"]) <= 400 and len(r["understood"]) <= 10)

    MODE["refuse_forced"] = True
    s, r, _ = ask({"message": "suv under 60m"})
    check("a model that refuses a forced tool is asked again, letting it choose", s == 200 and r["total"] == 1 and SEEN[-1]["body"]["tool_choice"] == {"type": "auto"} and SEEN[-2]["body"]["tool_choice"]["type"] == "tool")
    MODE["refuse_forced"] = False; MODE["fail"] = True
    s, r, _ = ask({"message": "suv under 60m"})
    check("the model failing: a plain message, no details", s == 502 and "filters below" in r["error"], r)
    MODE["fail"] = False

    s, r, _ = ask({"message": "x"})
    check("too short: refused before any cost", s == 400)
    sql("update settings set value='2'::jsonb where key='ai_per_hour'")
    ask({"message": "suv under 60m"}, ip="10.9.9.9"); ask({"message": "suv under 60m"}, ip="10.9.9.9")
    s, r, _ = ask({"message": "suv under 60m"}, ip="10.9.9.9")
    check("one person over the hourly cap: 429, plain words", s == 429 and "filters below" in r["error"], (s, r))
    spoof = [ask({"message": "suv under 60m"}, ip="6.6.6.%d, 10.9.9.9" % k)[0] for k in range(3)]
    check("pentest: changing the first forwarded address doesn't get round the cap", spoof == [429, 429, 429], spoof)
    def ask_cf(cf, xff):
        r = urllib.request.Request("http://127.0.0.1:8000/", data=json.dumps({"message": "suv under 60m"}).encode(), method="POST", headers={"Content-Type": "application/json", "X-Forwarded-For": xff, "CF-Connecting-IP": cf})
        try: return urllib.request.urlopen(r, timeout=60).status
        except urllib.error.HTTPError as e: return e.code
    check("pentest: Cloudflare's address wins over a forged forwarded list", [ask_cf("10.7.7.7", "1.1.1.%d" % k) for k in range(3)] == [200, 200, 429])
    check("network addresses are not stored, only a hash", sql("select count(*) from ai_requests where who like '10.%%'")[0][0] == 0)
    sql("update settings set value='false'::jsonb where key='ai_search'")
    s, r, _ = ask({"message": "suv under 60m"}, ip="10.1.1.1")
    check("switched off in Settings: says off, asks nobody", r == {"configured": True, "off": True})
finally: pr.terminate(); pr.wait()
print(f"\n{ok} passed, {bad} failed")
