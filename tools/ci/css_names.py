"""CSS names: a class may be styled at its root in only one stylesheet, unless it is listed in css_shared.json.
8 Nov 2026: guide.css reused two names that already meant something else (.split in components.css, .chips too), and
redefining .split broke the inspection checklist on Sell a car (columns 16 px wide). This stops a new stylesheet from taking a
name another one already styles. A deliberate override (links.css restyling links everywhere, say) is added to css_shared.json
in the same change, with the reason in the commit. Usage: python3 tools/ci/css_names.py"""
import collections, json, pathlib, re, sys
R = pathlib.Path(__file__).resolve().parents[2]
own = collections.defaultdict(set)
for f in (R / "src/styles").glob("*.css"):
    t = re.sub(r"/\*.*?\*/", "", f.read_text(encoding="utf-8"), flags=re.S)
    for sel in re.findall(r"([^{}]+)\{", t):
        for part in sel.split(","):
            m = re.match(r"\s*\.([A-Za-z][\w-]*)", part)   # a selector that starts with a class: that class's own styling
            if m: own[m.group(1)].add(f.name)
allowed = json.loads((R / "tools/ci/css_shared.json").read_text())
bad = [f".{k}: {sorted(v)}" for k, v in sorted(own.items()) if len(v) > 1 and not set(v) <= set(allowed.get(k, []))]
if bad: print("Class names styled in more than one stylesheet (pick a new name, or list it in tools/ci/css_shared.json):\n  " + "\n  ".join(bad)); sys.exit(1)
print(f"CSS names: {len(own)} classes, {len(allowed)} shared on purpose, no new clashes.")
