// Unit tests for the ask-saaz Edge Function's pure parts: clean() (the model's answer crosses a trust boundary) and system().
// Run: deno test --allow-env --allow-read tests/unit_edge/   (no network; the server start is stubbed out)
import { deepStrictEqual as assertEquals, ok as assert } from "node:assert/strict";  // built in: no download needed
// index.ts starts a server when loaded; swap it for a no-op so only the exported functions are loaded
(Deno as unknown as { serve: unknown }).serve = () => ({ finished: Promise.resolve(), shutdown: async () => {} });
const { clean, system } = await import("../../supabase/functions/ask-saaz/index.ts");

Deno.test("clean keeps known filters with the right types", () => {
  assertEquals(clean({ make: "Toyota", model: " RAV4 ", price_max: "40000000", year_min: 2015.6, inspected: true, sort: "price_asc" }),
    { make: "Toyota", model: "RAV4", price_max: 40000000, year_min: 2016, inspected: true, sort: "price_asc" });
});

Deno.test("clean drops unknown keys, wrong types and silly values", () => {
  assertEquals(clean({ seller_id: "x", sql: "drop table", make: 7, price_min: -5, price_max: "abc", year_max: 1e12, inspected: "yes", sort: "random" }), {});
  assertEquals(clean(null), {}); assertEquals(clean("Toyota"), {}); assertEquals(clean([1, 2]), {});
  assertEquals(clean({ make: "x".repeat(61) }), {});
  assertEquals(clean({ mileage_max: Infinity, price_min: NaN }), {});
});

Deno.test("clean: a blank text filter is no filter (8 Nov 2026 regression)", () => {
  assertEquals(clean({ make: "   ", model: "\t" }), {});
});

Deno.test("clean keeps zero out (a zero price or year means the model guessed)", () => {
  assertEquals(clean({ price_min: 0, year_min: 0 }), {});
});

Deno.test("system prompt carries the catalogue and the previous filters", () => {
  const s = system({ makes: ["Toyota"], regions: ["Kampala"] }, { make: "Toyota" });
  assert(s.includes("Toyota")); assert(s.includes("Kampala"));
  assert(system({}, null).length > 100);
});
