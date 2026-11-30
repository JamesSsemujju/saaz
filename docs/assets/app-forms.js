/* app-forms.js: form errors next to the field or the button, and they stay (29 Nov 2026). Loaded on every app page after app-core.js.
   Own file because app-core.js is at its weight budget (tools/ci/budgets.py); counted in the first visit like the others. */
(function () {
  var S = window.Saaz; if (!S) return;
  // Before: the browser's own bubble for a missing field (gone on the next tap, in the browser's words) and a toast for the
  // rest (gone after 4 seconds, far from the field). Now: a missing or wrong field gets its message under it, is marked for
  // screen readers (aria-invalid, aria-describedby) and the first one takes the cursor; it clears as soon as the field is right.
  // A failure after pressing a button in a form shows above that button and stays until the next try. Toasts are for news.
  function fieldMsg(el) {
    var v = el.validity, n = function (x) { return Number(x).toLocaleString("en-US"); };
    if (v.valueMissing) return el.type === "checkbox" ? "Tick this to go on." : el.type === "radio" || el.tagName === "SELECT" ? "Choose one." : el.type === "file" ? "Add a file." : "Fill this in.";
    if (v.typeMismatch) return el.type === "email" ? "Check the email address: it needs an @ and a dot." : el.type === "url" ? "Check the link: it starts with https://" : "Check this.";
    if (v.tooShort) return "Use at least " + el.minLength + " characters (now " + el.value.length + ").";
    if (v.tooLong) return "Use at most " + el.maxLength + " characters.";
    if (v.rangeUnderflow) return "Use " + n(el.min) + " or more.";
    if (v.rangeOverflow) return "Use " + n(el.max) + " or less.";
    if (v.stepMismatch) return "Use a number in steps of " + n(el.step) + ".";
    if (v.badInput) return "Type a number.";
    if (v.patternMismatch) return el.title || "Check the format.";
    return el.validationMessage || "Check this.";
  }
  function errFor(el) { return el.id ? document.getElementById(el.id + "-err") : null; }
  S.fieldError = function (el, msg) {
    if (!el.id) el.id = "fld-" + Math.random().toString(36).slice(2, 9);
    var m = errFor(el);
    if (!m) {
      m = document.createElement("p"); m.className = "field-err"; m.id = el.id + "-err"; m.setAttribute("data-ref", "field-error");
      var at = el.closest(".check") || (/^(radio|checkbox)$/.test(el.type) && el.closest("fieldset")) || el.closest("label") || el;
      // a label that is one cell of a grid of fields (home search, filters): the message goes inside that cell, under the field,
      // so it doesn't take a cell of its own and push the other fields and the button around
      var lab = el.closest("label"), cols = lab && lab === at && lab.parentElement ? getComputedStyle(lab.parentElement) : null;
      if (cols && /grid/.test(cols.display) && cols.gridTemplateColumns.trim().split(/\s+/).length > 1) { at = el; m.className += " in-cell"; }
      at.insertAdjacentElement("afterend", m);
    }
    m.textContent = msg; el.setAttribute("aria-invalid", "true");
    var d = (el.getAttribute("aria-describedby") || "").split(" ").filter(Boolean);
    if (d.indexOf(m.id) < 0) { d.push(m.id); el.setAttribute("aria-describedby", d.join(" ")); }
    return m;
  };
  S.fieldOk = function (el) {
    var m = errFor(el); if (m) m.remove();
    el.removeAttribute("aria-invalid");
    var d = (el.getAttribute("aria-describedby") || "").split(" ").filter(function (x) { return x && x !== el.id + "-err"; });
    if (d.length) el.setAttribute("aria-describedby", d.join(" ")); else el.removeAttribute("aria-describedby");
  };
  // A message for the whole form, above the button that was pressed (or the form's own .err line if it has one)
  S.formError = function (form, msg, btn) {
    var p = form.querySelector(".err");
    if (!p) {
      p = document.createElement("p"); p.className = "err"; p.setAttribute("role", "alert"); p.setAttribute("data-ref", "form-error"); p.setAttribute("data-made", "1");
      if (btn && form.contains(btn)) (btn.closest(".row") && form.contains(btn.closest(".row")) ? btn.closest(".row") : btn).insertAdjacentElement("beforebegin", p); else form.appendChild(p);
    }
    p.textContent = msg; return p;
  };
  var firstBad = null;
  document.addEventListener("invalid", function (e) {
    var el = e.target; e.preventDefault();   // no browser bubble: the message goes under the field instead
    S.fieldError(el, fieldMsg(el));
    if (!firstBad) { firstBad = el; el.focus(); setTimeout(function () { firstBad = null; }, 0); }
  }, true);
  var fixed = function (e) {
    var el = e.target;
    if (el.getAttribute && el.getAttribute("aria-invalid") === "true" && el.validity && el.validity.valid) S.fieldOk(el);
    var made = el.form && el.form.querySelector(".err[data-made]"); if (made) made.textContent = "";
  };
  document.addEventListener("input", fixed, true); document.addEventListener("change", fixed, true);
})();
