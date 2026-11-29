#!/usr/bin/env python3
"""check_layout.py: every spacing, type and container value comes from tokens.css.

Usage:  python3 tools/check_layout.py          (build.py runs it and stops on any finding)
Checks every stylesheet in src/styles except tokens.css:
  margin, padding, gap, top/right/bottom/left/inset  -> 0, auto, %, or spacing/layout tokens
  font-size, line-height                             -> type tokens (--fs-*, --lh-*)
  max-width / width of 480px or more                 -> layout tokens (--container, --narrow, --measure, ...)
Inside calc(), max(), min() and env() the same rule applies to every length; plain numbers (multipliers) are fine.
Breakpoints: only 768, 1024 and 1280 (max-width 767, 1023, 1279).
Also checks inline style="" attributes in src/ HTML and JS and in build.py for the same properties.
"""
import re, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
STY = ROOT / "src" / "styles"
SPACE = re.compile(r"^(margin|padding|gap|row-gap|column-gap|top|right|bottom|left|inset)(-.+)?$")
TYPE = {"font-size", "line-height"}
WIDE = {"max-width", "width", "min-width"}
OK_SPACE = r"--sp-\d|--gutter|--col-gap|--section|--section-compact|--header|--areabar|--control|--control-sm|--lh-[\w]+|--pill-strip"
OK_TYPE = r"--fs-[\w]+|--lh-[\w]+"
OK_WIDE = r"--container|--narrow|--measure|--doc|--rail|--gutter|--sp-\d|--col-gap"
BREAKPOINTS = {("min","768"),("min","1024"),("min","1280"),("max","767"),("max","1023"),("max","1279")}
LEN = re.compile(r"(?<![\w-])(-?\d*\.?\d+)(px|rem|em|vw|vh|dvh|ch)\b")

def bad_value(prop, val):
    v = re.sub(r"!important", "", val).strip()
    if prop in TYPE:
        ok = OK_TYPE
        if re.fullmatch(r"inherit|normal|initial", v): return None
    elif prop in WIDE:
        ok = OK_WIDE
        m = LEN.search(v)
        if not m or m.group(2) != "px" or float(m.group(1)) < 480: return None
    else:
        ok = OK_SPACE
    # strip allowed var(...) uses; anything left with a unit, or a bare unitless number for type, is a finding
    rest = re.sub(r"var\(\s*(" + ok + r")\s*\)", "", v)
    rest = re.sub(r"env\([^,()]+", "", rest)
    if re.search(r"var\(", rest): return "uses a variable that isn't a " + ("type" if prop in TYPE else "layout") + " token"
    m = LEN.search(rest)
    if m and float(m.group(1)) != 0: return f"raw {m.group(0)}"
    if prop in TYPE and re.search(r"(?<![\w.-])\d*\.?\d+(?![\w%])", rest) and not re.fullmatch(r"\s*", rest): return "raw number"
    if prop in TYPE and re.search(r"\d+%", rest): return "raw %"
    if "clamp(" in v: return "clamp() sizes are not tokens"
    return None

def scan_css(path):
    out = []
    text = re.sub(r"/\*.*?\*/", lambda m: "\n" * m.group(0).count("\n"), path.read_text(encoding="utf-8"), flags=re.S)
    for i, line in enumerate(text.split("\n"), 1):
        for bp in re.findall(r"@media[^{]*", line):
            for w in re.findall(r"(min|max)-width\s*:\s*(\d+)px", bp):
                if w not in BREAKPOINTS: out.append(f"{path.relative_to(ROOT)}:{i}: breakpoint {w[0]}-width:{w[1]}px  (use 768, 1024 or 1280)")
        line = re.sub(r"@media[^{]*", "", line)
        for prop, val in re.findall(r"([a-z-]+)\s*:\s*([^;{}]+)", line):
            if not (SPACE.match(prop) or prop in TYPE or prop in WIDE): continue
            if prop.startswith("--"): continue
            why = bad_value(prop, val)
            if why: out.append(f"{path.relative_to(ROOT)}:{i}: {prop}:{val.strip()}  ({why})")
    return out

def scan_inline():
    out = []
    for p in list((ROOT / "src").rglob("*.html")) + list((ROOT / "src" / "scripts").glob("*.js")) + [ROOT / "build.py"]:
        for i, line in enumerate(p.read_text(encoding="utf-8").split("\n"), 1):
            for style in re.findall(r"style=['\"]([^'\"]*)['\"]", line):
                for prop, val in re.findall(r"([a-z-]+)\s*:\s*([^;]+)", style):
                    if (SPACE.match(prop) or prop in TYPE) and bad_value(prop, val):
                        out.append(f"{p.relative_to(ROOT)}:{i}: inline {prop}:{val.strip()}")
    return out

