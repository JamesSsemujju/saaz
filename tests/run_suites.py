"""Run Saaz's test suites against the local stack and fail loudly. Used by CI (.github/workflows/ci.yml) and by hand.

  python3 tests/run_suites.py --group db          # one group (unit, db, edge, browser-a, browser-b, browser-c, audit)
  python3 tests/run_suites.py --all               # everything, in order
  python3 tests/run_suites.py --only flow,sell    # suites whose name contains any of these words
  python3 tests/run_suites.py --list              # print the plan and exit
  python3 tests/run_suites.py --only story --repeat 10   # prove a new or changed suite: 10 runs, any failure = flaky
  python3 tests/run_suites.py --self-test         # check the quarantine rules

Each suite gets a fresh database (tests/stack/fresh.sh) unless it says otherwise. A suite fails when it exits with an
error, prints a traceback, prints no "N passed, M failed" summary, or reports any failure. Nothing is skipped silently:
a suite that can't run (missing tool) is reported as NOT RUN and the run fails.
Quarantine: a suite proven flaky goes in QUARANTINE with an owner, a deadline and the reason. It still runs and is reported,
but its failure doesn't block the merge until the deadline; after the deadline it blocks again, so it gets fixed or removed.
Output: one line per suite on screen, full logs in $SAAZ_LOGS (default /tmp/saaz-logs), and summary.json beside them."""
import argparse, json, os, re, shutil, subprocess, sys, time
from pathlib import Path

HERE = Path(__file__).resolve().parent; REPO = HERE.parent
SITE = "http://127.0.0.1:8777/saaz/"
LOGS = Path(os.environ.get("SAAZ_LOGS", "/tmp/saaz-logs"))
DENO = os.environ.get("DENO") or shutil.which("deno") or "/tmp/denobin/deno"

def S(name, cmd, group, prep=None, fresh=True, needs=(), timeout=600, summary="passed"):
    return dict(name=name, cmd=cmd, group=group, prep=prep or [], fresh=fresh, needs=list(needs), timeout=timeout, summary=summary)

