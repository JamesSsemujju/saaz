"""Weight budgets for the built site (docs/). Fails when a change makes Saaz heavier than agreed.
Buyers are mostly on phones over mobile data in Uganda, so every kilobyte on the first visit costs time and money.
Budgets were set on 8 Nov 2026 from the real sizes plus about 15% headroom. Raising one is a decision: change the number
here in the same change that needs it, and say why in the commit. Usage: python3 tools/ci/budgets.py [docs]"""
import gzip, pathlib, sys

D = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "docs")
KB = 1024
def gz(p): return len(gzip.compress(p.read_bytes(), 9))

# What a visitor's phone downloads to see the cars at /app/ (gzip, as GitHub Pages sends it). Today about 96 KB.
FIRST_VISIT = ["assets/config.js", "assets/supabase.js", "assets/app-core.js", "assets/app-public.js", "assets/app-forms.js", "assets/saaz.css"]
BUDGET = {
    "first_visit_gz": 110 * KB,
    "script_gz": 25 * KB,          # any one Saaz script (today's largest: app-public 21.3 KB)
    "vendor_gz": 36 * KB,          # supabase.js (30.9 KB) and qrcode.min.js (7 KB)
    "css_gz": 27 * KB,             # saaz.css (23 KB)
    "html_raw": 30 * KB,           # any one page (today's largest 19.7 KB)
    "image_raw": 200 * KB,         # any one image (today's largest 159 KB)
    "video_raw": 700 * KB,         # any one background video (today's largest 624 KB)
    "fonts_raw": 220 * KB,         # all fonts together (184 KB)
}
VENDOR = {"supabase.js", "qrcode.min.js"}
problems, report = [], []
def check(label, size, limit):
    report.append(f"{label:48} {size / KB:7.1f} KB  (budget {limit / KB:.0f} KB)")
    if size > limit: problems.append(f"{label}: {size / KB:.1f} KB is over the {limit / KB:.0f} KB budget")

missing = [f for f in FIRST_VISIT if not (D / f).exists()]
if missing: sys.exit(f"Budgets: missing {missing}. Run python3 build.py first.")
check("first visit to /app/ (gzip)", sum(gz(D / f) for f in FIRST_VISIT), BUDGET["first_visit_gz"])
for p in sorted((D / "assets").glob("*.js")):
    check(f"script {p.name} (gzip)", gz(p), BUDGET["vendor_gz" if p.name in VENDOR else "script_gz"])
for p in sorted((D / "assets").glob("*.css")): check(f"styles {p.name} (gzip)", gz(p), BUDGET["css_gz"])
for p in D.rglob("*.html"): check(f"page {p.relative_to(D)}", p.stat().st_size, BUDGET["html_raw"])
for ext in ("webp", "jpg", "jpeg", "png", "avif"):
    for p in D.rglob(f"*.{ext}"): check(f"image {p.relative_to(D)}", p.stat().st_size, BUDGET["image_raw"])
for ext in ("mp4", "webm"):
    for p in D.rglob(f"*.{ext}"): check(f"video {p.relative_to(D)}", p.stat().st_size, BUDGET["video_raw"])
fonts = [p for p in (D / "assets").rglob("*.woff2")]
check("all fonts", sum(p.stat().st_size for p in fonts), BUDGET["fonts_raw"])

if "-v" in sys.argv: print("\n".join(report))
if problems:
    print("Over budget:\n  " + "\n  ".join(problems)); sys.exit(1)
print(f"Budgets: {len(report)} files and totals within budget (first visit {sum(gz(D / f) for f in FIRST_VISIT) / KB:.1f} KB gzip).")