def scan_cut_selectors(path):
    """A selector list that runs onto a new line without a comma is a rule cut short: the browser joins it to the next rule
    (on 19 Oct 2026 this turned every list link red for a month). Comments are blanked first."""
    out = []
    text = re.sub(r"/\*.*?\*/", lambda m: " " * len(m.group(0)), path.read_text(encoding="utf-8"), flags=re.S)
    for m in re.finditer(r"([^{}]*)\{", text):
        sel = m.group(1)
        if "@" in sel or ":" in sel.split(",")[-1] and sel.strip().endswith(")"): continue
        lines = [l for l in sel.split("\n") if l.strip()]
        for a in lines[:-1]:
            if not a.rstrip().endswith(","):
                out.append(f"{path.relative_to(ROOT)}:{text.count(chr(10), 0, m.start(1) + sel.find(a)) + 1}: selector cut short (line ends without a comma): {a.strip()[:60]}")
    return out

def scan_scroll_boxes(path):
    """BA-0014 (4 Nov 2026): a box that scrolls up and down on its own must say overscroll-behavior, or reaching its end
    drags the page (or the menu beside it) along: the "noise" James found. Sideways-only scrolling (overflow-x) is fine."""
    out = []
    text = re.sub(r"/\*.*?\*/", lambda m: " " * len(m.group(0)), path.read_text(encoding="utf-8"), flags=re.S)
    for m in re.finditer(r"([^{}]*)\{([^{}]*)\}", text):
        body = m.group(2)
        if re.search(r"(?<![\w-])overflow(-y)?\s*:\s*(auto|scroll)", body) and "overscroll-behavior" not in body:
            out.append(f"{path.relative_to(ROOT)}:{text.count(chr(10), 0, m.start(2)) + 1}: scroll box without overscroll-behavior: {m.group(1).strip()[-60:]}")
    return out

def scan_pills(path):
    """29 Nov 2026 (design foundations): a pill with text inside reads true only when its padding adds the strip the round
    ends cut off (height / 2 * var(--pill-strip)), and its radius is half its height, not 999px. A rule with a fully round
    radius and side padding that skips the strip is a finding. Round shapes with no padding (dots, tracks, avatars) are fine."""
    out = []
    text = re.sub(r"/\*.*?\*/", lambda m: " " * len(m.group(0)), path.read_text(encoding="utf-8"), flags=re.S)
    for m in re.finditer(r"([^{}]*)\{([^{}]*)\}", text):
        body = m.group(2)
        rad = re.search(r"border-radius\s*:\s*([^;]+)", body)
        if not rad: continue
        r = rad.group(1)
        if not re.search(r"--radius-pill|\b999+px|/\s*2\s*\)", r): continue
        for prop, val in re.findall(r"(padding(?:-inline|-left|-right|-inline-start|-inline-end)?)\s*:\s*([^;]+)", body):
            parts, depth, cur = [], 0, ""
            for ch in val.strip():   # split on spaces outside brackets, so calc(...) stays one value
                depth += (ch == "(") - (ch == ")")
                if ch == " " and depth == 0:
                    if cur: parts.append(cur)
                    cur = ""
                else: cur += ch
            if cur: parts.append(cur)
            if prop != "padding": parts = [val]
            sides = parts[1:2] + parts[3:4] if prop == "padding" and len(parts) > 1 else parts
            for v in sides:
                if v.strip() not in ("0", "0px") and "--pill-strip" not in v:
                    out.append(f"{path.relative_to(ROOT)}:{text.count(chr(10), 0, m.start(2)) + 1}: pill padding without the end strip (add + height / 2 * var(--pill-strip)): {m.group(1).strip()[-50:]}")
                    break
        if re.search(r"\b999+px|--radius-pill", r) and re.search(r"padding[^:]*:\s*[^;]*(var\(--sp|calc)", body):
            out.append(f"{path.relative_to(ROOT)}:{text.count(chr(10), 0, m.start(2)) + 1}: pill with text uses a 999px radius; use height / 2: {m.group(1).strip()[-50:]}")
    return out

def main():
    found = []
    for p in sorted(STY.glob("*.css")): found += scan_pills(p)
    for p in sorted(STY.glob("*.css")): found += scan_scroll_boxes(p)
    for p in sorted(STY.glob("*.css")): found += scan_cut_selectors(p)
    for p in sorted(STY.glob("*.css")):
        if p.name != "tokens.css": found += scan_css(p)
    found += scan_inline()
    for f in found: print(f)
    print(f"check_layout: {len(found)} value(s) not from tokens" if found else "check_layout: every value is a token")
    return 1 if found else 0

if __name__ == "__main__": sys.exit(main())