# The plan. Order inside a group matters only where `prep` says so. Widths: 390 is a phone, 1280 a laptop.
SUITES = [
    # Unit tests: no database, no browser
    S("unit_js", ["node", "--test", "tests/unit/*.test.mjs"], "unit", fresh=False, needs=["node"], summary="node"),
    S("unit_edge", [DENO, "test", "--allow-env", "--allow-read", "tests/unit_edge/"], "unit", fresh=False, needs=["deno"], summary="deno"),
    # Database rules (each on a fresh database; most roll back)
    *[S(f.stem, ["python3", f"tests/{f.name}"], "db") for f in sorted(HERE.glob("db_*_test.py")) if f.stem != "db_reports_speed_test"],
    S("db_reports_speed_test", ["python3", "tests/db_reports_speed_test.py"], "db", timeout=900, summary="speed"),
    S("pentest_test", ["python3", "tests/pentest_test.py"], "db"),
    S("api_security_test", ["python3", "tests/api_security_test.py"], "db", prep=[["python3", "tests/db_marketplace_test.py"]]),
    S("api_rate_limit_test", ["python3", "tests/api_rate_limit_test.py"], "db"),
    # Edge Functions in Deno against the stack and stand-ins for Anthropic and Africa's Talking
    S("edge_ask_saaz_test", ["python3", "tests/edge_ask_saaz_test.py"], "edge", needs=["deno"]),
    S("edge_send_outbox_test", ["python3", "tests/edge_send_outbox_test.py"], "edge", needs=["deno"]),
    # Browser journeys and screens (Chromium), split in three for speed
    *[S(f"browser_flow_test {w}", ["python3", "tests/browser_flow_test.py", str(w)], "browser-a", timeout=900) for w in (390, 1280)],
    *[S(f"browser_sell_test {w}", ["python3", "tests/browser_sell_test.py", str(w)], "browser-a") for w in (390, 1280)],
    S("browser_session_test", ["python3", "tests/browser_session_test.py", SITE], "browser-a"),
    S("demo_journey", ["python3", "tests/demo_journey.py", str(LOGS / "demo"), "1280"], "browser-a", timeout=900),
    S("browser_xss_test", ["python3", "tests/browser_xss_test.py", SITE], "browser-a", prep=[["python3", "tests/demo_journey.py", str(LOGS / "demo-xss"), "1280"]], timeout=900),
    S("browser_pentest_test", ["python3", "tests/browser_pentest_test.py", SITE], "browser-a", needs=["deno"]),
    S("browser_csp_test", ["python3", "tests/browser_csp_test.py"], "browser-a"),
    *[S(f"{n} {w}", ["python3", f"tests/{n}.py", SITE, str(w)], g, prep=p) for n, g, p in [
        ("browser_admin_preview_test", "browser-b", None), ("browser_build_test", "browser-b", None), ("browser_auth_protection_test", "browser-b", None), ("browser_ux_laws_test", "browser-b", None),
        ("browser_custom_audience_test", "browser-b", None), ("browser_navigation_test", "browser-b", None),
        ("browser_notify_test", "browser-b", None), ("browser_promotions_test", "browser-b", None),
        ("browser_open_market_test", "browser-c", None), ("browser_ask_saaz_test", "browser-c", None), ("browser_guide_test", "browser-c", None), ("browser_trustband_test", "browser-c", None), ("browser_story_test", "browser-c", None), ("browser_offline_test", "browser-c", None), ("browser_forms_test", "browser-c", None),
        ("browser_reports_test", "browser-c", [["python3", "tests/db_reports_test.py"]]),
        ("browser_reports_2_test", "browser-c", [["python3", "tests/db_reports_2_test.py"]])] for w in (390, 1280)],
    *[S(n, ["python3", f"tests/{n}.py", SITE], "browser-c") for n in (
        "browser_artdirection_test", "browser_cards_test", "browser_continuity_test", "browser_links_test", "browser_scroll_test")],
    # Performance budgets (500 cars, slowed phone, Admin module switching) and audits that scan every page
    S("browser_perf_test", ["python3", "tests/browser_perf_test.py", SITE], "audit", timeout=900),
    S("text_overflow_audit", ["python3", "tests/text_overflow_audit.py", str(Path(os.environ.get("SAAZ_TEST", REPO / "sbtest")) / "srv" / "saaz")], "audit", timeout=1500, summary="overflow",
      prep=[["python3", "tests/browser_flow_test.py", "1280"]]),  # the audit signs in as the flow's seller, garage and admin (with authenticator)
]
# Not in CI on purpose: scale_browse_study.py (a study, not pass/fail; see project-docs/Saaz_ScaleStudy_2026-11-05.md) and
# layout_audit.py (screenshot study for design reviews; browser_cards_test checks the same rules automatically).

# Flaky suites, quarantined. Every entry needs an owner, a deadline (at most 14 days out) and the reason. Empty is the goal.
# Example: "browser_notify_test": dict(owner="James", until="2026-11-25", reason="toast timing; fails 1 in 20 at 390px"),
QUARANTINE = {}
MAX_QUARANTINE_DAYS = 14

def quarantined(name, today=None):
    """(True, note) while a suite's quarantine is valid; (False, note) once it lapses or is malformed, so it blocks again."""
    import datetime as dt
    q = QUARANTINE.get(name)
    if not q: return False, ""
    today = today or dt.date.today()
    if not (q.get("owner") and q.get("reason") and q.get("until")): return False, "quarantine entry needs owner, until and reason"
    until = dt.date.fromisoformat(q["until"])
    if until < today: return False, f"quarantine ended {q['until']} ({q['owner']}): fix it or remove it"
    if (until - today).days > MAX_QUARANTINE_DAYS: return False, f"quarantine longer than {MAX_QUARANTINE_DAYS} days is not allowed"
    return True, f"quarantined until {q['until']}, owner {q['owner']}: {q['reason']}"

