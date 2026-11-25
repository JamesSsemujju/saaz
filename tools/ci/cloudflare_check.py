"""cloudflare_check.py: the Cloudflare build stays deployable.
  python3 tools/ci/cloudflare_check.py                   configs, then a base-path-/ build in a temporary copy (static gate)
  python3 tools/ci/cloudflare_check.py --site-dir site   a finished build only, nothing rebuilt (CI Build once, Deploy)
Regressions it guards:
- PR #4: Workers Builds failed with no wrangler config in the repo, then with no `previews` block.
- 25 Nov 2026: production served a /saaz/ build from /, so every script, style and link 404ed.
- Deploy publishes CI's build with wrangler.deploy.jsonc, which must not build anything and must name the same Worker.
"""
import json, re, shutil, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SAAZ_LINK = re.compile(r'(href|src)="/saaz/')

def jsonc(name):
    return json.loads(re.sub(r"^\s*//.*$", "", (ROOT / name).read_text(), flags=re.M))

def bad_pages(site):
    return [str(p.relative_to(site)) for p in site.rglob("*.html") if SAAZ_LINK.search(p.read_text(errors="ignore"))]

def check_site_dir(site):
    site = Path(site)
    pages = list(site.rglob("*.html"))
    if not pages: sys.exit(f"No pages in {site}.")
    bad = bad_pages(site)
    if bad: sys.exit(f"{len(bad)} pages link to /saaz/ (a GitHub Pages build, not for Cloudflare): {bad[:5]}")
    cfg = (site / "assets" / "config.js").read_text() if (site / "assets" / "config.js").exists() else ""
    if '"base": "/"' not in cfg: sys.exit('assets/config.js does not say "base": "/".')
    print(f"{site}: {len(pages)} pages, base /, no /saaz/ links")

def check_configs():
    cfg, dep = jsonc("wrangler.jsonc"), jsonc("wrangler.deploy.jsonc")
    problems = []
    if cfg.get("assets", {}).get("directory") not in ("./docs", "docs"):
        problems.append("wrangler.jsonc assets.directory must be ./docs")
    cmd = cfg.get("build", {}).get("command", "")
    if "SAAZ_BASE_PATH=/ " not in cmd or "build.py" not in cmd:
        problems.append("wrangler.jsonc build.command must run build.py with SAAZ_BASE_PATH=/")
    if "previews" not in cfg:  # Workers Builds 81a46c16: `wrangler preview` failed, config missing a `previews` block
        problems.append("wrangler.jsonc needs a previews block (branch builds run wrangler preview)")
    if not cfg.get("compatibility_date"):
        problems.append("wrangler.jsonc needs compatibility_date")
    if "build" in dep:
        problems.append("wrangler.deploy.jsonc must have no build block: Deploy publishes CI's build unchanged")
    if dep.get("assets", {}).get("directory") not in ("./site", "site"):
        problems.append("wrangler.deploy.jsonc assets.directory must be ./site (where Deploy downloads CI's build)")
    for k in ("name", "compatibility_date"):
        if dep.get(k) != cfg.get(k): problems.append(f"wrangler.deploy.jsonc {k} must match wrangler.jsonc ({cfg.get(k)!r})")
    if problems: sys.exit("; ".join(problems))
    return cmd

def check_fresh_build(cmd):
    with tempfile.TemporaryDirectory() as tmp:
        copy = Path(tmp) / "saaz"
        shutil.copytree(ROOT, copy, ignore=shutil.ignore_patterns(".git", "node_modules"))
        run = subprocess.run(["bash", "-c", cmd], cwd=copy, capture_output=True, text=True)
        if run.returncode:
            sys.exit(f"Cloudflare build failed:\n{run.stdout[-2000:]}{run.stderr[-2000:]}")
        bad = bad_pages(copy / "docs")
        if bad: sys.exit(f"Pages still link to /saaz/ after the Cloudflare build: {bad[:5]}")
        return sum(1 for _ in (copy / "docs").rglob("*.html"))

if __name__ == "__main__":
    if sys.argv[1:2] == ["--site-dir"] and len(sys.argv) == 3:
        check_site_dir(sys.argv[2]); sys.exit(0)
    if sys.argv[1:]: sys.exit(__doc__)
    pages = check_fresh_build(check_configs())
    print(f"wrangler configs ok, Cloudflare build with base / ok, {pages} pages, no /saaz/ links")
