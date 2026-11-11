"""Sleep ratchet (11 Nov 2026). A hard-coded wait (Playwright wait_for_timeout, time.sleep) makes a test slow when the machine
is fast and flaky when it is slow. Saaz's browser tests had 479 of them. They can't all go at once, so this holds the line:
no file may gain one. Wait for the thing itself instead (wait_for_selector, expect(...).to_have_text, wait_for_function,
wait_for_response). When a file loses some, run with --update to lower its allowance; the counts only go down.
  python3 tools/ci/sleep_ratchet.py            check
  python3 tools/ci/sleep_ratchet.py --update   lower the allowances to today's counts (never raises them)"""
import json, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
BASE = ROOT / "tools/ci/sleep_baseline.json"
PAT = re.compile(r"\bwait_for_timeout\s*\(|\btime\.sleep\s*\(|\bsleep\s*\(")
DIRS = ["tests", "tools"]
SKIP = {"tools/ci/sleep_ratchet.py"}

def counts():
    out = {}
    for d in DIRS:
        for p in sorted((ROOT / d).rglob("*.py")):
            rel = p.relative_to(ROOT).as_posix()
            if rel in SKIP or "node_modules" in rel: continue
            n = sum(len(PAT.findall(line)) for line in p.read_text(encoding="utf-8", errors="replace").splitlines()
                    if not line.lstrip().startswith("#"))
            if n: out[rel] = n
    return out

def main():
    now = counts(); base = json.loads(BASE.read_text()) if BASE.exists() else {}
    if "--update" in sys.argv:
        new = {f: min(n, base.get(f, n)) if base else n for f, n in now.items() if f in base or not base}
        BASE.write_text(json.dumps(dict(sorted(new.items())), indent=1) + "\n")
        print(f"sleep allowances: {sum(new.values())} in {len(new)} files"); return 0
    grew = [(f, n, base.get(f, 0)) for f, n in now.items() if n > base.get(f, 0)]
    for f, n, b in grew: print(f"FAIL {f}: {n} hard-coded waits, allowed {b}. Wait for the element, text or response instead.")
    down = sum(base.values()) - sum(now.values())
    if grew: return 1
    print(f"Sleep ratchet: {sum(now.values())} hard-coded waits (allowed {sum(base.values())})" + (f"; {down} fewer, run --update to lock it in" if down > 0 else ""))
    return 0

if __name__ == "__main__": sys.exit(main())
