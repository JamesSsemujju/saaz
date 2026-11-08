// ask-saaz: the car search you talk to (part 28, BA-0020, 7 Nov 2026).
// A buyer writes (or speaks into the phone keyboard) what they want. A Claude model reads it with the list of what is on
// sale and returns filters only. The database searches (search_cars), so every car shown exists. Nothing matches: the
// model's "similar" filters run instead and the page says so. Follow-up messages refine the last search ("cheaper", "only automatic").
//
// Secrets (Supabase dashboard, Edge Functions, Secrets; never in code or chat):
//   ANTHROPIC_API_KEY   the Anthropic API key Saaz pays for. Without it Ask Saaz says it isn't set up and the filters still work.
//   SAAZ_AI_MODEL       optional; default claude-haiku-5-5 (Anthropic's fastest model, 7 Nov 2026)
//   ANTHROPIC_WORKSPACE_ID  only if the key was made without a workspace (Anthropic then requires this header)
// Limits: each network address and the whole site have hourly/daily caps (settings ai_per_hour, ai_per_day; ai_allow in part 28).
import { createClient } from "npm:@supabase/supabase-js@2.50.0";   // same pinned version as the other functions

const SITE = (Deno.env.get("SAAZ_SITE_URL") ?? "https://jamesssemujju.github.io/saaz/").replace(/\/?$/, "/");
const cors = {
  "Access-Control-Allow-Origin": new URL(SITE).origin,
  "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

export type Filters = {
  make?: string; model?: string; body?: string; fuel?: string; gearbox?: string; region?: string;
  price_min?: number; price_max?: number; year_min?: number; year_max?: number; mileage_max?: number;
  inspected?: boolean; sort?: "newest" | "price_asc" | "price_desc" | "mileage" | "year_desc";
};
const TEXT = ["make", "model", "body", "fuel", "gearbox", "region"] as const;
const NUM = ["price_min", "price_max", "year_min", "year_max", "mileage_max"] as const;
const SORTS = ["newest", "price_asc", "price_desc", "mileage", "year_desc"];

// The model's answer crosses a trust boundary: keep only known keys, sane types and ranges
export function clean(f: unknown): Filters {
  const o = (f && typeof f === "object" ? f : {}) as Record<string, unknown>, out: Filters = {};
  for (const k of TEXT) {  // 8 Nov 2026: trimmed first, so a blank answer ("  ") is no filter instead of an empty one
    const s = typeof o[k] === "string" ? (o[k] as string).trim() : "";
    if (s && s.length <= 60) out[k] = s;
  }
  for (const k of NUM) {
    const n = Math.round(Number(o[k]));
    if (Number.isFinite(n) && n > 0 && n < 1e11) out[k] = n;
  }
  if (typeof o.inspected === "boolean") out.inspected = o.inspected;
  if (typeof o.sort === "string" && SORTS.includes(o.sort)) out.sort = o.sort as Filters["sort"];
  return out;
}

const FILTER_SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    make: { type: "string", description: "Exactly one of the makes on sale, spelled as listed" },
    model: { type: "string", description: "Model name or part of it, e.g. Harrier, Land Cruiser" },
    body: { type: "string" }, fuel: { type: "string" }, gearbox: { type: "string" }, region: { type: "string" },
    price_min: { type: "integer", description: "UGX" }, price_max: { type: "integer", description: "UGX" },
    year_min: { type: "integer" }, year_max: { type: "integer" }, mileage_max: { type: "integer", description: "km" },
    inspected: { type: "boolean", description: "true only if the buyer wants cars with a Saaz inspection" },
    sort: { type: "string", enum: SORTS },
  },
};
const TOOL = {
  name: "show_cars",
  description: "Show the buyer cars on Saaz. Call it exactly once for every message.",
  input_schema: {
    type: "object", required: ["reply", "understood", "exact", "similar"],
    properties: {
      reply: { type: "string", description: "One or two short, plain sentences to the buyer. Never name a car, price or detail as available: the database decides what is shown." },
      understood: { type: "array", items: { type: "string" }, description: "The buyer's wishes as short tags, e.g. Toyota, SUV, under UGX 60m, automatic" },
      exact: { ...FILTER_SCHEMA, description: "Filters for exactly what the buyer asked" },
      similar: { ...FILTER_SCHEMA, description: "Looser filters for cars like it, used only when nothing matches exactly: keep the body and use, widen the budget about 20%, drop the model or make" },
    },
  },
};

export function system(catalog: unknown, previous: Filters | null): string {
  return [
    "You are Ask Saaz, the car search on Saaz, a used-car marketplace in Uganda. Prices are in Uganda shillings (UGX).",
    "Turn the buyer's message into search filters by calling show_cars once. You never search yourself and never list cars, prices or features as available.",
    "Money: '60m', '60 million' and '60,000,000' are all 60000000. 'Under/below/max X' is price_max; 'from/above X' is price_min; 'around X' is 85% to 110% of X.",
    "Use only the makes, bodies, fuels, gearboxes and regions in the catalogue below, spelled exactly as listed. Map common words: jeep or 4x4 to SUV, salon to Saloon, auto to Automatic, manual to Manual, diesel and petrol as fuels.",
    "If a wish can't be a filter (colour, a feature like sunroof), leave it out of the filters and mention in the reply that the buyer can check it in the photos and report.",
    "A follow-up such as 'cheaper', 'only automatic', 'newer' or 'what about Subaru' changes the previous filters (given below) and keeps the rest.",
    "If the message is not about finding a car, keep the previous filters (or none) and reply that you help find cars on Saaz.",
    "The buyer may write in English, Luganda or a mix. Reply in the language they used, short and friendly, no emoji.",
    "Catalogue of what is on sale now: " + JSON.stringify(catalog),
    "Previous filters: " + JSON.stringify(previous ?? {}),
  ].join("\n");
}

