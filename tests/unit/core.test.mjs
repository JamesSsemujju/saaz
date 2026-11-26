// Unit tests for the shared helpers in src/scripts/app-core.js (window.Saaz), run in jsdom with node's own test runner.
// No database, no network, no browser: `npm run test:unit` or `node --test tests/unit/`.
// These helpers decide what text and links reach the page, so the escaping and link rules are tested hardest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const CORE = readFileSync(new URL("../../src/scripts/app-core.js", import.meta.url), "utf8");
function load(url = "https://saaz.test/app/#/browse") {
  const dom = new JSDOM("<!doctype html><body><div id='app'></div><div id='toast'></div></body>", { url, runScripts: "outside-only" });
  dom.window.SAAZ = { base: "/", supabaseUrl: "https://example.supabase.co" };  // no anon key: no client, nothing leaves the test
  dom.window.eval(CORE);
  return dom.window.Saaz;
}
const S = load();

test("esc turns every HTML-special character into text", () => {
  assert.equal(S.esc(`<img src=x onerror="a('b')">&`), "&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;");
  assert.equal(S.esc(null), ""); assert.equal(S.esc(undefined), ""); assert.equal(S.esc(0), "0");
});

test("safeHref allows only Saaz's own #/ pages", () => {
  assert.equal(S.safeHref("#/car/SZ-00001"), "#/car/SZ-00001");
  for (const bad of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "https://evil.test", "//evil.test", "#/x\" onmouseover=\"a", "#/a b", "data:text/html,x", "", null, " #/browse"])
    assert.equal(S.safeHref(bad), "#/", String(bad));
  assert.equal(S.safeHref("javascript:x", "#/inbox"), "#/inbox");
});

test("money and km: UGX by default, grouped digits, empty for nothing", () => {
  assert.equal(S.money(null, 40000000), "UGX 40,000,000");
  assert.equal(S.money("KES", 1500), "KES 1,500");
  assert.equal(S.money("UGX", 0), "UGX 0");
  assert.equal(S.money("UGX", null), ""); assert.equal(S.money("UGX", undefined), "");
  assert.equal(S.km(123456), "123,456 km"); assert.equal(S.km(null), "");
});

test("day and when are Kampala time whatever the device clock says", () => {
  assert.equal(S.day("2026-11-08"), "8 Nov 2026");                // a date alone is that day in Kampala
  assert.equal(S.day("2026-11-07T22:30:00Z"), "8 Nov 2026");      // 22:30 UTC is 01:30 the next day in Kampala
  assert.equal(S.when("2026-11-07T22:30:00Z"), "8 Nov 2026, 01:30 EAT");
  assert.equal(S.when("2026-12-31T20:59:00Z"), "31 Dec 2026, 23:59 EAT"); // year boundary
  assert.equal(S.day(""), ""); assert.equal(S.when(null), "");
});

test("label: database words become people's words", () => {
  assert.equal(S.label("awaiting_review"), "Awaiting inspection");
  assert.equal(S.label("in_play"), "In play");
  assert.equal(S.label(""), ""); assert.equal(S.label(null), "");
  assert.equal(S.label("reviewer"), "Reviewer");                   // only the whole word "review" changes
});

test("name joins year, make and model and skips gaps", () => {
  assert.equal(S.name({ year: 2015, make: "Toyota", model: "Harrier" }), "2015 Toyota Harrier");
  assert.equal(S.name({ year: null, make: "Toyota", model: "" }), "Toyota");
  assert.equal(S.name({ year: 0, make: "X", model: "Y" }), "0 X Y");
});

test("chip escapes the status it is given", () => {
  assert.ok(!S.chip("<b>x</b>").includes("<b>"));
});

test("friendly: people get plain sentences, never internal database errors", () => {
  assert.equal(S.friendly(new Error("Failed to fetch")), "Couldn't reach Saaz. Check your connection and try again.");
  assert.equal(S.friendly({ message: "Invalid login credentials" }), "Wrong email or password.");
  assert.equal(S.friendly({ message: "JWT expired" }), "Your session ended. Sign in again.");
  assert.equal(S.friendly({ message: "new row violates row-level security policy for table \"listings\"" }), "You don't have access to do that.");
  assert.equal(S.friendly({ code: "PT429", message: "x" }), "Too many requests. Wait a few minutes and try again.");
  assert.equal(S.friendly({ code: "P0001", message: "Add at least 4 photos." }), "Add at least 4 photos.");   // Saaz's own words pass
  const orig = console.error; console.error = () => {};
  try {
    for (const e of [{ code: "23505", message: "duplicate key value violates unique constraint \"listings_plate_key\"" },
                     { code: "PGRST202", message: "Could not find the function public.secret_fn" },
                     { code: "42883", message: "function lower(integer) does not exist" }])
      assert.equal(S.friendly(e), "Something went wrong. Try again, and tell Saaz if it keeps happening.", e.code);
  } finally { console.error = orig; }
  assert.equal(S.friendly({ message: "Error sending confirmation email" }).startsWith("We couldn't send an email"), true);
  assert.equal(S.friendly(null), "Something went wrong.");
});

test("areaOf and bundleFor: each path gets its work area and only the code it needs", () => {
  assert.equal(S.areaOf("/my/cars"), "seller"); assert.equal(S.areaOf("/sell/new"), "seller");
  assert.equal(S.areaOf("/garage"), "garage"); assert.equal(S.areaOf("/garage/apply"), "");
  assert.equal(S.areaOf("/admin/users"), "admin"); assert.equal(S.areaOf("/admin/verify"), "");
  assert.equal(S.areaOf("/browse"), ""); assert.equal(S.areaOf("/administrator"), "");
  assert.equal(S.bundleFor("/browse"), null); assert.equal(S.bundleFor("/car/SZ-00001"), null);   // visitors load no selling or admin code
  assert.equal(S.bundleFor("/admin"), "admin"); assert.equal(S.bundleFor("/garage/jobs"), "garage");
  assert.equal(S.bundleFor("/offers"), "seller"); assert.equal(S.bundleFor("/account"), "notify");
  assert.equal(S.bundleFor("/promotions/x"), "promotions");
});

