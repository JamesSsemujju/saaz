/* app-public.js: browse, car page with demand and offers, what's selling, verify, the inspection report document, how it works. */
(function () {
  var S = window.Saaz, esc = S.esc;

  // The one listing card, used by the listings page for buyers and for Saaz staff. opts: where it links, and the tag on the photo.
  // opts.preview: the same card for a car that isn't on the marketplace yet (the seller's own draft, or what a visitor types on #/sell).
  // No link, no demand line (a preview has no buyers yet), and empty fields show what goes there instead of "undefined".
  function card(l, opts) {
    opts = opts || {};
    var r = l.review || {}, pv = !!opts.preview, tag = opts.preview ? "div" : "a";
    var meta = [S.km(l.mileage), l.fuel, l.gearbox, l.region].filter(function (x) { return x !== "" && x != null; });
    // 29 Oct 2026 (approved card): the photo stays clean; under it one quiet line says the inspection, then the price,
    // the name (it may take two lines) and the specs. Colour only when the result needs attention.
    var insp = opts.tag ? opts.tag : pv ? "" : inspLine(l);
    if (l.saaz_owned) insp += (insp ? " · " : "") + "Saaz car";
    return "<" + tag + " class='car" + (pv ? " preview" : "") + "' data-ref='vehicle-card' data-ref-key='" + esc(l.ref || "") + "'" + (pv ? "" : " href='" + esc(opts.href || "#/car/" + l.ref) + "'") + "><div class='car-photo'" + (l.photos && l.photos[0] ? " style='--bg:url(&quot;" + esc(S.photo(l.photos[0])) + "&quot;)'" : "") + ">" +
      (l.photos && l.photos[0] ? "<img src='" + esc(S.photo(l.photos[0])) + "' alt='' loading='lazy' decoding='async'>" : pv ? "<span class='phl'>Your photos go here</span>" : "") +
      (opts.badge || (l.status === "reserved" ? "<span class='car-tag right'>Reserved</span>" : "")) + "</div>" +
      "<div class='car-insp'>" + insp + "</div>" +
      "<div class='car-price'><b>" + (pv && !l.price ? "<span class='ghosttext'>Your asking price</span>" : S.money(l.currency, l.price)) + "</b></div>" +
      "<div class='car-name'>" + (pv && !(l.make || l.model) ? "<span class='ghosttext'>Year, make and model</span>" : "<span>" + esc(S.name(l)) + "</span>") + "</div>" +
      "<div class='car-meta'>" + (meta.length ? meta.map(esc).join(" · ") : pv ? "<span class='ghosttext'>Mileage, fuel, gearbox, region</span>" : "") + "</div>" +
      "</" + tag + ">";
  }
  S.card = card;
  // Inspection state of a car on sale (part 26, open marketplace): Inspected with its result, Inspection expired, or Not inspected
  function inspState(l) {
    var r = l.review;
    if (!r || !r.verdict) return "none";
    return r.valid_until && r.valid_until < S.today() ? "expired" : "valid";
  }
  S.inspState = inspState;
  function inspLine(l) {
    var r = l.review || {}, s = inspState(l);
    if (s === "valid") return "Inspected <b>" + r.score + "</b>/100 · " + (r.verdict === "pass" ? esc(S.label(r.verdict)) : "<span class='att'>" + esc(S.label(r.verdict)) + "</span>");
    if (s === "expired") return "<span class='att'>Inspection expired</span>" + (l.inspection_requested ? " · new inspection booked" : "");
    return "<span class='att'>Not inspected</span>" + (l.inspection_requested ? " · inspection booked" : "");
  }
  // 29 Oct 2026, restyled 7 Nov 2026 (plain words, no card): the open list of a search or filter dropdown. On a mouse screen Saaz draws it (no system blue); phones and
  // tablets keep their own picker, which suits thumbs. The <select> stays the real field: value, form and change events as before.
  var TICK = "<svg viewBox='0 0 16 16' aria-hidden='true'><path d='M3 8.5l3.2 3L13 5' fill='none' stroke='currentColor' stroke-width='1.6'/></svg>";
  function surface(el) {
    for (var n = el; n && n.nodeType === 1; n = n.parentElement) { var c = getComputedStyle(n).backgroundColor; if (c && c !== "transparent" && !/rgba\(\d+, \d+, \d+, 0\)/.test(c)) return c; }
    return "";
  }
  function listbox(sel) {
    var lab = sel.closest("label") || sel.parentNode, list = null, act = 0;
    function close() { if (list) { list.remove(); list = null; sel.setAttribute("aria-expanded", "false"); } }
    function draw() { Array.prototype.forEach.call(list.children, function (li, i) { li.classList.toggle("act", i === act); }); }
    function pick(i, mouse) { if (sel.selectedIndex !== i) { sel.selectedIndex = i; sel.dispatchEvent(new Event("change", { bubbles: true })); } close(); sel.focus(mouse ? { focusVisible: false } : undefined); }
    function open() {
      document.querySelectorAll(".dd").forEach(function (d) { d.remove(); });
      list = document.createElement("ul"); list.className = "dd"; list.setAttribute("role", "listbox"); act = Math.max(0, sel.selectedIndex);
      Array.prototype.forEach.call(sel.options, function (o, i) {
        var li = document.createElement("li"); li.setAttribute("role", "option"); li.setAttribute("aria-selected", i === sel.selectedIndex ? "true" : "false");
        li.innerHTML = "<span>" + esc(o.text) + "</span>" + (i === sel.selectedIndex ? TICK : "");
        li.onmouseenter = function () { act = i; draw(); }; li.onmousedown = function (e) { e.preventDefault(); pick(i, true); }; list.appendChild(li);
      });
      list.style.backgroundColor = surface(lab);   // the page's own colour behind the words, so the list reads as text on the page
      lab.appendChild(list); sel.setAttribute("aria-expanded", "true"); draw();
      var a = list.children[act]; if (a && a.scrollIntoView) a.scrollIntoView({ block: "nearest" });
    }
    sel.setAttribute("aria-haspopup", "listbox"); sel.setAttribute("aria-expanded", "false");
    sel.addEventListener("mousedown", function (e) { e.preventDefault(); sel.focus({ focusVisible: false }); if (list) close(); else open(); });   // a click shows no keyboard ring
    sel.addEventListener("keydown", function (e) {
      var k = e.key;
      if (!list) { if (k === "ArrowDown" || k === "Enter" || k === " ") { e.preventDefault(); open(); } return; }
      if (k === "ArrowDown") { e.preventDefault(); act = Math.min(act + 1, sel.options.length - 1); draw(); }
      else if (k === "ArrowUp") { e.preventDefault(); act = Math.max(act - 1, 0); draw(); }
      else if (k === "Enter" || k === " ") { e.preventDefault(); pick(act); }
      else if (k === "Escape") { e.preventDefault(); close(); }
      else if (k === "Tab") close();
    });
    sel.addEventListener("blur", function () { setTimeout(close, 120); });
  }
  S.listbox = listbox;
  if (window.matchMedia && matchMedia("(pointer:fine)").matches) {
    new MutationObserver(function () {
      document.querySelectorAll(".homesearch select:not([aria-haspopup]),.filters select:not([aria-haspopup])").forEach(listbox);
    }).observe(document.documentElement, { childList: true, subtree: true });
  }
  // BA-0008: frame each card photo by its real shape. A photo close to the 4:3 frame fills it (at most a thin edge is cropped).
  // A portrait, square or very wide photo is shown whole (class 'whole': contain over a blurred copy), so tyres and bumpers
  // are never cut off and nothing is stretched. Runs once per photo when it loads; until then (and without JavaScript) it fills.
  var FRAME = 4 / 3;
  function fitPhoto(img) {
    var box = img.parentNode; if (!box || !box.classList || !box.classList.contains("car-photo") || !img.naturalWidth) return;
    var r = (img.naturalWidth / img.naturalHeight) / FRAME;   // 1 = exactly 4:3; below 1 taller, above 1 wider
    box.classList.toggle("whole", r < 0.92 || r > 1.2);
  }
  S.fitPhoto = fitPhoto;
  document.addEventListener("load", function (e) { if (e.target && e.target.tagName === "IMG") fitPhoto(e.target); }, true);
  // a photo already in the browser's memory can be complete before its load event reaches us: frame those as cards appear
  new MutationObserver(function () {
    Array.prototype.forEach.call(document.querySelectorAll(".car-photo img"), function (i) { if (i.complete) fitPhoto(i); });
  }).observe(document.documentElement, { childList: true, subtree: true });
  // BA-0008: the home "Latest" grid shows whole rows only: two rows of as many cards as fit (all of them, one per row, on phones).
  function trimRows(grid) {
    if (!grid) return;
    var cols = getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length || 1, show = cols > 1 ? cols * 2 : 8;
    Array.prototype.forEach.call(grid.children, function (c, i) { c.hidden = i >= show; });
  }
  var trimWait;
  window.addEventListener("resize", function () { clearTimeout(trimWait); trimWait = setTimeout(function () { trimRows(S.$("[data-rows]")); }, 100); });
  // Admin card options: same card, with the stage on the photo when the car isn't live, opening the car's admin page
  S.adminCardOpts = function (l) { return { href: "#/admin/car/" + l.id, badge: l.status === "live" ? "" : "<span class='car-tag right" + (l.public ? "" : " priv") + "'>" + esc(S.label(l.status)) + "</span>" }; };
  // Viewing the marketplace as admin: every car at any stage, on the buyers' page. Nothing here changes a car's status.
  var ADMIN_NOTE = "<p class='box spaced admin-preview'>Viewing as admin: every car at any stage is shown. Buyers see only live and reserved cars. Nothing here approves or publishes a car.</p>";

  // The listings page. The marketplace (#/browse) and Admin, Cars (#/admin/cars) are this same page:
  // same heading, filters, cards and layout. Admin passes every car, a status filter, and links cards to the car's admin page.
  var PER_PAGE = 24;
  function opt(list, cur) { return list.map(function (x) { return "<option" + (x === cur ? " selected" : "") + ">" + esc(x) + "</option>"; }).join(""); }
  function distinct(rows, k) { var o = {}; rows.forEach(function (l) { if (l[k]) o[l[k]] = 1; }); return Object.keys(o).sort(); }
  // The search fields: the same three on the home page and on the results page
  function searchFields(rows, make, body, max) {
    return "<label>Make<select name='make'><option value=''>Any make</option>" + opt(distinct(rows, "make"), make) + "</select></label>" +
      "<label>Body<select name='body'><option value=''>Any body</option>" + opt(distinct(rows, "body"), body) + "</select></label>" +
      "<label>Max price (UGX)<input name='max' type='number' inputmode='numeric' min='0' step='1000000' placeholder='Any price' value='" + (max || "") + "'></label>";
  }
  function goSearch(form, route) {
    var f = S.form(form), p = new URLSearchParams();
    Object.keys(f).forEach(function (k) { if (f[k]) p.set(k, f[k]); });
    S.go(route + (p.toString() ? "?" + p.toString() : ""));
  }
  function pager(route, q, page, pages) {
    if (pages < 2) return "";
    function href(n) { var p = new URLSearchParams(q.toString()); if (n > 1) p.set("page", n); else p.delete("page"); return route + (p.toString() ? "?" + p.toString() : ""); }
    var out = [], last = 0;
    for (var n = 1; n <= pages; n++) {
      if (n === 1 || n === pages || Math.abs(n - page) <= 1) {
        if (n - last > 1) out.push("<span class='gap'>…</span>");
        out.push(n === page ? "<span aria-current='page'>" + n + "</span>" : "<a href='" + href(n) + "'>" + n + "</a>");
        last = n;
      }
    }
    return "<nav class='pager' data-ref='pager' aria-label='Pages'>" + (page > 1 ? "<a href='" + href(page - 1) + "' rel='prev'>Previous</a>" : "") + out.join("") +
      (page < pages ? "<a href='" + href(page + 1) + "' rel='next'>Next</a>" : "") + "</nav>";
  }

  // The results page. The marketplace (#/browse) and Admin, Cars (#/admin/cars) are this same page:
  // heading, one filter bar, the grid of cards, paging. Admin adds a status field and links cards to the car's admin page.
  S.listingsPage = function (rows, q, opts) {
    opts = opts || {};
    var route = opts.route || "#/browse";
    var make = q.get("make") || "", model = q.get("model") || "", body = q.get("body") || "", max = +(q.get("max") || 0), saved = q.get("saved") === "1", insp = q.get("insp") === "1";
    var mixed = rows.some(function (l) { return (l.status === "live" || l.status === "reserved") && inspState(l) !== "valid"; });   // open marketplace: some cars on sale aren't inspected
    var shown = rows.filter(function (l) {
      return (!make || l.make === make) && (!model || l.model === model) && (!body || l.body === body) && (!max || l.price <= max) && (!saved || l.saved) && (!insp || inspState(l) === "valid");
    });
    var pages = Math.max(1, Math.ceil(shown.length / PER_PAGE)), page = Math.min(pages, Math.max(1, +(q.get("page") || 1)));
    var slice = shown.slice((page - 1) * PER_PAGE, page * PER_PAGE);
    var html = "<div class='sechead'><h1>" + (saved ? "Saved cars" : mixed && !insp ? "Cars on Saaz" : "Saaz certified cars") + "</h1><p>" +
        (mixed && !insp ? "Each car shows whether a Saaz certified garage has inspected it. Not inspected? You can buy it as it is, or ask for a Saaz inspection first."
          : "Every car here was inspected in person by a Saaz certified garage.") + "</p></div>" +
      "<form id='flt' class='filters' data-ref='filter-panel'>" + (opts.statusSelect ? "<label class='wide'>Status" + opts.statusSelect + "</label>" : "") + searchFields(rows, make, body, max) +
      (mixed || insp ? "<label class='inline'><input type='checkbox' name='insp' value='1'" + (insp ? " checked" : "") + "> Inspected only</label>" : "") +
      (S.signedIn() && !opts.admin ? "<label class='inline'><input type='checkbox' name='saved' value='1'" + (saved ? " checked" : "") + "> Saved only</label>" : "") +
      "<button class='btn go'>Show cars</button></form>" +
      "<p class='count'>" + shown.length + " car" + (shown.length === 1 ? "" : "s") + (pages > 1 ? " · page " + page + " of " + pages : "") +
        (model ? " · " + esc(make + " " + model) + " <a href='" + route + "'>clear</a>" : "") + "</p>" +
      (slice.length ? "<div class='cars' data-ref='results-grid'>" + slice.map(function (l) { return card(l, opts.cardOpts ? opts.cardOpts(l) : null); }).join("") + "</div>" + pager(route, q, page, pages)
        : "<div class='empty' data-ref='no-cars'><b>" + (rows.length ? "No cars match these filters" : "No cars listed yet") + "</b><span>" +
          (rows.length ? "<a class='btn text' href='" + route + "'>Clear the filters</a>" + (opts.admin ? "" : " <a class='btn text' href='#/guide?for=buy' data-ref='nomatch-guide'>Not sure what to look for? Let Saaz guide you</a>") : "Cars appear here once they pass a Saaz inspection. <a class='btn text' href='#/sell'>Sell your car on Saaz</a>") + "</span></div>");
    return { html: html, wire: function () {
      S.$("#flt").onsubmit = function (e) { e.preventDefault(); goSearch(e.target, route); };
    } };
  };

  // ---------- shared reads and prefetch (5 Nov 2026) ----------
  // The car list and a car's public facts are kept for 20 seconds (S.cached in app-core.js). A finger landing on a car or on
  // Buy cars starts loading it before the tap ends; a mouse resting on it for 80 ms does the same. Per-person parts (your
  // saves, your offers) and views are never cached or prefetched.
  var TTL = 20000;
  S.browseData = function () { return S.cached("browse", TTL, function () { return S.rpc("browse_listings", { p_country: "UG" }); }); };
  S.carData = function (ref) {
    return S.cached("car:" + ref + ":" + (S.me().id || "visitor"), TTL, function () {
      return S.q(S.db.from("listings").select("*").eq("ref", ref).limit(1)).then(function (rows) {
        var l = rows[0]; if (!l) return { l: null };
        return Promise.all([
          S.rpc("listing_stats", { p_listing: l.id }),
          l.current_review_id ? S.q(S.db.from("reviews").select("verdict,score,verify_code,valid_until,garage_name,issued_at,doc_no,status,checks").eq("id", l.current_review_id)) : []
        ]).then(function (x) { return { l: l, stats: x[0], review: x[1] }; });
      });
    });
  };
  function prefetch(a) {
    if (!S.db || S.inAdmin()) return;
    var h = a.getAttribute("href") || "", c = /^#\/car\/([A-Z0-9-]+)$/.exec(h);
    if (c) S.carData(c[1]).catch(function () {});
    else if (h === "#/browse" || h === "#/") S.browseData().catch(function () {});
  }
  var near = function (e) { var a = e.target.closest && e.target.closest("a[href^='#/']"); return a; };
  document.addEventListener("pointerdown", function (e) { var a = near(e); if (a) prefetch(a); }, { passive: true, capture: true });
  document.addEventListener("touchstart", function (e) { var a = near(e); if (a) prefetch(a); }, { passive: true, capture: true });
  var hoverT;
  document.addEventListener("mouseover", function (e) { var a = near(e); clearTimeout(hoverT); if (a) hoverT = setTimeout(function () { prefetch(a); }, 80); }, { passive: true });

  S.route("/browse", function (v, m, q) {
    var asAdmin = S.inAdmin();
    return (asAdmin ? S.rpc("admin_listings", { p_status: "" }) : S.browseData()).then(function (rows) {
      var pg = S.listingsPage(rows || [], q, asAdmin ? { admin: true, cardOpts: S.adminCardOpts } : null);
      v.innerHTML = (asAdmin ? ADMIN_NOTE : "") + (asAdmin ? pg.html : pg.html.replace("<form id='flt'", askHtml() + "<form id='flt'")); pg.wire();
      if (!asAdmin) wireAsk(q.get("ask") === "1");
    });
  });

  // ---------- Ask Saaz (part 28, BA-0020, 7 Nov 2026) ----------
  // The buyer writes (or speaks, with the phone keyboard's microphone) what they want. The Edge Function ask-saaz has a
  // Claude model turn it into filters; the database finds the cars. Follow-ups refine the last search. Nothing matches:
  // cars like it, said plainly. Still not right: ask Saaz to import it. The conversation lasts while the page is open.
  var ask = { turns: [], history: [], filters: null, busy: false };
  function askHtml() {
    return "<section class='ask' data-ref='ask-saaz' aria-label='Ask Saaz'><form id='askf' class='askbar'><label for='askq' class='sr'>Describe the car you want</label>" +
      "<input id='askq' name='q' maxlength='500' autocomplete='off' enterkeyhint='search' placeholder='Describe the car you want' aria-describedby='askhint'>" +
      "<button class='btn'>Ask</button></form><p class='note' id='askhint'>Ask Saaz in your own words, for example: family SUV under 60m, automatic. On a phone you can speak it with the keyboard's microphone.</p><div id='askthread' class='askthread' aria-live='polite'>" + ask.turns.map(turnHtml).join("") + "</div></section>";
  }
  function money(n) { return "UGX " + (n >= 1e6 ? (Math.round(n / 1e5) / 10) + "m" : Number(n).toLocaleString("en-US")); }
  function turnHtml(t, i) {
    var out = "<div class='askturn' data-i='" + i + "'><p class='ask-you'>" + esc(t.you) + "</p>";
    if (t.wait) return out + "<p class='ask-wait'>Looking<span>.</span><span>.</span><span>.</span></p></div>";
    var r = t.res || {};
    if (r.error) return out + "<p class='ask-say'>" + esc(r.error) + "</p></div>";
    if (r.configured === false || r.off) return out + "<p class='ask-say'>Ask Saaz isn't switched on yet. Use the filters below.</p></div>";
    out += "<p class='ask-say'>" + esc(r.reply || "") + "</p>" + (r.understood && r.understood.length ? "<p class='ask-tags'>" + r.understood.map(esc).join(" · ") + "</p>" : "");
    var cars = r.cars || [], shown = t.more ? cars : cars.slice(0, 6);
    if (!cars.length) out += "<p class='ask-say'><b>Nothing like it is on Saaz yet.</b></p>";
    else {
      out += "<p class='ask-count'>" + (r.similar ? "Nothing on Saaz matches exactly. " + r.total + " similar car" + (r.total === 1 ? "" : "s") + ":" : r.total + " car" + (r.total === 1 ? "" : "s") + " match" + (r.total === 1 ? "es" : "") + ":") + "</p>" +
        "<div class='cars'>" + shown.map(function (l) { return card(l); }).join("") + "</div>" +
        (cars.length > shown.length ? "<button type='button' class='btn text' data-more='" + i + "'>Show " + (cars.length - shown.length) + " more</button>" : "") +
        (r.total > cars.length ? "<p class='note'>Showing the first " + cars.length + ". Say more to narrow it down.</p>" : "");
    }
    if (r.similar || !cars.length) out += t.imported ? "<p class='ask-say'>Saaz has your import request and will call you.</p>"
      : "<p class='ask-import'>Not what you want? " + (S.signedIn() ? "<button type='button' class='btn text' data-import='" + i + "'>Ask Saaz to import it</button>"
        : "<a class='btn text' href='#/signin' data-after>Sign in to ask Saaz to import it</a>") + "</p>";
    return out + "</div>";
  }
  function drawAsk() { var th = S.$("#askthread"); if (th) th.innerHTML = ask.turns.map(turnHtml).join(""); }
  function askCall(msg) {
    return S.db.functions.invoke("ask-saaz", { body: { message: msg, history: ask.history.slice(-6), filters: ask.filters } }).then(function (r) {
      if (!r.error) return r.data;
      var ctx = r.error.context;
      if (ctx && ctx.status === 404) return { configured: false };   // the Edge Function isn't deployed yet
      return (ctx && ctx.json ? ctx.json().catch(function () { return {}; }) : Promise.resolve({})).then(function (b) { return { error: (b && b.error) || "Ask Saaz couldn't answer just now. Use the filters below." }; });
    }, function () { return { error: "Couldn't reach Saaz. Check your connection and try again." }; });
  }
  function wireAsk(focus) {
    var f = S.$("#askf"); if (!f) return;
    if (focus) S.$("#askq").focus();
    f.onsubmit = function (e) {
      e.preventDefault(); var msg = S.$("#askq").value.trim(); if (msg.length < 2 || ask.busy) return;
      ask.busy = true; var t = { you: msg, wait: true }; ask.turns.push(t); S.$("#askq").value = ""; drawAsk();
      askCall(msg).then(function (res) {
        t.wait = false; t.res = res; ask.busy = false;
        if (res && res.reply != null) { ask.history.push({ role: "user", text: msg }, { role: "assistant", text: res.reply }); ask.filters = res.filters || null; }
        drawAsk();
        var last = S.$("#askthread .askturn:last-child"); if (last && last.scrollIntoView) last.scrollIntoView({ block: "nearest" });
      });
    };
    S.$("#askthread").onclick = function (e) {
      var b = e.target.closest("[data-more],[data-import]"); if (!b) return;
      if (b.dataset.more) { ask.turns[+b.dataset.more].more = true; drawAsk(); return; }
      var t = ask.turns[+b.dataset.import];
      var wanted = ask.turns.filter(function (x) { return x.res && !x.res.error; }).map(function (x) { return x.you; }).join(". ");
      S.act(b, function () { return S.rpc("request_import", { p: { wanted: wanted, filters: (t.res && t.res.filters) || {} } }); }, "Sent. Saaz will call you about importing it.")
        .then(function (id) { if (id) { t.imported = true; drawAsk(); } });
    };
  }
  S.askState = ask;   // for tests

  // 29 Oct 2026: quick searches under the home search. Each is a shortcut into the same filters, built from the cars there are:
  // the two most common bodies, then two price ceilings (UGX 40m and 80m, chosen by Saaz, edit here) shown only if they narrow the list.
  var QUICK_PRICES = [40000000, 80000000];
  function quick(rows) {
    var n = {}, out = [];
    rows.forEach(function (l) { if (l.body) n[l.body] = (n[l.body] || 0) + 1; });
    Object.keys(n).sort(function (a, b) { return n[b] - n[a] || (a < b ? -1 : 1); }).slice(0, 2).forEach(function (b) {
      if (n[b] < rows.length) out.push("<a class='btn text' href='#/browse?body=" + encodeURIComponent(b) + "'>" + esc(b) + "</a>");
    });
    QUICK_PRICES.forEach(function (m) {
      var c = rows.filter(function (l) { return l.price <= m; }).length;
      if (c && c < rows.length) out.push("<a class='btn text' href='#/browse?max=" + m + "'>Under UGX " + (m / 1000000) + "m</a>");
    });
    out.push("<a class='btn text' href='#/browse?ask=1'>Describe it to Ask Saaz</a>");   // part 28
    return "<nav class='quick' data-ref='quick-search' aria-label='Quick search'><span>Quick search</span>" + out.join("") + "</nav>";
  }
  // ---------- On Saaz now (9 Nov 2026, James: "use the space below" on Sign in) ----------
  // Three columns under the form, all from what is on Saaz today, nothing written in: certified garages, the latest inspection
  // reports on cars for sale, and quick finds into Buy cars. Saaz has no buyer reviews, so "reviews" are the garages' inspection
  // reports (verdict and score as issued). A column with nothing to show is left out; with nothing at all the band stays hidden.
  var VERDICT = { pass: "Pass", conditional: "Pass with advice", fail: "Fail" };
  S.fillTrustBand = function (el) {
    if (!el || !S.db) return;
    var garages = S.cached("garages-certified", 300000, function () {
      return S.q(S.db.from("garages").select("name,region,years,specialties,certified_at").eq("status", "certified").order("certified_at", { ascending: true }).limit(20));
    }).catch(function () { return []; });
    Promise.all([S.browseData().catch(function () { return []; }), garages]).then(function (r) {
      if (!el.isConnected) return;
      var rows = r[0] || [], gs = r[1] || [], cols = [];
      var current = function (l) { var v = l.review; return !!(v && v.verdict && (!v.valid_until || v.valid_until >= S.today())); };
      var reports = {}; rows.filter(current).forEach(function (l) { var g = l.review.garage; if (g) reports[g] = (reports[g] || 0) + 1; });
      if (gs.length) {
        gs = gs.slice().sort(function (a, b) { return (reports[b.name] || 0) - (reports[a.name] || 0); }).slice(0, 3);
        cols.push("<div data-ref='band-garages'><h2>Trusted garages</h2><ul class='bandlist'>" + gs.map(function (g) {
          var bits = [g.region, g.years ? g.years + " years" : "", (g.specialties || []).slice(0, 2).join(", ")].filter(Boolean).join(" · ");
          return "<li><b>" + esc(g.name) + "</b><span>" + esc(bits) + "</span>" + (reports[g.name] ? "<span>" + reports[g.name] + " report" + (reports[g.name] === 1 ? "" : "s") + " on cars for sale</span>" : "") + "</li>";
        }).join("") + "</ul><a class='btn text' href='" + S.site + "garages/'>How garages are certified</a></div>");
      }
      var insp = rows.filter(current).slice(0, 3);
      if (insp.length) cols.push("<div data-ref='band-reports'><h2>Latest inspection reports</h2><ul class='bandlist'>" + insp.map(function (l) {
        var v = l.review;
        return "<li><a href='#/car/" + esc(l.ref) + "'><b>" + esc(S.name(l)) + "</b><span><span class='state'>" + esc(VERDICT[v.verdict] || v.verdict) + "</span>" +
          (v.score != null ? " · " + v.score + "/100" : "") + (v.garage ? " · " + esc(v.garage) : "") + "</span></a></li>";
      }).join("") + "</ul><a class='btn text' href='#/verify'>Check a report is real</a></div>");
      if (rows.length) {
        var links = [], body = {}, make = {};
        rows.forEach(function (l) { if (l.body) body[l.body] = (body[l.body] || 0) + 1; if (l.make) make[l.make] = (make[l.make] || 0) + 1; });
        var top = function (o, n) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a] || (a < b ? -1 : 1); }).slice(0, n); };
        top(body, 2).forEach(function (b) { if (body[b] < rows.length) links.push(["#/browse?body=" + encodeURIComponent(b), b, body[b]]); });
        top(make, 2).forEach(function (m) { if (make[m] < rows.length) links.push(["#/browse?make=" + encodeURIComponent(m), m, make[m]]); });
        QUICK_PRICES.forEach(function (m) { var c = rows.filter(function (l) { return l.price <= m; }).length; if (c && c < rows.length) links.push(["#/browse?max=" + m, "Under UGX " + (m / 1000000) + "m", c]); });
        links.push(["#/browse", "All cars for sale", rows.length]);
        cols.push("<div data-ref='band-quick'><h2>Quick finds</h2><ul class='bandlist quickfinds'>" + links.map(function (k) {
          return "<li><a href='" + k[0] + "'><b>" + esc(k[1]) + "</b><span>" + k[2] + "</span></a></li>"; }).join("") + "</ul></div>");
      }
      if (!cols.length) return;
      el.innerHTML = cols.join(""); el.hidden = false;
    });
  };
  // ---------- Explore cars (7 Nov 2026): every body type and every make on one page, so a buyer sees theirs at once ----------
  // Body types are Saaz's own line drawings (the eight types on the listing form). Makes are written out in words: brand logos
  // belong to the car makers and are not used. A make or type with no car on sale today is shown faded and isn't a link.
  var BODY_ICON = {
    "SUV": "M4 21h3a3 3 0 006 0h20a3 3 0 006 0h3v-6l-4-2-5-6H14l-6 5-4 1z",
    "Saloon": "M3 21h4a3 3 0 006 0h20a3 3 0 006 0h4v-4l-6-3-6-5H17l-7 5-7 1z",
    "Hatchback": "M5 21h3a3 3 0 006 0h18a3 3 0 006 0h3v-5l-3-3-4-5H16l-7 5-4 1z",
    "Station wagon": "M3 21h4a3 3 0 006 0h20a3 3 0 006 0h4v-6l-3-1-3-6H16l-7 5-6 1z",
    "Pickup": "M3 21h4a3 3 0 006 0h20a3 3 0 006 0h4v-7H26V8H16l-6 6H3z",
    "Van": "M4 21h3a3 3 0 006 0h20a3 3 0 006 0h4V7H12l-6 6-2 2z",
    "Minibus": "M3 21h4a3 3 0 006 0h20a3 3 0 006 0h4V6H10L4 12l-1 2z",
    "Coupe": "M3 21h4a3 3 0 006 0h20a3 3 0 006 0h4v-4l-5-2-7-5H19l-8 5-8 1z"
  };
  S.BODY_ICON = BODY_ICON;   // the guide's body-type choices use the same drawings (app-guide.js)
  // Makes common in Uganda (assumption, edit here): shown even before a car of that make is listed
  var COMMON_MAKES = ["Toyota", "Nissan", "Subaru", "Mitsubishi", "Mazda", "Honda", "Isuzu", "Suzuki", "Mercedes-Benz", "BMW", "Volkswagen", "Land Rover", "Lexus", "Hyundai", "Kia", "Ford"];
  function exploreHtml(rows) {
    var nb = {}, nm = {};
    rows.forEach(function (l) { if (l.body) nb[l.body] = (nb[l.body] || 0) + 1; if (l.make) nm[l.make] = (nm[l.make] || 0) + 1; });
    var makes = COMMON_MAKES.concat(Object.keys(nm).filter(function (m) { return COMMON_MAKES.indexOf(m) < 0; })).sort(function (a, b) { return a < b ? -1 : 1; });
    function item(href, n, inner, cls) {
      return n ? "<a class='" + cls + "' href='" + href + "'>" + inner + "<small>" + n + "</small></a>" : "<span class='" + cls + " none'>" + inner + "</span>";
    }
    return "<section class='band white explore' data-ref='explore'><div class='wrap'><div class='sechead'><h2>Explore cars</h2></div>" +
      "<h3>By body</h3><div class='bodies' data-ref='browse-by-body'>" + Object.keys(BODY_ICON).map(function (b) {
        return item("#/browse?body=" + encodeURIComponent(b), nb[b], "<svg viewBox='0 0 46 26' aria-hidden='true'><path d='" + BODY_ICON[b] + "'/></svg><span>" + esc(b) + "</span>", "body-type");
      }).join("") + "</div>" +
      "<h3>By make</h3><div class='makes' data-ref='browse-by-make'>" + makes.map(function (m) {
        return item("#/browse?make=" + encodeURIComponent(m), nm[m], "<span>" + esc(m) + "</span>", "make");
      }).join("") + "</div>" +
      "<p class='note'>Faded: none on sale right now. <a href='#/browse?ask=1'>Ask Saaz</a> and Saaz can import it.</p></div></section>";
  }

  // 8 Nov 2026: for people who can't say what they want yet. Someone whose answers Saaz has gets their matches instead.
  function guideInvite() {
    var g = S.state.goals;
    if (g && g.finished_at && g.buying) return "<p class='guide-invite' data-ref='guide-invite'><a href='#/for-you'>See the cars that fit you</a></p>";
    return "<p class='guide-invite' data-ref='guide-invite'>Can't decide which car is right for you? <a href='#/guide?for=buy'>Let Saaz guide you</a></p>";
  }
  // Home: headline, search under it, the latest cars, one trust section. The footer follows on every page.
  S.homePage = function (v) {
    v.className = "home";
    var asAdmin = S.inAdmin();
    // 29 Nov 2026: if the cars can't load, the photo, search and story still show (they need no data); only Latest cars says so, with Try again
    var failed = null;
    return (asAdmin ? S.rpc("admin_listings", { p_status: "" }) : S.browseData()).catch(function (e) { if (e === S.STALE) throw e; failed = e; return []; }).then(function (rows) {
      rows = rows || [];
      var mixed = rows.some(function (l) { return l.status === "live" || l.status === "reserved" ? inspState(l) !== "valid" : false; });   // open marketplace: some cars on sale aren't inspected
      // 29 Oct 2026 (approved design): the car first (Saaz's own photo), the promise in the title face, the search on the picture,
      // the latest cars on white, then why a car on Saaz can be trusted, told with the engine bay. The road video (BA-0006) is kept in
      // assets/video but no longer used here: James approved the photo hero on 29 Oct 2026.
      v.innerHTML = (asAdmin ? "<div class='wrap'>" + ADMIN_NOTE + "</div>" : "") +
        "<section class='hero photo' data-ref='home-hero'><div class='hero-bg' aria-hidden='true'><img src='" + S.site + "assets/img/home-hero-640.webp' srcset='" + S.site + "assets/img/home-hero-640.webp 640w, " + S.site + "assets/img/home-hero-1280.webp 1280w' sizes='(min-width: 1024px) 100vw, 100vw' width='1280' height='960' alt=''></div><div class='wrap'><div>" +
        "<h1 class='display'>Inspected <i>before</i><br>you buy.</h1><p class='lede'>" + (mixed ? "Used cars in Uganda. Each car shows whether a Saaz certified garage has inspected it. Read the report, or ask for a Saaz inspection, then make an offer."
          : "Used cars in Uganda, checked by a certified garage inside Saaz before they are listed. Read the report, then make an offer.") + "</p>" +
        "<form id='hs' class='homesearch' data-ref='home-search' role='search' aria-label='Search cars'>" + searchFields(rows, "", "", 0) + "<button class='btn go'>" + (failed ? "Search cars" : "Search " + rows.length + " car" + (rows.length === 1 ? "" : "s")) + "</button></form>" + quick(rows) + (asAdmin ? "" : guideInvite()) + "</div></div></section>" +
        "<section class='band white' data-ref='latest-cars'><div class='wrap'><div class='sechead'><h2>" + (mixed ? "Latest cars" : "Latest inspected") + "</h2>" + (rows.length ? "<a class='btn text' href='#/browse'>See all " + rows.length + " car" + (rows.length === 1 ? "" : "s") + "</a>" : "") + "</div>" +
        (failed ? S.loadFailed(failed, "Couldn't load the cars") : rows.length ? "<div class='cars' data-rows='2'>" + rows.slice(0, 10).map(function (l) { return card(l, asAdmin ? S.adminCardOpts(l) : null); }).join("") + "</div>"
          : "<div class='empty' data-ref='no-cars'><b>No cars listed yet</b><span>Cars appear here once they pass a Saaz inspection. <a class='btn text' href='#/sell'>Sell your car on Saaz</a></span></div>") +
        "</div></section>" + (asAdmin || failed ? "" : exploreHtml(rows)) +
        "<section class='band white story' data-ref='trust-section'><div class='wrap'><figure class='story-pic'><img src='" + S.site + "assets/img/inspections-640.webp' srcset='" + S.site + "assets/img/inspections-640.webp 640w, " + S.site + "assets/img/inspections-1280.webp 1280w' sizes='(min-width: 1024px) 100vw, 100vw' width='1280' height='960' alt='An engine bay opened for a Saaz inspection'></figure><div>" +
          "<h2>" + (mixed ? "Every Saaz inspection opens the car <i>up</i>." : "Every car is opened up <i>before</i> it is listed.") + "</h2><ol class='steps one'>" +
          "<li><span class='n'>1</span><b>Inspected in person</b><span>A certified garage checks the car inside Saaz: 12 checks, the body panels and the odometer.</span></li>" +
          "<li><span class='n'>2</span><b>A report with a code</b><span>The score and result are on every car. Anyone can confirm a report is real and unchanged.</span></li>" +
          "<li><span class='n'>3</span><b>No money through Saaz</b><span>Make an offer here. Contact details are shared once you and the seller agree.</span></li></ol>" +
          "<p class='paths-light'><a class='btn text' href='#/verify'>Verify a report</a> <a class='btn text' href='#/report/sample'>See a sample report</a></p></div></div></section>";
      S.$("#hs").onsubmit = function (e) { e.preventDefault(); goSearch(e.target, "#/browse"); };
      trimRows(S.$("[data-rows]"));
    });
  };

  // 29 Oct 2026: the checks behind the score, counted from the issued report (pass, advise, fail). Nothing shown if they aren't there.
  function checksLine(c) {
    if (!c || typeof c !== "object") return "";
    var v = Object.keys(c).map(function (k) { return c[k]; }), n = v.length, p = v.filter(function (x) { return x === "pass"; }).length,
        a = v.filter(function (x) { return x === "advise"; }).length, f = v.filter(function (x) { return x === "fail"; }).length;
    if (!n) return "";
    return "<p class='insp-checks'>" + p + " of " + n + " checks passed" + (a ? ". " + a + " advised" : "") + (f ? ". " + f + " failed" : "") + ".</p>";
  }
  // ---------- The story of a Saaz car (part 32, 9 Nov 2026) ----------
  // Saaz's content team films each Saaz car and writes the same story here. Parts of the photo carry hidden areas: no dots are
  // drawn; moving over a part (tapping on a phone) shows what the film says about it, with a link to that moment of the film.
  // Saaz-owned cars only; the database returns nothing for any other car. Areas are stored as shares of the photo, so they
  // stay on the part whatever size the photo is shown at.
  var FILM_SITE = { instagram: "Instagram", youtube: "YouTube", youtu: "YouTube", tiktok: "TikTok", facebook: "Facebook", fb: "Facebook" };
  S.filmSite = function (url) { return FILM_SITE[String(url || "").replace(/^https:\/\/(www\.|m\.)?/, "").split(/[./]/)[0]] || "the film"; };
  S.filmAt = function (url, t) { return /^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//.test(url || "") && t != null ? url + (url.indexOf("?") >= 0 ? "&" : "?") + "t=" + t : url; };
  S.mmss = function (t) { return Math.floor(t / 60) + ":" + ("0" + (t % 60)).slice(-2); };
  S.mountStory = function (v, l, story) {
    var main = S.$(".gallery .main", v), img = S.$("#mainphoto", v);
    if (!story || !l.saaz_owned || !main || !img || !(story.points || []).length && !story.video_url) return function () {};
    var pts = [], layer = document.createElement("div"), cap = document.createElement("div"), touch = window.matchMedia && matchMedia("(hover: none)").matches;
    layer.className = "cs-areas"; cap.className = "cs-cap"; cap.hidden = true; cap.setAttribute("role", "status");
    main.classList.add("cs-on"); main.appendChild(layer); main.appendChild(cap);
    var hint = document.createElement("p"); hint.className = "cs-hint"; hint.setAttribute("data-ref", "story-hint");
    S.$(".gallery", v).appendChild(hint);
    var box = function () {   // where the photo really sits in its 4:3 frame (it fills the frame, centred)
      var bw = main.clientWidth, bh = main.clientHeight, nw = img.naturalWidth || 4, nh = img.naturalHeight || 3, k = Math.max(bw / nw, bh / nh);
      return { w: nw * k, h: nh * k, x: (bw - nw * k) / 2, y: (bh - nh * k) / 2, bw: bw, bh: bh };
    };
    var place = function () {
      var b = box();
      S.$$(".cs-area", layer).forEach(function (a) { var p = pts[+a.dataset.k];
        a.style.left = (b.x + p.x * b.w) + "px"; a.style.top = (b.y + p.y * b.h) + "px"; a.style.width = (p.w * b.w) + "px"; a.style.height = (p.h * b.h) + "px"; });
    };
    var hide = function () { cap.hidden = true; S.$$(".cs-area", layer).forEach(function (a) { a.removeAttribute("aria-expanded"); }); };
    var show = function (a) {
      var p = pts[+a.dataset.k], b = box(), url = S.filmAt(story.video_url, p.video_at);
      S.$$(".cs-area", layer).forEach(function (x) { if (x !== a) x.removeAttribute("aria-expanded"); }); a.setAttribute("aria-expanded", "true");
      cap.innerHTML = "<b>" + esc(p.title) + "</b>" + (p.body ? "<span>" + esc(p.body) + "</span>" : "") +
        (url ? "<a href='" + esc(url) + "' target='_blank' rel='noopener'>Watch it in the film" + (p.video_at != null ? " at " + S.mmss(p.video_at) : "") + "</a>" : "");
      cap.hidden = false;
      if (b.bw < 520) {   // phone: across the photo, at the end away from the part, so the part stays in view
        var low = b.y + (p.y + p.h / 2) * b.h > b.bh / 2;
        cap.style.left = "8px"; cap.style.right = "8px"; cap.style.width = "auto"; cap.style.top = low ? "8px" : "auto"; cap.style.bottom = low ? "auto" : "8px"; return;
      }
      var ax = b.x + (p.x + p.w / 2) * b.w, ay = b.y + p.y * b.h, cw = Math.min(300, b.bw - 16);
      cap.style.right = "auto"; cap.style.bottom = "auto"; cap.style.width = cw + "px";
      cap.style.left = Math.max(8, Math.min(ax < b.bw / 2 ? b.x + (p.x + p.w) * b.w + 12 : b.x + p.x * b.w - cw - 12, b.bw - cw - 8)) + "px";
      cap.style.top = Math.max(8, Math.min(ay, b.bh - cap.offsetHeight - 8)) + "px";
    };
    var draw = function (i) {
      hide(); var photo = (l.photos || [])[i];
      pts = (story.points || []).filter(function (p) { return p.photo === photo; });
      layer.innerHTML = pts.map(function (p, k) { return "<button type='button' class='cs-area' data-k='" + k + "' aria-label='" + esc(p.title) + "'></button>"; }).join("");
      S.$$(".cs-area", layer).forEach(function (a) {
        if (!touch) { a.onmouseenter = function () { show(a); }; a.onmouseleave = hide; }
        a.onfocus = function () { if (a.matches(":focus-visible")) show(a); }; a.onblur = hide;   // keyboard; a tap's focus would undo its own click
        a.onclick = function (e) { e.stopPropagation(); a.getAttribute("aria-expanded") === "true" ? hide() : show(a); };
      });
      var any = (story.points || []).length;
      hint.textContent = pts.length ? (touch ? "Tap any part of the car to read about it." : "Move over any part of the car to read about it.")
        : any ? "This photo has no story. Other photos of this car do." : "";
      hint.hidden = !hint.textContent;
      if (img.complete && img.naturalWidth) place(); else img.addEventListener("load", place, { once: true });
    };
    if (window.ResizeObserver) new ResizeObserver(place).observe(main); else window.addEventListener("resize", place);
    document.addEventListener("click", function (e) { if (!main.contains(e.target)) hide(); });
    // the film, at the top of the details
    var det = S.$("[data-ref=car-details]", v);
    if (det && (story.headline || story.intro || story.video_url)) det.insertAdjacentHTML("afterbegin", "<div class='cs-film' data-ref='car-film'><h2>" + esc(story.headline || "The film") + "</h2>" +
      (story.intro ? "<p>" + esc(story.intro) + "</p>" : "") + (story.video_url ? "<a class='btn' href='" + esc(story.video_url) + "' target='_blank' rel='noopener'>Watch the film on " + S.filmSite(story.video_url) + "</a>" : "") +
      "<p class='note'>Filmed and written by Saaz for the cars Saaz sells.</p></div>");
    draw(0);
    return draw;
  };
  S.route("/car/([A-Z0-9-]+)", function (v, m) {
    var ref = m[0];
    return S.carData(ref).then(function (cd) {
      var l = cd.l;
      if (!l) { v.innerHTML = "<div class='empty'><b>Car not found</b><span>It may have been withdrawn. <a href='#/browse'>Browse cars</a></span></div>"; return; }
      if (!S.isAdmin()) S.rpc("record_view", { p_listing: l.id, p_device: S.device() }).catch(function () {});  // Saaz staff looking don't count as demand
      return Promise.all([
        cd.stats,
        cd.review,
        S.signedIn() ? S.q(S.db.from("saves").select("listing_id").eq("listing_id", l.id).eq("user_id", S.me().id)) : [],
        S.signedIn() ? S.q(S.db.from("deals").select("id,status,amount").eq("listing_id", l.id).eq("buyer_id", S.me().id).in("status", ["negotiating", "agreed", "on_hold"])) : [],
        S.market(), S.rpc("car_history", { p_listing: l.id }).catch(function () { return []; })
      ]).then(function (res) {
        var st = res[0] || {}, r = res[1][0], saved = res[2].length > 0, open = res[3][0], mine = l.seller_id === S.me().id, mk = res[4] || {}, hist = res[5] || [];
        var expired = r && r.valid_until && r.valid_until < S.today(), onSale = l.status === "live" || l.status === "reserved";
        // Open marketplace (part 26): a buyer may ask for a Saaz inspection of a car with none, or whose inspection expired
        var ask = "";
        if (onSale && !mine && !S.inAdmin() && (!r || expired)) {
          if (st.inspection_requested) ask = "<p class='box' data-ref='inspection-booked'>A Saaz inspection of this car is on its way. The report shows here when it is issued.</p>";
          else if (mk.open_market) ask = S.signedIn() ? "<div class='box' data-ref='ask-inspection'><b>Want it checked first?</b><p>Ask for a Saaz inspection. A Saaz certified garage books it with the seller and you pay the garage directly. The report shows here for everyone.</p><button class='btn ghost wide' id='askinsp'>Ask for a Saaz inspection</button></div>"
            : "<a class='btn ghost wide' href='#/signin' data-after>Sign in to ask for a Saaz inspection</a>";
        }
        var ph = (l.photos || []).map(function (p) { return S.photo(p); });
        var gallery = "<div class='gallery' data-ref='car-gallery'><div class='main'>" + (ph[0] ? "<img id='mainphoto' src='" + esc(ph[0]) + "' alt='Photo 1 of " + ph.length + "' decoding='async'>" : "<div class='car-photo'></div>") + "</div>" +
          (ph.length > 1 ? "<div class='shots'>" + ph.map(function (u, i) { return "<button type='button' data-i='" + i + "'" + (i ? "" : " aria-current='true'") + " aria-label='Show photo " + (i + 1) + "'><img src='" + esc(u) + "' alt='' loading='lazy' decoding='async'></button>"; }).join("") + "</div>" : "") + "</div>";
        var buy = "", asAdmin = S.inAdmin();
        if (asAdmin) {
          buy = "<p class='box'>You're viewing as admin, so offers and saves are off here. <a href='#/admin/car/" + l.id + "'>Manage this car in Admin</a></p>";
          var ex = S.$("#viewas-extra"); if (ex) ex.innerHTML = "<a class='back' href='#/admin/car/" + l.id + "'>Manage this car</a>";
        } else if (l.status === "live" && !mine) {
          if (!S.signedIn()) buy = "<a class='btn wide' href='#/signin' data-after>Sign in to make an offer</a>";
          else if (open) buy = "<a class='btn wide' href='#/deals/" + open.id + "'>See your offer (" + S.label(open.status) + ")</a>";
          else buy = "<form id='offer' class='stack' data-ref='offer-form'><b>Make an offer</b><label>Your offer (" + l.currency + ")<input name='amount' type='number' inputmode='numeric' required min='1'></label>" +
            "<label class='inline'><input type='checkbox' name='trade_in' value='1'> Includes a trade-in car</label>" +
            "<label>Message (optional)<textarea name='message' rows='2' maxlength='500'></textarea></label><p class='err' id='oerr' role='alert'></p><button class='btn wide'>Send offer</button>" +
            "<p class='note'>No money moves through Saaz. Contact details are shared once you both agree.</p></form>";
        } else if (l.status === "reserved") buy = "<p class='box'>Reserved: a deal is agreed on this car.</p>";
        else if (l.status === "sold") buy = "<p class='box'>Sold.</p>";
        var isPublic = ["live", "reserved", "sold"].indexOf(l.status) >= 0;
        v.innerHTML = (isPublic ? "" : "<p class='box warn preview'><b>Preview: not on the marketplace.</b> Status: " + esc(S.label(l.status)) + ". Buyers can't find or open this car; you see it because you're " + (mine ? "the seller" : "Saaz staff") + "." +
            (S.isAdmin() ? " <a href='#/admin/car/" + l.id + "'>Manage it</a>" : "") + "</p>") +
          "<p class='crumbs'><a href='#/browse'>Cars</a> / " + esc(l.ref) + "</p>" +
          "<div class='listing'>" + gallery + "<aside class='buybox' data-ref='price-panel' aria-label='Price and contact'>" +
          "<h1 class='car-title'>" + esc(S.name(l)) + "</h1><p class='car-sub'>" + S.km(l.mileage) + " · " + esc(l.fuel) + " · " + esc(l.gearbox) + " · " + esc(l.body) + "</p>" +
          "<p class='car-bigprice'>" + S.money(l.currency, l.price) + "</p><p class='car-area'>" + esc(l.region) + ", " + S.COUNTRY[l.country] + (l.saaz_owned ? " · Sold by Saaz" : "") + "</p>" +
          (r ? "<div class='insp-card' data-ref='inspection-card'><div class='insp-head'><span class='insp-score'><b>" + r.score + "</b>/100</span>" +
            "<span class='insp-verdict" + (r.verdict === "pass" ? "" : " att") + "'>" + esc(S.label(r.verdict)) + "</span></div>" + checksLine(r.checks) +
            "<p>Inspected in person by " + esc(r.garage_name) + " on " + S.day(r.issued_at) + ". " + (expired ? "<b class='bad'>Expired " + S.day(r.valid_until) + ".</b>" : "Valid until " + S.day(r.valid_until) + ".") + " Report " + esc(r.doc_no) + ".</p>" +
            "<a class='btn text' href='#/report/" + esc(r.verify_code) + "'>Read the inspection report</a></div>"
            : onSale ? "<div class='insp-card none' data-ref='inspection-card'><div class='insp-head'><span class='insp-verdict att'>Not inspected</span></div><p>No Saaz certified garage has inspected this car yet. You can buy it as it is, or ask for a Saaz inspection.</p></div>" : "") +
          ask + buy +
          (S.signedIn() && !mine && !asAdmin ? "<button class='btn ghost wide' id='save'>" + (saved ? "Saved" : "Save this car") + "</button>" : "") +
          (mine ? "<a class='btn ghost wide' href='#/my/cars/" + l.id + "'>Manage this car</a>" : "") +
          "<div class='demand'><span><b>" + st.views_7d + "</b> views this week</span><span><b>" + st.saves + "</b> saves</span><span><b>" + st.offers + "</b> offers so far</span></div></aside>" +
          "<div class='details' data-ref='car-details'><div><h2>Details</h2><dl class='specs'>" + [["Year", l.year], ["Mileage", S.km(l.mileage)], ["Fuel", l.fuel], ["Gearbox", l.gearbox], ["Body", l.body], ["Colour", l.colour], ["Engine", l.engine], ["Plate", l.plate], ["Saaz ref", l.ref]]
            .filter(function (x) { return x[1]; }).map(function (x) { return "<div><dt>" + x[0] + "</dt><dd>" + esc(x[1]) + "</dd></div>"; }).join("") + "</dl></div>" +
          "<div><h2>From the seller</h2><p class='pre'>" + esc(l.description) + "</p></div>" +
          (hist.length ? "<div data-ref='inspection-history'><h2>Every Saaz inspection of this car</h2><ul class='timeline'>" + hist.map(function (h) {
            return "<li><small>" + S.day(h.issued_at) + "</small> <b" + (h.verdict === "pass" ? "" : " class='bad'") + ">" + esc(S.label(h.verdict)) + ", " + h.score + "/100</b> · " + esc(h.scope_name) + " · " + esc(h.garage) +
              (h.replaced ? " · replaced by a newer report" : h.current ? "" : " · from an earlier listing") + (h.odometer_flag ? " · <span class='bad'>odometer flag</span>" : "") +
              (h.saaz_stance === "object" ? " · <span class='bad'>Saaz objected</span>" : "") + " <a href='#/report/" + esc(h.verify_code) + "'>Report</a></li>";
          }).join("") + "</ul><p class='note'>Every report stays on the car, pass or fail.</p></div>" : "") + "</div></div>";
        S.$$(".shots button", v).forEach(function (b) {
          b.onclick = function () {
            var i = +b.dataset.i, mp = S.$("#mainphoto"); mp.src = ph[i]; mp.alt = "Photo " + (i + 1) + " of " + ph.length;
            S.$$(".shots button", v).forEach(function (x) { x.removeAttribute("aria-current"); }); b.setAttribute("aria-current", "true");
            if (storyAt) storyAt(i);
          };
        });
        var storyAt = null;
        if (l.saaz_owned) S.rpc("car_story", { p_listing: l.id }).then(function (story) { if (v.isConnected) storyAt = S.mountStory(v, l, story); }).catch(function () {});
        var ai = S.$("#askinsp"); if (ai) ai.onclick = function () { S.act(ai, function () { return S.rpc("buyer_request_inspection", { p_listing: l.id }); }, function (x) { return "Asked. Inspection " + x.inspection_id + ": Saaz is bringing in a certified garage. We'll tell you which, and its number."; }); };
        var sv = S.$("#save"); if (sv) sv.onclick = function () { S.act(sv, function () { return S.rpc("toggle_save", { p_listing: l.id }); }, function (on) { return on ? "Saved." : "Removed from saved."; }); };
        var of = S.$("#offer");
        if (of) of.onsubmit = function (e) {
          e.preventDefault(); var f = S.form(of), b = of.querySelector("button"); b.disabled = true;
          S.rpc("make_offer", { p_listing: l.id, p_amount: +f.amount, p_trade_in: !!f.trade_in, p_message: f.message || "" }).then(function (res2) {
            if (res2.status === "auto_rejected") { S.$("#oerr").textContent = res2.message; b.disabled = false; return; }
            S.toast("Offer sent."); S.go("#/deals/" + res2.deal);
          }).catch(function (e2) { S.$("#oerr").textContent = S.friendly(e2); b.disabled = false; });
        };
      });
    });
  });

  S.sellingTable = function (rows, cur) {
    if (!rows.length) return "<div class='empty'><b>No sales yet</b><span>This fills in as cars sell on Saaz.</span></div>";
    return "<div class='tablewrap'><table class='tbl'><thead><tr><th>Model</th><th>Median days to sell</th><th>Sold, 90 days</th><th>Live now</th><th>Views a day per listing</th><th>Offers per listing</th><th>Typical agreed price</th></tr></thead><tbody>" +
      rows.map(function (r) {
        return "<tr><td><b>" + esc(r.make + " " + r.model) + "</b>" + (r.selling_fast ? " <span class='chip s-live'>Selling fast</span>" : "") + (r.hint_only ? " <small class='hint'>hint, not a trend</small>" : "") + "</td>" +
          "<td>" + (r.median_days == null ? "–" : r.median_days) + "</td><td>" + r.sold_90d + "</td><td>" + r.live_now + "</td><td>" + (r.views_per_day == null ? "–" : r.views_per_day) + "</td>" +
          "<td>" + (r.offers_per_listing == null ? "–" : r.offers_per_listing) + "</td><td>" + (r.typical_price ? S.money(r.currency, r.typical_price) : "–") + "</td></tr>";
      }).join("") + "</tbody></table></div>";
  };
  S.route("/selling", function (v, m, q) {
    var country = "UG";
    return S.rpc("whats_selling", { p_country: country }).then(function (rows) {
      v.innerHTML = "<div class='pagehead'><h1>What's selling</h1><p class='lead'>Sales on Saaz in Uganda in the last 90 days. Selling fast means 2 or more sold with a median of 14 days or less.</p></div>" +
        
        S.sellingTable(rows) + "<p class='note'>Models with fewer than 5 listings are marked as a hint, not a trend.</p>";
    });
  });

  S.route("/verify", function (v, m, q) {
    v.innerHTML = "<div class='narrow' data-side='verify'><h1>Verify a Saaz inspection</h1><p class='lead'>Type the code printed on the report, or scan its QR code. Want to see what a report contains? <a href='#/report/sample'>Open the sample report</a>.</p>" +
      "<form id='f' class='check light'><label for='code'>Verification code</label><input id='code' name='code' placeholder='XXXX-XXXX-XXXX' autocapitalize='characters' required value='" + esc(q.get("code") || "") + "'><button>Verify</button></form><div id='out' data-out aria-live='polite'></div></div>";
    function run(code) {
      S.rpc("verify_review", { p_code: code }).then(function (r) {
        var out = S.$("#out");
        if (!r.genuine) { out.innerHTML = "<div class='verdict bad'><b>Not genuine</b><span>" + esc(r.message) + "</span></div>"; return; }
        out.innerHTML = "<div class='verdict " + (r.intact ? "good" : "bad") + "'><b>" + (r.intact ? "Genuine Saaz inspection" : "Warning: this record was changed after it was issued") + "</b>" +
          "<span>Status: " + esc(S.label(r.status)) + "</span></div><p>This is what the report should say:</p><dl class='specs'>" +
          [["Inspection ID", r.doc_no + " v" + r.version], ["Car", r.year + " " + r.make + " " + r.model], ["VIN", r.vin], ["Plate", r.plate], ["Verdict", S.label(r.verdict) + ", " + r.score + "/100"],
           ["Odometer", S.km(r.odometer)], ["Issued", S.when(r.issued_at)], ["Valid until", S.day(r.valid_until)], ["Garage", r.garage], ["Inspected by", r.member]]
            .map(function (x) { return "<div><dt>" + x[0] + "</dt><dd>" + esc(x[1]) + "</dd></div>"; }).join("") + "</dl>" +
            (r.opinions && r.opinions.length ? "<h2>What Saaz said about this report</h2>" + S.opinionsHtml(r.opinions) : "") + "<a class='btn' href='#/report/" + esc(code.toUpperCase()) + "'>Open the report</a>";
      }).catch(function (e) { S.$("#out").innerHTML = "<p class='err'>" + esc(S.friendly(e)) + "</p>"; });
    }
    S.$("#f").onsubmit = function (e) { e.preventDefault(); run(S.form(e.target).code); };
    if (q.get("code")) run(q.get("code"));
  });

  // ----- The report document -----
  var CHECKS = [["engine", "Engine"], ["gearbox", "Gearbox and clutch"], ["brakes", "Brakes", 1], ["steering", "Steering and suspension", 1], ["tyres", "Tyres"], ["electrics", "Electrics and lights"],
    ["body", "Body and paint"], ["chassis", "Chassis and rust"], ["interior", "Interior and AC"], ["test_drive", "Test drive"], ["odometer", "Odometer consistent", 1], ["vin", "VIN matches logbook and car", 1]];
  var PANELS = [["front_bumper", "Front bumper"], ["bonnet", "Bonnet"], ["left_front", "Left front"], ["right_front", "Right front"], ["roof", "Roof"], ["left_rear", "Left rear"], ["right_rear", "Right rear"], ["boot", "Boot"], ["rear_bumper", "Rear bumper"]];
  var MARKS = ["none", "scratch", "dent", "repaint", "damage"];
  S.CHECKS = CHECKS; S.PANELS = PANELS; S.MARKS = MARKS;
  S.markColour = { none: "#E8F3EC", scratch: "#FFF4CC", dent: "#FFE0B8", repaint: "#DCE8FF", damage: "#FFD2D2" };

  // Top view of a car: 9 panels. Used by the report and the review editor.
  S.bodyMap = function (panels, editable) {
    var box = { front_bumper: [60, 6, 80, 22], bonnet: [52, 30, 96, 58], left_front: [20, 30, 30, 70], right_front: [150, 30, 30, 70], roof: [52, 92, 96, 92],
      left_rear: [20, 110, 30, 92], right_rear: [150, 110, 30, 92], boot: [52, 188, 96, 42], rear_bumper: [60, 236, 80, 22] };
    return "<svg class='bodymap' viewBox='0 0 200 264' role='group' aria-label='Body map, top view'>" +
      "<rect x='46' y='24' width='108' height='212' rx='30' fill='none' stroke='#9AA6B5' stroke-width='2'/>" +
      PANELS.map(function (p) {
        var b = box[p[0]], mk = (panels && panels[p[0]]) || "none";
        return "<g" + (editable ? " tabindex='0' role='button' data-panel='" + p[0] + "'" : "") + "><title>" + p[1] + ": " + S.label(mk) + "</title>" +
          "<rect x='" + b[0] + "' y='" + b[1] + "' width='" + b[2] + "' height='" + b[3] + "' rx='6' fill='" + S.markColour[mk] + "' stroke='#4A5C6A'/>" +
          (mk !== "none" ? "<text x='" + (b[0] + b[2] / 2) + "' y='" + (b[1] + b[3] / 2 + 4) + "' text-anchor='middle' font-size='10' fill='#06141B'>" + mk.slice(0, 3).toUpperCase() + "</text>" : "") + "</g>";
      }).join("") + "</svg>";
  };

  // Security pattern from the fingerprint: no two reports look the same.
  function rosette(fp) {
    var n = function (i) { return parseInt(fp.substr(i * 2, 2), 16); };
    var petals = 7 + n(0) % 9, rings = 3 + n(1) % 3, out = "";
    for (var k = 0; k < rings; k++) {
      var r1 = 54 - k * 9, amp = 4 + n(2 + k) % 7, ph = n(6 + k) / 255 * Math.PI, d = "";
      for (var a = 0; a <= 360; a += 3) {
        var t = a * Math.PI / 180, r = r1 + amp * Math.sin(petals * t + ph);
        d += (a ? "L" : "M") + (60 + r * Math.cos(t)).toFixed(1) + " " + (60 + r * Math.sin(t)).toFixed(1);
      }
      out += "<path d='" + d + "Z' fill='none' stroke='hsl(" + (n(10 + k) * 1.4) + ",45%,42%)' stroke-width='.6' opacity='.8'/>";
    }
    return "<svg class='rosette' viewBox='0 0 120 120' aria-hidden='true'>" + out + "</svg>";
  }
  function waves(fp) {
    var out = "";
    for (var k = 0; k < 4; k++) {
      var f = 2 + parseInt(fp[k], 16) % 5, ph = parseInt(fp[k + 4], 16) / 16 * Math.PI * 2, d = "";
      for (var x = 0; x <= 600; x += 6) d += (x ? "L" : "M") + x + " " + (10 + 6 * Math.sin(x / 600 * Math.PI * 2 * f + ph)).toFixed(1);
      out += "<path d='" + d + "' fill='none' stroke='hsl(" + (parseInt(fp.substr(8 + k * 2, 2), 16) * 1.4) + ",40%,55%)' stroke-width='.7'/>";
    }
    return "<svg class='waves' viewBox='0 0 600 20' preserveAspectRatio='none' aria-hidden='true'>" + out + "</svg>";
  }
  function qr(el, text) { // QR code from cdnjs; the code is printed beside it either way
    function draw() { try { new window.QRCode(el, { text: text, width: 96, height: 96, correctLevel: window.QRCode.CorrectLevel.M }); } catch (e) {} }
    if (window.QRCode) return draw();
    var s = document.createElement("script"); s.src = S.site + "assets/qrcode.min.js"; s.onload = draw; document.head.appendChild(s);
  }

  // 30 Oct 2026: #/report/sample is a complete sample report for demonstrations, drawn by the same code as real reports.
  // Its data lives only here (SAMPLE_REPORT): nothing is read from or written to the database, and it can't be verified.
  var SAMPLE_REPORT = {
    status: "issued", intact: true, sample: true, scope: null,
    review: { id: "sample", doc_no: "SZR-SAMPLE-000000", version: 1, score: 88, verdict: "conditional", verify_code: "SAMPLE",
      fingerprint: "5aa2c0de1b7e4f39a8d26c51e09f7b3a4c8e2d61f0b9a7c35e1d4b8f2a6c9e07",
      checks: { engine: "pass", gearbox: "pass", brakes: "advise", steering: "pass", tyres: "advise", electrics: "pass", body: "advise",
                chassis: "pass", interior: "pass", test_drive: "pass", odometer: "pass", vin: "pass" },
      panels: { front_bumper: "scratch", bonnet: "none", roof: "none", boot: "none", rear_bumper: "repaint", left_front: "none", left_rear: "dent", right_front: "none", right_rear: "none" },
      odometer: 62400, member_name: "Sample Inspector", member_role: "inspector", member_id: "00000000-sample", garage_name: "Sample Garage (not a real garage)",
      garage_certified_at: "2026-09-01T06:00:00Z", issued_at: "2026-10-28T09:40:00Z", valid_until: "2026-12-27",
      notes: "SAMPLE REPORT. Every value here is invented to show what a full Saaz inspection looks like.\n\n" +
        "Engine: 3.0 V6 petrol starts cleanly from cold, idles steady at 650 rpm. No oil leaks at the rocker covers or sump. Coolant clean, level correct. Diagnostic scan: no stored or pending fault codes.\n" +
        "Gearbox: 9-speed automatic shifts smoothly up and down; no slip or flare on the test drive.\n" +
        "Brakes (advise): front pads about 4 mm, discs lightly lipped. Pedal firm, car stops straight. Replace front pads within 5,000 km.\n" +
        "Steering and suspension: no play at the wheel, no knocks over speed bumps, shock absorbers damp correctly at all four corners.\n" +
        "Tyres (advise): fronts 3.5 mm, rears 5 mm, all four the same brand and size, no sidewall damage. Plan two front tyres within 3 months.\n" +
        "Electrics and lights: all lights, windows, mirrors, central locking and the infotainment screen work. Battery tested at 12.6 V, charging 14.2 V.\n" +
        "Body and paint (advise): light scratch on the front bumper; rear bumper repainted, colour match good; small dent on the left rear door. No sign of filler on the main panels.\n" +
        "Chassis and rust: underbody inspected on a lift. No accident repair to the chassis rails, no structural rust, no fresh welding. Airbags present, no warning light.\n" +
        "Interior and AC: seats, dashboard and headlining in good order. AC blows cold (6 °C at the vent).\n" +
        "Test drive: 12 km mixed town and highway; straight line, no vibration up to 100 km/h.\n" +
        "Odometer: 62,400 km, consistent with wear and the service book.\n" +
        "VIN: matches the logbook and the plate on the car.\n\n" +
        "Summary: a sound car with no structural or mechanical faults. Conditional only because of wear items.\n" +
        "Recommendations: front brake pads within 5,000 km; two front tyres within 3 months; touch up the left rear dent if wanted. Estimated total UGX 1.4m to 1.9m at a partner garage (estimate, not a quote)." },
    listing: { ref: "SZ-SAMPLE", make: "Mercedes-Benz", model: "CLS 400", year: 2016, plate: "UBX 000S (sample)", colour: "Silver", engine: "3.0 V6", fuel: "Petrol" },
    vehicle: { vin: "WDD0000000SAMPLE0", source: "local", first_record_date: "2026-10-27" },
    odometer: [{ at: "2026-10-27T08:00:00Z", km: 62100, source: "seller", flagged: "" }, { at: "2026-10-28T09:40:00Z", km: 62400, source: "inspection", flagged: "" }],
    opinions: [{ at: "2026-10-28T12:00:00Z", stance: "support", reason: "Sample: Saaz checked the photos and the odometer reading and supports this report." }]
  };
  S.route("/report/([A-Za-z0-9-]+)", function (v, m) {
    if (m[0].toLowerCase() === "sample") return Promise.resolve(SAMPLE_REPORT).then(drawReport);
    return S.rpc("review_document", { p_code: m[0] }).then(drawReport);
    function drawReport(d) {
      if (!d) { v.innerHTML = "<div class='empty'><b>No Saaz inspection has this code</b><span><a href='#/verify'>Verify a code</a></span></div>"; return; }
      var r = d.review, l = d.listing, veh = d.vehicle, fp = r.fingerprint || "0".repeat(64);
      var ribbon = d.sample ? "Sample: not a real car" : { issued: "Valid until " + S.day(r.valid_until), superseded: "Superseded", void: "Void", expired: "Expired", draft: "Draft" }[d.status];
      var verifyUrl = location.origin + location.pathname + (d.sample ? "#/report/sample" : "#/verify?code=" + r.verify_code);
      var micro = ("SAAZ REVIEW " + r.doc_no + " " + fp + " ").repeat(6);
      v.innerHTML = "<div class='docbar noprint'>" + (d.sample ? "<span class='samplebar'>Sample report. Every value is invented; it shows what a full Saaz inspection contains.</span>" : "<a href='#/verify?code=" + esc(r.verify_code) + "'>Verify this report</a>") + "<button class='btn small' data-print>Print or save as PDF</button></div>" +
        "<article class='report st-" + esc(d.status) + (d.sample ? " is-sample" : "") + "'>" + (d.sample ? "<div class='watermark' aria-hidden='true'>SAMPLE</div>" : d.status !== "issued" ? "<div class='watermark' aria-hidden='true'>" + esc(ribbon.toUpperCase()) + "</div>" : "") +
        "<div class='ribbon r-" + esc(d.status) + "'>" + esc(ribbon) + "</div>" + waves(fp) +
        "<header class='rhead'><div><img class='replogo' src='" + S.site + "assets/img/brand/saaz-wordmark-black-240.webp' width='120' height='34' alt='Saaz'><h1>Saaz " + (d.scope && d.scope.key !== "general" ? esc(d.scope.name.toLowerCase()) + " " : "") + "inspection report</h1><p>Inspection ID " + esc(r.doc_no) + " · version " + r.version + "</p></div>" +
        "<div class='score'>" + rosette(fp) + "<b>" + r.score + "</b><small>/100</small><span class='stamp v-" + esc(r.verdict) + "'>" + esc(S.label(r.verdict)) + "</span></div></header>" +
        (d.intact ? "" : "<p class='verdict bad'><b>This record no longer matches its fingerprint.</b></p>") +
        "<section><h2>Vehicle and provenance</h2><dl class='specs four'>" + [["VIN", veh.vin], ["Make", l.make], ["Model", l.model], ["Year", l.year], ["Plate", l.plate], ["Colour", l.colour], ["Engine", l.engine], ["Fuel", l.fuel],
          ["Provenance", veh.source === "saaz_import" ? "Saaz import" : "Local, importer unknown"], ["First Saaz record", S.day(veh.first_record_date)], ["Odometer at inspection", S.km(r.odometer)], ["Saaz ref", l.ref]]
          .map(function (x) { return "<div><dt>" + x[0] + "</dt><dd>" + esc(x[1] || "–") + "</dd></div>"; }).join("") + "</dl></section>" +
        "<section class='rgrid'><div><h2>" + (d.scope && d.scope.key !== "general" ? esc(d.scope.name) + ": " + d.scope.checks.length + " checks" : "12-point check") + "</h2><ul class='checks'>" + CHECKS.filter(function (c) { return !d.scope || d.scope.checks.indexOf(c[0]) >= 0; }).map(function (c) {
          var val = (r.checks || {})[c[0]] || "–";
          return "<li><span>" + esc(c[1]) + (c[2] ? " <small>safety</small>" : "") + "</span><b class='m-" + esc(val) + "'>" + esc(S.label(val)) + "</b></li>";
        }).join("") + "</ul></div>" + (d.scope && !d.scope.panels ? "<div><h2>Scope</h2><p>This report covers " + esc(d.scope.name.toLowerCase()) + " only. It is not a full Saaz inspection.</p></div>" : "<div><h2>Body, top view</h2>" + S.bodyMap(r.panels) +
        "<p class='legend'>" + MARKS.map(function (k) { return "<span><i style='background:" + S.markColour[k] + "'></i>" + S.label(k === "none" ? "no marks" : k) + "</span>"; }).join("") + "</p></div>") + "</section>" +
        (r.notes ? "<section><h2>Notes</h2><p class='pre'>" + esc(r.notes) + "</p></section>" : "") +
        "<section><h2>Odometer history</h2><table class='tbl'><thead><tr><th>Date</th><th>Reading</th><th>Source</th><th>Flag</th></tr></thead><tbody>" +
        (d.odometer || []).map(function (o) { return "<tr><td>" + S.day(o.at) + "</td><td>" + S.km(o.km) + "</td><td>" + esc(S.label(o.source)) + "</td><td>" + esc(o.flagged || "") + "</td></tr>"; }).join("") + "</tbody></table></section>" +
        "<section class='sigs'><div><h2>Signed</h2><p><b>" + esc(r.member_name) + "</b>, " + esc(S.label(r.member_role)) + "<br>Member id " + esc(String(r.member_id).slice(0, 8)) + "<br>" + esc(r.garage_name) +
        ", certified " + S.day(r.garage_certified_at) + "<br>Issued while signed in, " + S.when(r.issued_at) + "</p></div>" +
        "<div class='verify'><div id='qr'></div><p>Verification code<br><b class='mono'>" + esc(r.verify_code) + "</b><br><small>Check it at Saaz, Verify.</small></p></div></section>" +
        "<section class='opinions'><h2>What Saaz said about this report</h2><p class='small'>Saaz never changes a garage's report. It can support it or object to it, with a reason; the garage can reply.</p>" + S.opinionsHtml(d.opinions) +
          (d.saaz_stance && (S.state.roles || {}).garage ? "<form id='gr' class='stack noprint'><label>Reply as the garage<textarea name='t' rows='2' minlength='10' required></textarea></label><button class='btn small'>Send reply to Saaz</button></form>" : "") + "</section>" +
        "<footer><p class='mono fp'>Fingerprint " + esc(fp) + "</p><p class='micro' aria-hidden='true'>" + esc(micro) + "</p>" +
        "<p class='small'>A Saaz inspection is made inside the Saaz portal by a signed-in member of a certified garage, on a job arranged through Saaz. The fingerprint is a check value, not a cryptographic signature.</p></footer>" + waves(fp.split("").reverse().join("")) + "</article>";
      qr(S.$("#qr"), verifyUrl);
      var gr = S.$("#gr"); if (gr) gr.onsubmit = function (e) { e.preventDefault(); S.act(gr.querySelector("button"), function () { return S.rpc("garage_reply_opinion", { p_review: r.id, p_text: S.form(gr).t }); }, "Reply sent to Saaz."); };
    }
  });

  // ---------- Track an inspection: lookup, then sign in, then the database decides what this person may see ----------
  // Lookup says only "found" or "not found". Everything about the inspection comes from inspection_access, after sign-in.
  var ID_RE = /^SZR-\d{4}-\d{6}$/i;
  S.route("/track", function (v, m, q) {
    var pre = (q.get("id") || "").toUpperCase();
    v.innerHTML = "<div class='narrow' data-side='track'><h1>Track an inspection</h1><p class='lead'>Enter the inspection ID you were given, for example SZR-2026-000123.</p>" +
      "<form id='tf' class='stack'><label>Inspection ID<input name='id' value='" + esc(pre) + "' autocomplete='off' autocapitalize='characters' required></label><p class='err' id='terr' role='alert'></p><button class='btn wide'>Find the inspection</button></form><div id='tnext' data-out aria-live='polite'></div></div>";
    var tf = S.$("#tf");
    tf.onsubmit = function (e) {
      e.preventDefault(); var id = S.form(tf).id.toUpperCase().replace(/\s+/g, ""), b = tf.querySelector("button"), err = S.$("#terr"); err.textContent = ""; S.$("#tnext").innerHTML = "";
      if (!ID_RE.test(id)) { err.textContent = "That doesn't look like an inspection ID. It looks like SZR-2026-000123."; return; }
      b.disabled = true;
      S.rpc("lookup_inspection", { p_id: id }).then(function (r) {
        b.disabled = false;
        if (!r || !r.found) { err.textContent = "No inspection has this ID. Check it and try again."; return; }
        if (S.signedIn()) return S.go("#/inspection/" + id);
        // Found: sign in as the seller or the garage member it belongs to
        S.$("#tnext").innerHTML = "<section><h2>Inspection found. Sign in to see it.</h2><p class='note'>Only the seller of the car, the garage doing it and Saaz can see an inspection.</p>" +
          "<form id='lf' class='stack'><fieldset class='seg'><legend>I'm the</legend><label><input type='radio' name='as' value='seller' checked><span>Seller</span></label><label><input type='radio' name='as' value='garage'><span>Garage team</span></label></fieldset>" +
          "<label>Email<input name='email' type='email' autocomplete='email' required></label><label>Password<input name='password' type='password' autocomplete='current-password' required></label>" +
          "<p class='err' id='lerr' role='alert'></p><button class='btn wide'>Sign in and open</button></form><p class='note'><a href='#/forgot'>Forgot your password?</a></p></section>";
        var lf = S.$("#lf");
        lf.onsubmit = function (e2) {
          e2.preventDefault(); var f = S.form(lf), lb = lf.querySelector("button"), le = S.$("#lerr"); lb.disabled = true; le.textContent = "";
          S.captcha(lf).then(function (tk) { return S.db.auth.signInWithPassword({ email: f.email, password: f.password, options: { captchaToken: tk } }); }).then(function (x) {
            if (x.error) throw x.error;
            return S.loadRoles();
          }).then(function () {
            if (f.as === "garage") return S.rpc("garage_sign_in").then(function (g) { if (g.ok) S.mode("garage"); });
            S.mode("seller");
          }).then(function () { S.go("#/inspection/" + id); })
            .catch(function (e3) { lb.disabled = false; le.textContent = S.friendly(e3); });
        };
        S.$("#lf input[name=email]").focus();
      }).catch(function (e2) { b.disabled = false; err.textContent = S.friendly(e2); });
    };
    if (pre) tf.requestSubmit ? tf.requestSubmit() : tf.onsubmit(new Event("submit"));
  });

  S.route("/inspection/([A-Za-z0-9-]+)", function (v, m) {
    var id = m[0].toUpperCase();
    if (!S.signedIn()) return S.go("#/track?id=" + encodeURIComponent(id));
    return S.rpc("inspection_access", { p_id: id }).then(function (a) {
      var steps = [["requested", "Requested"], ["booked", "Garage booked"], ["draft", "In progress"], ["issued", "Completed"]];
      var at = a.status === "requested" ? (a.booking === "agreed" ? 1 : 0) : a.status === "draft" ? 2 : ["issued", "superseded"].indexOf(a.status) >= 0 ? 3 : -1;
      var acts = [];
      if (a.can_continue) acts.push("<a class='btn' href='#/garage/review/" + a.id + "'>Continue the inspection</a>");
      else if (a.can_start) acts.push("<button class='btn' id='startins'>Start this inspection</button>");
      else if (a.start_block && (a.relation === "inspector" || a.relation === "garage_owner")) acts.push("<p class='box warn'>" + esc(a.start_block) + "</p>");
      if (a.verify_code) acts.push("<a class='btn ghost' href='#/report/" + esc(a.verify_code) + "'>Open the report</a>");
      if (a.relation === "seller") acts.push("<a class='btn ghost' href='#/my/cars/" + esc(a.car.listing_id) + "'>Open my car</a>");
      v.innerHTML = "<p class='crumbs'><a href='#/track'>Track an inspection</a> / " + esc(a.inspection_id) + "</p>" +
        "<div class='pagehead'><h1>" + esc(a.scope_name) + "</h1>" + S.inspChip(a.status) + "</div>" +
        "<p class='lead'>Inspection ID <b class='mono'>" + esc(a.inspection_id) + "</b> · " + esc(a.car.year + " " + a.car.make + " " + a.car.model) + " · " + esc(a.car.ref) + "</p>" +
        (at >= 0 ? "<ol class='progress'>" + steps.map(function (s0, i) { return "<li class='" + (i < at ? "done" : i === at ? "now" : "") + "'>" + s0[1] + "</li>"; }).join("") + "</ol>" : "") +
        (a.status === "cancelled" ? "<p class='box warn'>Cancelled " + S.when(a.cancelled_at) + (a.cancel_reason ? ": " + esc(a.cancel_reason) : "") + "</p>" : "") +
        "<dl class='specs'>" + [["Requested", S.when(a.requested_at)], ["Garage", a.garage || "Saaz is finding a garage"], ["Inspection date", a.inspection_date ? S.day(a.inspection_date) : ""],
          ["Inspector", a.inspector || ""], ["Started", S.when(a.started_at)], ["Completed", S.when(a.issued_at)]]
          .filter(function (x) { return x[1]; }).map(function (x) { return "<div><dt>" + x[0] + "</dt><dd>" + esc(x[1]) + "</dd></div>"; }).join("") + "</dl>" +
        "<div class='row'>" + acts.join("") + "</div>";
      var sb = S.$("#startins"); if (sb) sb.onclick = function () {
        sb.disabled = true;
        // The database checks everything again at this moment, and only one person can start it
        S.rpc("start_inspection", { p_id: id }).then(function (rid) { S.toast("Inspection " + id + " started."); S.go("#/garage/review/" + rid); })
          .catch(function (e) { S.toast(S.friendly(e), true); S.render(); });
      };
    }).catch(function (e) {
      v.innerHTML = "<div class='empty'><b>" + esc(S.friendly(e)) + "</b><span>Signed in as " + esc(S.me().email) + ". <a href='#/track'>Try another ID</a></span></div>";
    });
  });

  S.route("/how", function (v) {
    v.innerHTML = "<div class='narrow prose'><h1>How Saaz works</h1><p class='lead'>No Saaz inspection, no listing.</p>" +
      "<h2>The rule</h2><p>A Saaz inspection is a report made inside Saaz, by a signed-in member of a certified garage, on a job arranged through Saaz. A garage's own job card, a paper report or an inspection done before the car was submitted doesn't count. There is no upload for outside reports.</p>" +
      "<h2>Selling</h2><ol><li>Start with the VIN. If Saaz has seen the car before, its history carries on.</li><li>Submit. Saaz puts one certified garage in play, nearest first. Only that garage can contact you, and only inside Saaz.</li>" +
      "<li>Agree with the garage, or pass and the next one comes in. After you agree, share whatever you like with them.</li><li>The garage inspects the car in person and issues the Saaz inspection report. Saaz checks it, and your car goes live.</li></ol>" +
      "<h2>Buying</h2><p>Make an offer on a live car. Sellers can set offer rules. Contact details are shared once you both agree. No money moves through Saaz.</p>" +
      "<h2>Checking a report</h2><p>Every report has a verification code. <a href='#/verify'>Verify one here</a>.</p></div>";
  });
})();
