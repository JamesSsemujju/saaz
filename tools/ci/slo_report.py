"""SLO and delivery report, measured from GitHub's own run history (no new service, nothing invented).

Availability SLI: share of Monitor probes that passed. A probe passes only if the pages, every script and style, a database
read and the sign-in service all answered correctly within 3 seconds (tools/ci/live_check.py). So it covers availability and
speed together, as a visitor feels them.
SLO: 99.5% of probes over 30 days. Error budget: the 0.5% that may fail. At a probe every 30 minutes (about 1,440 a month)
that is about 7 failed probes, roughly 3.5 hours of the site being down or slow.
Delivery (DORA, from CI and Deploy runs): deploys, change failure rate (deploys whose live check failed), lead time (CI start
to live), time to restore (first failed probe to the next passing one).

  python3 tools/ci/slo_report.py              in GitHub Actions (GITHUB_TOKEN, GITHUB_REPOSITORY)
  python3 tools/ci/slo_report.py --self-test  checks the arithmetic on made-up runs (static gate)
Exit 1 when the error budget is spent, so GitHub emails James."""
import argparse, datetime as dt, json, os, sys, time, urllib.error, urllib.request

TARGET = 0.995; WINDOW_DAYS = 30

def ts(s): return dt.datetime.fromisoformat(s.replace("Z", "+00:00"))

RETRY = (403, 429, 500, 502, 503, 504)   # rate limits (GitHub uses 403 for the secondary limit) and passing server errors

def wait_for(err, attempt):
    """Seconds to wait before the next try: the server's Retry-After or rate-limit reset when it gives one, else 2, 4, 8... (max 60)."""
    h = getattr(err, "headers", None) or {}
    if h.get("Retry-After", "").isdigit(): return min(int(h["Retry-After"]), 300)
    if h.get("X-RateLimit-Remaining") == "0" and h.get("X-RateLimit-Reset", "").isdigit(): return min(max(1, int(h["X-RateLimit-Reset"]) - int(time.time())), 300)
    return min(2 ** (attempt + 1), 60)

def fetch(req, tries=6, sleep=time.sleep):
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=30) as r: return json.load(r), r.headers.get("Link", "")
        except urllib.error.HTTPError as e:
            if e.code not in RETRY or attempt == tries - 1: raise
            sleep(wait_for(e, attempt))
        except (urllib.error.URLError, TimeoutError):
            if attempt == tries - 1: raise
            sleep(wait_for(None, attempt))

def api(path):
    out, url = [], f"https://api.github.com/repos/{os.environ['GITHUB_REPOSITORY']}/{path}"
    while url:
        req = urllib.request.Request(url, headers={"Authorization": "Bearer " + os.environ["GITHUB_TOKEN"], "Accept": "application/vnd.github+json"})
        body, link = fetch(req)
        out += body.get("workflow_runs", [])
        url = next((p.split(";")[0].strip("<> ") for p in link.split(",") if 'rel="next"' in p), None)
    return out

def runs(workflow, since):
    return [r for r in api(f"actions/workflows/{workflow}/runs?per_page=100&created=>={since:%Y-%m-%d}") if r["status"] == "completed"]

def availability(probes):
    probes = [p for p in probes if p["conclusion"] in ("success", "failure")]   # cancelled or skipped runs say nothing about the site
    n = len(probes); good = sum(p["conclusion"] == "success" for p in probes)
    allowed = (1 - TARGET) * n; used = n - good
    restores = []; down = None
    for p in sorted(probes, key=lambda p: p["created_at"]):
        if p["conclusion"] == "failure" and down is None: down = ts(p["created_at"])
        if p["conclusion"] == "success" and down is not None: restores.append((ts(p["created_at"]) - down).total_seconds() / 60); down = None
    return {"probes": n, "good": good, "availability": (good / n if n else None), "budget_allowed": round(allowed, 1), "budget_used": used,
            "budget_left_pct": (round(100 * (1 - used / allowed)) if allowed else None), "restore_minutes": restores, "down_now": down is not None}