type Turn = { role: "user" | "assistant"; text: string };
export async function interpret(cfg: { key: string; model: string; base: string; workspace?: string }, sys: string, turns: Turn[]) {
  const messages = turns.map((t) => ({ role: t.role, content: t.text }));
  const body = (forced: boolean) => JSON.stringify({
    model: cfg.model, max_tokens: 800, system: sys, tools: [TOOL], messages,
    // Speed: the lowest effort, and one forced tool call. If this model refuses forcing with its thinking setting,
    // ask again letting it choose (it still calls the tool, as told).
    output_config: { effort: "low" },
    ...(forced ? { tool_choice: { type: "tool", name: "show_cars" }, thinking: { type: "disabled" } } : { tool_choice: { type: "auto" } }),
  });
  let res: Response | null = null;
  for (const forced of [true, false]) {
    res = await fetch(cfg.base + "/v1/messages", {
      method: "POST", signal: AbortSignal.timeout(20000),
      headers: { "x-api-key": cfg.key, "anthropic-version": "2023-06-01", "content-type": "application/json", ...(cfg.workspace ? { "anthropic-workspace-id": cfg.workspace } : {}) },
      body: body(forced),
    });
    if (res.status !== 400 || !forced) break;
  }
  if (!res || !res.ok) throw new Error("model HTTP " + (res ? res.status + " " + (await res.text()).slice(0, 300) : "none"));
  const data = await res.json() as { content?: { type: string; name?: string; input?: Record<string, unknown>; text?: string }[] };
  const call = (data.content ?? []).find((c) => c.type === "tool_use" && c.name === "show_cars");
  if (!call || !call.input) throw new Error("model gave no filters");
  const i = call.input;
  return {
    reply: typeof i.reply === "string" ? i.reply.slice(0, 400) : "",
    understood: Array.isArray(i.understood) ? i.understood.filter((x) => typeof x === "string").slice(0, 10).map((x) => (x as string).slice(0, 40)) : [],
    exact: clean(i.exact), similar: clean(i.similar),
  };
}

async function sha(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}
let catalogAt = 0, catalog: Record<string, unknown> | null = null;   // what is on sale, kept for a minute

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "POST only." });
  const t0 = Date.now();
  let input: { message?: unknown; history?: unknown; filters?: unknown };
  try { input = await req.json(); } catch { return reply(400, { error: "Send JSON." }); }
  const message = typeof input.message === "string" ? input.message.trim().slice(0, 500) : "";
  if (message.length < 2) return reply(400, { error: "Say what car you want." });
  const history: Turn[] = (Array.isArray(input.history) ? input.history : []).slice(-6)
    .filter((t: { role?: string; text?: unknown }) => (t.role === "user" || t.role === "assistant") && typeof t.text === "string")
    .map((t: { role: "user" | "assistant"; text: string }) => ({ role: t.role, text: t.text.slice(0, 500) }));
  const key = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
  if (!key) return reply(200, { configured: false });

  const server = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  // The caller's address, for the per-person cap. The first x-forwarded-for entry is whatever the caller sent (pentest,
  // 7 Nov 2026), so: Cloudflare's header first (set by the edge, the caller can't), then x-real-ip, then the LAST forwarded entry.
  const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || (req.headers.get("x-forwarded-for") ?? "").split(",").map((x) => x.trim()).filter(Boolean).pop() || "unknown";
  const day = new Date().toISOString().slice(0, 10);
  const { data: why } = await server.rpc("ai_allow", { p_who: await sha(ip + "|" + day + "|saaz") });
  if (why === "off") return reply(200, { configured: true, off: true });
  if (why) return reply(429, { error: why === "person" ? "That's a lot of questions in an hour. Use the filters below, or ask again later." : "Ask Saaz is resting for today. Use the filters below." });

  if (!catalog || Date.now() - catalogAt > 60000) {
    const { data } = await server.rpc("search_catalog"); catalog = data; catalogAt = Date.now();
  }
  const t1 = Date.now();
  let ai;
  try {
    ai = await interpret({ key, model: Deno.env.get("SAAZ_AI_MODEL") || "claude-haiku-5-5", base: Deno.env.get("ANTHROPIC_BASE_URL") ?? "https://api.anthropic.com", workspace: Deno.env.get("ANTHROPIC_WORKSPACE_ID") || undefined },
      system(catalog, input.filters ? clean(input.filters) : null), [...history, { role: "user", text: message }]);
  } catch (e) {
    console.error("ask-saaz:", (e as Error).message);   // the reason shows in Supabase, Edge Functions, ask-saaz, Logs
    return reply(502, { error: "Ask Saaz couldn't answer just now. Use the filters below." });
  }
  const t2 = Date.now();
  const { data: exact } = await server.rpc("search_cars", { p: ai.exact });
  let found = exact as { total: number; cars: unknown[] }, similar = false;
  if (!found || found.total === 0) {
    const { data: like } = await server.rpc("search_cars", { p: ai.similar });
    if (like && (like as { total: number }).total > 0) { found = like as { total: number; cars: unknown[] }; similar = true; }
  }
  return reply(200, {
    configured: true, reply: ai.reply, understood: ai.understood, filters: ai.exact, similar, similar_filters: ai.similar,
    total: found?.total ?? 0, cars: found?.cars ?? [], ms: { total: Date.now() - t0, model: t2 - t1, search: Date.now() - t2 },
  });
});
