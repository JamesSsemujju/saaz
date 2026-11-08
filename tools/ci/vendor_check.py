"""Vendored code stays in step with its pinned version, so npm audit (tests/unit/package-lock.json) checks what Saaz really ships.
- src/scripts/supabase.js and qrcode.min.js name their version in their first line; it must equal tests/unit/package.json.
- Every Edge Function imports npm:@supabase/supabase-js at that same exact version (no ranges, no "latest").
- Every npm:/jsr:/https: import in an Edge Function names an exact version."""
import json, pathlib, re, sys
R = pathlib.Path(__file__).resolve().parents[2]
pins = json.loads((R / "tests/unit/package.json").read_text())["devDependencies"]
bad = []
head = (R / "src/scripts/supabase.js").read_text(encoding="utf-8")[:300]
m = re.search(r"@supabase/supabase-js (\d+\.\d+\.\d+)", head)
if not m or m.group(1) != pins["@supabase/supabase-js"]: bad.append(f"src/scripts/supabase.js says {m and m.group(1)}, package.json pins {pins['@supabase/supabase-js']}")
head = (R / "src/scripts/qrcode.min.js").read_text(encoding="utf-8")[:300]
m = re.search(r"qrcodejs (\d+\.\d+\.\d+)", head)
if not m or m.group(1) != pins["qrcodejs"]: bad.append(f"src/scripts/qrcode.min.js says {m and m.group(1)}, package.json pins {pins['qrcodejs']}")
for f in sorted((R / "supabase/functions").glob("*/index.ts")):
    t = f.read_text(encoding="utf-8")
    for spec in re.findall(r"""from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']""", t):
        s = next(x for x in spec if x)
        if s.startswith((".", "/")): continue
        v = re.search(r"@(\d+\.\d+\.\d+)(?:[/\"']|$)", s)
        if not v: bad.append(f"{f.relative_to(R)}: import {s} has no exact version")
        elif s.startswith("npm:@supabase/supabase-js@") and v.group(1) != pins["@supabase/supabase-js"]:
            bad.append(f"{f.relative_to(R)}: supabase-js {v.group(1)}, pinned {pins['@supabase/supabase-js']}")
if bad: print("Vendored versions out of step:\n  " + "\n  ".join(bad)); sys.exit(1)
print(f"Vendored versions: supabase-js {pins['@supabase/supabase-js']}, qrcodejs {pins['qrcodejs']}, Edge Function imports pinned.")