def self_test():
    import datetime as dt
    global QUARANTINE
    keep, d = QUARANTINE, dt.date(2026, 11, 11)
    QUARANTINE = {"a": dict(owner="James", until="2026-11-20", reason="r"), "b": dict(owner="James", until="2026-11-10", reason="r"),
                  "c": dict(owner="", until="2026-11-20", reason="r"), "d": dict(owner="James", until="2027-01-01", reason="r")}
    try:
        assert quarantined("a", d)[0] and not quarantined("x", d)[0]
        assert not quarantined("b", d)[0] and "ended" in quarantined("b", d)[1]
        assert not quarantined("c", d)[0] and not quarantined("d", d)[0]
    finally: QUARANTINE = keep
    for name, q in QUARANTINE.items():   # the real list must be valid today
        assert any(s["name"] == name for s in SUITES), f"quarantined suite {name} does not exist"
    print("run_suites self-test: quarantine rules hold")
    return 0

def verdict(s, out, code):
    """Return (ok, passed, failed, note)."""
    if "Traceback (most recent call last)" in out: return False, 0, 0, "crashed (traceback)"
    k = s["summary"]
    if k == "node":
        p = re.search(r"# pass (\d+)", out); f = re.search(r"# fail (\d+)", out)
        if not p: return False, 0, 0, "no node summary"
        return code == 0 and int(f.group(1)) == 0, int(p.group(1)), int(f.group(1)), ""
    if k == "deno":
        m = re.search(r"ok \| (\d+) passed \| (\d+) failed", out) or re.search(r"FAILED \| (\d+) passed \| (\d+) failed", out)
        if not m: return False, 0, 0, "no deno summary"
        return code == 0 and m.group(2) == "0", int(m.group(1)), int(m.group(2)), ""
    if k == "speed":
        f = len(re.findall(r"^FAIL ", out, re.M)); p = len(re.findall(r"^PASS ", out, re.M)); m = re.search(r"slowest ([\d.]+)s", out)
        return bool(m) and f == 0 and p > 0, p, f, (f"slowest {m.group(1)} s" if m else "no summary")
    if k == "overflow":
        m = re.search(r": (\d+) spill problems", out)
        if not m: return False, 0, 0, "no summary"
        return m.group(1) == "0", 1, int(m.group(1)), f"{m.group(1)} spill problems"
    m = list(re.finditer(r"^(\d+) passed, (\d+) failed", out, re.M))
    if not m: return False, 0, 0, f"no 'passed, failed' summary (exit {code})"
    p, f = int(m[-1].group(1)), int(m[-1].group(2))
    return f == 0 and code in (0, None) and p > 0, p, f, ("" if code == 0 else f"exit {code}")

