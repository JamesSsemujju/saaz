"""cloudflare_check.py: the Cloudflare build stays deployable.
Regression for PR fix/cloudflare-base-path: Workers Builds failed with no wrangler config in the repo.
Checks wrangler.jsonc serves ./docs and builds with SAAZ_BASE_PATH=/, then runs that build in a temporary copy
(the committed docs/ keeps /saaz/) and checks no page links to /saaz/.
"""
import json, re, shutil, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
text = (ROOT / "wrangler.jsonc").read_text()
cfg = json.loads(re.sub(r"^\s*//.*$", "", text, flags=re.M))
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
if problems:
    sys.exit("; ".join(problems))

with tempfile.TemporaryDirectory() as tmp:
    copy = Path(tmp) / "saaz"
    shutil.copytree(ROOT, copy, ignore=shutil.ignore_patterns(".git", "node_modules"))
    run = subprocess.run(["bash", "-c", cmd], cwd=copy, capture_output=True, text=True)
    if run.returncode:
        sys.exit(f"Cloudflare build failed:\n{run.stdout[-2000:]}{run.stderr[-2000:]}")
    bad = [str(p.relative_to(copy)) for p in (copy / "docs").rglob("*.html")
           if re.search(r'(href|src)="/saaz/', p.read_text(errors="ignore"))]
    if bad:
        sys.exit(f"Pages still link to /saaz/ after the Cloudflare build: {bad[:5]}")
    pages = sum(1 for _ in (copy / "docs").rglob("*.html"))
print(f"wrangler.jsonc ok, Cloudflare build with base / ok, {pages} pages, no /saaz/ links")