def delivery(ci, deploys):
    pushed = [d for d in deploys if d["event"] == "workflow_run"]; failed = [d for d in pushed if d["conclusion"] == "failure"]
    ci_by_sha = {c["head_sha"]: c for c in ci if c["event"] == "push"}
    lead = sorted((ts(d["updated_at"]) - ts(ci_by_sha[d["head_sha"]]["run_started_at"])).total_seconds() / 60 for d in pushed if d["head_sha"] in ci_by_sha and d["conclusion"] == "success")
    ci_push = [c for c in ci if c["event"] == "push"]
    return {"deploys": len(pushed), "deploys_ok": len(pushed) - len(failed), "change_failure_rate": (len(failed) / len(pushed) if pushed else None),
            "lead_time_median_min": (round(lead[len(lead) // 2]) if lead else None), "rollbacks": sum(d["event"] == "workflow_dispatch" for d in deploys),
            "ci_runs": len(ci_push), "ci_green": sum(c["conclusion"] == "success" for c in ci_push)}

def report(av, dl):
    pct = lambda x: "not measured yet" if x is None else f"{100 * x:.2f}%"
    lines = [f"## Saaz SLO and delivery, last {WINDOW_DAYS} days", "",
             "| Measure | Value | Target |", "|---|---|---|",
             f"| Availability (probes passed) | {pct(av['availability'])} ({av['good']} of {av['probes']}) | 99.5% |",
             f"| Error budget used | {av['budget_used']} of {av['budget_allowed']} failed probes allowed | under 100% |",
             f"| Time to restore (median) | {(str(round(sorted(av['restore_minutes'])[len(av['restore_minutes']) // 2])) + ' min') if av['restore_minutes'] else 'no outage'} | under 60 min |",
             f"| Deploys | {dl['deploys']} ({dl['deploys_ok']} passed their live check) | |",
             f"| Change failure rate | {pct(dl['change_failure_rate'])} | under 15% |",
             f"| Lead time, push to live (median) | {dl['lead_time_median_min'] if dl['lead_time_median_min'] is not None else 'not measured yet'} min | under 60 min |",
             f"| Rollbacks (Deploy run by hand) | {dl['rollbacks']} | |",
             f"| CI runs green | {dl['ci_green']} of {dl['ci_runs']} | |"]
    if av["down_now"]: lines += ["", "**The latest probe failed: the site is down or slow now.**"]
    return "\n".join(lines)

def self_test():
    t0 = dt.datetime(2026, 11, 1, tzinfo=dt.timezone.utc); iso = lambda m: (t0 + dt.timedelta(minutes=m)).isoformat().replace("+00:00", "Z")
    probes = [{"conclusion": "success", "created_at": iso(30 * i)} for i in range(200)]
    probes[50]["conclusion"] = probes[51]["conclusion"] = "failure"; probes[52]["conclusion"] = "cancelled"
    av = availability(probes)
    assert av["probes"] == 199 and av["good"] == 197 and av["budget_used"] == 2, av
    assert av["restore_minutes"] == [90.0], av["restore_minutes"]   # failed at 50, cancelled at 52 ignored, passed at 53
    assert av["budget_allowed"] == 1.0 and av["budget_left_pct"] == -101 and not av["down_now"], av
    ci = [{"event": "push", "head_sha": "a", "run_started_at": iso(0), "conclusion": "success"}, {"event": "push", "head_sha": "b", "run_started_at": iso(100), "conclusion": "failure"}]
    dp = [{"event": "workflow_run", "head_sha": "a", "updated_at": iso(40), "conclusion": "success"}, {"event": "workflow_dispatch", "head_sha": "a", "updated_at": iso(200), "conclusion": "success"}]
    dl = delivery(ci, dp)
    assert dl == {"deploys": 1, "deploys_ok": 1, "change_failure_rate": 0.0, "lead_time_median_min": 40, "rollbacks": 1, "ci_runs": 2, "ci_green": 1}, dl
    assert "99.5%" in report(av, dl) and availability([])["availability"] is None
    # Backoff: honours Retry-After, waits for the rate-limit reset, otherwise doubles; gives up on a real error at once
    class H(dict): pass
    e = lambda code, h=None: urllib.error.HTTPError("u", code, "x", H(h or {}), None)
    assert wait_for(e(429, {"Retry-After": "7"}), 0) == 7 and [wait_for(None, i) for i in range(7)] == [2, 4, 8, 16, 32, 60, 60]
    reset = str(int(time.time()) + 30); assert 28 <= wait_for(e(403, {"X-RateLimit-Remaining": "0", "X-RateLimit-Reset": reset}), 0) <= 31
    calls, slept = [], []
    def fake(req, timeout):
        calls.append(1)
        if len(calls) < 3: raise e(503)
        class R:
            headers = {"Link": ""}
            def __enter__(s): return s
            def __exit__(s, *a): pass
            def read(s): return b'{"workflow_runs": [1]}'
        return R()
    real = urllib.request.urlopen; urllib.request.urlopen = fake
    try:
        assert fetch(object(), sleep=slept.append)[0] == {"workflow_runs": [1]} and slept == [2, 4], slept
        calls.clear(); slept.clear(); urllib.request.urlopen = lambda req, timeout: (_ for _ in ()).throw(e(404))
        try: fetch(object(), sleep=slept.append); raise AssertionError("404 should not be retried")
        except urllib.error.HTTPError: assert not slept
    finally: urllib.request.urlopen = real
    print("slo_report self-test: 11 checks passed")

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--self-test", action="store_true"); a = ap.parse_args()
    if a.self_test: self_test(); sys.exit(0)
    since = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=WINDOW_DAYS)
    av = availability(runs("monitor.yml", since)); dl = delivery(runs("ci.yml", since), runs("deploy.yml", since))
    md = report(av, dl); print(md)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f: f.write(md + "\n")
    spent = av["budget_left_pct"] is not None and av["budget_left_pct"] < 0
    if spent: print("::error::The 30-day error budget is spent. Freeze feature releases; fix reliability first (engineering standard, Error budget).")
    sys.exit(1 if spent or av["down_now"] else 0)
