"""Build manifest: proves the site Deploy publishes is the one CI built and tested.
  python3 tools/ci/manifest.py write docs --commit <sha> --stamp "<stamp>"   (CI, after the build)
  python3 tools/ci/manifest.py verify site --commit <sha>                    (Deploy, before publishing)
  python3 tools/ci/manifest.py --self-test
The manifest (build-manifest.json at the site root) lists the commit, the build stamp and the sha256 of every file. It is
public on purpose: it holds nothing secret, and anyone can check which commit the live site came from."""
import argparse, hashlib, json, pathlib, sys, tempfile

NAME = "build-manifest.json"

def hashes(root):
    root = pathlib.Path(root)
    return {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(root.rglob("*")) if p.is_file() and p.name != NAME}

def write(root, commit, stamp):
    files = hashes(root)
    (pathlib.Path(root) / NAME).write_text(json.dumps({"commit": commit, "stamp": stamp, "files": files}, indent=0, sort_keys=True))
    print(f"manifest: {len(files)} files, commit {commit[:7]}")

def verify(root, commit=None):
    m = json.loads((pathlib.Path(root) / NAME).read_text()); now = hashes(root); probs = []
    if commit and m["commit"] != commit: probs.append(f"built from {m['commit'][:7]}, expected {commit[:7]}")
    probs += [f"changed: {f}" for f in m["files"] if f in now and now[f] != m["files"][f]]
    probs += [f"missing: {f}" for f in m["files"] if f not in now] + [f"not built by CI: {f}" for f in now if f not in m["files"]]
    for p in probs[:20]: print("FAIL " + p)
    if probs: sys.exit(1)
    print(f"manifest ok: {len(now)} files, commit {m['commit'][:7]}, build {m['stamp']}")
    return m

def self_test():
    with tempfile.TemporaryDirectory() as d:
        p = pathlib.Path(d); (p / "a.html").write_text("x"); (p / "assets").mkdir(); (p / "assets" / "b.js").write_text("y")
        write(d, "abc1234def", "2026-11-09 10:00 abc1234"); verify(d, "abc1234def")
        for bad in (lambda: verify(d, "fff"), lambda: ((p / "assets" / "b.js").write_text("z"), verify(d))):
            try: bad(); raise AssertionError("should have failed")
            except SystemExit: pass
        (p / "assets" / "b.js").write_text("y"); (p / "extra.js").write_text("evil")
        try: verify(d); raise AssertionError("an added file should fail")
        except SystemExit: pass
    print("manifest self-test: 4 checks passed")

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("mode", nargs="?"); ap.add_argument("root", nargs="?")
    ap.add_argument("--commit"); ap.add_argument("--stamp", default=""); ap.add_argument("--self-test", action="store_true"); a = ap.parse_args()
    if a.self_test: self_test()
    elif a.mode == "write": write(a.root, a.commit, a.stamp)
    elif a.mode == "verify": verify(a.root, a.commit)
    else: ap.error("write, verify or --self-test")