def run(cmd, timeout, env):
    """Output goes to a file, not a pipe: background helpers a step starts (Postgres, PostgREST, the stand-ins) keep a pipe
    open and the run would wait for them forever."""
    import tempfile
    with tempfile.TemporaryFile(mode="w+") as out:
        try:
            code = subprocess.run(cmd, cwd=REPO, env=env, stdout=out, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, timeout=timeout).returncode
        except subprocess.TimeoutExpired:
            code = 124
        out.seek(0); text = out.read()
    return code, text + ("\nTIMED OUT" if code == 124 else "")

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--group"); ap.add_argument("--all", action="store_true")
    ap.add_argument("--only"); ap.add_argument("--list", action="store_true"); ap.add_argument("--self-test", action="store_true")
    ap.add_argument("--repeat", type=int, default=1, help="run each suite N times on a fresh stack; any failure fails the run")
    a = ap.parse_args()
    if a.self_test: return self_test()
    plan = SUITES if a.all or not (a.group or a.only) else [s for s in SUITES if (a.group and s["group"] == a.group)
                                                           or (a.only and any(w in s["name"] for w in a.only.split(",")))]
    if a.list:
        for s in plan: print(f'{s["group"]:10} {s["name"]}')
        return 0
    if not plan: print("No suites match."); return 1
    LOGS.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ, SAAZ_REPO=str(REPO), DENO=DENO, PYTHONUNBUFFERED="1", NO_COLOR="1")
    env.setdefault("SAAZ_TEST", str(REPO / "sbtest"))
    results = []; t0 = time.time()
    T = Path(env["SAAZ_TEST"]).resolve(); T.mkdir(parents=True, exist_ok=True)
    # fresh.sh copies this commit's stand-ins into the stack folder before each suite
    link = REPO / "sbtest"
    if not link.exists(): link.symlink_to(T)
    if any(s["group"].startswith(("browser", "audit")) for s in plan) and not os.environ.get("SAAZ_NO_SYNC"):
        code, out = run(["bash", "tests/stack/sync.sh"], 300, env)  # build this commit's site and point it at the stack
        if code: print(out); print("FAIL     site build for the browser tests"); return 1
    for s, run_no in [(s, i) for s in plan for i in range(1, max(1, a.repeat) + 1)]:
        label = s["name"] + (f" #{run_no}" if a.repeat > 1 else "")
        missing = [n for n in s["needs"] if not (shutil.which(n) if n != "deno" else (os.path.exists(DENO) or shutil.which("deno")))]
        if missing:
            results.append(dict(name=label, ok=False, passed=0, failed=0, secs=0, note="NOT RUN: missing " + ", ".join(missing)))
            print(f'NOT RUN  {s["name"]}: missing {", ".join(missing)}'); continue
        t = time.time(); log = ""
        if s["fresh"]:
            code, out = run(["bash", "tests/stack/fresh.sh"], 300, env)
            if code: results.append(dict(name=label, ok=False, passed=0, failed=0, secs=0, note="stack reset failed")); print(out); print(f'FAIL     {label}: stack reset failed'); continue
        for p in s["prep"]:
            code, out = run(p, s["timeout"], env); log += f"$ {' '.join(p)}\n{out}\n"
        code, out = run(s["cmd"], s["timeout"], env); log += f"$ {' '.join(s['cmd'])}\n{out}"
        ok, p, f, note = verdict(s, out, code)
        if code == 124: ok, note = False, "timed out"
        secs = round(time.time() - t, 1)
        (LOGS / (re.sub(r"\W+", "_", label) + ".log")).write_text(log)
        q, qnote = quarantined(s["name"])
        if qnote and not q: note = (note + "; " + qnote).strip("; ")
        state = "PASS" if ok else ("QUAR" if q else "FAIL")
        results.append(dict(name=label, ok=ok or q, passed=p, failed=f, secs=secs, note=(qnote if q and not ok else note), quarantined=q and not ok))
        print(f'{state:8} {label}: {p} passed, {f} failed {note} ({secs}s)' + (f"\n   {qnote}" if q and not ok else ""), flush=True)
        if not ok:
            print("   " + "\n   ".join([l for l in out.splitlines() if l.startswith("FAIL") or "Error" in l][:12]))
    bad = [r for r in results if not r["ok"]]
    (LOGS / "summary.json").write_text(json.dumps(dict(results=results, secs=round(time.time() - t0)), indent=1))
    quar = [r["name"] for r in results if r.get("quarantined")]
    if quar: print("Quarantined failures (not blocking until their deadline): " + ", ".join(quar))
    if a.repeat > 1:
        flaky = sorted({r["name"].rsplit(" #", 1)[0] for r in bad})
        print(f"Repeat x{a.repeat}: " + ("FLAKY or failing: " + ", ".join(flaky) if flaky else "steady, every run passed"))
    print(f"\n{len(results) - len(bad)} of {len(results)} suites passed in {round((time.time() - t0) / 60, 1)} min. Logs: {LOGS}")
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as g:
            g.write("| Suite | Result | Passed | Failed | Note |\n|---|---|---|---|---|\n")
            for r in results: g.write(f'| {r["name"]} | {"quarantined" if r.get("quarantined") else "pass" if r["ok"] else "**FAIL**"} | {r["passed"]} | {r["failed"]} | {r["note"]} |\n')
    return 1 if bad else 0

if __name__ == "__main__": sys.exit(main())
