/* app-notify.js: Notifications (part 24). Account: mobile check and message settings. Admin: Outbox, notice channels,
   SMS opt-outs, Announcements. The database decides who gets what; the Edge Function send-outbox sends the SMS. */
(function () {
  var S = window.Saaz, esc = S.esc;

  // S.kick (ask the SMS sender to run) lives in app-core.js since 5 Nov 2026: every visitor's actions can queue an SMS

  // ---------- My account page (moved from app-core.js 11 Nov 2026; this file loads first on /account) ----------
  S.route("/account", function (v) {
    var p = S.me();
    v.innerHTML = "<div class='narrow acct-page'><h1>Your account</h1><section><h2>Details</h2><form id='f' class='stack'>" +
      "<label>Full name<input name='name' value='" + S.esc(p.name) + "' required minlength='2'></label>" +
      "<label>Mobile number<input name='mobile' type='tel' value='" + S.esc(p.mobile) + "' placeholder='+256 7XX XXX XXX'></label>" +
      "<p class='note'>" + (p.trusted ? "Trusted seller. " : "") + "Saaz operates in Uganda.</p><button class='btn'>Save details</button></form></section>" +
      "<section><h2>Password</h2><form id='pw' class='stack'><label>New password (8 characters or more)<input name='password' type='password' minlength='8' required autocomplete='new-password'></label>" +
      "<label>Type it again<input name='again' type='password' minlength='8' required autocomplete='new-password'></label><p class='err' id='pwerr' role='alert'></p><button class='btn'>Change password</button></form></section>" +
      "<section><h2>Email</h2><p>Now: <b>" + S.esc(p.email) + "</b></p><form id='em' class='stack'><label>New email<input name='email' type='email' required autocomplete='email'></label>" +
      "<p class='err' id='emerr' role='alert'></p><button class='btn'>Change email</button><p class='note'>Saaz sends a confirmation link. The change only happens once it is opened.</p></form></section>" +
      "<section data-ref='account-goals'><h2>What you're here to do</h2><div id='mygoals'><p class='note'>Loading…</p></div></section><div id='acctmsg'></div></div>";
    // 8 Nov 2026: goals can change any time, from here or For you, without starting over. They change what Saaz shows, never what the account may do.
    S.goals().then(function (g) {
      var el = S.$("#mygoals"); if (!el) return;
      var w = g && g.buying && g.selling ? "Buy and sell" : g && g.selling ? "Sell a car" : g && g.buying ? "Buy a car" : "";
      el.innerHTML = w ? "<p><b>" + w + "</b>. Saaz uses your answers for <a href='#/for-you'>For you</a>.</p><div class='row'><a class='btn ghost' href='#/guide?q=intent'>Change what you're here to do</a>" +
          "<a class='btn text' href='#/for-you'>Change your answers</a><button type='button' class='btn text' id='goalsreset'>Start over</button></div>"
        : "<p>Not set. <a href='#/guide'>Answer a few questions</a> and Saaz shows the cars that fit you, or a plan to sell yours.</p>";
      var rs = S.$("#goalsreset"); if (rs) rs.onclick = function () { S.confirmBtn(rs, function () { return S.saveGoals({ reset: true, buying: false, selling: false, step: null }).then(function () { S.toast("Your answers are cleared."); S.render(); }); }); };
    });
    if (S.accountMessages) S.accountMessages(S.$("#acctmsg"));
    S.$("#f").onsubmit = function (e) { e.preventDefault(); var f = S.form(e.target); S.act(e.target.querySelector("button"), function () { return S.rpc("update_profile", { p_name: f.name, p_country: "UG", p_mobile: f.mobile }); }, "Saved."); };
    S.$("#pw").onsubmit = function (e) {
      e.preventDefault(); var f = S.form(e.target), err = S.$("#pwerr"); err.textContent = "";
      if (f.password !== f.again) { err.textContent = "The two passwords don't match."; return; }
      // 11 Nov 2026: with "Require reauthentication" on (Supabase, Attack Protection), someone signed in for more than a day is
      // asked for a code Supabase emails them, then the change goes through. With it off, the first call simply works.
      var pwForm = e.target, b = pwForm.querySelector("button:not([type=button])"), code = pwForm.querySelector("input[name=nonce]");
      b.disabled = true;
      S.db.auth.updateUser(code ? { password: f.password, nonce: f.nonce } : { password: f.password }).then(function (r) {
        if (r.error) throw r.error;
        pwForm.reset(); var cl = pwForm.querySelector("[data-ref=pw-code]"); if (cl) cl.remove(); b.disabled = false; S.toast("Password changed.");
      }).catch(function (e2) {
        b.disabled = false;
        var c = e2 && (e2.code || ""), m = e2 && e2.message || "";
        if (c === "reauthentication_needed" || (!code && /reauthentication/i.test(m))) {
          return S.db.auth.reauthenticate().then(function (r2) {
            if (r2 && r2.error) throw r2.error;
            pwForm.insertAdjacentHTML("afterbegin", "<label data-ref='pw-code'>Code from your email<input name='nonce' inputmode='numeric' autocomplete='one-time-code' required maxlength='10'></label>");
            err.textContent = "For your safety, Saaz emailed a code to " + S.me().email + ". Enter it above, then press Change password again.";
            pwForm.querySelector("input[name=nonce]").focus();
          }).catch(function (e3) { err.textContent = S.friendly(e3); });
        }
        if (c === "reauthentication_not_valid" || (code && /reauthentication|nonce|code/i.test(m))) {
          var cl2 = pwForm.querySelector("[data-ref=pw-code]"); if (cl2) cl2.remove();   // a code works once: the next press sends a new one
          err.textContent = "That code isn't right or has expired. Press Change password to get a new one."; return;
        }
        err.textContent = S.friendly(e2);
      });
    };
    S.$("#em").onsubmit = function (e) {
      e.preventDefault(); var f = S.form(e.target), err = S.$("#emerr"); err.textContent = "";
      S.db.auth.updateUser({ email: f.email }, { emailRedirectTo: location.origin + location.pathname + "#/account" }).then(function (r) { if (r.error) throw r.error; e.target.reset(); S.toast("Check " + f.email + " for the confirmation link."); })
        .catch(function (e2) { err.textContent = S.friendly(e2); });
    };
  }, "user");

  // ---------- My account: mobile check and message settings ----------
  S.accountMessages = function (el) {
    if (!el) return;
    S.rpc("my_notify_prefs").then(function (p) {
      var tick = function (name, label, on, note) { return "<label class='inline'><input type='checkbox' name='" + name + "' value='1'" + (on ? " checked" : "") + "> " + label + (note ? " <small>" + note + "</small>" : "") + "</label>"; };
      var mob = !p.mobile ? "<p>No mobile number yet. Add it under Details above.</p>"
        : !p.mobile_ok ? "<p>" + esc(p.mobile) + ": Saaz sends SMS to Ugandan mobiles only (07XX XXX XXX).</p>"
        : p.phone_verified ? "<p><b>" + esc(p.mobile) + "</b> · Verified</p>"
        : "<p><b>" + esc(p.mobile) + "</b> · Not verified yet. " + (p.needs_verified ? "SMS go only to verified numbers." : "") + "</p>" +
          "<div class='row'><button type='button' class='btn ghost' id='pcsend'>Send me a code by SMS</button></div>" +
          "<form id='pccheck' class='inlineform' hidden><label>Code from the SMS<input name='code' inputmode='numeric' autocomplete='one-time-code' pattern='[0-9]{6}' maxlength='6' required></label><button class='btn small'>Check</button></form>" +
          "<p class='err' id='pcerr' role='alert'></p>";
      el.innerHTML = "<section data-ref='account-messages'><h2>Mobile number</h2>" + mob + "</section>" +
        "<section><h2>Messages from Saaz</h2><form id='npf' class='stack'>" +
        "<b>About your own cars, offers, deals and jobs</b>" + tick("alerts_sms", "SMS", p.alerts_sms) + tick("alerts_email", "Email", p.alerts_email, "starts once Saaz connects email") +
        "<b>News and offers from Saaz</b>" + tick("news_sms", "SMS", p.news_sms) + tick("news_email", "Email", p.news_email, "starts once Saaz connects email") +
        "<p class='note'>Everything also lands in your Saaz inbox. Saaz never asks for money or codes by SMS.</p><button class='btn'>Save message settings</button></form></section>";
      S.$("#npf").onsubmit = function (e) {
        e.preventDefault(); var f = S.form(e.target);
        S.act(e.target.querySelector("button"), function () { return S.rpc("set_notify_prefs", { p: { alerts_sms: f.alerts_sms === "1", alerts_email: f.alerts_email === "1", news_sms: f.news_sms === "1", news_email: f.news_email === "1" } }); }, "Message settings saved.");
      };
      var send = S.$("#pcsend"), chk = S.$("#pccheck"), er = S.$("#pcerr");
      if (send) send.onclick = function () {
        send.disabled = true; er.textContent = "";
        S.rpc("phone_send_code").then(function (r) {
          S.kick(true); chk.hidden = false; chk.querySelector("input").focus();
          S.toast("Code sent to " + r.sent_to + ". It works for " + r.expires_in_minutes + " minutes.");
          setTimeout(function () { send.disabled = false; send.textContent = "Send a new code"; }, 60000);
        }).catch(function (e2) { er.textContent = S.friendly(e2); send.disabled = false; });
      };
      if (chk) chk.onsubmit = function (e) {
        e.preventDefault(); var b = chk.querySelector("button"); b.disabled = true; er.textContent = "";
        S.rpc("phone_check_code", { p_code: S.form(chk).code }).then(function (r) {
          if (r.ok) { S.toast("Mobile number verified."); S.render(); return; }
          b.disabled = false; er.textContent = "That code isn't right. " + r.tries_left + " tries left.";
        }).catch(function (e2) { b.disabled = false; er.textContent = S.friendly(e2); });
      };
    }).catch(function () { el.innerHTML = ""; });   // before part 24 is in the database the section simply isn't shown
  };

  // ---------- Admin ----------
  // Admin pages draw through S.adminPage (app-admin.js), looked up at draw time: this file can load first
  var table = S.table;
  var WORD = { queued: "Waiting to send", sending: "Sending", sent: "Sent", failed: "Failed", held: "Held", skipped: "Not sent" };

  S.route("/admin/outbox", function (v, m, q) {
    var st = q.get("status") || null, ch = q.get("channel") || null, pg = +(q.get("page") || 1), full = !!(S.state.roles || {}).full_admin;
    return Promise.all([S.rpc("admin_outbox", { p_status: st, p_channel: ch, p_page: pg }), S.rpc("admin_notify_kinds"), full ? S.rpc("admin_announcements") : Promise.resolve(null)]).then(function (x) {
      var o = x[0], kinds = x[1], an = x[2], c = o.counts || {}, lr = o.last_run;
      var link = function (s, c2, label) { return "<a href='#/admin/outbox?" + new URLSearchParams(Object.assign({}, s ? { status: s } : {}, c2 ? { channel: c2 } : {})).toString() + "'" + (s === st && c2 === ch ? " aria-current='page'" : "") + ">" + label + "</a>"; };
      var n = function (k) { return c[k] || 0; };
      var sender = !lr ? "<p class='note'>The SMS sender has never run. Deploy send-outbox and set its Africa's Talking secrets (README, Notifications).</p>"
        : !lr.configured ? "<p class='note'><b class='warn'>SMS sender ran " + S.when(lr.at) + " but its Africa's Talking keys aren't set.</b> SMS wait here until they are.</p>"
        : "<p class='note'>SMS sender last ran " + S.when(lr.at) + ": " + lr.claimed + " taken, " + lr.sent + " sent, " + lr.failed + " failed." + (lr.note ? " <b class='warn'>" + esc(lr.note) + "</b>" : "") + "</p>";
      var rows = o.rows.map(function (r) {
        return "<tr><td>" + S.when(r.at) + "</td><td>" + esc(r.name || "") + (r.to ? "<small> " + esc(r.to) + "</small>" : "") + "</td><td>" + esc(r.channel.toUpperCase()) + " <small>" + esc(r.purpose) + "</small></td><td>" + esc(r.kind) + "</td><td>" + esc(r.body) + "</td><td>" +
          (r.status === "failed" ? "<b class='bad'>" : r.status === "held" || r.status === "skipped" ? "<b class='warn'>" : "<b>") + esc(WORD[r.status] || r.status) + "</b>" +
          (r.reason ? "<small> " + esc(r.reason) + "</small>" : "") + (r.status === "sent" && r.cost ? "<small> " + esc(r.cost) + "</small>" : "") + (r.status === "queued" && new Date(r.next_try_at) > new Date() ? "<small> from " + S.when(r.next_try_at) + "</small>" : "") + "</td><td>" +
          (r.status === "failed" && r.channel === "sms" && r.purpose !== "code" ? "<button class='btn small ghost' data-retry='" + r.id + "'>Send again</button>" : "") + "</td></tr>";
      });
      var pages = Math.max(1, Math.ceil(o.total / o.size));
      var kindsSec = "<section><h2>Channels for each notice</h2><p class='note'>The app inbox always gets every notice. Changes apply to new notices." + (full ? "" : " Only a Saaz admin can change these.") + "</p>" +
        table(["Notice", "Used so far", "SMS", "Email", ""], kinds.filter(function (k) { return ["announcement", "phone_code"].indexOf(k.kind) < 0; }).map(function (k) {
          var cur = k.override || k.seen || ["app"];
          return "<tr><td>" + esc(k.kind) + (k.override ? " <small>" + (k.by_admin ? "changed by an admin" : "Saaz default") + "</small>" : "") + "</td><td>" + (k.count || 0) + "</td>" +
            ["sms", "email"].map(function (chn) { return "<td><input type='checkbox' aria-label='" + esc(k.kind + " by " + chn) + "' data-kind='" + esc(k.kind) + "' data-ch='" + chn + "'" + (cur.indexOf(chn) >= 0 ? " checked" : "") + (full ? "" : " disabled") + "></td>"; }).join("") +
            "<td>" + (full ? "<button class='btn small ghost' data-kindsave='" + esc(k.kind) + "'>Save</button>" + (k.override ? " <button class='btn small text' data-kindclear='" + esc(k.kind) + "'>As built</button>" : "") : "") + "</td></tr>";
        })) + "</section>";
      var optSec = !an ? "" : "<section><h2>SMS opt-outs</h2><p class='note'>Numbers that asked Saaz to stop SMS (by phone, WhatsApp or in person). Checked before every SMS except phone check codes they ask for.</p>" +
        table(["Number", "When", "How they asked", ""], an.optouts.map(function (z) { return "<tr><td>" + esc(z.mobile) + "</td><td>" + S.day(z.at) + "</td><td>" + esc(z.reason) + "</td><td><button class='btn small text' data-optin='" + esc(z.mobile) + "'>Remove</button></td></tr>"; })) +
        "<form id='optf' class='inlineform'><label>Mobile<input name='mobile' type='tel' required placeholder='0772 123456'></label><label>How they asked<input name='reason' required minlength='10' maxlength='200' placeholder='Called Saaz on 3 Nov'></label><button class='btn small'>Stop SMS to this number</button></form></section>";
      S.adminPage(v, "outbox", "<div class='pagehead'><h2>Outbox</h2></div>" + sender +
        "<p class='note'>SMS: " + n("sms:sent") + " sent, " + n("sms:queued") + " waiting, " + n("sms:failed") + " failed, " + n("sms:skipped") + " not sent. Email: " + n("email:held") + " held (no email sender yet).</p>" +
        "<nav class='tabs' aria-label='Filter'>" + link(null, null, "All") + link("queued", "sms", "SMS waiting") + link("sent", "sms", "SMS sent") + link("failed", "sms", "SMS failed") + link("skipped", "sms", "SMS not sent") + link("held", "email", "Email held") + "</nav>" +
        table(["When", "To", "Channel", "Notice", "Message", "Status", ""], rows) +
        (pages > 1 ? "<nav class='pager' aria-label='Pages'>" + Array.apply(null, Array(Math.min(pages, 20))).map(function (_, i) { return i + 1 === o.page ? "<span aria-current='page'>" + (i + 1) + "</span>" : "<a href='#/admin/outbox?" + new URLSearchParams(Object.assign({ page: i + 1 }, st ? { status: st } : {}, ch ? { channel: ch } : {})).toString() + "'>" + (i + 1) + "</a>"; }).join("") + "</nav>" : "") +
        kindsSec + optSec);
      S.$$("[data-retry]", v).forEach(function (b) { b.onclick = function () { S.act(b, function () { return S.rpc("admin_outbox_retry", { p_id: +b.dataset.retry }); }, "Queued to send again."); }; });
      S.$$("[data-kindsave]", v).forEach(function (b) {
        b.onclick = function () {
          var k = b.dataset.kindsave, chs = ["app"].concat(S.$$("input[data-kind='" + k + "']:checked", v).map(function (i) { return i.dataset.ch; }));
          S.act(b, function () { return S.rpc("admin_notify_kind", { p_kind: k, p_channels: chs }); }, "Saved. New " + k + " notices use: " + chs.join(", ") + ".");
        };
      });
      S.$$("[data-kindclear]", v).forEach(function (b) { b.onclick = function () { S.act(b, function () { return S.rpc("admin_notify_kind", { p_kind: b.dataset.kindclear, p_channels: null }); }, "Back to the channels the notice was built with."); }; });
      var of = S.$("#optf"); if (of) of.onsubmit = function (e) { e.preventDefault(); var f = S.form(of); S.act(of.querySelector("button"), function () { return S.rpc("admin_sms_optout", { p_mobile: f.mobile, p_reason: f.reason, p_add: true }); }, "That number gets no more SMS."); };
      S.$$("[data-optin]", v).forEach(function (b) { b.onclick = function () { S.confirmBtn(b, function () { S.act(b, function () { return S.rpc("admin_sms_optout", { p_mobile: b.dataset.optin, p_reason: null, p_add: false }); }, "Removed from the opt-out list."); }); }; });
    });
  }, "admin");

  var AUD = [["all", "Everyone with a Saaz account"], ["sellers", "Sellers (listed a car)"], ["buyers", "Buyers (saved a car or made an offer)"], ["garages", "Certified garage teams"], ["promotion", "Entrants of a promotion"], ["custom", "Custom (filters and named people)"]];
  // BA-0013: a custom audience, built from filters on data Saaz has, plus people picked by name (part 25)
  function customText(fl) {
    if (!fl) return "";
    var bits = [];
    if (fl.roles && fl.roles.length) bits.push(fl.roles.join(" or "));
    if (fl.verified) bits.push("mobile verified");
    if (fl.active_days) bits.push("active in " + fl.active_days + " days");
    if (fl.joined_days) bits.push("joined in " + fl.joined_days + " days");
    if (fl.makes && fl.makes.length) bits.push("makes: " + fl.makes.join(", "));
    if (fl.models && fl.models.length) bits.push("models: " + fl.models.join(", "));
    if (fl.people && fl.people.length) bits.push("+ " + fl.people.length + " named");
    return bits.join("; ");
  }
  S.route("/admin/announce", function (v) {
    return S.rpc("admin_announcements").then(function (an) {
      var proms = an.promotions;
      S.adminPage(v, "announce", "<div class='pagehead'><h2>Announcements</h2></div><p class='lead'>One message to many people. It lands in each person's Saaz inbox. SMS go only to people who opted in, between 08:00 and 20:00 East Africa Time.</p>" +
        "<section><h2>New announcement</h2><form id='anf' class='stack'>" +
        "<label>Who<select name='audience'>" + AUD.map(function (a) { return "<option value='" + a[0] + "'>" + a[1] + "</option>"; }).join("") + "</select></label>" +
        "<label id='anpromo' hidden>Promotion<select name='promotion'>" + proms.map(function (p) { return "<option value='" + p.id + "'>" + esc(p.title) + "</option>"; }).join("") + "</select></label>" +
        "<fieldset id='ancustom' class='stack' hidden data-ref='custom-audience'><legend>Custom audience</legend>" +
          "<p class='note'>Everyone who matches all the filters you set, plus anyone you add by name. Leave a filter empty to ignore it.</p>" +
          "<div><b>Who they are</b> <small>any of these; none ticked means everyone</small></div>" +
          "<label class='inline'><input type='checkbox' name='r_sellers' value='1'> Sellers (listed a car)</label>" +
          "<label class='inline'><input type='checkbox' name='r_buyers' value='1'> Buyers (saved a car or made an offer)</label>" +
          "<label class='inline'><input type='checkbox' name='r_garages' value='1'> Certified garage teams</label>" +
          "<label class='inline'><input type='checkbox' name='verified' value='1'> Only verified mobiles</label>" +
          "<div class='row'><label>Active in the last (days)<input name='active_days' type='number' min='1' max='3650' placeholder='Any'></label>" +
          "<label>Joined in the last (days)<input name='joined_days' type='number' min='1' max='3650' placeholder='Any'></label></div>" +
          "<label>Car makes they listed or saved (commas)<input name='makes' maxlength='200' placeholder='Toyota, Subaru'></label>" +
          "<label>Car models they listed or saved (commas)<input name='models' maxlength='200' placeholder='Harrier, Forester'></label>" +
          "<div><b>Add people by name</b></div><div class='inlineform'><label>Name, email or mobile<input id='anpq' autocomplete='off' placeholder='At least 2 letters'></label><button type='button' class='btn small ghost' id='anpfind'>Find</button></div>" +
          "<ul class='list' id='anpres'></ul><p class='note' id='anpicked'>Nobody added by name.</p></fieldset>" +
        "<label>Message<textarea name='body' rows='3' minlength='10' maxlength='450' required placeholder='For example: New inspected Harriers this week. See them on Saaz.'></textarea></label><p class='note' id='ancount'>0 characters</p>" +
        "<label>Link (a Saaz page, optional)<input name='link' placeholder='#/browse' pattern='#/[^ ]*'></label>" +
        "<label class='inline'><input type='checkbox' name='sms' value='1'> Also by SMS (opted-in people only)</label>" +
        "<div class='row'><button type='button' class='btn ghost' id='anprev'>Check who gets it</button><button class='btn' id='ansend' disabled>Send</button></div><div id='anres'></div></form></section>" +
        "<section><h2>Sent</h2>" + table(["When", "By", "Who", "Message", "Inbox", "SMS"], an.list.map(function (a) {
          return "<tr><td>" + S.when(a.at) + "</td><td>" + esc(a.by || "") + "</td><td>" + esc((AUD.filter(function (x) { return x[0] === a.audience; })[0] || [0, a.audience])[1]) + (a.promotion ? "<small> " + esc(a.promotion) + "</small>" : "") + (a.filter ? "<small> " + esc(customText(a.filter)) + "</small>" : "") + "</td><td>" + esc(a.body) + "</td><td>" + (a.counts.app || 0) + "</td><td>" +
            (a.channels.indexOf("sms") >= 0 ? (a.counts.sms || 0) + "<small> (" + (a.counts.sms_skipped || 0) + " not sent)</small>" : "No") + "</td></tr>"; })) + "</section>");
      var f = S.$("#anf"), cnt = S.$("#ancount"), send = S.$("#ansend"), res = S.$("#anres"), seen = null, picked = [];
      var list = function (t) { return String(t || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 20); };
      var filter = function (d) {
        var o = { roles: ["sellers", "buyers", "garages"].filter(function (r) { return d["r_" + r] === "1"; }), verified: d.verified === "1",
          makes: list(d.makes), models: list(d.models), people: picked.map(function (x) { return x.id; }) };
        if (d.active_days) o.active_days = +d.active_days; if (d.joined_days) o.joined_days = +d.joined_days;
        return o;
      };
      var args = function () { var d = S.form(f), a = { p_audience: d.audience, p_promotion: d.audience === "promotion" ? d.promotion || null : null, p_channels: d.sms === "1" ? ["app", "sms"] : ["app"], p_body: d.body, link: d.link || null };
        if (d.audience === "custom") a.p_filter = filter(d); return a; };
      var stale = function () { send.disabled = true; seen = null; res.innerHTML = ""; };
      var showPicked = function () {
        S.$("#anpicked").innerHTML = picked.length ? "Added by name: " + picked.map(function (x, i) { return "<span class='chip'>" + esc(x.name || x.email) + " <button type='button' class='btn text' data-unpick='" + i + "' aria-label='Remove " + esc(x.name || x.email) + "'>×</button></span>"; }).join(" ") : "Nobody added by name.";
        S.$$("[data-unpick]", f).forEach(function (b) { b.onclick = function () { picked.splice(+b.dataset.unpick, 1); showPicked(); stale(); }; });
      };
      var find = function () {
        var q = S.$("#anpq").value.trim(); if (q.length < 2) { S.fieldError(S.$("#anpq"), "Type at least 2 letters."); S.$("#anpq").focus(); return; }
        S.rpc("admin_people_search", { p_q: q }).then(function (rows) {
          var el = S.$("#anpres");
          el.innerHTML = rows.length ? rows.map(function (x, i) { return "<li><span>" + esc(x.name || "") + " <small>" + esc(x.email || "") + (x.mobile ? " · " + esc(x.mobile) : "") + (x.verified ? " · verified" : "") + "</small></span> <button type='button' class='btn small ghost' data-pick='" + i + "'>Add</button></li>"; }).join("") : "<li class='note'>Nobody found.</li>";
          S.$$("[data-pick]", el).forEach(function (b) { b.onclick = function () { var x = rows[+b.dataset.pick]; if (!picked.some(function (y) { return y.id === x.id; })) picked.push(x); showPicked(); stale(); b.disabled = true; b.textContent = "Added"; }; });
        }).catch(function (e2) { S.toast(S.friendly(e2), true); });
      };
      S.$("#anpfind").onclick = find;
      S.$("#anpq").onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); find(); } };
      S.$$("#ancustom input", f).forEach(function (x) { if (x.id !== "anpq") x.addEventListener("change", stale); });
      f.audience.onchange = function () { S.$("#anpromo").hidden = f.audience.value !== "promotion"; S.$("#ancustom").hidden = f.audience.value !== "custom"; stale(); };
      f.body.oninput = function () { var l = ("Saaz: " + f.body.value + " Stop these in your Saaz account.").length; cnt.textContent = f.body.value.length + " characters · " + (l <= 160 ? 1 : Math.ceil(l / 153)) + " SMS part" + (l <= 160 ? "" : "s") + " each"; stale(); };
      [f.sms, f.link, f.promotion].forEach(function (x) { if (x) x.onchange = stale; });
      S.$("#anprev").onclick = function () {
        var a = args(), b = S.$("#anprev"); if (a.p_body.trim().length < 10) { S.fieldError(f.body, "Write the message first (10 characters or more)."); f.body.focus(); return; }
        b.disabled = true;
        S.rpc("admin_announce_preview", Object.assign({ p_audience: a.p_audience, p_promotion: a.p_promotion, p_channels: a.p_channels, p_body: a.p_body }, a.p_filter ? { p_filter: a.p_filter } : {})).then(function (p) {
          b.disabled = false; seen = JSON.stringify(a); send.disabled = !p.people;
          var why = Object.keys(p.sms_not_sent || {}).map(function (k) { return esc(k) + ": " + p.sms_not_sent[k]; }).join("; ");
          res.innerHTML = "<div class='box'><p><b>" + p.people + "</b> people get it in their Saaz inbox." + (p.sample && p.sample.length ? " <small>For example: " + p.sample.map(esc).join(", ") + (p.people > p.sample.length ? " and " + (p.people - p.sample.length) + " more" : "") + ".</small>" : "") + "</p>" + (a.p_channels.indexOf("sms") >= 0 ?
            "<p><b>" + p.sms + "</b> get an SMS (" + p.segments + " part" + (p.segments > 1 ? "s" : "") + " each), from " + S.when(p.sms_from) + ". " +
            (p.cost_ugx != null ? "Estimated cost UGX " + Number(p.cost_ugx).toLocaleString("en-US") + "." : "Cost unknown: set sms_price_ugx in Settings.") + "</p>" + (why ? "<p class='note'>No SMS: " + why + ".</p>" : "") : "") + "</div>";
        }).catch(function (e2) { b.disabled = false; S.toast(S.friendly(e2), true); });
      };
      f.onsubmit = function (e) {
        e.preventDefault(); var a = args();
        if (seen !== JSON.stringify(a)) { stale(); S.toast("Check who gets it first.", true); return; }
        S.confirmBtn(send, function () {
          S.act(send, function () { return S.rpc("admin_announce", Object.assign({ p_audience: a.p_audience, p_promotion: a.p_promotion, p_channels: a.p_channels, p_body: a.p_body, p_link: a.link }, a.p_filter ? { p_filter: a.p_filter } : {})); },
            function (r) { return "Sent to " + r.app + " inboxes" + (a.p_channels.indexOf("sms") >= 0 ? ", " + r.sms + " SMS queued" : "") + "."; });
        });
      };
    });
  }, "admin");
})();
