// Unit tests for the guide's matching (src/scripts/app-guide.js, S.matchCars): which cars For you shows and in what order.
// The same rules a buyer reads in the file: budget, body types, makes and model, gearbox and inspected-only are limits;
// place comes first; then what matters most. "Close" widens budget by 20% and drops body, gearbox and place.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const src = (f) => readFileSync(new URL("../../src/scripts/" + f, import.meta.url), "utf8");
const dom = new JSDOM("<!doctype html><body><div id='app'></div></body>", { url: "https://saaz.test/app/", runScripts: "outside-only" });
dom.window.SAAZ = { base: "/" }; dom.window.eval(src("app-core.js")); dom.window.eval(src("app-guide.js"));
const S = dom.window.Saaz;
const future = "2999-01-01", past = "2000-01-01";
let n = 0;
const car = (o) => Object.assign({ id: "c" + (++n), make: "Toyota", model: "Harrier", body: "SUV", gearbox: "Automatic", region: "Kampala", price: 50000000,
  mileage: 90000, year: 2015, engine: "2.0", review: { verdict: "pass", valid_until: future } }, o);
const ids = (list) => list.map((l) => l.id);

const A = car({ id: "A", price: 30000000, body: "Hatchback", make: "Honda", model: "Fit", engine: "1.3", mileage: 60000, year: 2016, region: "Wakiso" });
const B = car({ id: "B", price: 45000000, body: "SUV", mileage: 120000, year: 2013 });
const C = car({ id: "C", price: 58000000, body: "SUV", make: "Subaru", model: "Forester", mileage: 70000, year: 2017, region: "Jinja", review: null });
const D = car({ id: "D", price: 66000000, body: "Station wagon", make: "Toyota", model: "Fielder", gearbox: "Manual", year: 2018, engine: "1.5", review: { verdict: "pass", valid_until: past } });
const E = car({ id: "E", price: 140000000, body: "SUV", make: "Toyota", model: "Land Cruiser Prado", year: 2019, mileage: 40000 });
const rows = [A, B, C, D, E];

test("no answers: every car", () => { assert.deepEqual(ids(S.matchCars(rows, {})).sort(), ["A", "B", "C", "D", "E"]); });
test("budget is a limit, both ends", () => {
  assert.deepEqual(ids(S.matchCars(rows, { budget_max: 60000000 })).sort(), ["A", "B", "C"]);
  assert.deepEqual(ids(S.matchCars(rows, { budget_min: 40000000, budget_max: 70000000 })).sort(), ["B", "C", "D"]);
  assert.deepEqual(ids(S.matchCars(rows, { budget_min: 120000000 })), ["E"]);
});
test("body types, makes and model are limits", () => {
  assert.deepEqual(ids(S.matchCars(rows, { bodies: ["SUV", "Station wagon"], budget_max: 70000000 })).sort(), ["B", "C", "D"]);
  assert.deepEqual(ids(S.matchCars(rows, { makes: ["Toyota"] })).sort(), ["B", "D", "E"]);
  assert.deepEqual(ids(S.matchCars(rows, { makes: ["Toyota"], model: "prado" })), ["E"]);   // part of a name, any case
});
test("gearbox and inspected only", () => {
  assert.deepEqual(ids(S.matchCars(rows, { gearbox: "Manual" })), ["D"]);
  // C has no inspection, D's has expired: both are out
  assert.deepEqual(ids(S.matchCars(rows, { inspected_only: true })).sort(), ["A", "B", "E"]);
});
test("place comes first, but isn't a limit", () => {
  const r = ids(S.matchCars(rows, { region: "Jinja", budget_max: 60000000 }));
  assert.equal(r[0], "C"); assert.equal(r.length, 3);
});
test("what matters most decides the order", () => {
  assert.deepEqual(ids(S.matchCars(rows, { priorities: ["price"] })), ["A", "B", "C", "D", "E"]);
  assert.deepEqual(ids(S.matchCars(rows, { priorities: ["mileage"] })), ["E", "A", "C", "D", "B"]);
  assert.deepEqual(ids(S.matchCars(rows, { priorities: ["newer"] })), ["E", "D", "C", "A", "B"]);
  assert.deepEqual(ids(S.matchCars(rows, { priorities: ["economy"] })).slice(0, 2), ["A", "D"]);       // 1.3 then 1.5 litres
  const cond = ids(S.matchCars(rows, { priorities: ["condition", "price"] }));
  assert.deepEqual(cond, ["A", "B", "E", "C", "D"]);                                                  // inspected first, then cheapest
});
test("close: 20% over budget, any body, gearbox or place; makes still count", () => {
  assert.deepEqual(ids(S.matchCars(rows, { bodies: ["Pickup"], budget_max: 50000000 })), []);
  assert.deepEqual(ids(S.matchCars(rows, { bodies: ["Pickup"], budget_max: 50000000 }, true)).sort(), ["A", "B", "C"]);   // up to 60m
  assert.deepEqual(ids(S.matchCars(rows, { makes: ["Nissan"] }, true)), []);
});

// 9 Nov 2026 (CodeQL #9): the make is removed from the typed text without building a regex from it, so odd characters are safe
test("parseCar keeps the model when the make has regex characters", () => {
  const r = S.parseCar("Alfa (Romeo) Giulietta 2012", ["Alfa (Romeo)", "Toyota"]);
  assert.equal(r.year, 2012); assert.equal(r.make, "Alfa (Romeo)"); assert.equal(r.model, "Giulietta");   // the old regex left "(Romeo)" in the model
});
