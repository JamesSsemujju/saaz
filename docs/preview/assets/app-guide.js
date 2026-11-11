/* app-guide.js: "Let Saaz guide you" and For you (8 Nov 2026). Loaded only on #/guide and #/for-you (app-core.js, bundles).
   One question at a time, with answers to tap. Each question is asked only when the earlier answers make it useful, so a buyer
   who knows what they want isn't asked what they'll use a car for, and someone still preparing to sell isn't sent to the form.
   Answers are saved as they are given (S.saveGoals: the account, or this device for a visitor), so the guide can be left and
   picked up again. For you then uses them: matching cars from the same list as Buy cars, or a plan to sell with real prices.
   Every rule that decides what is shown is in this file, in plain words, and the assumptions are marked. */
(function () {
  var S = window.Saaz, esc = S.esc;

  // ---------- assumptions (edit here) ----------
  // Which body types usually suit each use. A starting point the buyer can change on the next screen, not a rule.
  var USE_BODIES = { town: ["Hatchback", "Saloon"], family: ["SUV", "Station wagon", "Van"], upcountry: ["SUV", "Pickup"],
    business: ["Pickup", "Van", "Minibus"], first_car: ["Hatchback", "Saloon"], long_trips: ["Saloon", "SUV", "Station wagon"] };
  var BUDGETS = [[0, 20000000, "Up to UGX 20m"], [20000000, 40000000, "UGX 20m to 40m"], [40000000, 70000000, "UGX 40m to 70m"],
    [70000000, 120000000, "UGX 70m to 120m"], [120000000, 0, "Over UGX 120m"]];
  var CLOSE = 1.2;   // "close to what you asked": up to 20% over budget, the body types and place dropped

  // ---------- the questions ----------
  function opts(list) { return list.map(function (o) { return { v: o[0], t: o[1], h: o[2] || "" }; }); }
  var Q = {
    intent: { ask: "What brings you to Saaz?", type: "one", options: opts([["buy", "I want to buy a car"], ["sell", "I want to sell my car"],
      ["both", "Both", "Sell mine and find the next one"], ["look", "Just looking around", "No plans yet"]]) },
    b_stage: { kind: "buyer", key: "stage", ask: "Where are you with buying?", type: "one", options: opts([
      ["ready", "I know what I want", "Show me cars that fit"], ["deciding", "I have a budget but can't decide", "Help me narrow it down"],
      ["exploring", "Just researching", "Show me what's out there"]]) },
    b_car: { kind: "buyer", ask: "Which car do you have in mind?", type: "car", optional: true, help: "Tap the makes you'd consider. Type a model below if you know it.", hint: "Type a make and model, like Toyota Harrier" },
    b_uses: { kind: "buyer", key: "uses", ask: "What will the car mostly do?", type: "many", optional: true, help: "Pick all that apply.", options: opts([
      ["town", "Town driving and commuting"], ["family", "Carrying the family"], ["upcountry", "Upcountry and rough roads"],
      ["business", "Business or carrying goods"], ["first_car", "It's my first car"], ["long_trips", "Long trips"]]) },
    b_bodies: { kind: "buyer", key: "bodies", ask: "Which body types suit you?", type: "bodies", optional: true, help: "Saaz picked these from your answers. Change them freely." },
    b_budget: { kind: "buyer", ask: "What is your budget?", type: "budget", optional: true, hint: "Or type it, like 45m or 30 to 50 million" },
    b_priorities: { kind: "buyer", key: "priorities", ask: "What matters most to you?", type: "many", max: 2, optional: true, help: "Pick up to two. Saaz puts those cars first.", options: opts([
      ["price", "The lowest price"], ["mileage", "Low mileage"], ["condition", "A Saaz inspection report"], ["newer", "A newer car"], ["economy", "Fuel economy", "Smaller engines first"]]) },
    b_gearbox: { kind: "buyer", key: "gearbox", ask: "Automatic or manual?", type: "one", optional: true, options: opts([["Automatic", "Automatic"], ["Manual", "Manual"], ["", "Either is fine"]]) },
    b_region: { kind: "buyer", key: "region", ask: "Where would you like to see the car?", type: "one", optional: true, options: null },
    b_timing: { kind: "buyer", key: "timing", ask: "When would you like to buy?", type: "one", optional: true, options: opts([
      ["now", "In the next two weeks"], ["month", "Within a month"], ["quarter", "In the next three months"], ["later", "No date yet"]]) },
    b_inspect: { kind: "buyer", key: "inspected_only", ask: "Some cars on Saaz aren't inspected yet. Which should Saaz show you?", type: "one", optional: true, options: [
      { v: true, t: "Only cars with a Saaz inspection", h: "A certified garage checked them in person" }, { v: false, t: "All cars", h: "You can ask for an inspection before you buy" }] },
    s_stage: { kind: "seller", key: "stage", ask: "Where are you with selling?", type: "one", options: opts([
      ["ready", "Ready to list it now"], ["preparing", "Getting it ready to sell", "Show me what to prepare"], ["curious", "Just want to know what it's worth"]]) },
    s_car: { kind: "seller", ask: "Which car are you selling? Type it below.", type: "sellcar", optional: true, help: "Make, model, year and mileage, like: Toyota Harrier 2015, 78,000 km. Saaz uses it to show what cars like yours sell for, and fills in your listing.", hint: "Toyota Harrier 2015, 78,000 km" },
    s_condition: { kind: "seller", key: "condition", ask: "How would you describe its condition?", type: "one", optional: true, options: opts([
      ["excellent", "Excellent", "No known problems"], ["good", "Good", "Normal wear for its age"], ["fair", "Fair", "A few things need attention"], ["needs_work", "Needs work", "Known faults"]]) },
    s_ready: { kind: "seller", key: "ready", ask: "What do you have ready?", type: "many", optional: true, help: "Pick what you have. Saaz lists the rest for you.", options: opts([
      ["vin", "The VIN or chassis number", "On the logbook or the windscreen"], ["photos", "4 or more clear photos", "Or I can take them"],
      ["logbook", "The logbook in my name", "Or the owner's written permission"], ["service", "Service records"]]) },
    s_timing: { kind: "seller", key: "timing", ask: "When would you like to sell?", type: "one", optional: true, options: opts([
      ["now", "As soon as possible"], ["month", "Within a month"], ["quarter", "In the next three months"], ["later", "No date yet"]]) }
  };

  // The questions this person gets, in order, from what they have answered so far
  function flow(g) {
    var f = ["intent"], b = g.buyer || {}, s = g.seller || {};   // the goal is always question 1 (already answered when it came from sign-up)
    if (!g.buying && !g.selling) return f;
    if (g.selling) {
      f.push("s_stage", "s_car");
      if (s.stage !== "curious") f.push("s_condition", "s_ready", "s_timing");
    }
    if (g.buying) {
      f.push("b_stage");
      if (b.stage === "ready") f.push("b_car", "b_budget", "b_gearbox", "b_region", "b_timing");
      else f.push("b_uses", "b_bodies", "b_budget", "b_priorities", "b_gearbox", "b_region");
      if (b.stage === "deciding") f.push("b_timing");
      if (S._mixed) f.push("b_inspect");   // open marketplace only: some cars on sale aren't inspected
    }
    return f;
  }
  function answered(g, id) {
    var q = Q[id], src = q.kind ? (g[q.kind] || {}) : g;
    if (id === "intent") return g.buying || g.selling;
    if (q.type === "car") return !!((src.makes && src.makes.length) || src.model);
    if (q.type === "sellcar") return !!(src.make || src.model);
    if (q.type === "budget") return !!(src.budget_max || src.budget_min);
    return q.key in src;   // a skipped list is kept as [] and counts as answered
  }

  // ---------- data the guide reads ----------
  function cars() { return S.browseData ? S.browseData().catch(function () { return []; }) : Promise.resolve([]); }
  function sold() { return S.rpc("whats_selling", { p_country: "UG" }).catch(function () { return []; }); }
  function inspected(l) { var r = l.review; return !!(r && r.verdict && (!r.valid_until || r.valid_until >= S.today())); }
  // One price says "at UGX 45m"; several say "UGX 40m to UGX 70m" (8 Nov 2026: never "45m to 45m")
  function range(ps) { var lo = Math.min.apply(null, ps), hi = Math.max.apply(null, ps); return lo === hi ? "at " + money(lo) : money(lo) + " to " + money(hi); }
  function money(n) { return "UGX " + (n >= 1000000 ? (Math.round(n / 100000) / 10) + "m" : Number(n).toLocaleString("en-US")); }

  // ---------- the guide: a conversation, not a form (8 Nov 2026, after the Tourly reference) ----------
  // Saaz asks one thing at a time in a thread. Answers are tapped (chips under the question) or typed in the box pinned at the
  // bottom, and each answer appears on the right as the person's reply. A strip pinned at the top shows progress and every answer
  // so far; tapping one asks that question again. At the end Saaz shows everything it was told to check, then shows how it
  // narrowed the cars down and the first matches, right in the thread. The thread is rebuilt from the saved answers, so
  // coming back on any device shows the conversation so far and the question where they stopped.
  var LABEL = { intent: "Here to", b_stage: "Buying", b_car: "Car", b_uses: "Uses", b_bodies: "Body types", b_budget: "Budget", b_priorities: "Matters most",
    b_gearbox: "Gearbox", b_region: "Where", b_timing: "When", b_inspect: "Cars shown", s_stage: "Selling", s_car: "Your car", s_condition: "Condition", s_ready: "Ready", s_timing: "Sell when" };
  var NEED_ACCOUNT = "<p class='note guide-keep'>Your answers stay on this phone until you <a href='#/signup'>create an account</a>.</p>";
  S.route("/guide", function (v, m, q) {
    v.className = "guide-page";
    return Promise.all([S.goals(), cars()]).then(function (r) {
      var g = r[0] || { buying: false, selling: false, buyer: {}, seller: {} }, rows = r[1] || [];
      S._mixed = rows.some(function (l) { return !inspected(l); });
      var welcome = q.get("welcome") === "1", start = q.get("for"), only = q.get("q"), as = q.get("as");
      var setup = Promise.resolve(g);
      if (welcome && as && !g.buying && !g.selling) setup = S.saveGoals({ buying: as !== "seller", selling: as !== "buyer" });   // older email link: the goal came in the address
      if (start === "buy" && !g.buying) setup = S.saveGoals({ buying: true });     // "Let Saaz guide you" from a buyer or seller page
      if (start === "sell" && !g.selling) setup = S.saveGoals({ selling: true });
      return setup.then(function (g2) {
        g = g2 || g;
        if (welcome && g.finished_at) return S.go("#/for-you");
        // ?q=<question>: change one answer and go back. The goal (intent) is different: changing it can add questions, so the
        // conversation carries on from there with only the questions that are new.
        var st = { g: g, rows: rows, welcome: welcome, only: only && Q[only] && only !== "intent" ? only : null, editing: only === "intent" ? "intent" : null, back: q.get("back"), restart: q.get("restart") === "1" };
        st.at = st.only || st.editing || (st.restart ? "intent" : current(g));
        if (!st.only && !st.editing && !g.finished_at && (st.restart || !g.step)) S.track("guide_started");
        render(v, st);
      });
    });
  });
  function current(g) {
    var list = flow(g);
    if (g.step === "review" || (g.step && list.indexOf(g.step) >= 0)) return g.step;
    var open = list.filter(function (id) { return !answered(g, id); })[0];
    return open || "review";
  }
  function answerText(id, g) {
    var b = g.buyer || {}, s = g.seller || {}, q = Q[id], src = q && q.kind ? (q.kind === "buyer" ? b : s) : {};
    if (!answered(g, id)) return "";
    if (id === "intent") return { buy: "I want to buy a car", sell: "I want to sell my car", both: "Both", look: "Just looking around" }[intentOf(g)];
    if (q.type === "car") return (b.makes || []).concat(b.model ? [b.model] : []).join(", ") || "Any";
    if (q.type === "sellcar") return [s.year, s.make, s.model].filter(Boolean).join(" ") + (s.mileage != null ? ", " + Number(s.mileage).toLocaleString("en-US") + " km" : "");
    if (q.type === "budget") return b.budget_max ? (b.budget_min ? money(b.budget_min) + " to " + money(b.budget_max) : "Up to " + money(b.budget_max)) : "Over " + money(b.budget_min);
    var val = src[q.key];
    if (q.type === "bodies") return (val || []).join(", ") || "Any";
    var optsOf = q.options || regionOptions();
    if (Array.isArray(val)) return val.map(function (x) { var o = optsOf.filter(function (c) { return c.v === x; })[0]; return o ? o.t : x; }).join(", ") || "None of these";
    var o = optsOf.filter(function (c) { return c.v === val; })[0];
    return o ? o.t : String(val);
  }
  function render(v, st) {
    var g = st.g, list = flow(g), at = st.at, i = list.indexOf(at), review = at === "review";
    var shown = st.only ? [] : list.slice(0, review ? list.length : Math.max(0, i));
    var done = list.filter(function (id) { return answered(g, id); }).length;
    // The strip pinned at the top: progress, and every answer so far (tap one to change it)
    var strip = "<div class='guide-strip' data-ref='guide-strip'><div class='strip-top'><span>Your answers</span><span class='guide-count'>" +
      (review ? "Last step: check" : st.only ? "Changing one answer" : (i + 1) + " of " + list.length) + "</span></div>" +
      "<div class='strip-bar' role='progressbar' aria-valuemin='0' aria-valuemax='" + list.length + "' aria-valuenow='" + done + "'>" + list.map(function (id) { return "<i class='" + (answered(g, id) ? "on" : "") + (id === at ? " at" : "") + "'></i>"; }).join("") + "</div>" +
      "<div class='strip-chips'>" + list.filter(function (id) { return answered(g, id); }).map(function (id) {
        return "<button type='button' class='strip-chip' data-edit='" + id + "' aria-label='Change " + esc(LABEL[id]) + ": " + esc(answerText(id, g)) + "'><span class='lbl'>" + esc(LABEL[id]) + "</span>" + esc(answerText(id, g)) + "</button>";
      }).join("") + "</div></div>";
    var turns = [];
    if (st.welcome) turns.push(say("Welcome to Saaz. A few quick questions and Saaz shapes the site around you. Skip any you like.", "<a href='#/browse' id='gskip' class='btn text'>Skip, show me the cars</a>"));
    shown.forEach(function (id) { turns.push(say(Q[id].ask), mine(answered(g, id) ? answerText(id, g) : "Skipped", id)); });
    var body;
    if (review) body = reviewTurn(g, list, st);
    else { turns.push(askTurn(at, g, st)); body = ""; }
    v.innerHTML = "<div class='guide' data-ref='guide'>" + strip + "<div class='thread' aria-live='polite'>" + turns.join("") + body + "</div>" +
      (!S.signedIn() && done > 0 ? NEED_ACCOUNT : "") +
      (review && g.finished_at ? "" : "<form class='composer' id='gsay' autocomplete='off'><label class='sr' for='gsay-in'>Your answer</label><input id='gsay-in' maxlength='120' placeholder='" + esc(review ? "Type a change, or tap Looks good" : (Q[at] || {}).hint || "Type your answer, or tap one above") + "'>" +
        "<button class='btn text' aria-label='Send'>Send</button></form>") + "</div>";
    wire(v, st);
    var cur = review && g.finished_at ? S.$(".thread > :last-child", v) : S.$(".turn.current", v);
    if (cur && (shown.length || st.only)) cur.scrollIntoView({ block: "end", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }
  function say(text, extra) { return "<div class='turn saaz'><small>Saaz</small><p>" + esc(text) + "</p>" + (extra || "") + "</div>"; }
  function mine(text, id) { return "<div class='turn me'" + (id ? " data-q='" + id + "'" : "") + "><p>" + esc(text) + "</p></div>"; }
  function askTurn(id, g, st) {
    var q = Q[id], src = q.kind ? (g[q.kind] || {}) : {}, rows = st.rows, inner = "";
    if (q.type === "one") {
      var sel = q.key ? src[q.key] : null;
      inner = "<div class='picks' role='radiogroup' aria-label='" + esc(q.ask) + "'>" + (q.options || regionOptions()).map(function (c, n) {
        var on = id === "intent" ? intentOf(g) === c.v : sel === c.v;
        return "<button type='button' class='choice' role='radio' aria-checked='" + on + "' data-i='" + n + "'><b>" + esc(c.t) + "</b>" + (c.h ? "<span>" + esc(c.h) + "</span>" : "") + "</button>";
      }).join("") + "</div>";
    } else if (q.type === "many") {
      var have = src[q.key] || [];
      inner = "<div class='picks multi' role='group' aria-label='" + esc(q.ask) + "'>" + q.options.map(function (c, n) {
        return "<button type='button' class='choice' aria-pressed='" + (have.indexOf(c.v) >= 0) + "' data-i='" + n + "'><b>" + esc(c.t) + "</b>" + (c.h ? "<span>" + esc(c.h) + "</span>" : "") + "</button>";
      }).join("") + "</div>";
    } else if (q.type === "bodies") {
      var picked = src.bodies || suggestBodies(src.uses), counts = countBy(rows, "body");
      inner = "<div class='picks bodies multi' role='group' aria-label='Body types'>" + Object.keys(S.BODY_ICON || {}).map(function (b) {
        return "<button type='button' class='choice body' data-v='" + esc(b) + "' aria-pressed='" + (picked.indexOf(b) >= 0) + "'><svg viewBox='0 0 46 26' aria-hidden='true'><path d='" + S.BODY_ICON[b] + "'/></svg><b>" + esc(b) + "</b><span>" + (counts[b] || 0) + " on sale</span></button>";
      }).join("") + "</div>";
    } else if (q.type === "budget") {
      inner = "<div class='picks' role='radiogroup' aria-label='Budget'>" + BUDGETS.map(function (b, n) {
        var c = rows.filter(function (l) { return l.price >= b[0] && (!b[1] || l.price <= b[1]); }).length;
        return "<button type='button' class='choice' role='radio' aria-checked='" + ((src.budget_min || 0) === b[0] && (src.budget_max || 0) === b[1]) + "' data-i='" + n + "'><b>" + esc(b[2]) + "</b><span>" + c + " car" + (c === 1 ? "" : "s") + " on Saaz now</span></button>";
      }).join("") + "</div>";
    } else if (q.type === "car") {
      var mk = src.makes || [];
      inner = "<div class='picks multi' role='group' aria-label='Makes'>" + makeList(rows).map(function (x) {
        return "<button type='button' class='choice chip-choice' data-v='" + esc(x) + "' aria-pressed='" + (mk.indexOf(x) >= 0) + "'>" + esc(x) + "</button>";
      }).join("") + "</div>";
    }
    var acts = (q.type === "many" || q.type === "bodies" || q.type === "car" ? "<button type='button' class='btn' id='gnext'>" + (st.only || st.editing ? "Save" : "Done") + "</button>" : "") +
      (q.optional && !st.only ? "<button type='button' class='btn text' id='gskipq'>Skip</button>" : "") +
      (st.only ? "<a class='btn text' href='" + (st.back === "account" ? "#/account" : "#/for-you") + "'>Cancel</a>" : "");
    return "<div class='turn saaz current'><small>Saaz</small><p class='guide-q' tabindex='-1'>" + esc(q.ask) + "</p>" + (q.help ? "<p class='guide-help'>" + esc(q.help) + "</p>" : "") +
      inner + (acts ? "<div class='guide-act'>" + acts + "</div>" : "") + "</div>";
  }
  function reviewTurn(g, list, st) {
    var rowsHtml = list.map(function (id) {
      return "<tr><th scope='row'>" + esc(LABEL[id]) + "</th><td>" + esc(answered(g, id) ? answerText(id, g) : "Skipped") + "</td><td><button type='button' data-edit='" + id + "' aria-label='Change " + esc(LABEL[id]) + "'>Change</button></td></tr>";
    }).join("");
    var h = "<div class='turn saaz current' data-ref='guide-review'><small>Saaz</small><p class='guide-q' tabindex='-1'>Here's everything you told me:</p><table class='told'><tbody>" + rowsHtml + "</tbody></table>" +
      (g.finished_at ? "" : "<p>Does this look right?</p><div class='picks'><button type='button' class='choice' id='glooks'><b>Looks good ✓</b></button><button type='button' class='choice' id='gedit'><b>Make a change</b></button></div>") + "</div>";
    if (g.finished_at) h += mine("Looks good ✓") + resultTurn(g, st.rows);
    return h;
  }
  // The result, in the thread: how Saaz narrowed the cars down (real counts, each step a rule from the answers) and the first matches
  function resultTurn(g, rows) {
    var out = "", b = g.buyer || {}, s = g.seller || {};
    if (g.buying) {
      var steps = ["Looked at all " + rows.length + " car" + (rows.length === 1 ? "" : "s") + " on sale"], cur = rows;
      var stepIf = function (cond, label, fn) { if (cond) { cur = cur.filter(fn); steps.push(label + ": " + cur.length + " left"); } };
      stepIf(b.budget_max || b.budget_min, "In your budget", function (l) { return (!b.budget_max || l.price <= b.budget_max) && (!b.budget_min || l.price >= b.budget_min); });
      stepIf((b.bodies || []).length, "Your body types", function (l) { return b.bodies.indexOf(l.body) >= 0; });
      stepIf((b.makes || []).length || b.model, "Your make and model", function (l) { return (!(b.makes || []).length || b.makes.indexOf(l.make) >= 0) && (!b.model || String(l.model).toLowerCase().indexOf(String(b.model).toLowerCase()) >= 0); });
      stepIf(b.gearbox, b.gearbox + " only", function (l) { return l.gearbox === b.gearbox; });
      stepIf(b.inspected_only, "With a Saaz inspection", inspected);
      var hits = S.matchCars(rows, b);
      if ((b.priorities || []).length || b.region) steps.push("Put first: " + [b.region ? "near " + b.region : ""].concat((b.priorities || []).map(function (p) { return { price: "lowest price", mileage: "lowest mileage", condition: "inspected", newer: "newest", economy: "smallest engines" }[p]; })).filter(Boolean).join(", "));
      out += say(hits.length ? "Done. Here is how I narrowed it down:" : "I checked everything on sale:") + "<div class='turn saaz' data-ref='guide-build'><ol class='built'>" + steps.map(function (x) { return "<li>✓ " + esc(x) + "</li>"; }).join("") + "</ol>" +
        (hits.length ? "<div class='cars' data-ref='guide-matches'>" + hits.slice(0, 3).map(function (l) { return S.card(l); }).join("") + "</div>" : "<p>Nothing on sale fits all of it today. For you shows the closest cars, and you can ask Saaz to find one.</p>") + "</div>";
    }
    if (g.selling) out += say(s.stage === "curious" ? "Your car's prices are ready: what cars like it sell for on Saaz." : "Your plan to sell is ready: what to prepare, what cars like yours sell for, and when to book the inspection.");
    return out + "<div class='turn saaz'><a class='btn' href='#/for-you' data-ref='open-foryou'>Open For you</a> <span class='note'>Your answers shape it. Change them any time.</span></div>";
  }

  // ---------- understanding typed answers (no AI: plain rules, so the same words always mean the same thing) ----------
  function words(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").trim(); }
  function matchOptions(list, text) {
    var t = " " + words(text) + " ";
    return list.filter(function (c) {
      var keys = [c.v, c.t].concat(c.syn || []).map(words).filter(Boolean);
      return keys.some(function (k) { return t.indexOf(" " + k + " ") >= 0 || (k.length > 3 && t.indexOf(k) >= 0) || (words(c.t).split(" ").filter(function (w) { return w.length > 4; }).some(function (w) { return t.indexOf(" " + w) >= 0; })); });
    });
  }
  // "60m", "60 million", "60,000,000", "under 40m", "30 to 50m", "around 45m"; a bare small number means millions (assumption)
  S.parseBudget = function (text) {
    var t = String(text || "").toLowerCase().replace(/,/g, ""), nums = [], re = /(\d+(?:\.\d+)?)\s*(m\b|mn\b|million|k\b|thousand)?/g, x;
    while ((x = re.exec(t))) { var n = parseFloat(x[1]); n = x[2] && x[2][0] === "k" || x[2] === "thousand" ? n * 1000 : x[2] ? n * 1e6 : n < 10000 ? n * 1e6 : n; nums.push(Math.round(n)); }
    if (!nums.length) return null;
    if (nums.length >= 2) return { budget_min: Math.min(nums[0], nums[1]), budget_max: Math.max(nums[0], nums[1]) };
    if (/around|about|roughly|near/.test(t)) return { budget_min: Math.round(nums[0] * 0.85), budget_max: Math.round(nums[0] * 1.1) };
    if (/over|above|from|more than|at least/.test(t)) return { budget_min: nums[0], budget_max: null };
    return { budget_min: null, budget_max: nums[0] };
  };
  // "Toyota Harrier 2015, 78000 km": make, model, year, mileage
  S.parseCar = function (text, makes) {
    var t = String(text || "").trim(), out = {}, low = t.toLowerCase();
    var yr = /\b(19[5-9]\d|20\d\d)\b/.exec(t); if (yr) out.year = +yr[1];
    var km = /(\d[\d,]*)\s*(km|kms|kilomet)/i.exec(t) || /\b(\d{1,3}(?:,\d{3})+|\d{4,7})\b/.exec(t.replace(yr ? yr[1] : "@@", ""));
    if (km) out.mileage = +km[1].replace(/,/g, "");
    var mk = (makes || []).filter(function (m) { return low.indexOf(m.toLowerCase()) >= 0; }).sort(function (a, b) { return b.length - a.length; })[0];
    var rest = t.replace(/\b(19[5-9]\d|20\d\d)\b/, "").replace(/(\d[\d,]*)\s*(km|kms|kilometres|kilometers)?/gi, "").replace(/[,.]+/g, " ").trim();
    if (mk) { out.make = mk; var at = rest.toLowerCase().indexOf(mk.toLowerCase()); if (at >= 0) rest = (rest.slice(0, at) + rest.slice(at + mk.length)).trim(); }   // 9 Nov 2026 (CodeQL #9): no regex built from data
    else if (rest) { out.make = rest.split(/\s+/)[0].replace(/^./, function (c) { return c.toUpperCase(); }); rest = rest.split(/\s+/).slice(1).join(" "); }
    if (rest) out.model = rest.replace(/\s+/g, " ").replace(/\b\w/g, function (c) { return c.toUpperCase(); }).slice(0, 40);
    return out;
  };

  function wire(v, st) {
    var g = st.g, at = st.at, q = Q[at];
    var advance = function (patch, reply) {
      return S.saveGoals(patch).then(function (g2) {
        st.g = g = g2;
        if (!st.only) S.track("guide_step", at);
        if (st.only) return S.go(st.back === "account" ? "#/account" : "#/for-you");
        var l2 = flow(g), next;
        if (st.editing) { st.editing = null; next = l2.filter(function (x) { return !answered(g, x); }).filter(function (x) { return l2.indexOf(x) > l2.indexOf(at); })[0] || "review"; }
        else if (at === "intent") next = l2.filter(function (x) { return x !== "intent" && !answered(g, x); })[0] || "review";
        else { var j = l2.indexOf(at); next = l2.filter(function (x, k) { return k > j && !answered(g, x); })[0] || "review"; }   // the next question not yet answered
        return S.saveGoals({ step: next }).then(function (g3) { st.g = g3; st.at = next; st.welcome = false; st.restart = false; render(v, st); if (reply) S.toast(reply); });
      }).catch(function (e) { S.toast(S.friendly(e), true); });
    };
    var kindPatch = function (vals) { var p = {}; p[q.kind] = vals; return p; };
    var answerOne = function (c) {
      if (at === "intent") { var p = { buying: c.v !== "sell", selling: c.v === "sell" || c.v === "both" }; if (c.v === "look") p.buyer = { stage: "exploring" }; return advance(p); }
      var val = {}; val[q.key] = c.v === "" ? null : c.v; return advance(kindPatch(val));
    };
    S.$$(".turn.current .choice", v).forEach(function (b) {
      b.onclick = function () {
        if (!q) return;
        if (q.type === "one") return answerOne((q.options || regionOptions())[+b.dataset.i]);
        if (q.type === "budget") { var bd = BUDGETS[+b.dataset.i]; return advance({ buyer: { budget_min: bd[0] || null, budget_max: bd[1] || null } }); }
        var on = b.getAttribute("aria-pressed") !== "true";
        if (on && q.max && S.$$(".turn.current .choice[aria-pressed=true]", v).length >= q.max) { S.toast("Pick up to " + q.max + ". Tap one to unpick it first."); return; }
        b.setAttribute("aria-pressed", on);
      };
    });
    var collect = function () {
      var pressed = S.$$(".turn.current .choice[aria-pressed=true]", v);
      if (q.type === "many") { var vals = {}; vals[q.key] = pressed.map(function (b) { return q.options[+b.dataset.i].v; }); return kindPatch(vals); }
      if (q.type === "bodies") return { buyer: { bodies: pressed.map(function (b) { return b.dataset.v; }) } };
      if (q.type === "car") return { buyer: { makes: pressed.map(function (b) { return b.dataset.v; }) } };
    };
    var nx = S.$("#gnext"); if (nx) nx.onclick = function () { advance(collect()); };
    var sk = S.$("#gskipq"); if (sk) sk.onclick = function () {
      var p = {}; if (q.kind) { p[q.kind] = {}; if (q.key) p[q.kind][q.key] = q.type === "many" || q.type === "bodies" ? [] : null; }
      if (q.type === "budget") p.buyer = { budget_min: null, budget_max: null };
      if (q.type === "car") p.buyer = { makes: [], model: null };
      advance(p);
    };
    // Change an earlier answer: from the strip or the summary. That question is asked again at the bottom of the thread.
    S.$$("[data-edit]", v).forEach(function (b) { b.onclick = function () { st.editing = b.dataset.edit; st.at = b.dataset.edit; render(v, st); var f = S.$(".turn.current .guide-q", v); if (f) f.focus({ preventScroll: true }); }; });
    var lk = S.$("#glooks"); if (lk) lk.onclick = function () { S.saveGoals({ finished: true, step: "review" }).then(function (g2) { if (!st.g.finished_at) S.track("guide_finished"); st.g = g2; render(v, st); }); };
    var ge = S.$("#gedit"); if (ge) ge.onclick = function () { S.toast("Tap Change next to the answer you want to change."); var t = S.$(".told", v); if (t) t.classList.add("pulse"); };
    var gs = S.$("#gskip"); if (gs) gs.onclick = function () { S.track("guide_skipped", at); if (S.mode() === "seller") gs.href = "#/my/cars"; };
    // The box at the bottom: typed answers
    var form = S.$("#gsay"); if (form) form.onsubmit = function (e) {
      e.preventDefault(); var inp = S.$("#gsay-in"), text = inp.value.trim(); if (!text) return;
      if (at === "review") {
        if (/^(yes|ok|okay|looks good|good|correct|right|fine)\b/i.test(text)) return lk && lk.click();
        S.toast("Tap Change next to the answer you want to change."); return;
      }
      if (!q) return;
      if (q.type === "sellcar") { var c = S.parseCar(text, makeList(st.rows)); writeStart(c); return advance({ seller: c }); }
      if (q.type === "budget") { var bgt = S.parseBudget(text); if (!bgt || !(bgt.budget_max || bgt.budget_min) || (bgt.budget_max && bgt.budget_max < 1000000)) return nope(v, "Type an amount like 45m or 30 to 50 million."); return advance({ buyer: bgt }); }
      if (q.type === "car") {
        var p2 = collect(), found = S.parseCar(text, makeList(st.rows));
        var mks = p2.buyer.makes.slice(); if (found.make && makeList(st.rows).indexOf(found.make) >= 0 && mks.indexOf(found.make) < 0) mks.push(found.make);
        var model = makeList(st.rows).indexOf(found.make) >= 0 ? found.model : [found.make, found.model].filter(Boolean).join(" ");
        return advance({ buyer: { makes: mks, model: model || null } });
      }
      var hit = matchOptions(q.options || regionOptions(), text);
      if (q.type === "one") { if (hit.length === 1) return answerOne(hit[0]); return nope(v, "I didn't catch that. Tap one of the answers above."); }
      if (q.type === "many") { if (!hit.length) return nope(v, "I didn't catch that. Tap the ones that fit, then Done."); var vals = {}; vals[q.key] = hit.slice(0, q.max || 9).map(function (c) { return c.v; }); return advance(kindPatch(vals)); }
      if (q.type === "bodies") { var bs = Object.keys(S.BODY_ICON || {}).filter(function (b) { return words(text).indexOf(words(b)) >= 0 || (b === "SUV" && /\b(jeep|4x4|suv)\b/i.test(text)) || (b === "Saloon" && /salon|sedan/i.test(text)); }); if (!bs.length) return nope(v, "I didn't catch that. Tap the body types you like, then Done."); return advance({ buyer: { bodies: bs } }); }
    };
  }
  function nope(v, msg) {
    var t = S.$(".thread", v); t.insertAdjacentHTML("beforeend", "<div class='turn saaz nope' role='status'><small>Saaz</small><p>" + esc(msg) + "</p></div>");
    var inp = S.$("#gsay-in"); if (inp) { inp.value = ""; inp.focus(); }
  }
  function intentOf(g) { return g.buying && g.selling ? "both" : g.selling ? "sell" : g.buying ? ((g.buyer || {}).stage === "exploring" ? "look" : "buy") : ""; }
  function regionOptions() { return (S.REGIONS.UG || []).map(function (r) { return { v: r, t: r }; }).concat([{ v: "", t: "Anywhere in Uganda" }]); }
  function suggestBodies(uses) {
    var out = []; (uses || []).forEach(function (u) { (USE_BODIES[u] || []).forEach(function (b) { if (out.indexOf(b) < 0) out.push(b); }); });
    return out;
  }
  function countBy(rows, k) { var n = {}; rows.forEach(function (l) { if (l[k]) n[l[k]] = (n[l[k]] || 0) + 1; }); return n; }
  function makeList(rows) {
    var common = ["Toyota", "Nissan", "Subaru", "Mitsubishi", "Mazda", "Honda", "Isuzu", "Suzuki", "Mercedes-Benz", "BMW", "Volkswagen", "Lexus"];
    Object.keys(countBy(rows, "make")).forEach(function (mk) { if (common.indexOf(mk) < 0) common.push(mk); });
    return common;
  }
  var START_KEY = "saaz-sellstart";   // the same key the Sell a car try-it card and the listing form use (app-seller.js)
  function readStart() { try { return JSON.parse(localStorage.getItem(START_KEY) || "{}") || {}; } catch (e) { return {}; } }
  function writeStart(sv) {
    try { var st = readStart(); Object.keys(sv).forEach(function (k) { if (sv[k] != null && sv[k] !== "") st[k] = sv[k]; }); localStorage.setItem(START_KEY, JSON.stringify(st)); } catch (e) {}
  }

  // ---------- matching (the same cars as Buy cars) ----------
  // Hard limits: budget, body types, makes and model, gearbox, inspected only. Place is a preference (those cars come first).
  // The order then follows what matters most to the buyer.
  S.matchCars = function (rows, b, loose) {
    var max = b.budget_max ? b.budget_max * (loose ? CLOSE : 1) : 0, min = loose ? 0 : (b.budget_min || 0);
    var model = String(b.model || "").toLowerCase();
    var hit = rows.filter(function (l) {
      return (!max || l.price <= max) && (!min || l.price >= min) &&
        (loose || !(b.bodies || []).length || b.bodies.indexOf(l.body) >= 0) &&
        (!(b.makes || []).length || b.makes.indexOf(l.make) >= 0) && (!model || String(l.model || "").toLowerCase().indexOf(model) >= 0) &&
        (loose || !b.gearbox || l.gearbox === b.gearbox) && (!b.inspected_only || inspected(l));
    });
    var pr = b.priorities || [];
    var key = function (l) {
      var k = [];
      if (b.region) k.push(l.region === b.region ? 0 : 1);
      pr.forEach(function (p) {
        if (p === "price") k.push(l.price);
        if (p === "mileage") k.push(l.mileage == null ? 1e9 : l.mileage);
        if (p === "condition") k.push(inspected(l) ? 0 : 1);
        if (p === "newer") k.push(-(l.year || 0));
        if (p === "economy") k.push(parseFloat(l.engine) || 9);
      });
      return k;
    };
    return hit.map(function (l) { return { l: l, k: key(l) }; }).sort(function (a, c) {
      for (var n = 0; n < a.k.length; n++) if (a.k[n] !== c.k[n]) return a.k[n] < c.k[n] ? -1 : 1;
      return 0;
    }).map(function (x) { return x.l; });
  };

  // ---------- For you ----------
  S.route("/for-you", function (v) {
    v.className = "foryou-page";
    return S.goals().then(function (g) {
      if (!g || (!g.buying && !g.selling)) {
        v.innerHTML = "<div class='narrow foryou-empty' data-side='photo' data-ref='foryou-start'><h1>For you</h1><p class='lead'>Tell Saaz what you want to do and this page fills with what helps: cars that fit, or a plan to sell yours.</p>" +
          "<div class='row'><a class='btn' href='#/guide?for=buy'>Help me find a car</a><a class='btn text' href='#/guide?for=sell'>Help me sell my car</a></div>" +
          "<p class='note'>A few quick questions. Skip any you like.</p></div>";
        return;
      }
      var mine = S.signedIn() && g.selling ? S.rpc("my_listings", { p_saaz: false }).catch(function () { return []; }) : Promise.resolve([]);
      var saved = S.signedIn() && g.buying ? S.q(S.db.from("saves").select("listing_id").eq("user_id", S.me().id)).catch(function () { return []; }) : Promise.resolve([]);
      return Promise.all([cars(), mine, saved, g.selling ? sold() : [], facts()]).then(function (r) {
        var rows = r[0] || [], parts = [];
        S._mixed = rows.some(function (l) { return !inspected(l); });
        S.track("foryou_viewed");
        var buyer = g.buying ? buyerPart(g.buyer || {}, rows, r[2] || []) : "", seller = g.selling ? sellerPart(g.seller || {}, r[1] || [], r[3] || [], rows, r[4]) : "";
        if (S.mode() === "seller") parts.push(seller, buyer); else parts.push(buyer, seller);
        v.innerHTML = "<div class='foryou' data-ref='foryou'><div class='pagehead'><h1>For you</h1>" + goalLine(g) + "</div>" + parts.join("") +
          (S.signedIn() ? "" : "<section class='foryou-keep' data-ref='foryou-signup'><h2>Keep this</h2><p>Create an account to keep your answers on any phone, save cars and make offers. Your answers come with you.</p><a class='btn' href='#/signup?as=" + (g.buying && g.selling ? "both" : g.selling ? "seller" : "buyer") + "'>Create an account</a></section>") +
          "</div>";
        wireForYou(v, g);
        S.markImages(v);
      });
    });
  });
  // How long a report lasts and whether cars can go live without one (settings anyone may read)
  function facts() {
    return S.q(S.db.from("settings").select("key,value").in("key", ["review_valid_days", "open_market"])).then(function (rows) {
      var f = { validDays: 60, open: false };
      (rows || []).forEach(function (x) { if (x.key === "review_valid_days") f.validDays = +x.value || 60; if (x.key === "open_market") f.open = x.value === true; });
      return f;
    }, function () { return { validDays: 60, open: false }; });
  }
  function goalLine(g) {
    var w = g.buying && g.selling ? "buy and sell" : g.selling ? "sell" : "buy";
    return "<p class='goalline'>You're here to " + w + ". <a href='#/guide?q=intent' data-ref='change-goal'>Change</a></p>";
  }
  function answerLinks(kind, list) {
    return "<p class='answers' data-ref='" + kind + "-answers'>" + list.filter(function (x) { return x[1]; }).map(function (x) {
      return "<a href='#/guide?q=" + x[0] + "' class='answer'>" + esc(x[1]) + "</a>";
    }).join("") + "<a href='#/guide?q=" + (kind === "buyer" ? "b_stage" : "s_stage") + "' class='btn text'>Edit answers</a></p>";
  }
  function buyerPart(b, rows, savedRows) {
    var stage = b.stage || "exploring";
    var budget = b.budget_max ? (b.budget_min ? money(b.budget_min) + " to " + money(b.budget_max) : "Up to " + money(b.budget_max)) : b.budget_min ? "Over " + money(b.budget_min) : "";
    var lines = [["b_stage", { ready: "Ready to buy", deciding: "Narrowing it down", exploring: "Researching" }[stage]], ["b_budget", budget],
      ["b_car", (b.makes || []).concat(b.model ? [b.model] : []).join(", ")], ["b_bodies", (b.bodies || []).join(", ")], ["b_gearbox", b.gearbox],
      ["b_region", b.region ? "Near " + b.region : ""], ["b_priorities", (b.priorities || []).map(function (p) { return { price: "Low price", mileage: "Low mileage", condition: "Inspected first", newer: "Newer", economy: "Fuel economy" }[p]; }).join(", ")],
      ["b_inspect", b.inspected_only ? "Inspected only" : ""]];
    var hits = S.matchCars(rows, b), close = hits.length ? [] : S.matchCars(rows, b, true);
    var h = "<section class='foryou-buy' data-ref='foryou-buy' data-stage='" + esc(stage) + "'><h2>" + (stage === "ready" ? "Cars that fit what you want" : stage === "deciding" ? "Cars that fit how you'll use it" : "A place to start") + "</h2>" +
      answerLinks("buyer", lines);
    if (hits.length && stage !== "ready" && (b.bodies || []).length > 1) {
      // Narrowing it down: side by side by body type, so the choice is between kinds of car, not a long list
      h += "<div class='fit-groups' data-ref='fit-groups'>" + b.bodies.map(function (body) {
        var x = hits.filter(function (l) { return l.body === body; });
        if (!x.length) return "<div class='fit-group none'><h3>" + esc(body) + "</h3><p class='note'>None on sale in your budget right now.</p></div>";
        var prices = x.map(function (l) { return l.price; });
        return "<div class='fit-group' data-body='" + esc(body) + "'><h3>" + esc(body) + " <small>" + x.length + " in your budget · " + range(prices) + "</small></h3>" +
          "<div class='cars' data-ref='fit-cars'>" + x.slice(0, 4).map(function (l) { return S.card(l); }).join("") + "</div>" +
          (x.length > 4 ? "<a class='btn text' href='" + browseLink(b, body) + "'>See all " + x.length + "</a>" : "") + "</div>";
      }).join("") + "</div>";
    } else if (hits.length) {
      h += "<p class='count' data-ref='match-count'>" + hits.length + " car" + (hits.length === 1 ? "" : "s") + " fit</p><div class='cars' data-ref='match-cars'>" + hits.slice(0, 8).map(function (l) { return S.card(l); }).join("") + "</div>" +
        (hits.length > 8 ? "<a class='btn text' href='" + browseLink(b) + "'>See all " + hits.length + " in Buy cars</a>" : "");
    } else if (close.length) {
      h += "<div class='nomatch' data-ref='no-match'><p><b>Nothing on Saaz fits all your answers today.</b> These come close: within 20% of your budget, any body type, gearbox or place.</p></div>" +
        "<div class='cars' data-ref='close-cars'>" + close.slice(0, 8).map(function (l) { return S.card(l); }).join("") + "</div>" + askImport(b);
    } else {
      h += "<div class='nomatch' data-ref='no-match'><p><b>Nothing on Saaz fits your answers yet.</b> New cars are listed every week.</p></div>" + askImport(b);
    }
    var mySaved = savedRows.map(function (x) { return x.listing_id; }), sv = rows.filter(function (l) { return mySaved.indexOf(l.id) >= 0; });
    if (sv.length) h += "<h3 class='foryou-sub'>Saved cars</h3><div class='cars' data-ref='saved-cars'>" + sv.slice(0, 4).map(function (l) { return S.card(l); }).join("") + "</div>" + (sv.length > 4 ? "<a class='btn text' href='#/browse?saved=1'>All " + sv.length + " saved</a>" : "");
    var steps = stage === "ready" ? [
      ["#/report/sample", "Read the inspection report before you offer", "Each report shows what a certified garage found, and has a code you can verify."],
      ["#/browse?saved=1", "Save the cars you like and compare them", "Tap Save on a car's page. They wait for you here and in Saved."],
      ["#/how", "Make an offer from the car's page", "The seller accepts, counters or declines. Contacts are shared once you both agree."]
    ] : stage === "deciding" ? [
      ["#/browse?ask=1", "Describe the car in your own words", "Ask Saaz turns what you write into a search."],
      ["#/selling", "See what sells and for how much", "Prices and how fast each model sells on Saaz."],
      ["#/report/sample", "Know what an inspection checks", "12 checks, the body panels and the odometer, in person."]
    ] : [
      ["#/how", "How buying on Saaz works", "Inspected cars, offers inside Saaz, no money through Saaz."],
      ["#/selling", "What's selling and for how much", "Real prices and how fast cars sell."],
      ["#/verify", "Check a report is real", "Anyone can confirm a Saaz report with its code."]
    ];
    if (S._mixed && !b.inspected_only && stage !== "exploring") steps.push(["#/how", "A car without an inspection?", "Ask for a Saaz inspection on its page before you buy. You pay the garage."]);
    return h + nextSteps("Next steps", steps) + "</section>";
  }
  function browseLink(b, body) {
    var p = new URLSearchParams();
    if (body || (b.bodies || []).length === 1) p.set("body", body || b.bodies[0]);
    if ((b.makes || []).length === 1) p.set("make", b.makes[0]);
    if (b.budget_max) p.set("max", b.budget_max);
    if (b.inspected_only) p.set("insp", "1");
    return "#/browse" + (p.toString() ? "?" + p.toString() : "");
  }
  function wanted(b) {
    return [(b.makes || []).join(" or "), b.model, (b.bodies || []).join(" or "), b.gearbox, b.budget_max ? "up to " + money(b.budget_max) : ""].filter(Boolean).join(", ");
  }
  function askImport(b) {
    var w = wanted(b);
    if (!w) return "<p class='note'><a href='#/guide?q=b_budget'>Change your answers</a> or <a href='#/browse'>browse every car</a>.</p>";
    return "<div class='row' data-ref='import'><button type='button' class='btn' id='askimport'>Ask Saaz to find it</button><a class='btn text' href='#/guide?q=b_budget'>Change your answers</a></div>" +
      "<p class='note'>Saaz looks for a car like this (" + esc(w) + ") and calls you. Nothing is bought without your say.</p>";
  }
  function sellerPart(s, listings, soldRows, rows, f) {
    f = f || {};
    var active = listings.filter(function (l) { return ["sold", "withdrawn", "rejected"].indexOf(l.status) < 0; });
    var car = [s.year, s.make, s.model].filter(Boolean).join(" ");
    var lines = [["s_stage", { ready: "Ready to list", preparing: "Preparing to sell", curious: "Finding out what it's worth" }[s.stage]], ["s_car", car],
      ["s_condition", { excellent: "Excellent condition", good: "Good condition", fair: "Fair condition", needs_work: "Needs work" }[s.condition]],
      ["s_timing", { now: "Selling as soon as possible", month: "Within a month", quarter: "In three months", later: "No date yet" }[s.timing]]];
    var h = "<section class='foryou-sell' data-ref='foryou-sell' data-stage='" + esc(s.stage || "") + "'><h2>" + (active.length ? "Your sale" : s.stage === "curious" ? "What your car could sell for" : "Your plan to sell") + "</h2>" + answerLinks("seller", lines);
    if (active.length) {
      // Someone already selling: what matters is moving each car forward, so their cars and the next step come first
      h += "<ul class='list mycars' data-ref='my-active'>" + active.map(function (l) {
        return "<li><a href='#/my/cars/" + l.id + "'><b>" + esc(S.name(l)) + "</b> " + S.chip(l.status) + "<span>" + esc(NEXT_FOR[l.status] || "Open it to see what happens next.") + "</span></a></li>";
      }).join("") + "</ul><p><a class='btn text' href='#/my/cars'>All my cars</a></p>";
    }
    // Real prices: Saaz sales of this model in 90 days, and the same model on sale now
    var mk = String(s.make || "").toLowerCase(), md = String(s.model || "").toLowerCase();
    var sale = mk && md ? soldRows.filter(function (r) { return r.make.toLowerCase() === mk && r.model.toLowerCase() === md && r.typical_price; })[0] : null;
    var same = mk ? rows.filter(function (l) { return String(l.make).toLowerCase() === mk && (!md || String(l.model).toLowerCase() === md); }) : [];
    if (mk) {
      h += "<div class='pricecheck' data-ref='price-check'><h3>Prices for " + esc([s.make, s.model].filter(Boolean).join(" ")) + "</h3>" +
        (sale ? "<p>Sold on Saaz in the last 90 days: typical price <b>" + S.money(sale.currency, sale.typical_price) + "</b>" + (sale.median_days ? ", in about " + Math.round(sale.median_days) + " days" : "") + ".</p>" : "<p class='note'>No sales of this model on Saaz in the last 90 days yet.</p>") +
        (same.length ? "<p>On sale now: <b>" + same.length + "</b>, " + range(same.map(function (l) { return l.price; })) + ". <a href='#/browse?make=" + encodeURIComponent(s.make) + (s.model && same.some(function (l) { return l.model === s.model; }) ? "&model=" + encodeURIComponent(s.model) : "") + "'>See them</a></p>" : "<p class='note'>None on sale on Saaz right now.</p>") +
        "<p class='note'>Year, mileage and the inspection report all move the price. Saaz shows prices, it doesn't set yours.</p></div>";
    } else {
      h += "<p class='note'><a href='#/guide?q=s_car'>Tell Saaz which car</a> to see what cars like it sell for.</p>";
    }
    if (!active.length && s.stage !== "curious") {
      var have = s.ready || [], valid = f.validDays || 60;
      var items = [["vin", "Find the VIN or chassis number", "It is on the logbook and usually under the windscreen. The listing starts with it."],
        ["logbook", "The logbook in your name", "Or the owner's written permission to sell. Saaz asks about both before a car is listed."],
        ["photos", "4 to 12 clear photos in daylight", "Front, back, both sides, the seats, the dashboard with the mileage, and the engine."],
        ["service", "Service records, if you have them", "Optional. They help buyers trust the mileage."]];
      h += "<h3 class='foryou-sub'>Before you list</h3><ul class='sellplan' data-ref='sell-checklist'>" + items.map(function (x) {
        var ok = have.indexOf(x[0]) >= 0;
        return "<li class='" + (ok ? "done" : "todo") + "' data-item='" + x[0] + "'><span class='state'>" + (ok ? "Done" : "To do") + "</span><div><b>" + esc(x[1]) + "</b><span>" + esc(x[2]) + "</span></div></li>";
      }).join("") + "</ul>";
      var later = s.timing === "quarter" || s.timing === "later";
      h += "<div class='inspect-note' data-ref='inspection-advice'><h3>The inspection</h3><p>" + (f.open ? "A Saaz inspection is optional for now: without one your car is marked Not inspected. With one, buyers see a certified garage's report." :
        "A certified garage inspects the car in person before it goes live. The garage sets the price and you pay the garage.") + " A report lasts " + valid + " days." +
        (later ? " <b>You plan to sell later, so wait: submit your car when you're about a month from selling, so the report is fresh while buyers look.</b>" : "") + "</p>" +
        (s.condition === "fair" || s.condition === "needs_work" ? "<p>The garage's findings are shown to buyers. Fixing small things first, or pricing for them, avoids surprises at the offer stage.</p>" : "") + "</div>";
      var missing = items.filter(function (x) { return x[0] !== "service" && have.indexOf(x[0]) < 0; }).length;
      h += "<div class='row' data-ref='sell-cta'>" + (s.stage === "ready"
        ? "<a class='btn' href='#/sell/new' data-ref='start-listing'>Start your listing</a>" + (missing ? "<span class='note'>You can save a draft and add what's missing later.</span>" : "")
        : "<a class='btn text' href='#/sell/new' data-ref='start-draft'>Start a draft when you're ready</a><a class='btn text' href='#/sell'>How selling works</a>") + "</div>";
    } else if (!active.length) {
      h += nextSteps("When you're ready", [["#/selling", "What's selling", "How fast each model sells on Saaz."], ["#/sell", "How selling works", "Free to list. You choose which offers to take."], ["#/guide?q=s_stage", "Ready to sell?", "Change your answer and Saaz makes you a plan."]]);
    }
    return h + "</section>";
  }
  var NEXT_FOR = { draft: "Finish it and submit it for a Saaz inspection.", changes_requested: "Saaz asked for changes. Edit it and submit again.",
    awaiting_review: "Waiting for a certified garage. You'll be messaged to agree a date.", review_booked: "Inspection booked. Take the car to the garage on the agreed day.",
    in_review: "Being inspected.", awaiting_approval: "Waiting for Saaz to approve it.", live: "On sale. Answer offers from your cars page.",
    reserved: "A deal is agreed. Complete it with the buyer.", re_review_due: "The report expired. Submit it for a new inspection." };
  function nextSteps(title, list) {
    return "<h3 class='foryou-sub'>" + esc(title) + "</h3><ul class='nextsteps' data-ref='next-steps'>" + list.map(function (x) {
      return "<li><a href='" + x[0] + "'><b>" + esc(x[1]) + "</b><span>" + esc(x[2]) + "</span></a></li>";
    }).join("") + "</ul>";
  }
  function wireForYou(v, g) {
    var ai = S.$("#askimport");
    if (ai) ai.onclick = function () {
      if (!S.signedIn()) { S.after = "#/for-you"; S.go("#/signin"); return; }
      S.act(ai, function () { return S.rpc("request_import", { p: { wanted: wanted(g.buyer || {}), filters: g.buyer || {} } }); }, function () { ai.textContent = "Saaz has your request"; ai.disabled = true; return "Saaz will call you about it."; });
    };
  }
})();
