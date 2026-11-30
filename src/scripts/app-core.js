/* app-core.js: the Saaz marketplace app at /app/. Client, router, helpers, accounts, header.
   Every change goes through a database function (supabase/marketplace_*.sql). The page never decides who may do what. */
(function () {
  // 30 Oct 2026 (security): Saaz never runs inside another site's frame (clickjacking). GitHub Pages can't send frame headers.
  if (window.top !== window.self) { try { window.top.location = window.self.location.href; } catch (e) {} document.documentElement.innerHTML = ""; return; }
  var C = window.SAAZ || {};
  // Links in Saaz emails (invite, password reset, email confirmation) arrive as #access_token=...&type=...
  // Read them before the Supabase client clears the address bar.
  var AUTH_LINK = (function () {
    var h = location.hash.replace(/^#/, "");
    if (!/(^|&)(access_token|error_description)=/.test(h)) return null;
    var p = new URLSearchParams(h); return { type: p.get("type"), error: p.get("error_description") };
  })();
  // New email links: ?token_hash=...&type=...#/confirm. The code is only used when the person taps on the page,
  // so email scanners that open links (Gmail does) can't use it up first. Taken out of the address straight away.
  var EMAIL_CODE = (function () {
    var q = new URLSearchParams(location.search), th = q.get("token_hash"), ty = q.get("type");
    if (!th || !ty) return null;
    try { history.replaceState(null, "", location.pathname + "#/confirm"); } catch (e) {}
    return { token_hash: th, type: ty };
  })();
  // Where an email link should land: ?next=seller (sign-up as seller) or ?next=garage (garage invite)
  var NEXT = new URLSearchParams(location.search).get("next");
  var S = window.Saaz = { routes: [], state: { session: null, roles: null } };
  var configured = C.supabaseUrl && C.supabaseAnonKey && window.supabase;
  S.db = configured ? window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } }) : null;
  S.site = C.base || "/";
  // One handler for small page actions written into markup, so no page needs inline script (the security policy blocks it):
  // data-after (remember where to come back to after signing in), data-print, data-jump (a select that changes page).
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("[data-after],[data-print]"); if (!a) return;
    if (a.hasAttribute("data-print")) { e.preventDefault(); window.print(); return; }
    S.after = a.getAttribute("data-after") || location.hash;
  });
  document.addEventListener("change", function (e) { var t = e.target; if (t && t.hasAttribute && t.hasAttribute("data-jump") && /^#\//.test(t.value)) location.hash = t.value; });

  // ---------- helpers ----------
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  S.esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  // Links built from stored data go through here: only Saaz's own pages (#/...) are allowed, anything else becomes the fallback.
  S.safeHref = function (h, fallback) { h = String(h == null ? "" : h); return /^#\/[^\s"'<>]*$/.test(h) ? h : (fallback || "#/"); };
  S.money = function (cur, n) { return n == null ? "" : (cur || "UGX") + " " + Number(n).toLocaleString("en-US"); };
  // 12 Nov 2026: every money field echoes what was typed as "UGX 128,000,000 (128 million)", so a zero too many or too few shows
  // at once (9 bare digits are easy to get wrong by 10x). One listener for every page: price, offer, counter, minimum.
  S.moneyWords = function (n) { return n >= 1e9 ? +(n / 1e9).toFixed(2) + " billion" : n >= 1e6 ? +(n / 1e6).toFixed(2) + " million" : n >= 1e3 ? +(n / 1e3).toFixed(1) + " thousand" : ""; };
  document.addEventListener("input", function (e) {
    var i = e.target; if (!i.matches || !i.matches("input[type=number]:is([name=price],[name=amount],[name=min_amount])")) return;
    var box = i.parentNode, echo = box.querySelector(".ugx-echo"), n = Math.round(+i.value);
    if (!echo) { echo = document.createElement("small"); echo.className = "ugx-echo"; echo.setAttribute("data-ref", "money-echo"); box.appendChild(echo); }
    var cur = ((box.textContent || "").match(/\(([A-Z]{3})\)/) || [0, "UGX"])[1], w = S.moneyWords(n);
    echo.textContent = n > 0 ? S.money(cur, n) + (w ? " (" + w + ")" : "") : "";
  });
  // Saaz runs on East Africa Time (Africa/Kampala), whatever the visitor's device is set to
  var EAT = { timeZone: "Africa/Kampala" };
  function parts(d, o) { var r = {}; new Intl.DateTimeFormat("en-GB", Object.assign({}, EAT, o)).formatToParts(d).forEach(function (x) { r[x.type] = x.value; }); return r; }
  S.day = function (iso) {
    if (!iso) return "";
    var d = new Date(iso.length === 10 ? iso + "T12:00:00+03:00" : iso), p = parts(d, { day: "numeric", month: "short", year: "numeric" });
    return p.day + " " + p.month + " " + p.year;
  };
  S.when = function (iso) { if (!iso) return ""; var p = parts(new Date(iso), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }); return S.day(iso) + ", " + p.hour + ":" + p.minute + " EAT"; };
  S.km = function (n) { return n == null ? "" : Number(n).toLocaleString("en-US") + " km"; };
  // Status words come from the database; "review" there means the Saaz inspection
  // Today in Kampala as YYYY-MM-DD (the database counts days in Africa/Kampala too)
  S.today = function () { try { return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Kampala" }); } catch (e) { return new Date().toISOString().slice(0, 10); } };
  S.label = function (s) { return String(s || "").replace(/_/g, " ").replace(/\breview\b/g, "inspection").replace(/^./, function (c) { return c.toUpperCase(); }); };
  S.name = function (l) { return [l.year, l.make, l.model].filter(function (x) { return x !== "" && x != null; }).join(" "); };
  S.photo = function (p) { return p ? C.supabaseUrl + "/storage/v1/object/public/car-photos/" + p : ""; };
  S.chip = function (status) { return "<span class='chip s-" + S.esc(status) + "'>" + S.esc(S.label(status)) + "</span>"; };
  S.$ = function (sel, root) { return (root || document).querySelector(sel); };
  S.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  S.form = function (f) { var o = {}; new FormData(f).forEach(function (v, k) { o[k] = typeof v === "string" ? v.trim() : v; }); return o; };
  S.device = function () {
    try { var d = localStorage.getItem("saaz-device"); if (!d) { d = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem("saaz-device", d); } return d; }
    catch (e) { return null; }
  };
  // Activation steps (part 31): a short list of named steps, never free text or personal details. The database keeps only
  // names on its list and stores the device id hashed. Fire and forget: a failed send never shows or blocks anything.
  S.track = function (name, step, n) {
    try {
      var d = S.device(); if (!S.db || !d || S.isAdmin && S.isAdmin()) return;
      S.rpc("log_event", { p_name: name, p_device: d, p_step: step || null, p_n: n == null ? null : n }).catch(function () {});
    } catch (e) {}
  };
  // One "visit" per device per day (Kampala time), for returning users
  S.trackVisit = function () {
    try { var t = S.today(); if (localStorage.getItem("saaz-visit") === t) return; localStorage.setItem("saaz-visit", t); S.track("visit"); } catch (e) {}
  };
  // Browser errors (part 31): message, file path, line, build and the route's first word. At most 5 per page load, only
  // from Saaz's own files. The database blanks emails, numbers and tokens again before keeping anything.
  (function () {
    var sent = 0, seen = {};
    var send = function (msg, src, line) {
      try {
        if (!S.db || sent >= 5) return;
        msg = String(msg || "").slice(0, 300); if (!msg || seen[msg]) return;
        if (src && String(src).indexOf(location.origin) !== 0) return;                       // browser add-ons and other sites
        seen[msg] = 1; sent++;
        S.rpc("log_client_error", { p: { message: msg, source: String(src || "").split(/[?#]/)[0], line: line || null, release: C.build || "",
          page: (location.hash.match(/^#\/[a-z-]*/) || [""])[0] } }).catch(function () {});
      } catch (e) {}
    };
    window.addEventListener("error", function (e) { if (e && e.message) send(e.message, e.filename, e.lineno); });
    window.addEventListener("unhandledrejection", function (e) {
      var r = e && e.reason; if (!r || r.code || r.status) return;                              // API answers (limits, refusals) are not code errors
      if (r instanceof Error) send(r.name + ": " + r.message, (String(r.stack || "").match(/https?:\/\/[^\s)]+?\.js/) || [""])[0], null);
    });
  })();
  // Saaz operates in Uganda only. Regions must match the regions table in the database.
  S.COUNTRY_CODE = "UG";
  S.REGIONS = { UG: ["Kampala", "Wakiso", "Entebbe", "Mukono", "Jinja", "Mbarara", "Gulu"] };
  S.COUNTRY = { UG: "Uganda" };

  // Database errors come back as plain sentences from the functions. Show them as they are.
  S.friendly = function (e) {
    var m = (e && (e.message || e.msg || e.error_description)) || String(e || "Something went wrong.");
    if (/Failed to fetch|NetworkError|network/i.test(m)) return "Couldn't reach Saaz. Check your connection and try again.";
    if (/Invalid login credentials/i.test(m)) return "Wrong email or password.";
    if ((e && e.code === "captcha_failed") || /captcha/i.test(m)) return "The security check didn't pass. Try again.";   // 11 Nov 2026 (Turnstile)
    if (/Password should be at least/i.test(m)) return "Use a password of 8 characters or more.";   // the server's own minimum (Attack Protection)
    if (/Email not confirmed/i.test(m)) return "Confirm your email first: open the link Saaz sent you.";
    // 6 Nov 2026: the mail server refused the address (seen live: a misspelt domain, "Unrouteable address")
    if (/Error sending (confirmation|recovery|invite|magic link|email change)/i.test(m)) return "We couldn't send an email to that address. Check it for typing mistakes (the part after @ too) and try again.";
    if (/JWT|token is expired/i.test(m)) return "Your session ended. Sign in again.";
    if (/violates row-level security|permission denied/i.test(m)) return "You don't have access to do that.";
    if (e && e.code === "42501") return m;   // Saaz's own access answers (Build Assistant: "Not found.", "switched off")
    if (e && e.code === "PT429") return "Too many requests. Wait a few minutes and try again.";
    // Database messages Saaz wrote itself (raise exception, code P0001) are meant for people. Any other database or API
    // error (constraint names, types, internal paths) stays out of the page: logged for debugging, a plain sentence shown.
    if (e && typeof e.code === "string" && /^([0-9A-Z]{5}|PGRST\d+)$/.test(e.code) && e.code !== "P0001") {
      try { console.error("Saaz:", e.code, m); } catch (x) {}
      return "Something went wrong. Try again, and tell Saaz if it keeps happening.";
    }
    return m;
  };
  // Ask the SMS sender (Edge Function send-outbox, part 24) to run: at most every 30 seconds from this tab. Safe to call
  // often: it only sends what the database queued.
  var lastKick = 0;
  S.kick = function (now) {
    if (!S.db || !S.signedIn || !S.signedIn()) return;
    if (!now && Date.now() - lastKick < 30000) return;
    lastKick = Date.now();
    try { S.db.functions.invoke("send-outbox", { body: {} }).catch(function () {}); } catch (e) {}
  };
  // Short-lived read cache (5 Nov 2026): public, read-only data a page needs (the car list, a car's page) is kept for
  // 20 seconds, so a tap that was prefetched draws at once. Any change made with S.act empties it.
  S._rc = {};
  // A call that may have changed data: forget the short-lived reads and nudge the SMS sender. S.act also asks who-you-are again.
  S.changed = function () { S._rc = {}; S.kick(); };
  // 29 Nov 2026: one way to say a page (or part of one) couldn't load, always with Try again. Re-running the page is a button,
  // not a link to the same address: a link to the address you are on does nothing. Failed loads are not cached (S.cached), so it works.
  S.loadFailed = function (e, title) {
    return "<div class='empty' data-ref='load-failed' role='alert'><b>" + S.esc(title || "Couldn't load this page") + "</b><span>" + S.esc(typeof e === "string" ? e : S.friendly(e)) +
      "</span><button type='button' class='btn' data-act='reload-page'>Try again</button></div>";
  };
  document.addEventListener("click", function (e) { if (e.target.closest && e.target.closest("[data-act=reload-page]")) S.render(); });
  S.cached = function (key, ttl, load) {
    var e = S._rc[key];
    if (e && Date.now() - e.at < ttl) return e.p;
    var p = Promise.resolve().then(load);
    S._rc[key] = { at: Date.now(), p: p };
    p.catch(function () { if (S._rc[key] && S._rc[key].p === p) delete S._rc[key]; });
    return p;
  };
  var READS = { browse_listings: 1, listing_stats: 1, my_roles: 1, whats_selling: 1, review_document: 1, verify_review: 1, lookup_inspection: 1,
    model_sales_public: 1, record_view: 1, tick: 1, build_status: 1, promotion_public: 1, my_notify_prefs: 1, car_history: 1, search_cars: 1, search_catalog: 1, log_event: 1, log_client_error: 1, car_story: 1 };
  S.rpc = function (fn, args) {
    return S.db.rpc(fn, args || {}).then(function (r) {
      if (r.error) throw r.error;
      if (!READS[fn]) S.changed();
      return r.data;
    });
  };
  // Open marketplace switch (part 26): decides which buttons show. The database checks every call itself.
  S.market = function () {
    return S.cached("market", 60000, function () {
      return S.q(S.db.from("settings").select("value").eq("key", "open_market")).then(function (r) { return { open_market: !!(r[0] && r[0].value === true) }; }, function () { return { open_market: false }; });
    });
  };
  S.q = function (promise) { return promise.then(function (r) { if (r.error) throw r.error; return r.data; }); };
  // Pop-up over the current page. buttons: [{text, primary, click(close)}]. Closes on the X, Escape, or a button.
  S.popup = function (title, html, buttons) {
    var old = document.getElementById("saaz-pop"); if (old) old.remove();
    var d = document.createElement("dialog"); d.id = "saaz-pop"; d.className = "pop"; d.setAttribute("aria-labelledby", "pop-h");
    d.innerHTML = "<button class='pop-x' aria-label='Close'>&times;</button><h2 id='pop-h'>" + S.esc(title) + "</h2><div class='pop-body'>" + html + "</div><div class='pop-acts'></div>";
    var close = function () { if (d.open) d.close(); d.remove(); };
    (buttons || [{ text: "OK", primary: true }]).forEach(function (b) {
      var el = document.createElement("button"); el.className = "btn" + (b.primary ? "" : " ghost"); el.textContent = b.text;
      el.onclick = function () { if (b.click) b.click(close, el); else close(); }; d.querySelector(".pop-acts").appendChild(el);
    });
    d.querySelector(".pop-x").onclick = close; d.addEventListener("cancel", function (e) { e.preventDefault(); close(); });
    document.body.appendChild(d); d.showModal(); return close;
  };
  // One toast that changes state: S.busy("Saving…") stays up with a spinner until the next S.toast or S.toastHide.
  // S.toast(msg, bad, action): action {text, href} or {text, click} puts one button inside the toast.
  function toastText(msg) {
    var t = S.$("#toast"); clearTimeout(S._t);
    t.textContent = ""; var m = document.createElement("span"); m.className = "tmsg"; m.textContent = msg; t.appendChild(m);
    return t;
  }
  S.toast = function (msg, bad, action) {
    var t = toastText(msg);
    if (action && action.text) {
      var a = document.createElement(action.href ? "a" : "button"); a.className = "tact"; a.textContent = action.text;
      if (action.href) a.href = action.href; else a.type = "button";
      a.onclick = function () { t.className = "toast"; if (action.click) action.click(); }; t.appendChild(a);
    }
    t.className = "toast show" + (bad ? " bad" : "");
    S._t = setTimeout(function () { t.className = "toast"; }, action ? 6000 : 4200);
  };
  S.busy = function (msg) { toastText(msg).className = "toast show busy"; };
  S.toastHide = function () { clearTimeout(S._t); var t = S.$("#toast"); if (t) t.className = "toast"; };
  // Form errors (29 Nov 2026): S.fieldError, S.fieldOk, S.formError and the messages under fields are in app-forms.js.
  // Run an action from a button: disable it, show the database's answer, then re-render.
  // A failure inside a form or a dialog is shown there, above the button; elsewhere it is a toast.
  S.act = function (btn, fn, ok) {
    if (btn) btn.disabled = true;
    var box = btn && btn.closest && btn.closest("form, dialog");
    return Promise.resolve().then(fn).then(function (r) { S._rolesAt = 0; S.changed(); if (ok) S.toast(typeof ok === "function" ? ok(r) : ok); S.render(); return r; })
      .catch(function (e) { if (box && box.isConnected && S.formError) S.formError(box, S.friendly(e), btn); else S.toast(S.friendly(e), true); if (btn) btn.disabled = false; });
  };
  // BA-0017 (rebuilt 7 Nov 2026): one On/Off switch beside a page heading. It shows the state; pressing it asks first:
  // what changes, and a reason for the history. attrs carries the switch's data-ref (written out in the caller, for build_refs.py).
  // o: {on, attrs, what (html: what happens), reasonMin (0 = optional), run(reason) -> promise, done (toast)}
  S.switchHtml = function (on, attrs) {
    return "<button type='button' class='switch' role='switch' aria-checked='" + on + "' " + attrs + "><span class='switch-track' aria-hidden='true'></span><span class='switch-word'>" + (on ? "On" : "Off") + "</span></button>";
  };
  S.wireSwitch = function (sel, o) {
    var b = S.$(sel); if (!b) return;
    b.onclick = function () {
      S.popup(o.on ? "Switch off?" : "Switch on?", o.what + "<label>Reason (kept in the history)" + (o.reasonMin ? "" : " <small>optional</small>") + "<textarea id='swwhy' rows='2' maxlength='200'></textarea></label><p class='err' id='swerr' role='alert'></p>", [
        { text: "Cancel" },
        { text: o.on ? "Switch off" : "Switch on", primary: true, click: function (close, el) {
          var why = S.$("#swwhy").value.trim();
          if (o.reasonMin && why.length < o.reasonMin) { S.$("#swerr").textContent = "Write the reason first (" + o.reasonMin + " characters or more)."; return; }
          el.disabled = true; close(); S.act(b, function () { return o.run(why || null); }, o.done);
        } }]);
    };
  };
  S.confirmBtn = function (btn, fn) { // two taps for anything that can't be undone
    if (btn.dataset.armed) return fn();
    btn.dataset.armed = "1"; var t = btn.textContent; btn.textContent = "Tap again to confirm";
    setTimeout(function () { delete btn.dataset.armed; btn.textContent = t; }, 4000);
  };
  // Invite email for someone added to a garage who has no Saaz account yet (Edge Function invite-user)
  S.sendInvite = function (email) {
    return S.db.functions.invoke("invite-user", { body: { email: email, redirectTo: location.origin + location.pathname + "?next=garage" } }).then(function (r) {
      if (!r.error) return (r.data && r.data.kind === "password_link" ? "Set-password email sent to " : "Invite email sent to ") + email + ". The link works for " + (S.linkHours || 24) + " hours.";
      var ctx = r.error.context;
      return (ctx && ctx.json ? ctx.json().catch(function () { return {}; }) : Promise.resolve({})).then(function (b) {
        throw new Error((b && b.error) || "Couldn't send the invite email to " + email + ". They're saved on your team: tap Send invite email to try again.");
      });
    });
  };
  // Team rows (garage Team page and admin garage page): invite state, and the buttons an owner or admin gets
  // Invite stage of a team member: Invited until they set their password, then Accepted. Separate from the garage's certification.
  S.inviteStage = function (t) {
    if (t.status === "removed") return S.chip("removed");
    if (t.kind === "invite" || !t.accepted_at) return "<span class='chip s-invited'>Invited</span>";
    return "<span class='chip s-accepted'>Accepted</span>" + (t.garage_status && t.garage_status !== "certified" ? " <small>can work once Saaz certifies the garage</small>" : "");
  };
  S.garageStage = function (status) {
    return { certified: "Certified by Saaz", applied: "Application with Saaz, not certified yet", more_info: "Saaz asked for more information, not certified yet",
      rejected: "Application not approved", suspended: "Suspended by Saaz" }[status] || S.label(status);
  };
  S.inviteInfo = function (t) {
    if (t.kind === "invite") return "Invite not sent yet";
    if (t.status !== "invited" || !t.invited_at || t.accepted_at) return "";
    var expired = t.link_expires_at && new Date(t.link_expires_at) < new Date();
    return "Invite sent " + S.when(t.invited_at) + " · " + (expired ? "<b class='bad'>link expired " + S.when(t.link_expires_at) + "</b>" : "link expires " + S.when(t.link_expires_at));
  };
  S.teamActions = function (t, manage) {
    if (!manage || t.status === "removed" || (t.user_id && t.user_id === S.me().id)) return "";
    var e = S.esc(t.email);
    if (t.kind === "invite") return "<button class='btn small ghost' data-inv='" + e + "'>Send invite</button> <button class='btn small ghost' data-rv='" + t.id + "'>Revoke</button>";
    if (t.status === "invited" && !t.accepted_at) return "<button class='btn small ghost' data-inv='" + e + "'>Resend invite</button> <button class='btn small ghost' data-rm='" + t.id + "' data-what='revoke'>Revoke</button>";
    return "<button class='btn small ghost' data-rm='" + t.id + "'>Remove</button>";
  };
  S.wireTeam = function (root) {
    S.wireInvites(root);
    S.$$("[data-rv]", root).forEach(function (b) { b.onclick = function () { S.confirmBtn(b, function () { S.act(b, function () { return S.rpc("revoke_garage_invite", { p_invite: b.dataset.rv }); }, "Invite revoked."); }); }; });
    S.$$("[data-rm]", root).forEach(function (b) { b.onclick = function () { S.confirmBtn(b, function () { S.act(b, function () { return S.rpc("remove_garage_member", { p_member: b.dataset.rm }); }, b.dataset.what === "revoke" ? "Invite revoked. The link no longer opens the garage." : "Removed."); }); }; });
  };
  S.wireInvites = function (root) {
    S.$$("[data-inv]", root).forEach(function (b) {
      b.onclick = function () { b.disabled = true; S.sendInvite(b.dataset.inv).then(function (m) { S.toast(m); setTimeout(S.render, 1200); }).catch(function (e) { S.toast(S.friendly(e), true); b.disabled = false; }); };
    });
  };
  // Admin acting for a seller or buyer (part 11). One reason box per section; every button sends it with admin_act.
  // items: [{kind, target, label, fields (html, optional), p(form) -> jsonb, confirm (bool)}]
  S.actFor = function (id, title, intro, items) {
    return "<section class='actfor' id='" + id + "'><h2>" + S.esc(title) + "</h2><p class='note'>" + intro + "</p>" +
      "<label>Reason (they see it, and it goes in the history)<textarea name='reason' rows='2' minlength='10' placeholder='For example: seller phoned, can not upload from their phone'></textarea></label>" +
      "<div class='actitems'>" + items.map(function (it, i) {
        return "<form class='inlineform' data-i='" + i + "'>" + (it.fields || "") + "<button class='btn small ghost'>" + S.esc(it.label) + "</button></form>";
      }).join("") + "</div></section>";
  };
  S.wireActFor = function (id, items) {
    var box = S.$("#" + id); if (!box) return;
    S.$$("form[data-i]", box).forEach(function (f) {
      var it = items[+f.dataset.i];
      f.onsubmit = function (e) {
        e.preventDefault(); var b = f.querySelector("button"), why = box.querySelector("textarea[name=reason]").value.trim();
        if (why.length < 10) { var rt = box.querySelector("textarea[name=reason]"); S.fieldError(rt, "Write the reason first (10 characters or more)."); rt.focus(); return; }
        var run = function () { S.act(b, function () { return S.rpc("admin_act", { p_kind: it.kind, p_target: it.target, p_reason: why, p: it.p ? it.p(S.form(f)) : {} }); }, function (r) { return "Done: " + (r && r.done ? r.done : "saved") + ". They're told, with your reason."; }); };
        if (it.confirm) S.confirmBtn(b, run); else run();
      };
    });
  };
  // Every inspection of a car, each with its own inspection ID (car_inspections, part 13)
  S.loadInspections = function (id, listingId) {
    return S.rpc("car_inspections", { p_listing: listingId }).then(function (rows) {
      var el = S.$("#" + id); if (!el) return;
      el.innerHTML = rows.length ? "<div class='tablewrap'><table class='tbl'><thead><tr><th>Inspection ID</th><th>Type</th><th>Garage</th><th>Inspector</th><th>Status</th><th>Result</th><th>Saaz</th></tr></thead><tbody>" + rows.map(function (x) {
        return "<tr><td><a href='#/inspection/" + S.esc(x.doc_no) + "'>" + S.esc(x.doc_no || "") + "</a>" + (x.verify_code ? " · <a href='#/report/" + S.esc(x.verify_code) + "'>report</a>" : "") + "</td><td>" + S.esc(x.scope_name || "") + "</td><td>" + S.esc(x.garage || "") + "</td><td>" + S.esc(x.inspector || "") + "</td><td>" + S.inspChip(x.status) +
          "<small> " + S.day(x.issued_at || x.started_at) + "</small></td><td>" + (x.verdict ? S.esc(S.label(x.verdict)) + " " + x.score : "") + "</td><td>" + (x.saaz_stance === "object" ? "<span class='chip s-flag'>Objected</span>" : x.saaz_stance === "support" ? "<span class='chip s-pass'>Supported</span>" : "") + "</td></tr>";
      }).join("") + "</tbody></table></div><p class='note'>" + rows.length + " inspection" + (rows.length === 1 ? "" : "s") + " of this car, each with its own ID.</p>" : "<p class='note'>No inspections yet.</p>";
    }).catch(function (e) { var el = S.$("#" + id); if (el) el.innerHTML = "<p class='note'>" + S.esc(S.friendly(e)) + "</p>"; });
  };
  // What Saaz said about a report, and the garage's replies (opinions, part 13)
  S.opinionsHtml = function (ops) {
    if (!ops || !ops.length) return "<p class='note'>Saaz has not commented on this report.</p>";
    return "<ul class='timeline'>" + ops.map(function (o) {
      var what = o.stance === "object" ? "<b class='bad'>Saaz objected</b>" : o.stance === "support" ? "<b>Saaz supports this report</b>" : "<b>Garage replied</b>";
      return "<li><small>" + S.when(o.at) + "</small> " + what + ": " + S.esc(o.reason) + "</li>";
    }).join("") + "</ul>";
  };
  S.showOpinions = function (id, code) {
    return S.rpc("review_document", { p_code: code }).then(function (d) { var el = S.$("#" + id); if (el) el.innerHTML = S.opinionsHtml(d && d.opinions); });
  };
  // Inspection types (General and scoped), from the database table inspection_scopes. Cached for the visit.
  S.scopes = function () {
    if (S._scopes) return Promise.resolve(S._scopes);
    return S.q(S.db.from("inspection_scopes").select("*").order("sort")).then(function (rows) { var m = {}; rows.forEach(function (x) { m[x.key] = x; }); S._scopes = { list: rows, by: m }; return S._scopes; });
  };
  // Inspection status words for people (the database says draft for "in progress")
  S.inspStatus = function (st) { return { requested: "Requested", draft: "In progress", issued: "Completed", superseded: "Completed, replaced by a newer report", cancelled: "Cancelled", void: "Void" }[st] || S.label(st); };
  S.inspChip = function (st) { var cls = { requested: "awaiting_review", draft: "in_play", issued: "issued", superseded: "issued", cancelled: "cancelled", void: "void" }[st] || st; return "<span class='chip s-" + S.esc(cls) + "'>" + S.esc(S.inspStatus(st)) + "</span>"; };
  // A plain table, or one row saying "Nothing here." (Admin, Promotions, Outbox)
  S.table = function (head, rows) {
    return "<div class='tablewrap'><table class='tbl'><thead><tr>" + head.map(function (h) { return "<th>" + h + "</th>"; }).join("") + "</tr></thead><tbody>" +
      (rows.length ? rows.join("") : "<tr><td colspan='" + head.length + "' class='note'>Nothing here.</td></tr>") + "</tbody></table></div>";
  };
  S.bars = function (rows) { // tiny bar chart: [{label, value}]
    var max = Math.max.apply(null, rows.map(function (r) { return r.value; }).concat([1]));
    return "<div class='bars' role='img' aria-label='" + S.esc(rows.map(function (r) { return r.label + ": " + r.value; }).join(", ")) + "'>" +
      rows.map(function (r) { return "<div class='bar'><i style='height:" + Math.round(r.value / max * 100) + "%'></i><span>" + S.esc(r.short || "") + "</span></div>"; }).join("") + "</div>";
  };

  // ---------- accounts ----------
  // BA-0016 (4 Nov 2026): moving between pages reuses who you are for 30 seconds in the same session (same token), instead of
  // asking the database on every click. Sign-in, sign-out, the admin check and any change made with S.act ask again.
  // This only decides what the page shows; the database still checks every call.
  var ROLES_TTL = 30000;
  S.loadRoles = function (cached) {
    if (!S.db) return Promise.resolve(null);
    return S.db.auth.getSession().then(function (r) {
      S.state.session = r.data.session;
      if (!S.state.session) { S.state.roles = null; S._rolesFor = null; return null; }
      var tok = S.state.session.access_token;
      if (cached && S.state.roles && S._rolesFor === tok && Date.now() - (S._rolesAt || 0) < ROLES_TTL) return S.state.roles;
      return S.rpc("my_roles").then(function (roles) { S.state.roles = roles; S._rolesFor = tok; S._rolesAt = Date.now(); return roles; });
    }).catch(function () { S.state.roles = null; S._rolesFor = null; });
  };
  S.mode = function (m) {
    try { if (m) localStorage.setItem("saaz-mode", m); return m || localStorage.getItem("saaz-mode") || "buyer"; } catch (e) { return m || "buyer"; }
  };
  S.home = function () { var m = S.mode(); if (m === "admin" && !S.isAdmin()) m = "buyer"; return { seller: "#/my/cars", garage: "#/garage", admin: "#/admin" }[m] || "#/browse"; };
  // One sign-out for every role and page: end the session on Supabase (all devices, so admin elevation is gone too),
  // forget everything this browser kept, and land on the public listings at the site root. Never the sign-in page.
  S.signOut = function (notice) {
    if (S._signingOut) return; S._signingOut = true;
    var done = function () {
      S.state.roles = null; S.state.session = null; S.after = null; delete S.state.goals;
      try { localStorage.removeItem("saaz-mode"); Object.keys(localStorage).forEach(function (k) { if (/^sb-.*-auth-token/.test(k) || /^saaz-build-/.test(k) || /^saaz-sell/.test(k) || k === GOALS_KEY) localStorage.removeItem(k); }); } catch (e) {}
      try { if (notice) sessionStorage.setItem("saaz-bye", notice); } catch (e) {}
      location.replace(location.origin + S.site);
    };
    var p = S.db ? S.db.auth.signOut({ scope: "global" }) : Promise.resolve();
    Promise.resolve(p).then(done, done);
  };
  S.signedIn = function () { return !!(S.state.roles && S.state.roles.signed_in); };
  S.isAdmin = function () { return !!(S.state.roles && S.state.roles.admin); };
  // In Admin: an admin session (password and authenticator, checked by the database) and Admin chosen as the area.
  // It lasts until the admin leaves Admin, switches area, signs out, or the admin session ends. Viewing the marketplace keeps it.
  S.inAdmin = function () { return S.isAdmin() && S.mode() === "admin"; };
  S.leaveAdmin = function () { S.mode("buyer"); S.toast("You left Admin. Your account menu takes you back while your admin session lasts."); S.go("#/browse"); };
  S.me = function () { return (S.state.roles && S.state.roles.profile) || {}; };
  // ---------- Goals (8 Nov 2026, part 30): what a person told "Let Saaz guide you" ----------
  // Preferences only, never permissions. A visitor's answers stay on this device (GOALS_KEY) until they have an account; then
  // they move to the account (save_goals) so they follow the person to any phone. If part 30 isn't live yet, the device keeps them.
  var GOALS_KEY = "saaz-goals";
  function localGoals() { try { return JSON.parse(localStorage.getItem(GOALS_KEY) || "null"); } catch (e) { return null; } }
  function keepLocal(g) { try { if (g) localStorage.setItem(GOALS_KEY, JSON.stringify(g)); else localStorage.removeItem(GOALS_KEY); } catch (e) {} }
  function mergeGoals(g, p) {
    g = g || { buying: false, selling: false, buyer: {}, seller: {} };
    var out = { buying: "buying" in p ? !!p.buying : !!g.buying, selling: "selling" in p ? !!p.selling : !!g.selling,
      buyer: p.reset ? {} : Object.assign({}, g.buyer), seller: p.reset ? {} : Object.assign({}, g.seller),
      step: "step" in p ? p.step : g.step, finished_at: p.reset ? null : g.finished_at || (p.finished ? new Date().toISOString() : null) };
    ["buyer", "seller"].forEach(function (k) { if (p[k]) Object.keys(p[k]).forEach(function (a) { if (p[k][a] == null) delete out[k][a]; else out[k][a] = p[k][a]; }); });
    return out;
  }
  S.goalsOnAccount = null;   // true once the account's goals were read (part 30 live); false: kept on this device
  S.goals = function (fresh) {
    if (!S.signedIn() || !S.db) return Promise.resolve(localGoals());
    if (S.state.goals !== undefined && !fresh) return Promise.resolve(S.state.goals);
    return S.rpc("my_goals").then(function (g) {
      S.goalsOnAccount = true;
      var here = localGoals();   // answered before signing in: move them to the account once, then forget them here
      if (here && (!g || !g.finished_at || (here.finished_at && !g.finished_at))) {
        return S.rpc("save_goals", { p: { buying: here.buying, selling: here.selling, buyer: here.buyer || {}, seller: here.seller || {}, step: here.step || null, finished: !!here.finished_at } })
          .then(function (s) { keepLocal(null); return s; });
      }
      if (here) keepLocal(null);
      return g;
    }, function () { S.goalsOnAccount = false; return localGoals(); }).then(function (g) { S.state.goals = g || null; return S.state.goals; });
  };
  S.saveGoals = function (p) {
    var next = mergeGoals(S.state.goals !== undefined && S.signedIn() ? S.state.goals : localGoals(), p);
    if (!S.signedIn() || S.goalsOnAccount === false || !S.db) { keepLocal(next); if (S.signedIn()) S.state.goals = next; return Promise.resolve(next); }
    return S.rpc("save_goals", { p: p }).then(function (g) { S.state.goals = g; return g; });
  };
  // A new account: its goal (buy, sell or both) is saved, then the guide continues from there (it can be skipped).
  // Someone who answered the guide before signing up goes straight to For you with those answers on their account.
  S.afterSignup = function (as) {
    var g = { buying: as !== "seller", selling: as === "seller" || as === "both" };
    return S.goals(true).then(function (have) {
      if (have && have.finished_at) return "#/for-you";
      return S.saveGoals(g).then(function () { return "#/guide?welcome=1"; });
    }).catch(function () { return "#/guide?welcome=1"; });
  };
  // Where someone lands after signing in: where they were going, else a buyer with goals gets For you, else the usual start
  S.landing = function () {
    var next = S.after; S.after = null;
    if (next && next !== "#/signin" && next !== "#/signup") return Promise.resolve(next);
    if (S.mode() !== "buyer") return Promise.resolve(S.home());
    return S.goals().then(function (g) { return g && g.finished_at ? "#/for-you" : S.home(); }, function () { return S.home(); });
  };

  // ---------- router ----------
  S.route = function (pattern, handler, need) { S.routes.push({ re: new RegExp("^" + pattern + "$"), handler: handler, need: need }); };
  S.go = function (hash) { if (location.hash === hash) S.render(); else location.hash = hash; };

  // ---------- shell: one top bar everywhere, plus a work-area bar in Selling, Garage and Admin ----------
  // Everyone starts on the marketplace. The logo and "Buy cars" always go back to it; the account menu switches area.
  function areaOf(path) {
    if (/^\/(my\/|sell\/)/.test(path)) return "seller";
    if (/^\/garage(\/|$)/.test(path) && path !== "/garage/apply") return "garage";
    if (/^\/admin(\/|$)/.test(path) && path !== "/admin/verify") return "admin";
    return "";
  }
  S.areaOf = areaOf;
  function initials(p) {
    var n = String(p.name || p.email || "?").trim().split(/\s+/).filter(function (w) { return /^[A-Za-z\u00C0-\u024F]/.test(w); });  // words that start with a letter: "Sam Seller (demo)" gives SS
    if (!n.length) n = ["?"];
    return ((n[0] || "?")[0] + (n.length > 1 ? n[n.length - 1][0] : "")).toUpperCase();
  }
  function areas(r) {
    var a = [["buyer", "Buying", "#/browse"], ["seller", "Selling", "#/my/cars"]];
    if (r.garage) a.push(["garage", "Garage: " + (r.garage.name || "my garage"), "#/garage"]);
    if (S.isAdmin()) a.push(["admin", "Admin", "#/admin"]);  // only while the admin session lasts: no password or code needed to go back
    return a;
  }
  function header(path, area) {
    var r = S.state.roles, on = function (test) { return test ? " aria-current='page'" : ""; };
    var links = "<a href='#/browse'" + on(path === "/browse" && !/saved=1/.test(location.hash) || /^\/car\//.test(path)) + ">Buy cars</a>" +
      "<a href='#/selling'" + on(path === "/selling") + ">What's selling</a><a href='#/verify'" + on(path === "/verify" || /^\/report\//.test(path)) + ">Verify a report</a>" +
      "<a href='#/track'" + on(path === "/track" || /^\/inspection\//.test(path)) + ">Track an inspection</a>";
    var right;
    if (r && r.signed_in) {
      var p = S.me(), cur = area || (S.inAdmin() ? "admin" : "buyer");
      right = "<a class='hide-s' href='#/for-you'" + on(path === "/for-you" || path === "/guide") + ">For you</a><a class='hide-s' href='#/browse?saved=1'" + on(/saved=1/.test(location.hash)) + ">Saved</a>" +
        "<a class='hide-s' href='#/offers'" + on(path === "/offers" || /^\/deals\//.test(path)) + ">My offers</a>" +
        "<a href='#/inbox' class='inbox'" + on(path === "/inbox") + ">Inbox<b id='unread' hidden></b></a>" +
        "<a class='sellbtn' data-ref='sell-btn' href='#/sell/new'>Sell a car</a>" +
        "<details class='acct' id='acct' data-ref='account-menu'><summary aria-label='Account menu'><span class='av'>" + S.esc(initials(p)) + "</span> ▾</summary><div class='acctmenu'>" +
        "<p class='who'><b>" + S.esc(p.name || "") + "</b><small>" + S.esc(p.email || "") + "</small></p>" +
        "<b class='mh'>Switch area</b>" + areas(r).map(function (x) {
          return "<a href='" + x[2] + "' data-mode='" + x[0] + "'" + (x[0] === cur ? " aria-current='true'" : "") + ">" + S.esc(x[1]) + (x[0] === cur ? " <small>you're here</small>" : "") + "</a>";
        }).join("") +
        (r.admin_account && !S.isAdmin() && area !== "garage" && S.mode() === "seller" ? "<hr><a href='#/admin/verify' class='adminentry'>Admin panel <small>password and authenticator</small></a>" : "") +
        (S.inAdmin() ? "<hr><button type='button' id='leaveadmin'>Leave Admin</button>" : "") +
        "<hr><a class='show-s' href='#/for-you'>For you</a><a class='show-s' href='#/browse?saved=1'>Saved</a><a class='show-s' href='#/offers'>My offers</a>" +
        "<a href='#/account'>My account</a><button type='button' id='signout'>Sign out</button></div></details>";
    } else {
      right = "<a href='#/signin'" + on(path === "/signin") + ">Sign in</a><a class='hide-s' href='#/signup'" + on(path === "/signup") + ">Create account</a><a class='sellbtn' data-ref='sell-btn' href='#/sell'>Sell a car</a>";
    }
    var head = "<header class='apphead' data-ref='header'><div class='wrap'><a class='logo' data-ref='logo' href='#/' aria-label='Saaz home'><img src='" + S.site + "assets/img/brand/saaz-wordmark-white-240.webp' srcset='" + S.site + "assets/img/brand/saaz-wordmark-white-240.webp 1x, " + S.site + "assets/img/brand/saaz-wordmark-white-480.webp 2x' width='112' height='32' alt='Saaz'></a>" +
      "<nav class='appnav' data-ref='main-nav' aria-label='Marketplace'>" + links + "</nav><div class='appright'>" + right + "</div></div></header>";
    return head + areaBar(path, area);
  }
  function areaBar(path, area) {
    // Viewing the marketplace while in Admin: a bar that keeps the way back, and says offers and saves are off
    if (!area && S.inAdmin()) return "<div class='areabar viewas' data-ref='area-bar'><div class='wrap'><a class='back' href='#/admin'>‹ Back to Admin</a><b>Viewing the marketplace as admin</b>" +
      "<span id='viewas-extra'></span><button type='button' class='btn text' id='leaveadmin2'>Leave Admin</button></div></div>";
    if (!area || !S.signedIn()) return "";
    var r = S.state.roles, tabs = [], title = "";
    if (area === "seller") { title = "Selling"; tabs = [["#/my/cars", "My cars", /^\/my\//.test(path)], ["#/sell/new", "List a car", /^\/sell\//.test(path)]]; }
    if (area === "garage") { title = "Garage" + (r.garage && r.garage.name ? ": " + r.garage.name : ""); tabs = [["#/garage", r.garage && r.garage.member_role === "owner" ? "Jobs" : "My jobs", path !== "/garage/team"]];
      if (r.garage && r.garage.member_role === "owner") tabs.push(["#/garage/team", "Team", path === "/garage/team"]); }
    if (area === "admin") title = "Admin";
    var back = area === "admin" ? "<a class='back' href='#/browse'>View marketplace as admin</a>" : "<a class='back' href='#/browse'>‹ Back to marketplace</a>";
    return "<div class='areabar' data-ref='area-bar'><div class='wrap'>" + back + "<b>" + S.esc(title) + "</b>" + (area === "admin" ? "<button type='button' class='btn text' id='leaveadmin2'>Leave Admin</button>" : "") +
      (tabs.length ? "<nav aria-label='" + S.esc(title) + "'>" + tabs.map(function (t) { return "<a href='" + t[0] + "'" + (t[2] ? " aria-current='page'" : "") + ">" + t[1] + "</a>"; }).join("") + "</nav>" : "") + "</div></div>";
  }
  function wireHeader() {
    var acct = S.$("#acct");
    if (acct) {
      S.$$("[data-mode]", acct).forEach(function (a) { a.onclick = function () { S.mode(a.dataset.mode); }; });
      document.onclick = function (e) { if (acct.open && !acct.contains(e.target)) acct.open = false; };
      acct.onkeydown = function (e) { if (e.key === "Escape") { acct.open = false; acct.querySelector("summary").focus(); } };
    }
    var so = S.$("#signout"); if (so) so.onclick = function () { so.disabled = true; S.signOut(); };
    ["#leaveadmin", "#leaveadmin2"].forEach(function (id) { var b = S.$(id); if (b) b.onclick = S.leaveAdmin; });
    S.showUnread();
  }

  // Car photos fade in once loaded, over their reserved frame (5 Nov 2026). Only when this script runs, so photos never stay
  // hidden if it doesn't. Photos already in the browser's cache are shown straight away.
  document.documentElement.classList.add("imgfade");
  document.addEventListener("load", function (e) { var t = e.target; if (t && t.tagName === "IMG") t.classList.add("is-loaded"); }, true);
  document.addEventListener("error", function (e) { var t = e.target; if (t && t.tagName === "IMG") t.classList.add("is-loaded"); }, true);
  S.markImages = function (root) { S.$$("img", root || document).forEach(function (i) { if (i.complete) i.classList.add("is-loaded"); }); };

  // Unread count in the header: asked at most every 30 seconds (and on the inbox page), not on every click (BA-0016)
  S.showUnread = function (force) {
    if (!S.signedIn()) return;
    var paint = function (n) { var b = S.$("#unread"); if (b) { b.hidden = !n; b.textContent = n || ""; } };
    if (!force && S._unread && S._unread.uid === S.me().id && Date.now() - S._unread.at < 30000) { paint(S._unread.n); return; }
    S.q(S.db.from("notifications").select("id").eq("read", false).eq("user_id", S.me().id)).then(function (rows) {
      S._unread = { uid: S.me().id, n: rows.length, at: Date.now() }; paint(rows.length);
    }).catch(function () {});
  };

  // ---------- page shell (BA-0016, 4 Nov 2026) ----------
  // A work area with its own side menu (Admin, Reports): when the next page uses the same menu, the menu stays as it is
  // (same element, same scroll) and only the current item and the page area change. Nothing is rebuilt that hasn't changed.
  S.STALE = { stale: true };
  S.shellPage = function (v, kind, side, phone, html) {
    if (v._tok !== undefined && v._tok !== S._tok) throw S.STALE;   // a newer click won: drop this page, don't draw over it
    var key = side.replace(/ aria-current='page'/g, ""), wrap = v.firstElementChild && v.querySelector(":scope > .adminwrap");
    if (wrap && wrap.dataset.kind === kind && wrap.dataset.key === key) {
      var cur = (side.match(/href='([^']*)' aria-current='page'/) || [])[1];
      S.$$(".adminside a", wrap).forEach(function (a) { if (a.getAttribute("href") === cur) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
      var main = wrap.querySelector(".adminmain"); main.innerHTML = phone + html;
    } else {
      v.innerHTML = (kind === "admin" ? "<h1 class='sr'>Admin</h1>" : "") + "<div class='adminwrap' data-kind='" + kind + "'>" + side + "<div class='adminmain'>" + phone + html + "</div></div>";
      wrap = v.querySelector(".adminwrap"); wrap.dataset.key = key;
    }
    var m = wrap.querySelector(".adminmain");
    m.classList.remove("viewin"); void m.offsetWidth; m.classList.add("viewin");
    S._shellCache.set(location.hash, { kind: kind, key: key, html: m.innerHTML });   // shown, greyed out and inert, while a return visit refreshes
    if (S._shellCache.size > 20) S._shellCache.delete(S._shellCache.keys().next().value);
  };
  S._shellCache = new Map();   // keyed by the address bar, so a Map: no key can reach an object's prototype (CodeQL #10, 9 Nov 2026)

  // Build Assistant (part 18): the database decides who may use it. Only then is its script loaded.
  // Visitors, buyers, sellers, garages and staff who aren't developers never get the script or any of its data.
  function buildCheck() {
    if (S._buildLoaded || S._buildChecking || !S.isAdmin()) return;
    var tok = (S.state.session || {}).access_token;
    if (S._buildNo === tok) return;   // already told no (or Part 18 isn't there) for this session: don't ask on every page
    S._buildChecking = true;
    S.rpc("build_status").then(function (s) {
      if (!s || !s.allowed || !s.enabled) { S._buildChecking = false; S._buildNo = tok; return; }
      var tag = document.createElement("script"); tag.src = S.site + "assets/build-assistant.js?v=" + encodeURIComponent(C.build || ""); tag.defer = true;
      document.body.appendChild(tag);
    }).catch(function () { S._buildChecking = false; S._buildNo = tok; });
  }
  S.buildCheck = buildCheck;

  // ---------- work-area code, loaded when first needed (5 Nov 2026) ----------
  // Buyers and visitors get only the core and the public pages. Selling, garage and admin code loads the first time someone
  // goes there, in the same order as before (later files use earlier ones). Signed-in people get their own area's code
  // in the background once the page is idle, so their first tap there is quick too.
  var BUNDLES = {
    seller: ["app-seller"], garage: ["app-seller", "app-garage"], notify: ["app-notify"], promotions: ["app-promotions"], guide: ["app-guide"],
    admin: ["app-seller", "app-garage", "app-admin", "app-reports", "app-promotions", "app-notify"]
  };
  S.bundleFor = function (path) {
    if (/^\/admin(\/|$)/.test(path)) return "admin";
    if (/^\/garage(\/|$)/.test(path)) return "garage";
    if (/^\/(sell|my|offers|deals)(\/|$)/.test(path)) return "seller";
    if (/^\/promotions\//.test(path)) return "promotions";
    if (path === "/guide" || path === "/for-you") return "guide";
    if (path === "/account") return "notify";
    return null;
  };
  S._loaded = {}; S._loading = {};
  function loadScript(name) {
    if (S._loaded[name]) return Promise.resolve();
    if (S._loading[name]) return S._loading[name];
    return (S._loading[name] = new Promise(function (res, rej) {
      var t = document.createElement("script"); t.src = S.site + "assets/" + name + ".js?v=" + encodeURIComponent(C.build || ""); t.async = false;
      t.onload = function () { S._loaded[name] = true; res(); };
      t.onerror = function () { delete S._loading[name]; t.remove(); rej(new Error("Couldn't load this part of Saaz. Check your connection and try again.")); };
      document.body.appendChild(t);
    }));
  }
  S.need = function (bundle) {
    var list = bundle ? BUNDLES[bundle] : [];
    return list.reduce(function (p, n) { return p.then(function () { return loadScript(n); }); }, Promise.resolve());
  };
  function warmBundles() {
    var r = S.state.roles; if (!r || !r.signed_in || S._warmed) return; S._warmed = true;
    var go = function () { S.need(r.admin_account ? "admin" : r.garage ? "garage" : "seller").catch(function () {}); };
    if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 4000 }); else setTimeout(go, 2000);
  }

  // ---------- Back keeps your place (5 Nov 2026) ----------
  // Each history entry gets a number. A new page starts at the top; Back or Forward to an entry shows its last view at once
  // (greyed out while it refreshes) and returns to the same scroll position.
  try { history.scrollRestoration = "manual"; } catch (e) {}
  S._entry = 0; S._spot = {}; S._views = {};
  function entryKey() {
    var st = history.state;
    if (st && st.saazEntry) return { key: st.saazEntry, back: st.saazEntry !== S._curKey, same: st.saazEntry === S._curKey };   // same entry = a refresh after an action, not Back
    var k = Date.now() + "-" + (++S._entry);
    try { history.replaceState(Object.assign({}, st || {}, { saazEntry: k }), ""); } catch (e) {}
    return { key: k, back: false };
  }
  function rememberSpot() {
    var k = S._curKey, v = S.$("#view");
    if (!k || !v) return;
    S._spot[k] = window.scrollY;
    if (!v.classList.contains("is-busy")) S._views[k] = { html: v.innerHTML, cls: v.className };
    var ks = Object.keys(S._views); if (ks.length > 15) delete S._views[ks[0]];
  }
  window.addEventListener("hashchange", rememberSpot, true);   // capture: runs before the page changes

  // The page area greyed out and not taking clicks while the next page loads
  function setBusy(v, on) { v.classList.toggle("is-busy", on); v.inert = on; if (!on) clearTimeout(S._busyT); }
  var linkPending = false;
  S.render = function () {
    if (linkPending) return; // the Supabase client may change the address while it reads an email link
    if (AUTH_LINK) {
      var link = AUTH_LINK; AUTH_LINK = null; linkPending = true;
      var next = function () {
        linkPending = false;
        if (link.error) { history.replaceState(null, "", location.pathname + "#/signin"); setTimeout(function () { S.toast(link.error.replace(/\+/g, " ") + " Ask for a new link.", true); }, 600); }
        else {
          if (NEXT === "seller" || NEXT === "garage") S.mode(NEXT);
          if (NEXT === "sellnew") S.mode("seller");
          var land = link.type === "invite" ? "#/reset?first=1" : link.type === "recovery" ? "#/reset" : (NEXT === "sellnew" ? "#/sell/new" :
            link.type === "signup" ? "#/guide?welcome=1&as=" + (NEXT === "seller" || NEXT === "both" ? NEXT : "buyer") : NEXT === "seller" ? "#/my/cars" : "#/browse");
          history.replaceState(null, "", location.pathname + land);
        }
        S.render(); if (link.type === "signup") S.toast("Email confirmed. Welcome to Saaz.");
      };
      // Let the Supabase client read the sign-in from the address bar first, then tidy the address
      return S.db ? S.db.auth.getSession().then(next, next) : next();
    }
    var hash = location.hash.replace(/^#/, "") || "/";
    var path = hash.split("?")[0], query = new URLSearchParams(hash.split("?")[1] || "");
    var root = S.$("#app"), tok = S._tok = (S._tok || 0) + 1;
    if (!S.db) { root.innerHTML = "<div class='wrap pad'><div class='empty'><b>Saaz isn't connected yet</b><span>The database settings are missing from this build.</span></div></div>"; return; }
    var view0 = S.$("#view");
    // Keep the current page on screen while the next one loads. Only after 150 ms does it dim (and stop taking clicks),
    // so quick pages never flash. No blank "Loading" screen between pages.
    if (view0) { clearTimeout(S._busyT); S._busyT = setTimeout(function () { if (S._tok === tok) setBusy(view0, true); }, 150); }
    var ek = entryKey(); S._curKey = ek.key;
    var bundle = S.bundleFor(path);
    S.loadRoles(true).then(function () { return S.need(bundle).catch(function (e) { return e; }); }).then(function (loadErr) {
      if (tok !== S._tok) return;   // a newer click already started
      warmBundles();
      if (S.signedIn() && Date.now() - (S._tickAt || 0) > 60000) { S._tickAt = Date.now(); S.rpc("tick").catch(function () {}); } // garage time-outs and review expiry, at most once a minute
      var match = null, m;
      for (var i = 0; i < S.routes.length; i++) { m = S.routes[i].re.exec(path); if (m) { match = S.routes[i]; break; } }
      var area = S.signedIn() ? areaOf(path) : "";
      if (area === "admin" && !S.isAdmin()) area = "";  // no Admin bar on the "Page not found" a non-admin sees
      if (area && (area !== "garage" || S.state.roles.garage)) S.mode(area);
      buildCheck();
      var head = header(path, area), cls = "wrap pad" + (area || S.inAdmin() ? " inarea" : "");
      var keep = S.$("#view");
      if (!keep) {   // first page: draw the shell once
        root.innerHTML = head + "<main id='view' class='" + cls + "'><p class='loading'>Loading…</p></main>"; S._head = head; wireHeader();
      } else {
        if (S._head !== head) {   // the header or area bar changed: swap just those, the page area stays
          Array.prototype.slice.call(root.children).forEach(function (el) { if (el !== keep) el.remove(); });
          keep.insertAdjacentHTML("beforebegin", head); S._head = head; wireHeader();
        } else { var ac = S.$("#acct"); if (ac) ac.open = false; S.showUnread(path === "/inbox"); }
        keep.className = cls;
      }
      var view = S.$("#view");
      view._tok = tok;
      if (loadErr instanceof Error) { view.innerHTML = S.loadFailed(loadErr.message); setBusy(view, false); return; }
      // Back or Forward: show the last view of that entry at once, where it was, while the fresh page loads
      var back = ek.back && S._views[ek.key];
      if (back) { view.innerHTML = back.html; view.className = back.cls; setBusy(view, true); window.scrollTo({ top: S._spot[ek.key] || 0, behavior: "instant" }); }
      var done = function () {
        if (S._tok !== tok) return; setBusy(view, false);
        S.splitView(view);
        S.markImages(view);
        if (ek.back && S._spot[ek.key] != null) window.scrollTo({ top: S._spot[ek.key], behavior: "instant" });   // back to where you were
      };
      // A return visit to a page with a side menu shows what it showed last time, greyed out, until the fresh page is ready
      var cached = S._shellCache.get(location.hash), wrap0 = view.querySelector(":scope > .adminwrap");
      if (cached && wrap0 && wrap0.dataset.kind === cached.kind && wrap0.dataset.key === cached.key) wrap0.querySelector(".adminmain").innerHTML = cached.html;
      var notFound = "<div class='empty'><b>Page not found</b><span><a href='#/browse'>Browse cars</a></span></div>";
      // Inside Admin, a missing or failing page keeps the Admin menu, so there is always a way to the other Admin pages
      var inAdminShell = function (h) { if (area === "admin" && S.adminPage) S.adminPage(view, "", h); else view.innerHTML = h; };
      if (!match) { done(); inAdminShell(notFound); return; }
      // Admin pages look like any missing page unless this session passed the admin's authenticator (checked by the database)
      if (match.need === "admin" && !S.isAdmin()) { done(); view.innerHTML = notFound; return; }
      // Signed out (or the session ended) on a page that needs an account: a public page with a sign-in option, never the page itself
      if (match.need && !S.signedIn()) {
        done(); view.innerHTML = "<div class='empty'><b>Sign in to see this page</b><span><a class='btn small' href='#/signin' id='needsignin'>Sign in</a> or <a href='#/browse'>browse cars</a></span></div>";
        var ns = S.$("#needsignin"), here = location.hash; if (ns) ns.onclick = function () { S.after = here; };
        return;
      }
      if (!ek.back && !ek.same && window.scrollY > 0) window.scrollTo({ top: 0, behavior: "instant" });   // a new page starts at the top (smooth scrolling is for in-page links)
      var run; try { run = match.handler(view, m.slice(1), query); } catch (e0) { run = Promise.reject(e0); }
      Promise.resolve(run).then(done, function (e) {
        if (e === S.STALE || tok !== S._tok) return;   // a newer page took over
        done();
        view.className = cls;   // the page may have set its own full-width class (home) before it failed: keep the page margins
        var h = S.loadFailed(e);
        if (/^\/admin\/reports/.test(path) && S.reportShell) S.reportShell(view, path.split("/")[3] || "", query, h); else inAdminShell(h);
      });
    });
  };

  // ---------- one-form pages use the whole width (8 Nov 2026, see .split in app.css) ----------
  // A page marks its form column <div class='narrow' data-side='…'>; after it renders, the form goes on the left of the grid and
  // the side on the right. data-out names an element that moves to the side, so a look-up's answer appears beside its form.
  S.sidePic = function (name) {
    return "<figure class='side-pic'><img src='" + S.site + "assets/img/" + name + "-640.webp' srcset='" + S.site + "assets/img/" + name + "-640.webp 640w, " +
      S.site + "assets/img/" + name + "-1280.webp 1280w' sizes='(min-width: 1024px) 50vw, 1px' loading='lazy' decoding='async' alt=''></figure>";
  };
  var SIDES = {
    photo: function () { return S.sidePic("home-hero") + "<p class='side-note'>Used cars in Uganda, with the inspection report beside the price.</p>"; },
    join: function () {
      return S.sidePic("inspections") + "<h2>With a Saaz account</h2><ol class='steps one'>" +
        "<li><span class='n'>1</span><b>For you</b><span>Tell Saaz what you want to buy or sell, and see what fits: cars in your budget, or a plan to sell yours.</span></li>" +
        "<li><span class='n'>2</span><b>Save cars and make offers</b><span>Offers stay inside Saaz. Phone numbers are shared only once you and the seller agree.</span></li>" +
        "<li><span class='n'>3</span><b>Sell with a plan</b><span>What to prepare, what cars like yours sell for, and a certified garage's report on your car.</span></li></ol>";
    },
    verify: function () {
      return "<h2>What a check tells you</h2><ol class='steps one'><li><span class='n'>1</span><b>The report is real</b><span>Issued inside Saaz by a certified garage.</span></li>" +
        "<li><span class='n'>2</span><b>Nothing was changed</b><span>The report you hold matches the one the garage issued.</span></li>" +
        "<li><span class='n'>3</span><b>Whether it still counts</b><span>Reports last a set number of days; an expired one says so.</span></li></ol>";
    },
    track: function () { return S.sidePic("inspections") + "<p class='side-note'>The garage that inspects the car gives you the ID. It is also in your Saaz inbox.</p>"; }
  };
  S.splitView = function (view) {
    var n = view.querySelector(":scope > .narrow[data-side]"); if (!n || !SIDES[n.dataset.side]) return;
    var w = document.createElement("div"), a = document.createElement("aside"), out = n.querySelector("[data-out]");
    w.className = "split"; a.className = "side" + (n.dataset.side === "photo" ? " desk-only" : ""); a.setAttribute("data-ref", "page-side");   // a photo and one line add nothing on a phone
    n.parentNode.insertBefore(w, n); w.appendChild(n); w.appendChild(a);
    if (out) { a.appendChild(out); if (!out.innerHTML.trim()) out.innerHTML = SIDES[n.dataset.side](); }
    else a.innerHTML = SIDES[n.dataset.side]();
  };

  // ---------- CAPTCHA (Cloudflare Turnstile, 11 Nov 2026) ----------
  // Off until src/data/site.json has turnstileSiteKey. Then every form that signs in, creates an account or sends a reset email
  // gets a one-time token first: invisible unless Cloudflare wants a tap. Supabase checks it (Authentication, Attack Protection),
  // so a script can't sign in or sign up in bulk. One token per attempt: the check is redrawn each time.
  var tsLoad = null;
  S.captcha = function (form) {
    if (!C.turnstile) return Promise.resolve(undefined);
    if (!tsLoad) tsLoad = new Promise(function (res, rej) {
      var sc = document.createElement("script"); sc.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; sc.async = true;
      sc.onload = res; sc.onerror = function () { tsLoad = null; sc.remove(); rej(new Error("Couldn't load the security check. Check your connection and try again.")); };
      document.head.appendChild(sc);
    });
    return tsLoad.then(function () {
      return new Promise(function (res, rej) {
        var box = form.querySelector(".captcha");
        if (!box) { box = document.createElement("div"); box.className = "captcha"; box.setAttribute("data-ref", "captcha"); var btn = form.querySelector("button:not([type=button])"); form.insertBefore(box, btn || null); }
        if (box._ts != null) { try { window.turnstile.remove(box._ts); } catch (e) {} }
        var t = setTimeout(function () { rej(new Error("The security check took too long. Try again.")); }, 60000);
        var fail = function () { clearTimeout(t); rej(new Error("The security check didn't pass. Try again.")); };
        box._ts = window.turnstile.render(box, { sitekey: C.turnstile, appearance: "interaction-only", action: (form.id || "auth").replace(/[^a-z0-9_-]/gi, "") || "auth",
          callback: function (token) { clearTimeout(t); res(token); }, "error-callback": fail, "expired-callback": fail });
      });
    });
  };

  // ---------- sign in, sign up, passwords ----------
  var ROLES = [["buyer", "Buyer"], ["seller", "Seller"], ["garage", "Garage team"]];
  S.route("/signin", function (v) {
    v.innerHTML = "<div class='narrow' data-side='photo'><h1>Sign in</h1>" +
      "<form id='f' class='stack'><fieldset class='seg'><legend>Sign in as</legend>" + ROLES.map(function (r, i) {
        return "<label><input type='radio' name='as' value='" + r[0] + "'" + (r[0] === S.mode() || (!i && ["seller", "garage"].indexOf(S.mode()) < 0) ? " checked" : "") + "><span>" + r[1] + "</span></label>";
      }).join("") + "</fieldset>" +
      "<label>Email<input name='email' type='email' autocomplete='email' required></label>" +
      "<label>Password<input name='password' type='password' autocomplete='current-password' required></label>" +
      "<p class='err' id='err' role='alert'></p><button class='btn wide'>Sign in</button></form>" +
      "<p class='note'><a href='#/forgot'>Forgot your password?</a> · <a href='#/signup'>Create an account</a> · <a href='#/garage/apply'>Become a certified garage</a></p></div>" +
      "<section class='trustband' data-ref='trust-band' aria-label='On Saaz now' hidden></section>";   // filled from live data (app-public.js)
    if (S.fillTrustBand) S.fillTrustBand(S.$("[data-ref=trust-band]", v));
    S.$("#f").onsubmit = function (e) {
      e.preventDefault(); var f = S.form(e.target), err = S.$("#err"), b = e.target.querySelector("button");
      b.disabled = true; err.textContent = "";
      S.captcha(e.target).then(function (tk) { return S.db.auth.signInWithPassword({ email: f.email, password: f.password, options: { captchaToken: tk } }); }).then(function (r) {
        if (r.error) throw r.error;
        return S.loadRoles();
      }).then(function (roles) {
        if (f.as === "garage") return S.rpc("garage_sign_in").then(function (g) {
          if (!g.ok) { S.mode("buyer"); throw new Error(g.message); }
          S.mode("garage"); S.go("#/garage");
        });
        S.mode(f.as);
        return S.landing().then(S.go);
      }).catch(function (e2) { err.textContent = S.friendly(e2); b.disabled = false; });
    };
  });

  S.route("/signup", function (v) {
    S.track("signup_viewed");
    // Came from "Start selling" on #/sell: seller is ticked, and the email link brings them back to the listing form (next=sellnew)
    var selling = /^#\/sell\/new/.test(S.after || "");
    // 8 Nov 2026: "Both" joins Buy and Sell (one account does both). After the account exists, the guide picks up the goal
    // (skippable), unless they came to list a car right now. Answers given before signing up move to the account.
    var nextFor = function (as) { return as === "seller" ? (selling ? "sellnew" : "seller") : as === "both" ? "both" : "buyer"; };
    var pre = new URLSearchParams((location.hash.split("?")[1] || "")).get("as");
    v.innerHTML = "<div class='narrow' data-side='join'><h1>Create your Saaz account</h1><p class='lead'>" + (selling ? "One account to sell and buy. Next you add your car." : "One account to buy and sell.") + "</p>" +
      "<form id='f' class='stack'><fieldset class='seg'><legend>I'm here to</legend><label><input type='radio' name='as' value='buyer'" + (selling || pre === "seller" || pre === "both" ? "" : " checked") + "><span>Buy a car</span></label>" +
      "<label><input type='radio' name='as' value='seller'" + (selling || pre === "seller" ? " checked" : "") + "><span>Sell a car</span></label>" +
      "<label><input type='radio' name='as' value='both'" + (!selling && pre === "both" ? " checked" : "") + "><span>Both</span></label></fieldset>" +
      "<label>Full name<input name='name' autocomplete='name' required minlength='2'></label>" +
      "<label>Email<input name='email' type='email' autocomplete='email' required></label>" +

      "<label>Mobile number<input name='mobile' type='tel' autocomplete='tel' placeholder='+256 7XX XXX XXX' required></label>" +
      "<label>Password<input name='password' type='password' autocomplete='new-password' minlength='8' required></label>" +
      "<p class='err' id='err' role='alert'></p><button class='btn wide'>Create account</button></form>" +
      "<p class='note'>Placeholder: mobile numbers are not verified by SMS yet. Already have an account? <a href='#/signin'>Sign in</a></p></div>";
    S.$("#f").onsubmit = function (e) {
      e.preventDefault(); var f = S.form(e.target), err = S.$("#err"), b = e.target.querySelector("button");
      b.disabled = true; err.textContent = "";
      S.captcha(e.target).then(function (tk) { return S.db.auth.signUp({ email: f.email, password: f.password, options: { captchaToken: tk, data: { name: f.name, country: "UG", mobile: f.mobile, as: f.as === "seller" ? "seller" : f.as === "both" ? "both" : "buyer" }, emailRedirectTo: location.origin + location.pathname + "?next=" + nextFor(f.as) } }); })
        .then(function (r) {
          if (r.error) throw r.error;
          if (r.data.user && r.data.user.identities && !r.data.user.identities.length) throw new Error("exists");
          if (!r.data.session) {
            b.disabled = false;
            S.popup("Check your email", "<p>We sent a link to <strong>" + S.esc(f.email) + "</strong>. Open it to confirm your email; it signs you in" + (selling ? " and opens the form to list your car" : "") + ".</p><p class='note'>Nothing after a few minutes? Check spam.</p>", [
              { text: "Resend email", click: function (close, el) {
                el.disabled = true;
                S.captcha(e.target).then(function (tk) { return S.db.auth.resend({ type: "signup", email: f.email, options: { captchaToken: tk, emailRedirectTo: location.origin + location.pathname + "?next=" + nextFor(f.as) } }); })
                  .then(function (x) { if (x.error) throw x.error; el.textContent = "Sent again"; })
                  .catch(function (e3) { el.disabled = false; S.toast(S.friendly(e3), true); });
              } },
              { text: "OK", primary: true, click: function (close) { close(); S.go("#/signin"); } }]);
            return;
          }
          S.mode(f.as === "seller" ? "seller" : "buyer"); S.toast("Welcome to Saaz.");
          if (S.after) return S.go(S.after);
          return S.loadRoles().then(function () { return S.afterSignup(f.as); }).then(S.go);
        }).catch(function (e2) {
          var m = S.friendly(e2);
          // Same answer whether or not the email is taken, so the form can't be used to find out who has an account
          err.innerHTML = /exists|already registered/i.test(m) ? "We couldn't create an account with these details. If you already have one, <a href='#/signin'>sign in</a> or <a href='#/forgot'>reset your password</a>." : S.esc(m);
          b.disabled = false;
        });
    };
  });

  S.route("/forgot", function (v) {
    v.innerHTML = "<div class='narrow' data-side='photo'><h1>Reset your password</h1><form id='f' class='stack'><label>Email<input name='email' type='email' required></label>" +
      "<button class='btn wide'>Send reset link</button></form><p class='note'>The link in the email works once. <a href='#/signin'>Back to sign in</a></p></div>";
    S.$("#f").onsubmit = function (e) {
      e.preventDefault(); var f = S.form(e.target), b = e.target.querySelector("button"); b.disabled = true;
      S.captcha(e.target).then(function (tk) { return S.db.auth.resetPasswordForEmail(f.email, { captchaToken: tk, redirectTo: location.origin + location.pathname + "#/reset" }); }).then(function (r) {
        b.disabled = false;
        if (r && r.error && (/rate|too many|seconds/i.test(r.error.message || "") || r.error.code === "captcha_failed")) { S.toast(S.friendly(r.error), true); return; }
        S.popup("Check your email", "<p>If <strong>" + S.esc(f.email) + "</strong> has a Saaz account, a reset link is on its way.</p><p class='note'>Nothing after a few minutes? Check spam.</p>",
          [{ text: "OK", primary: true, click: function (close) { close(); S.go("#/signin"); } }]);
      }).catch(function (e2) { b.disabled = false; S.toast(S.friendly(e2), true); });   // the security check didn't load or pass
    };
  });
  // Email links land here (see EMAIL_CODE). One tap uses the code; invites and resets set the password in the same step.
  S.route("/confirm", function (v) {
    var code = EMAIL_CODE, ty = code && code.type;
    var used = function (msg) {
      var next = { invite: "Ask your garage owner, or Saaz, to send a new invite from the Team page.", recovery: "<a href='#/forgot'>Get a new reset link</a>.",
        signup: "<a href='#/signin'>Sign in</a>: if your email isn't confirmed yet, Saaz offers to send a new link." }[ty] || "<a href='#/signin'>Sign in</a>.";
      v.innerHTML = "<div class='narrow' data-side='photo'><h1>This link can't be used</h1><p>" + S.esc(msg || "Links from Saaz emails work once, and only until they expire.") + "</p><p>" + next + "</p></div>";
    };
    if (!code) return used();
    var pw = ty === "invite" || ty === "recovery";
    var title = { invite: "Set up your garage account", recovery: "Set a new password", signup: "Confirm your email", email_change: "Confirm your new email", magiclink: "Sign in to Saaz" }[ty] || "Continue";
    v.innerHTML = "<div class='narrow' data-side='photo'><h1>" + title + "</h1>" +
      (ty === "invite" ? "<p class='lead'>Choose a password. You'll use it with your email to sign in as Garage team.</p>" : "") +
      "<form id='f' class='stack'>" + (pw ? "<label>New password (8 characters or more)<input name='password' type='password' minlength='8' required autocomplete='new-password'></label>" +
        "<label>Type it again<input name='password2' type='password' minlength='8' required autocomplete='new-password'></label>" : "") +
      "<p class='err' id='err' role='alert'></p><button class='btn wide'>" + ({ invite: "Save password and open my dashboard", recovery: "Save new password", signup: "Confirm my email", email_change: "Confirm new email" }[ty] || "Continue") + "</button></form></div>";
    S.$("#f").onsubmit = function (e) {
      e.preventDefault(); var f = S.form(e.target), err = S.$("#err"), b = e.target.querySelector("button");
      if (pw && f.password !== f.password2) { err.textContent = "The two passwords don't match."; return; }
      b.disabled = true; err.textContent = "";
      S.db.auth.verifyOtp({ token_hash: code.token_hash, type: ty }).then(function (r) {
        if (r.error) { EMAIL_CODE = null; used(/expired|invalid/i.test(r.error.message) ? "This link has expired or was already used." : S.friendly(r.error)); throw null; }
        EMAIL_CODE = null;
        return pw ? S.db.auth.updateUser({ password: f.password }).then(function (u) { if (u.error) throw u.error; }) : null;
      }).then(function () {
        // Setting a password from an invite (or set-password) email = the garage invite is Accepted. Certification is separate.
        return pw ? S.rpc("accept_garage_invite").catch(function () {}) : null;
      }).then(function () { return S.loadRoles(); }).then(function (roles) {
        var meta = ((S.state.session || {}).user || {}).user_metadata || {};
        if (roles && roles.garage && (ty === "invite" || ty === "recovery")) {
          return S.rpc("garage_sign_in").then(function (g) {
            if (g && g.ok === false) { S.toast(g.message, true); S.go("#/browse"); return; }
            S.mode("garage"); S.toast(ty === "invite" ? "Password saved. Welcome to " + (roles.garage.name || "your garage") + "." : "Password saved."); S.go("#/garage");
          });
        }
        if (ty === "signup") {
          S.mode(meta.as === "seller" ? "seller" : "buyer"); S.toast("Email confirmed. Welcome to Saaz.");
          return NEXT === "sellnew" ? S.go("#/sell/new") : S.afterSignup(meta.as).then(S.go);
        }
        if (ty === "email_change") { S.toast("New email confirmed."); return S.go("#/account"); }
        S.toast(pw ? "Password saved." : "Signed in."); S.go(S.home());
      }).catch(function (x) { if (x) { err.textContent = S.friendly(x); b.disabled = false; } });
    };
  });
  S.route("/reset", function (v, m, q) {
    var first = q.get("first") === "1";
    if (!S.signedIn()) { v.innerHTML = "<div class='narrow' data-side='photo'><h1>This link has expired</h1><p>Links from Saaz emails work once. <a href='#/forgot'>Get a new link</a>.</p></div>"; return; }
    v.innerHTML = "<div class='narrow' data-side='photo'><h1>" + (first ? "Set your password" : "Set a new password") + "</h1>" +
      (first ? "<p class='lead'>Welcome to Saaz, " + S.esc(S.me().email) + ". Choose a password to finish setting up your account.</p>" : "") +
      "<form id='f' class='stack'><label>New password (8 characters or more)<input name='password' type='password' minlength='8' required autocomplete='new-password'></label>" +
      "<p class='err' id='err'></p><button class='btn wide'>Save password</button></form></div>";
    S.$("#f").onsubmit = function (e) {
      e.preventDefault(); var f = S.form(e.target);
      S.db.auth.updateUser({ password: f.password }).then(function (r) {
        if (r.error) throw r.error; S.toast("Password saved."); S.rpc("accept_garage_invite").catch(function () {});
        S.go(first && S.state.roles && S.state.roles.garage ? (S.mode("garage"), "#/garage") : S.home());
      })
        .catch(function (e2) { S.$("#err").textContent = S.friendly(e2) + " Open the link from your email again."; });
    };
  });

  // /account lives in app-notify.js since 11 Nov 2026 (loaded with it, see S.bundleFor): keeps the first visit inside its budget

  S.route("/inbox", function (v) {
    return S.q(S.db.from("notifications").select("*").eq("user_id", S.me().id).order("created_at", { ascending: false }).limit(100)).then(function (rows) {
      v.innerHTML = "<h1>Inbox</h1><p class='note'>Every notice lands here. Once Saaz switches SMS on, copies also go to your verified mobile if you allow them (<a href='#/account'>My account</a>). Email copies start once Saaz connects its email sender.</p>" +
        (rows.length ? "<ul class='list'>" + rows.map(function (n) {
          return "<li class='" + (n.read ? "" : "unread") + "'><a href='" + S.esc(S.safeHref(n.link, "#/inbox")) + "'>" + (n.read ? "<span>" + S.esc(n.body) + "</span>" : "<b>" + S.esc(n.body) + "</b><span class='new'>New</span>") + "<small>" + S.when(n.created_at) + " · " + S.esc(n.channels.join(", ")) + "</small></a></li>";
        }).join("") + "</ul>" : "<div class='empty'><b>No notices yet</b></div>");
      var unread = rows.filter(function (n) { return !n.read; }).map(function (n) { return n.id; });
      if (unread.length) S.rpc("mark_read", { p_ids: unread }).catch(function () {});
    });
  }, "user");

  // The site root is the home page for buyers and visitors; a seller, garage or admin goes to their own area's start page
  S.route("/", function (v, m, q) {
    var h = S.signedIn() ? S.home() : "#/browse";
    if (h !== "#/browse" && h !== "#/admin") return S.go(h);
    return S.homePage(v, q);
  });

  // Every field that must be filled in gets a red asterisk after its label
  S.markRequired = function (root) {
    S.$$("label", root || document).forEach(function (l) {
      if (l.querySelector(".req") || !l.querySelector("input[required],select[required],textarea[required]")) return;
      var star = document.createElement("span"); star.className = "req"; star.setAttribute("aria-hidden", "true"); star.textContent = " *";
      var field = l.querySelector("input,select,textarea");
      if (l.classList.contains("inline")) { l.appendChild(star); return; }
      // keep the label words and the * on one line: wrap everything before the field
      var words = document.createElement("span"); words.className = "lbl";
      while (l.firstChild && l.firstChild !== field && !(l.firstChild.contains && l.firstChild.contains(field))) words.appendChild(l.firstChild);
      words.appendChild(star); l.insertBefore(words, l.firstChild);
    });
  };
  if (window.MutationObserver) document.addEventListener("DOMContentLoaded", function () {
    new MutationObserver(function () { S.markRequired(S.$("#app")); }).observe(S.$("#app"), { childList: true, subtree: true });
  });

  window.addEventListener("hashchange", S.render);
  document.addEventListener("DOMContentLoaded", function () {
    if (S.db) S.db.auth.onAuthStateChange(function (ev, session) {
      if (ev === "PASSWORD_RECOVERY") S.go("#/reset");
      // Session ended without the Sign out button (expired, revoked, or signed out in another tab): same safe landing
      if (ev === "SIGNED_OUT" && !S._signingOut && S._wasSignedIn) S.signOut("Your session ended. Sign in again to continue.");
      if (session) S._wasSignedIn = true;
    });
    setTimeout(function () { S.trackVisit(); }, 3000);   // after roles are known, so Saaz staff aren't counted
    try { var bye = sessionStorage.getItem("saaz-bye"); if (bye) { sessionStorage.removeItem("saaz-bye"); setTimeout(function () { S.toast(bye); }, 400); } } catch (e) {}
    S.render();
  });
})();