test("home: a stored Admin mode is ignored for someone who is not an admin", () => {
  const T = load();
  T.state.roles = { signed_in: true, admin: false };
  T.mode("admin"); assert.equal(T.home(), "#/browse");
  T.state.roles = { signed_in: true, admin: true }; assert.equal(T.home(), "#/admin");
  T.mode("seller"); assert.equal(T.home(), "#/my/cars");
  T.mode("garage"); assert.equal(T.home(), "#/garage");
});

test("signedIn and isAdmin read only the roles the database returned", () => {
  const T = load();
  assert.equal(T.signedIn(), false); assert.equal(T.isAdmin(), false);
  T.state.roles = { signed_in: true }; assert.equal(T.signedIn(), true); assert.equal(T.isAdmin(), false);
});

test("inspection status words and garage stages", () => {
  assert.equal(S.inspStatus("issued"), "Completed");
  assert.equal(S.inspStatus("superseded"), "Completed, replaced by a newer report");
  assert.equal(S.inspStatus("something_new"), "Something new");
  // 8 Nov 2026 regression: inspChip put the raw status into the class name (chip() always escaped it)
  assert.ok(S.inspChip("x'><img src=x onerror=1>").indexOf("<img") === -1);
  assert.equal(S.garageStage("certified"), "Certified by Saaz");
  assert.equal(S.garageStage("applied"), "Application with Saaz, not certified yet");
});

test("invite stage and expiry", () => {
  assert.match(S.inviteStage({ status: "invited", kind: "member" }), /Invited/);
  assert.match(S.inviteStage({ status: "active", accepted_at: "2026-11-01", garage_status: "applied" }), /can work once Saaz certifies/);
  assert.match(S.inviteInfo({ status: "invited", invited_at: "2026-11-01T08:00:00Z", link_expires_at: "2000-01-01T00:00:00Z" }), /link expired/);
  assert.match(S.inviteInfo({ status: "invited", invited_at: "2026-11-01T08:00:00Z", link_expires_at: "2999-01-01T00:00:00Z" }), /link expires/);
  assert.equal(S.inviteInfo({ status: "active", invited_at: "x", accepted_at: "y" }), "");
});

test("table: an empty list says so across every column", () => {
  assert.match(S.table(["A", "B", "C"], []), /colspan='3'[^>]*>Nothing here\./);
  assert.match(S.table(["A"], ["<tr><td>1</td></tr>"]), /<td>1<\/td>/);
});
test("isEmail wants a full address; every email field refuses one without a domain ending", () => {
  for (const ok of ["a@b.co", "ssemujjujames@saazinvestmentsltd.com", " pat.new@x.test ", "o'neil+saaz@mail.example.ug", "a@xn--80ak6aa92e.xn--p1ai"])
    assert.equal(S.isEmail(ok), true, ok);
  for (const bad of ["ssemujjujames@saazinvestmentsltd", "a@b", "a@b.c", "a@.com", "a@b..com", "@b.com", "a b@c.com", "a@@b.com", "", null])
    assert.equal(S.isEmail(bad), false, String(bad));
  // Regression 26 Nov 2026: the reset form took "name@company" and said a link was on its way. Any form, typed or pasted:
  const S2 = load(), doc = S2.$("#app").ownerDocument;
  S2.$("#app").innerHTML = "<form><input name='email' type='email' required><input name='name'></form>";
  const em = S2.$("input[name=email]"), Ev = doc.defaultView.Event;
  em.value = "ssemujjujames@saazinvestmentsltd"; em.dispatchEvent(new Ev("input", { bubbles: true }));
  assert.equal(em.form.checkValidity(), false); assert.match(em.validationMessage, /full email address/);
  em.value = "ssemujjujames@saazinvestmentsltd.com"; em.dispatchEvent(new Ev("change", { bubbles: true }));
  assert.equal(em.form.checkValidity(), true);
  em.value = ""; em.dispatchEvent(new Ev("input", { bubbles: true }));
  assert.doesNotMatch(em.validationMessage, /full email address/, "empty is left to required, not our message");
});

test("inspection table links an inspection ID only when there is one", async () => {
  const S3 = load(), box = S3.$("#toast").ownerDocument.createElement("div");   // outside #app, which the router redraws
  box.id = "ins"; S3.$("#toast").ownerDocument.body.appendChild(box);
  S3.rpc = () => Promise.resolve([{ doc_no: null, scope_name: "General" }, { doc_no: "SZR-2026-000001", scope_name: "General" }]);
  await S3.loadInspections("ins", "x");
  const hrefs = [...S3.$$("#ins a").map(a => a.getAttribute("href"))];   // a Node array: jsdom's arrays never deep-equal Node's
  assert.deepEqual(hrefs, ["#/inspection/SZR-2026-000001"]);   // never "#/inspection/" (a page that doesn't exist)
  // and every row keeps all 7 columns (a misplaced comment once cut the row short; deno lint caught it, this test now does too)
  assert.deepEqual([...S3.$$("#ins tbody tr").map(tr => tr.children.length)], [7, 7]);
  assert.match(S3.$("#ins tbody tr").textContent, /General/);
});

// Framing is covered in the browser by tests/browser_csp_test.py (jsdom can't fake window.top).
