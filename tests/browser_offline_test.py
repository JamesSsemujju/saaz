"""Browser test: what a buyer on a weak connection sees when Saaz's data doesn't arrive (29 Nov 2026).
Usage: python3 tests/browser_offline_test.py <site url> <width>   (needs no database: every data call is cut or answered here)
Before: the home page turned into one "Couldn't load this page" with no page margin; most error screens had no way to try again
(the one "Try again" was a link to the address already open, which does nothing); /cars/ said "0 cars, No cars listed yet"
while the cars loaded and kept saying it when they never came. Now:
  home: photo, search and story stay; Latest cars says it couldn't load, with Try again; Explore (all faded) is left out
  any page that fails: the message inside the page margins, with a Try again button that loads the page again
  /cars/: "Loading cars" while waiting, then the cars, the real empty state, or "Couldn't load the cars" with Try again
SHOTS=<dir> saves screenshots."""
import sys, os, json
from playwright.sync_api import sync_playwright
SITE = sys.argv[1].rstrip("/") + "/"; W = int(sys.argv[2]) if len(sys.argv) > 2 else 390
SHOTS = os.environ.get("SHOTS")
ok = bad = 0
def check(n, c, x=""):
    global ok, bad
    if c: ok += 1; print("PASS", n)
    else: bad += 1; print("FAIL", n, str(x)[:300])

class Net:
    """Every call to the database (PostgREST) goes through here: 'cut' fails it like a lost connection, 'empty' answers [] ."""
    def __init__(self): self.mode, self.calls, self.held = "cut", 0, []
    def handle(self, route):
        self.calls += 1
        if self.mode == "cut": route.abort("internetdisconnected")
        elif self.mode == "hold": self.held.append(route)
        else: route.fulfill(status=200, content_type="application/json", body=json.dumps([]))

def shot(page, name):
    if SHOTS: os.makedirs(SHOTS, exist_ok=True); page.screenshot(path=f"{SHOTS}/offline_{name}_{W}.png", full_page=True)

def left_edge(page, sel):
    return page.eval_on_selector(sel, "el => el.getBoundingClientRect().left")

with sync_playwright() as p:
    br = p.chromium.launch()
    def page(net):
        pg = br.new_page(viewport={"width": W, "height": 844 if W < 768 else 800})
        pg.route("**/rest/v1/**", net.handle)
        return pg

    # 1. Home with the cars cut off
    net = Net(); pg = page(net)
    pg.goto(SITE, wait_until="domcontentloaded")
    pg.wait_for_selector("[data-ref=load-failed]", timeout=15000)
    shot(pg, "home")
    check("home: the photo still shows", pg.is_visible("[data-ref=home-hero]"))
    check("home: the search still shows", pg.is_visible("#hs"))
    check("home: search button doesn't count 0 cars", pg.inner_text("#hs button").strip() == "Search cars", pg.inner_text("#hs button"))
    check("home: the failure sits in Latest cars", pg.locator("[data-ref=latest-cars] [data-ref=load-failed]").count() == 1)
    check("home: it says the cars couldn't load", "Couldn't load the cars" in pg.inner_text("[data-ref=load-failed]"))
    check("home: never says no cars listed", "No cars listed yet" not in pg.inner_text("body"))
    check("home: Explore (every make faded) is left out", pg.locator("[data-ref=explore]").count() == 0)
    check("home: the trust story still shows", pg.is_visible("[data-ref=trust-section]"))
    check("home: the message is inside the page margin", left_edge(pg, "[data-ref=load-failed]") >= 16, left_edge(pg, "[data-ref=load-failed]"))
    btn = pg.locator("[data-ref=load-failed] button[data-act=reload-page]")
    check("home: a Try again button", btn.count() == 1 and btn.is_visible())
    # Try again, now that the connection answers (no cars on Saaz yet): the real empty state replaces the failure
    net.mode = "empty"; before = net.calls
    btn.click()
    pg.wait_for_selector("[data-ref=no-cars]", timeout=15000)
    check("home: Try again asks Saaz again", net.calls > before, (before, net.calls))
    check("home: after Try again the failure is gone", pg.locator("[data-ref=load-failed]").count() == 0)
    pg.close()

    # 2. A page that fails as a whole (a car page): inside the margins, with Try again that works
    net = Net(); pg = page(net)
    pg.goto(SITE + "#/car/SZ-NOPE", wait_until="domcontentloaded")
    pg.wait_for_selector("[data-ref=load-failed]", timeout=15000)
    shot(pg, "car")
    check("car page: says it couldn't load", "Couldn't load this page" in pg.inner_text("[data-ref=load-failed]"))
    check("car page: the message is inside the page margin", left_edge(pg, "[data-ref=load-failed]") >= 16, left_edge(pg, "[data-ref=load-failed]"))
    check("car page: announced to screen readers", pg.get_attribute("[data-ref=load-failed]", "role") == "alert")
    asked = True
    try:
        with pg.expect_request("**/rest/v1/**", timeout=15000):
            pg.click("[data-ref=load-failed] button[data-act=reload-page]")
    except Exception as e: asked = e
    check("car page: Try again asks Saaz again (same address, no reload needed)", asked is True, asked)
    pg.wait_for_selector("[data-ref=load-failed]", timeout=15000)
    check("car page: still a way to try again after a second failure", pg.locator("[data-ref=load-failed] button[data-act=reload-page]").count() == 1)
    pg.close()

    # 3. /cars/ (the page built for search engines): loading, then failure with Try again, never "No cars listed yet"
    net = Net(); net.mode = "hold"; pg = page(net)
    with pg.expect_request("**/rest/v1/rpc/browse_listings", timeout=15000):
        pg.goto(SITE + "cars/", wait_until="domcontentloaded")
    built_with_cars = pg.locator("#carlist > *").count() > 0
    if built_with_cars:
        print("NOTE /cars/ was built with cars, so it keeps them when the live list fails; loading and failure states not shown")
        for r in net.held: r.abort("internetdisconnected")
    else:
        check("/cars/: while waiting it says the cars are loading", "Loading cars" in pg.inner_text("#carsempty"))
        check("/cars/: while waiting it doesn't say 0 cars", pg.inner_text("#carcount").strip() == "", pg.inner_text("#carcount"))
        for r in net.held: r.abort("internetdisconnected")
        pg.wait_for_selector("[data-ref=cars-retry]", timeout=15000)
        shot(pg, "cars")
        check("/cars/: says the cars couldn't load", "Couldn't load the cars" in pg.inner_text("#carsempty"))
        check("/cars/: never says no cars listed", "No cars listed yet" not in pg.inner_text("body"))
        check("/cars/: no 0 cars count", "0 cars" not in pg.inner_text("#carcount"))
        net.mode = "empty"; before = net.calls
        pg.click("[data-ref=cars-retry]")
        pg.wait_for_load_state("domcontentloaded")
        pg.wait_for_function("() => document.querySelector('#carsempty') && /No cars listed yet/.test(document.querySelector('#carsempty').innerText)", timeout=15000)
        check("/cars/: Try again loads again and shows the real empty state", net.calls > before and "0 cars" in pg.inner_text("#carcount"), (before, net.calls))
    pg.close()
    br.close()

print(f"{ok} passed, {bad} failed")
sys.exit(1 if bad else 0)
