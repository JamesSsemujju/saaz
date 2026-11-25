"""SARIF gate: fails CodeQL on a private repo, where GitHub code scanning can't take the upload.
  python3 tools/ci/sarif_gate.py <dir-or-file.sarif>     fail on any high or critical security finding, or any error-level result
  python3 tools/ci/sarif_gate.py --self-test
Why: code scanning is not available for this private personal repo ("Code scanning is not enabled for this repository",
CodeQL run #19, PR #4). The workflow keeps scanning, skips the upload, and this script applies the same bar a code scanning
PR check would: security severity 7.0 or more (high, critical), or level "error". Results are kept as a run artifact."""
import json, pathlib, sys, tempfile

BAR = 7.0

def rules_of(run):
    out = {}
    for comp in [run.get("tool", {}).get("driver", {})] + run.get("tool", {}).get("extensions", []):
        for r in comp.get("rules", []) or []:
            out[r.get("id")] = r
    return out

def findings(paths):
    bad = []
    for path in paths:
        for run in json.loads(pathlib.Path(path).read_text()).get("runs", []):
            rules = rules_of(run)
            for res in run.get("results", []):
                if res.get("suppressions") or res.get("baselineState") == "absent":
                    continue
                rule = rules.get(res.get("ruleId"), {})
                props = rule.get("properties", {})
                try: sev = float(props.get("security-severity", 0))
                except ValueError: sev = 0.0
                level = res.get("level") or rule.get("defaultConfiguration", {}).get("level", "warning")
                if sev >= BAR or level == "error":
                    loc = (res.get("locations") or [{}])[0].get("physicalLocation", {})
                    where = f'{loc.get("artifactLocation", {}).get("uri", "?")}:{loc.get("region", {}).get("startLine", "?")}'
                    bad.append(f'{res.get("ruleId")} ({sev or level}) {where}: {res.get("message", {}).get("text", "")[:160]}')
    return bad

def sarif_files(target):
    p = pathlib.Path(target)
    files = sorted(p.rglob("*.sarif")) if p.is_dir() else [p]
    if not files: sys.exit(f"No SARIF files in {target}: the CodeQL analysis produced nothing to check.")
    return files

def self_test():
    def doc(sev, level=None, suppressed=False):
        res = {"ruleId": "js/x", "message": {"text": "m"}, "locations": [{"physicalLocation": {"artifactLocation": {"uri": "a.js"}, "region": {"startLine": 3}}}]}
        if level: res["level"] = level
        if suppressed: res["suppressions"] = [{"kind": "inSource"}]
        rule = {"id": "js/x", "properties": {"security-severity": str(sev)}, "defaultConfiguration": {"level": "warning"}}
        return {"runs": [{"tool": {"driver": {"rules": [rule]}}, "results": [res]}]}
    cases = [(doc(8.1), 1), (doc(7.0), 1), (doc(6.9), 0), (doc(5.0, "error"), 1), (doc(9.0, suppressed=True), 0), ({"runs": [{"results": []}]}, 0)]
    with tempfile.TemporaryDirectory() as tmp:
        for i, (d, want) in enumerate(cases):
            f = pathlib.Path(tmp) / f"{i}.sarif"; f.write_text(json.dumps(d))
            got = len(findings([f]))
            assert got == want, f"case {i}: {got} findings, expected {want}"
    print(f"sarif gate self-test: {len(cases)} checks passed")

if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]: self_test(); sys.exit(0)
    if len(sys.argv) != 2: sys.exit(__doc__)
    files = sarif_files(sys.argv[1]); bad = findings(files)
    for b in bad: print("::error::" + b)
    if bad: sys.exit(f"{len(bad)} high or critical CodeQL findings. Full results: the codeql-sarif artifact of this run.")
    print(f"CodeQL: {len(files)} SARIF file(s), no high or critical findings")
