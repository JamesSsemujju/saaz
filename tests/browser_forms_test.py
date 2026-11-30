"""Browser test: form errors sit next to the field or the button, and stay (29 Nov 2026).
Usage: python3 tests/browser_forms_test.py <site url> <width>   (needs no database: data calls are answered here)
Before: a missing field got the browser's own bubble (in the browser's words, gone on the next tap) and every other failure
was a toast that left after 4 seconds, far from the field. Now:
  a missing or wrong field: the message under it, aria-invalid and aria-describedby, the first one takes the cursor,
  the message clears as soon as the field is right; on the dark home photo the message is still readable
  a failure after pressing a button in a form: shown above that button (role=alert), no toast, cleared on the next edit
  a failure from a button outside any form: still a toast
SHOTS=<dir> saves screenshots."""
import sys, os
from playwright.sync_api import sync_playwright
SITE = sys.argv[1].rstrip("/") + "/"; W = int(sys.argv[2]) if len(sys.argv) > 2 else 390
SHOTS = os.environ.get("SHOTS")
ok = bad = 0
def check(n, c, x=""):
    global ok, bad
    if c: ok += 1; print("PASS", n)
    else: bad += 1; print("FAIL", n, str(x)[:300])
def shot(pg, name):
    if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.screenshot(path=f"{SHOTS}/forms_{name}_{W}.png", full_page=True)

def contrast(rgb_fg, rgb_bg):
    def lum(c):
        c = [x / 255 for x in c]; c = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    a, b = sorted([lum(rgb_fg), lum(rgb_bg)], reverse=True); return (a + 0.05) / (b + 0.05)
def rgb(s): return [int(float(x)) for x in s[s.index("(") + 1:s.index(")")].split(",")[:3]]

with sync_playwright() as p:
    br = p.chromium.launch()
    pg = br.new_page(viewport={"width": W, "height": 844 if W < 768 else 800})
    pg.route("**/rest/v1/**", lambda r: r.fulfill(status=200, content_type="application/json", body="[]"))
    dialogs = []; pg.on("dialog", lambda d: (dialogs.append(d.message), d.dismiss()))

    # 1. Sign in with nothing filled in
    pg.goto(SITE + "#/signin", wait_until="domcontentloaded")
    pg.wait_for_selector("#f input[name=email]")
    pg.click("#f button.btn.wide")
    pg.wait_for_selector("[data-ref=field-error]")
    shot(pg, "signin_empty")
    em = pg.locator("#f input[name=email]"); pw = pg.locator("#f input[name=password]")
    check("empty email: message under it", em.get_attribute("aria-invalid") == "true" and "Fill this in." in pg.inner_text("#" + em.get_attribute("id") + "-err"))
    check("empty password: message under it too", pw.get_attribute("aria-invalid") == "true")
    check("the message is linked for screen readers", (em.get_attribute("aria-describedby") or "").endswith("-err"), em.get_attribute("aria-describedby"))
    check("the first wrong field takes the cursor", pg.evaluate("document.activeElement && document.activeElement.name") == "email", pg.evaluate("document.activeElement && document.activeElement.name"))
    box = pg.locator("[data-ref=field-error]").first.bounding_box(); ebox = em.bounding_box()
    check("the message sits just under the field", box and ebox and 0 <= box["y"] - (ebox["y"] + ebox["height"]) <= 24, (box, ebox))
    check("the field's line turns red", pg.evaluate("getComputedStyle(document.querySelector('#f input[name=email]')).borderBottomColor") == "rgb(180, 35, 24)")
    # 2. A wrong email, then a right one: the message changes, then goes
    em.fill("james")
    pg.click("#f button.btn.wide")
    check("wrong email: says what is wrong", "@" in pg.inner_text("#" + em.get_attribute("id") + "-err"))
    em.fill("james@saaz.test")
    check("right email: the message goes", pg.locator("#" + em.get_attribute("id") + "-err").count() == 0 and em.get_attribute("aria-invalid") is None)
    check("right email: the link for screen readers goes too", em.get_attribute("aria-describedby") is None)
    check("password message stays until it is filled", pw.get_attribute("aria-invalid") == "true")
    check("no browser dialog or alert", not dialogs, dialogs)

    # 3. On the dark home photo: a price below 0 is caught and the message is readable
    pg.goto(SITE, wait_until="domcontentloaded")
    pg.wait_for_selector("#hs input[name=max]")
    pg.fill("#hs input[name=max]", "-5")
    pg.click("#hs button")
    pg.wait_for_selector("#hs [data-ref=field-error]")
    shot(pg, "home_price")
    msg = pg.inner_text("#hs [data-ref=field-error]")
    check("home search: price below 0 says so", "0 or more" in msg, msg)
    fg = pg.eval_on_selector("#hs [data-ref=field-error]", "el => getComputedStyle(el).color")
    cr = contrast(rgb(fg), [6, 20, 27])
    check("home search: the message is readable on the dark photo (4.5:1 or more)", cr >= 4.5, round(cr, 2))
    check("home search: the page did not move to Buy cars", "#/browse" not in pg.url, pg.url)
    check("home search: the message is inside the price field's own cell", pg.locator("#hs label [data-ref=field-error]").count() == 1)
    btn_y = pg.eval_on_selector("#hs button", "el => el.getBoundingClientRect().top"); max_y = pg.eval_on_selector("#hs input[name=max]", "el => el.getBoundingClientRect().top")
    check("home search: the button didn't move to a row of its own" if W < 768 else "home search: the fields and button stay in one row", abs(btn_y - max_y) < 40, (btn_y, max_y))
    mk_y = pg.eval_on_selector("#hs select[name=make]", "el => el.getBoundingClientRect().top")
    check("home search: nothing in the row moved (the message hangs under the cell)", W < 768 or abs(mk_y - max_y) < 2, (mk_y, max_y))

    # 4. A button inside a form whose action fails: the reason above the button, no toast
    pg.evaluate("""() => { const v = document.querySelector('#view'); v.insertAdjacentHTML('beforeend',
      "<form id='tf'><label>Note<input name='note'></label><button type='button' id='tb' class='btn'>Save</button></form><button type='button' id='ob' class='btn'>Outside</button>"); }""")
    pg.evaluate("() => Saaz.act(document.querySelector('#tb'), () => Promise.reject(new Error('Failed to fetch')), 'Saved.')")
    pg.wait_for_selector("#tf [data-ref=form-error]")
    fe = pg.locator("#tf [data-ref=form-error]")
    check("form failure: the reason is shown in the form", "Couldn't reach Saaz" in fe.inner_text(), fe.inner_text())
    check("form failure: it sits just above the button pressed", pg.evaluate("document.querySelector('#tf [data-ref=form-error]').nextElementSibling.id") == "tb")
    check("form failure: announced (role=alert)", fe.get_attribute("role") == "alert")
    check("form failure: no toast", "show" not in (pg.get_attribute("#toast", "class") or ""), pg.get_attribute("#toast", "class"))
    check("form failure: the button works again", pg.is_enabled("#tb"))
    pg.fill("#tf input[name=note]", "x")
    check("form failure: cleared on the next edit", fe.inner_text().strip() == "")
    # 5. A button outside any form: still a toast
    pg.evaluate("() => Saaz.act(document.querySelector('#ob'), () => Promise.reject(new Error('Failed to fetch')))")
    pg.wait_for_selector("#toast.show")
    check("outside a form: a toast says it", "Couldn't reach Saaz" in pg.inner_text("#toast"))
    br.close()

print(f"{ok} passed, {bad} failed")
sys.exit(1 if bad else 0)
