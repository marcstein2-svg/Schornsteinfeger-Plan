/*! Schornstein Planer – © 2026 Marc-André Stein-Bakowski. Alle Rechte vorbehalten.
 *  Kopieren, Verändern, Weitergeben oder Verkaufen – auch in Teilen – nur mit
 *  vorheriger schriftlicher Zustimmung. Nutzungsbedingungen: https://www.schornstein-planer.de/#nutzung */
/* Schornstein Planer – Zusatzfunktionen (alle einzeln abschaltbar unter 👤 Meine Angaben)
 *
 *   SPExtras   Einstellungen der Zusatzfunktionen
 *   SPQr       QR-Code auf dem Anmeldezettel (Terminseite, Anruf oder Kalender)
 *   SPSign     Unterschrift auf dem Bildschirm (als Linien gespeichert: klein und beim Drucken scharf)
 *   SPFotos    Fotos am Kunden (IndexedDB, damit der normale Speicher frei bleibt)
 *   SPAnrufer  Anrufer-Erkennung (nur in der App) und Kontakte-Datei (überall)
 */
(function () {
  "use strict";
  if (window.SPExtras) return;

  var KEY = "schornstein-planer-extras-v1";
  var DEF = { qr: false, qrArt: "seite", fotos: true, signWork: false, signList: false, signReceipt: false, anrufer: false, own: null };

  function E(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function $(id) { return document.getElementById(id); }
  function pad(n) { return String(n).padStart(2, "0"); }
  function today() { var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function fmtDay(s) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || "")); return m ? m[3] + "." + m[2] + "." + m[1] : ""; }
  function f2(v) { return (Math.round(v * 100) / 100).toFixed(2); }

  function read() {
    var o = null, r = {}, k;
    try { o = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) {}
    for (k in DEF) r[k] = o && o[k] !== undefined ? o[k] : DEF[k];
    return r;
  }
  function set(k, v) {
    var o = read(); o[k] = v;
    try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { alert("Die Einstellung konnte nicht gespeichert werden (Speicher voll)."); }
    try { window.dispatchEvent(new CustomEvent("sp-extras-changed", { detail: { key: k } })); } catch (e) {}
  }
  window.SPExtras = { sheet: sheet, deliver: deliver, get: read, on: function (k) { return !!read()[k]; }, set: set };

  var css = document.createElement("style");
  css.textContent =
    ".ex-bg{position:fixed;inset:0;z-index:10050;background:rgba(20,25,30,.58);display:flex;align-items:center;justify-content:center;padding:14px}" +
    ".ex-box{width:min(680px,100%);max-height:94vh;overflow:auto;background:#fff;color:#22272d;border-radius:17px;box-shadow:0 20px 60px rgba(0,0,0,.3);padding:18px}" +
    ".ex-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:12px}.ex-head strong{font-size:1.12rem}" +
    ".ex-sub{color:#6c757d;font-size:.84rem;line-height:1.45}" +
    ".ex-acts{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;margin-top:14px}" +
    ".ex-pad{position:relative;border:1.5px solid #c9ced2;border-radius:12px;background:#fff;overflow:hidden;touch-action:none}" +
    ".ex-pad canvas{display:block;width:100%;height:210px;touch-action:none;cursor:crosshair}" +
    ".ex-pad i{position:absolute;left:7%;right:7%;bottom:46px;border-bottom:1.5px solid #cfd4d9;pointer-events:none}" +
    ".ex-pad span{position:absolute;left:7%;bottom:20px;color:#8a9097;font-size:.78rem;pointer-events:none}" +
    ".ex-pad button{position:absolute;right:8px;top:8px;border:0;border-radius:8px;background:#eef0f2;padding:8px 12px;font:inherit;font-size:.82rem;font-weight:700;cursor:pointer}" +
    ".ex-err{color:#a02f2f;font-weight:700;font-size:.86rem;margin-top:8px}" +
    ".ex-gal{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px;margin-top:14px}" +
    ".ex-ph{border:1px solid #dfe3e6;border-radius:12px;overflow:hidden;background:#fbfbfc;padding:0;text-align:left;font:inherit;color:inherit;cursor:pointer}" +
    ".ex-ph img{display:block;width:100%;height:110px;object-fit:cover;background:#e9ecef}.ex-ph div{padding:7px 9px 9px;font-size:.8rem;line-height:1.35}.ex-ph b{display:block}" +
    ".ex-view img{display:block;max-width:100%;max-height:56vh;margin:0 auto 12px;border-radius:10px}" +
    ".ex-file{position:relative;overflow:hidden;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}" +
    ".ex-file input{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}" +
    ".ex-empty{margin-top:14px;padding:18px;border:1.5px dashed #cfd4d9;border-radius:12px;text-align:center;color:#6c757d;font-size:.88rem}" +
    ".ex-opt{margin:0 0 10px;border:1px solid var(--border,#dfe3e6);border-radius:12px;background:#fff;padding:12px 14px}" +
    ".ex-opt>label{display:flex;gap:11px;align-items:flex-start;font-weight:700;line-height:1.4;cursor:pointer;margin:0}" +
    ".ex-opt>label input{width:22px;height:22px;flex:0 0 22px;margin:0;accent-color:var(--gold,#c79a42)}" +
    ".ex-sublab{display:flex;gap:11px;align-items:flex-start;font-weight:700;font-size:.94rem;line-height:1.4;cursor:pointer;margin:0}.ex-sublab input{width:22px;height:22px;flex:0 0 22px;margin:0;accent-color:var(--gold,#c79a42)}" +
    ".ex-opt small{display:block;font-weight:500;color:var(--muted,#6c757d);font-size:.8rem;line-height:1.45;margin-top:2px}" +
    ".ex-in{margin:10px 0 0 33px}.ex-in[hidden]{display:none}.ex-own{display:flex;gap:12px;align-items:center;flex-wrap:wrap}" +
    ".ex-own svg{height:46px;max-width:170px;border-bottom:1px solid #cfd4d9}" +
    ".ex-sigrow{margin:12px 0 0;padding:11px 13px;border:1px solid #dfe3e6;border-radius:12px;background:#fbfbfc;display:flex;gap:10px;align-items:center;flex-wrap:wrap}" +
    ".ex-sigrow[hidden]{display:none}.ex-sigrow .t{flex:1 1 190px;font-size:.86rem;line-height:1.4}.ex-sigrow svg{height:34px;max-width:120px}" +
    "@media (max-width:600px){.ex-bg{padding:8px;align-items:flex-end}.ex-box{padding:15px;max-height:92vh}.ex-in{margin-left:0}}";
  document.head.appendChild(css);

  /* Fenster: Zurück-Taste (Android) und Escape schließen es über den Knopf mit data-x="close" */
  function sheet(html, label) {
    var bg = document.createElement("div");
    bg.className = "ex-bg";
    bg.innerHTML = '<div class="ex-box" role="dialog" aria-modal="true" aria-label="' + E(label) + '">' + html + "</div>";
    document.body.appendChild(bg);
    return bg;
  }
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    var all = document.querySelectorAll(".ex-bg"), top = all[all.length - 1];
    if (!top) return;
    e.stopImmediatePropagation();
    var c = top.querySelector('[data-x="close"]'); if (c) c.click();
  }, true);

  function canShareFiles() { return window.navigator.standalone === true || /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); }
  function deliver(blob, name, view) {
    function save() {
      var u = URL.createObjectURL(blob), a = document.createElement("a");
      var w = view ? window.open(u, "_blank") : null;
      if (!w) { a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
      setTimeout(function () { URL.revokeObjectURL(u); }, 600000);
    }
    if (!canShareFiles()) { save(); return; }
    try {
      var file = new File([blob], name, { type: blob.type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: name }).catch(function (err) { if (!err || err.name !== "AbortError") save(); });
        return;
      }
    } catch (e) {}
    save();
  }

  /* ============================================================
     QR-CODE
     ============================================================ */
  var PAGE = "https://www.schornstein-planer.de/termin.html#";
  /* So kurz wie möglich, damit die Punkte auf dem Zettel groß bleiben: Leerzeichen als „_“, Arbeiten als Kürzel */
  function short(t, n) { return encodeURIComponent(String(t || "").replace(/[~_]/g, " ").replace(/\s+/g, " ").trim().slice(0, n).trim()).replace(/%20/g, "_"); }
  var WCODE = { "Kehrung": "K", "Messung": "M", "Feststoffmessung": "F", "Feuerstättenschau": "S" };
  function icsEsc(s) { return String(s || "").replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\r?\n/g, "\\n"); }

  /* Inhalt: nur Termin und Betrieb – nie Name oder Anschrift des Kunden */
  function qrText(d) {
    var t = /(\d{2}):(\d{2})\D+(\d{2}):(\d{2})/.exec(d.time || ""), phone = "";
    var P = window.SchornsteinPlanerTermine, l = P && P.phones ? P.phones(d.phone) : [];
    if (l.length) phone = l[0].dial;
    var art = read().qrArt;
    if (art === "anruf") return phone ? "tel:" + phone : "";
    if (!d.iso || !t) return "";
    var day = d.iso.replace(/-/g, ""), from = t[1] + t[2], to = t[3] + t[4];
    var biz = /^\[/.test(d.business || "") ? "" : d.business || "", emp = /^\[/.test(d.employee || "") ? "" : d.employee || "";
    var works = (d.works || []).filter(function (w) { return w.on; }).map(function (w) { return w.t; }).join(", ");
    if (art === "kalender") {
      return ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "SUMMARY:" + icsEsc("Schornsteinfeger" + (works ? ": " + works : "")),
        "DTSTART:" + day + "T" + from + "00", "DTEND:" + day + "T" + to + "00", "DESCRIPTION:" + icsEsc([biz, phone].filter(Boolean).join(", ")),
        "END:VEVENT", "END:VCALENDAR"].join("\n");
    }
    var code = "", other = "";
    (d.works || []).forEach(function (w) { if (w.on) { if (WCODE[w.t]) code += WCODE[w.t]; else other = w.t; } });
    return PAGE + [day, from, to, phone.replace("+", ""), short(emp, 30), short(biz, 46), code, short(other, 24)].join("~").replace(/~+$/, "");
  }
  function qrCap() { var a = read().qrArt; return a === "anruf" ? "Scannen und anrufen" : a === "kalender" ? "In den Kalender" : "Anrufen · Kalender"; }

  var qrMemo = {};
  function matrix(text) {
    if (!text || typeof qrcode !== "function") return null;
    if (qrMemo[text]) return qrMemo[text];
    for (var lv = 0; lv < 2; lv++) {
      try {
        qrcode.stringToBytes = qrcode.stringToBytesFuncs["UTF-8"];
        var q = qrcode(0, lv ? "L" : "M"); q.addData(text); q.make();
        if (!lv && q.getModuleCount() > 37) continue;     // zu fein für den Zettel: weniger Fehlerkorrektur, größere Punkte
        return (qrMemo[text] = q);
      } catch (e) { if (lv) return null; }
    }
    return null;
  }
  function qrRows(q, fn) {   // zusammenhängende dunkle Punkte je Zeile
    var n = q.getModuleCount();
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) { var c0 = c; while (c < n && q.isDark(r, c)) c++; fn(r, c0, c - c0); }
  }
  window.SPQr = {
    on: function () { return read().qr; },
    text: qrText,
    caption: qrCap,
    plain: function (t) {
      var q = matrix(t), p = ""; if (!q) return "";
      var n = q.getModuleCount(); qrRows(q, function (r, c, w) { p += "M" + (c + 4) + " " + (r + 4) + "h" + w + "v1h-" + w + "z"; });
      return '<svg viewBox="0 0 ' + (n + 8) + " " + (n + 8) + '" shape-rendering="crispEdges" role="img" aria-label="QR-Code"><path fill="#fff" d="M0 0h' + (n + 8) + "v" + (n + 8) + 'H0z"/><path d="' + p + '"/></svg>';
    },
    svg: function (d, size) {
      var q = read().qr ? matrix(qrText(d)) : null; if (!q) return "";
      var p = ""; qrRows(q, function (r, c, w) { p += "M" + c + " " + r + "h" + w + "v1h-" + w + "z"; });
      return '<svg viewBox="0 0 ' + q.getModuleCount() + " " + q.getModuleCount() + '" shape-rendering="crispEdges" style="display:block;width:' + size + ";height:" + size + '"><path d="' + p + '" fill="#000"/></svg>';
    },
    pdf: function (d, x, yTop, size, H) {
      var q = read().qr ? matrix(qrText(d)) : null; if (!q) return "";
      var m = size / q.getModuleCount(), o = "q 0 0 0 rg ";
      qrRows(q, function (r, c, w) { o += (x + c * m).toFixed(3) + " " + (H - yTop - (r + 1) * m).toFixed(3) + " " + (w * m).toFixed(3) + " " + m.toFixed(3) + " re "; });
      return o + "f Q";
    }
  };

  /* ============================================================
     UNTERSCHRIFT
     ============================================================ */
  /* Linien vereinfachen (Douglas-Peucker), damit eine Unterschrift nur wenige hundert Zeichen braucht */
  function simplify(p, eps) {
    if (p.length < 3) return p;
    var keep = [0, p.length - 1], st = [[0, p.length - 1]];
    while (st.length) {
      var s = st.pop(), a = p[s[0]], b = p[s[1]], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.sqrt(dx * dx + dy * dy), max = 0, at = -1;
      for (var i = s[0] + 1; i < s[1]; i++) {
        var q = p[i], d = len ? Math.abs(dy * (q[0] - a[0]) - dx * (q[1] - a[1])) / len : Math.hypot(q[0] - a[0], q[1] - a[1]);
        if (d > max) { max = d; at = i; }
      }
      if (max > eps) { keep.push(at); st.push([s[0], at], [at, s[1]]); }
    }
    return keep.sort(function (x, y) { return x - y; }).map(function (i) { return p[i]; });
  }
  function pack(strokes) {
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    strokes.forEach(function (s) { s.forEach(function (p) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }); });
    var k = 600 / Math.max(x1 - x0, y1 - y0, 1);
    var d = strokes.map(function (s) {
      var pts = simplify(s.map(function (p) { return [(p[0] - x0) * k, (p[1] - y0) * k]; }), 1.6).map(function (p) { return [Math.round(p[0]), Math.round(p[1])]; });
      var px = 0, py = 0;
      return pts.map(function (p) { var o = (p[0] - px) + "," + (p[1] - py); px = p[0]; py = p[1]; return o; }).join(" ");
    }).join(";");
    return { d: d, w: Math.max(1, Math.round((x1 - x0) * k)), h: Math.max(1, Math.round((y1 - y0) * k)) };
  }
  function unpack(sig) {
    return String(sig && sig.d || "").split(";").filter(Boolean).map(function (s) {
      var x = 0, y = 0;
      return s.split(" ").map(function (t) { var a = t.split(","); x += +a[0] || 0; y += +a[1] || 0; return [x, y]; });
    });
  }
  function valid(sig) { return !!(sig && typeof sig.d === "string" && /^[-\d,; ]+$/.test(sig.d) && sig.w > 0 && sig.h > 0); }

  /* opts: title, text (HTML), name, nameLabel, works (Text zum Bearbeiten) → { d, w, h, name, works } oder null */
  function openSign(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var bg = sheet(
        '<div class="ex-head"><strong>' + E(opts.title || "Unterschrift") + '</strong><button type="button" class="btn btn-light" data-x="close">Abbrechen</button></div>' +
        (opts.text ? '<div class="ex-sub" style="margin:-4px 0 12px;font-size:.92rem;color:#22272d">' + opts.text + "</div>" : "") +
        (opts.works != null ? '<div class="field" style="margin-bottom:10px"><label for="exSgWorks">Durchgeführte Arbeiten</label><textarea id="exSgWorks" rows="2"></textarea></div>' : "") +
        (opts.nameLabel ? '<div class="field" style="margin-bottom:10px"><label for="exSgName">' + E(opts.nameLabel) + '</label><input id="exSgName" type="text" autocomplete="off" maxlength="60"></div>' : "") +
        '<div class="ex-pad" data-no-swipe><canvas></canvas><i></i><span>Bitte hier unterschreiben</span><button type="button" data-x="clear">Neu</button></div>' +
        '<div class="ex-err" hidden></div>' +
        '<div class="ex-acts"><button type="button" class="btn btn-primary" data-x="ok">✓ Unterschrift übernehmen</button></div>', opts.title || "Unterschrift");
      var cv = bg.querySelector("canvas"), ctx = cv.getContext("2d"), strokes = [], cur = null, hint = bg.querySelector(".ex-pad span"), err = bg.querySelector(".ex-err");
      if ($("exSgName")) $("exSgName").value = opts.name || "";
      if ($("exSgWorks")) $("exSgWorks").value = opts.works || "";

      function paint() {
        var r = cv.getBoundingClientRect(), dpr = Math.min(3, window.devicePixelRatio || 1);
        if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, r.width, r.height);
        ctx.lineCap = ctx.lineJoin = "round"; ctx.lineWidth = 2.6; ctx.strokeStyle = "#14233f";
        strokes.forEach(function (s) {
          ctx.beginPath(); ctx.moveTo(s[0][0], s[0][1]);
          if (s.length === 1) ctx.lineTo(s[0][0] + 0.1, s[0][1]);
          for (var i = 1; i < s.length; i++) ctx.lineTo(s[i][0], s[i][1]);
          ctx.stroke();
        });
        hint.hidden = strokes.length > 0;
      }
      function pt(e) { var r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
      cv.addEventListener("pointerdown", function (e) {
        if (cur || (e.pointerType === "mouse" && e.button)) return;
        e.preventDefault();
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();   // Tastatur schließen
        try { cv.setPointerCapture(e.pointerId); } catch (x) {}
        cur = { id: e.pointerId, p: [pt(e)] }; strokes.push(cur.p); err.hidden = true; paint();
      });
      cv.addEventListener("pointermove", function (e) {
        if (!cur || e.pointerId !== cur.id) return;
        e.preventDefault();
        var l = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
        (l.length ? l : [e]).forEach(function (x) { cur.p.push(pt(x)); }); paint();
      });
      function up(e) { if (cur && e.pointerId === cur.id) cur = null; }
      cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
      ["touchstart", "touchmove"].forEach(function (t) { cv.addEventListener(t, function (e) { e.preventDefault(); }, { passive: false }); });
      window.addEventListener("resize", paint);

      function finish(v) { window.removeEventListener("resize", paint); bg.remove(); resolve(v); }
      function fail(t) { err.textContent = t; err.hidden = false; }
      bg.addEventListener("click", function (e) {
        var b = e.target.closest("[data-x]"); if (!b) return;
        var x = b.getAttribute("data-x");
        if (x === "close") return finish(null);
        if (x === "clear") { strokes = []; paint(); return; }
        var n = strokes.reduce(function (a, s) { for (var i = 1; i < s.length; i++) a += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]); return a; }, 0);
        if (n < 40) return fail("Bitte zuerst im Feld unterschreiben.");
        if ($("exSgWorks") && !$("exSgWorks").value.trim()) return fail("Bitte die durchgeführten Arbeiten eintragen.");
        var r = pack(strokes);
        if ($("exSgName")) r.name = $("exSgName").value.trim();
        if ($("exSgWorks")) r.works = $("exSgWorks").value.trim();
        finish(r);
      });
      paint();
    });
  }

  window.SPSign = {
    open: openSign,
    valid: valid,
    svg: function (sig) {
      if (!valid(sig)) return "";
      var p = unpack(sig).map(function (s) { return "M" + s.map(function (q) { return q.join(" "); }).join("L") + (s.length === 1 ? "l1 0" : ""); }).join("");
      return '<svg viewBox="-8 -8 ' + (sig.w + 16) + " " + (sig.h + 16) + '" role="img" aria-label="Unterschrift"><path d="' + p + '" fill="none" stroke="#14233f" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    },
    /* PDF: Unterschrift in das Feld (x, y von oben, Breite, Höhe) einpassen – links, auf der Linie stehend */
    pdf: function (sig, x, yTop, w, h, H) {
      if (!valid(sig)) return "";
      var k = Math.min(w / sig.w, h / sig.h), y0 = yTop + h - sig.h * k;
      return "q 1 J 1 j [] 0 d 0.08 0.14 0.25 RG 1.05 w " + unpack(sig).map(function (s) {
        return s.map(function (p, i) { return f2(x + p[0] * k) + " " + f2(H - y0 - p[1] * k) + (i ? " l" : " m"); }).join(" ") + (s.length === 1 ? " " + f2(x + s[0][0] * k + 0.1) + " " + f2(H - y0 - s[0][1] * k) + " l" : "") + " S";
      }).join(" ") + " Q";
    }
  };

  /* ============================================================
     FOTOS AM KUNDEN
     ============================================================ */
  var CATS = [["feuer", "Feuerstätte"], ["typ", "Typenschild"], ["schorn", "Schornstein"], ["mangel", "Mangel"], ["zugang", "Zugang"], ["sonst", "Sonstiges"]];
  function catName(c) { for (var i = 0; i < CATS.length; i++) if (CATS[i][0] === c) return CATS[i][1]; return "Sonstiges"; }
  var dbP = null, counts = {}, bytes = 0, total = 0;

  function db() {
    return dbP || (dbP = new Promise(function (ok, no) {
      if (!window.indexedDB) return no(new Error("kein Speicher"));
      var r = indexedDB.open("schornstein-planer-fotos", 1);
      r.onupgradeneeded = function () { r.result.createObjectStore("fotos", { keyPath: "id" }).createIndex("kid", "kid"); };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { dbP = null; no(r.error); };
    }));
  }
  function tx(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (ok, no) {
        var t = d.transaction("fotos", mode), res = fn(t.objectStore("fotos"));
        t.oncomplete = function () { ok(res && "result" in res ? res.result : undefined); };
        t.onerror = t.onabort = function () { no(t.error || new Error("Speicherfehler")); };
      });
    });
  }
  function recount() {
    counts = {}; bytes = 0; total = 0;
    return db().then(function (d) {
      return new Promise(function (ok) {
        var c = d.transaction("fotos").objectStore("fotos").openCursor();
        c.onsuccess = function () {
          var k = c.result; if (!k) return ok();
          counts[k.value.kid] = (counts[k.value.kid] || 0) + 1; total++; bytes += (k.value.data || "").length + (k.value.meta || "").length; k.continue();
        };
        c.onerror = function () { ok(); };
      });
    }).catch(function () {}).then(function () { try { window.dispatchEvent(new CustomEvent("sp-fotos-changed")); } catch (e) {} });
  }
  /* Wie alle App-Daten liegen auch die Fotos nur verschlüsselt auf dem Gerät (gleicher Schlüssel wie der übrige Speicher) */
  function seal(f) {
    return { id: f.id, kid: f.kid, at: f.at, meta: window.spSec.seal(JSON.stringify({ date: f.date, cat: f.cat, note: f.note || "", w: f.w, h: f.h, thumb: f.thumb || "" })), data: window.spSec.seal(f.data) };
  }
  function unseal(r) {
    var m = null; try { m = JSON.parse(window.spSec.open(r.meta)); } catch (e) {}
    if (!m) return null;
    m.id = r.id; m.kid = r.kid; m.at = r.at;
    var full = null;
    Object.defineProperty(m, "data", { enumerable: true, get: function () { if (full === null) full = window.spSec.open(r.data) || ""; return full; } });   // großes Bild erst bei Bedarf entschlüsseln
    return m;
  }
  function byCustomer(kid) { return tx("readonly", function (s) { return s.index("kid").getAll(kid); }).then(function (l) { return (l || []).map(unseal).filter(Boolean).sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); }); }); }

  function scaled(src, w, h, max, q) {
    var k = Math.min(1, max / Math.max(w, h)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    var x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = "high"; x.drawImage(src, 0, 0, c.width, c.height);
    return { data: c.toDataURL("image/jpeg", q), w: c.width, h: c.height };
  }
  function loadImage(file) {
    return new Promise(function (ok, no) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () { ok(im); setTimeout(function () { URL.revokeObjectURL(u); }, 1000); };
      im.onerror = function () { URL.revokeObjectURL(u); no(new Error("Bild nicht lesbar")); };
      im.src = u;
    });
  }
  function addFile(kid, file, cat) {
    return loadImage(file).then(function (im) {
      var w = im.naturalWidth, h = im.naturalHeight, big = scaled(im, w, h, 1500, 0.78), th = scaled(im, w, h, 320, 0.7);
      var rec = seal({ id: "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), kid: kid, at: new Date().toISOString(), date: today(), cat: cat, note: "", data: big.data, w: big.w, h: big.h, thumb: th.data });
      return tx("readwrite", function (s) { return s.put(rec); });
    });
  }
  function custLine(k) { var K = window.SPKunden; return [k.name, K && K.addressLine ? K.addressLine(k) : ""].filter(Boolean).join(" · "); }

  function openGallery(kid, onChange) {
    var k = window.SPKunden && window.SPKunden.get(kid); if (!k) return;
    var cat = "feuer", list = [], busy = "", bg = sheet("", "Fotos"), box = bg.querySelector(".ex-box");
    function draw() {
      box.innerHTML =
        '<div class="ex-head"><div><strong>📷 Fotos</strong><div class="ex-sub">' + E(custLine(k)) + '</div></div><button type="button" class="btn btn-light" data-x="close">Schließen</button></div>' +
        '<div class="field" style="margin-bottom:10px"><label for="exCat">Was ist auf dem neuen Foto?</label><select id="exCat">' + CATS.map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === cat ? " selected" : "") + ">" + c[1] + "</option>"; }).join("") + "</select></div>" +
        '<div style="display:flex;gap:8px;flex-wrap:wrap"><label class="btn btn-primary ex-file">📷 Foto aufnehmen<input type="file" accept="image/*" capture="environment" data-add></label>' +
        '<label class="btn btn-light ex-file">🖼 Aus Fotos wählen<input type="file" accept="image/*" multiple data-add></label>' +
        (list.length ? '<button type="button" class="btn btn-light" data-x="pdf">📄 Foto-Bericht (PDF)</button>' : "") + "</div>" +
        (busy ? '<p class="ex-sub" style="margin:10px 0 0">' + E(busy) + "</p>" : "") +
        (list.length ? '<div class="ex-gal">' + list.map(function (f) {
          return '<button type="button" class="ex-ph" data-x="view" data-id="' + E(f.id) + '"><img alt="' + E(catName(f.cat)) + '" src="' + E(/^data:image\/jpeg;base64,/.test(f.thumb) ? f.thumb : f.data) + '"><div><b>' + E(catName(f.cat)) + '</b><span class="ex-sub">' + E(fmtDay(f.date)) + "</span>" + (f.note ? "<br>" + E(f.note) : "") + "</div></button>";
        }).join("") + "</div>" : '<div class="ex-empty">Noch keine Fotos. Zum Beispiel Feuerstätte, Typenschild oder einen Mangel aufnehmen – beim nächsten Termin hast du alles griffbereit.</div>') +
        '<p class="ex-sub" style="margin:14px 0 0">Die Fotos bleiben auf diesem Gerät und kommen mit in die Gesamtsicherung.</p>';
    }
    function reload() { return byCustomer(kid).then(function (l) { list = l; draw(); }, function () { busy = "Die Fotos können in diesem Browser nicht gespeichert werden (z. B. im privaten Modus)."; draw(); }); }
    function changed() { return recount().then(function () { if (onChange) onChange(); }); }

    bg.addEventListener("change", function (e) {
      if (e.target.id === "exCat") { cat = e.target.value; return; }
      if (!e.target.hasAttribute("data-add")) return;
      var files = [].slice.call(e.target.files || []), bad = 0; if (!files.length) return;
      var c = cat;
      busy = files.length === 1 ? "Foto wird gespeichert …" : files.length + " Fotos werden gespeichert …"; draw();
      try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (x) {}
      files.reduce(function (p, f) { return p.then(function () { return addFile(kid, f, c); }).catch(function (err) { bad++; console.warn("Foto:", err); }); }, Promise.resolve()).then(function () {
        busy = bad ? (bad === 1 ? "1 Foto konnte" : bad + " Fotos konnten") + " nicht gespeichert werden (Format nicht lesbar oder Speicher voll)." : "";
        return reload();
      }).then(changed);
    });
    bg.addEventListener("click", function (e) {
      var b = e.target.closest("[data-x]"); if (!b) return;
      var x = b.getAttribute("data-x");
      if (x === "close") { bg.remove(); return; }
      if (x === "pdf") { report(k, list); return; }
      if (x === "view") { var f = list.filter(function (y) { return y.id === b.getAttribute("data-id"); })[0]; if (f) openPhoto(f, k, function () { reload().then(changed); }); }
    });
    draw(); reload();
  }

  function openPhoto(f, k, onChange) {
    var bg = sheet(
      '<div class="ex-view"><div class="ex-head"><div><strong>' + E(catName(f.cat)) + '</strong><div class="ex-sub">' + E(fmtDay(f.date)) + '</div></div><button type="button" class="btn btn-light" data-x="close">Schließen</button></div>' +
      '<img alt="Foto" src="' + E(f.data) + '">' +
      '<div class="sp-form-grid"><div class="field"><label for="exPhCat">Art</label><select id="exPhCat">' + CATS.map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === f.cat ? " selected" : "") + ">" + c[1] + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label for="exPhNote">Notiz</label><input id="exPhNote" type="text" maxlength="200" autocomplete="off" placeholder="z. B. Kessel im Keller, Baujahr 2009"></div></div>' +
      '<div class="ex-acts"><button type="button" class="btn btn-danger" data-x="del">Löschen</button><button type="button" class="btn btn-light" data-x="share">Teilen / Sichern</button><button type="button" class="btn btn-primary" data-x="save">Speichern</button></div></div>', "Foto ansehen");
    bg.querySelector("#exPhNote").value = f.note || "";
    bg.addEventListener("click", function (e) {
      var b = e.target.closest("[data-x]"); if (!b) return;
      var x = b.getAttribute("data-x");
      if (x === "close") return bg.remove();
      if (x === "share") return deliver(new Blob([bin(f.data)], { type: "image/jpeg" }), "Foto_" + catName(f.cat) + "_" + f.date + ".jpg");
      if (x === "del") {
        if (!confirm("Dieses Foto löschen?")) return;
        tx("readwrite", function (s) { return s.delete(f.id); }).then(function () { bg.remove(); onChange(); }); return;
      }
      f.cat = bg.querySelector("#exPhCat").value; f.note = bg.querySelector("#exPhNote").value.trim();
      tx("readwrite", function (s) { return s.put(seal(f)); }).then(function () { bg.remove(); onChange(); }, function () { alert("Das Foto konnte nicht gespeichert werden (Speicher voll)."); });
    });
  }
  function bin(dataUrl) { var s = atob(dataUrl.slice(dataUrl.indexOf(",") + 1)), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }

  /* ---------- Foto-Bericht: A4, zwei Fotos je Seite, mit Firmenlogo ---------- */
  var CP = { "€": 0x80, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97 };
  function pEsc(s) {
    var o = "";
    String(s || "").split("").forEach(function (ch) { var c = ch.charCodeAt(0); o += c < 32 ? " " : c < 128 || (c >= 160 && c <= 255) ? ch : CP[ch] ? String.fromCharCode(CP[ch]) : ""; });
    return o.replace(/([\\()])/g, "\\$1");
  }
  function reportPdf(k, list) {
    var W = 595.28, H = 841.89, ML = 48, CW = W - 96, pages = [], ops, y, cx = document.createElement("canvas").getContext("2d");
    var plan = {}; try { plan = (JSON.parse(localStorage.getItem("schornstein-planer-v8") || "{}") || {}).appointmentSettings || {}; } catch (e) {}
    function wid(s, b, z) { cx.font = (b ? "bold " : "") + "100px Helvetica, Arial, sans-serif"; return cx.measureText(s).width * z / 100; }
    function T(x, yy, s, z, b, c) { ops.push("BT /" + (b ? "F2" : "F1") + " " + z + " Tf " + (c || "0.13 0.15 0.18") + " rg " + f2(x) + " " + f2(H - yy) + " Td (" + pEsc(s) + ") Tj ET"); }
    function wrap(s, z, max) { var out = [], ln = ""; String(s || "").split(/\s+/).filter(Boolean).forEach(function (w) { var t = ln ? ln + " " + w : w; if (!ln || wid(t, false, z) <= max) ln = t; else { out.push(ln); ln = w; } }); if (ln) out.push(ln); return out; }
    var L = window.SPLogo && window.SPLogo.get() ? window.SPLogo : null;
    list = list.slice().sort(function (a, b) { return String(a.at).localeCompare(String(b.at)); });
    list.forEach(function (f, i) {
      if (i % 2 === 0) {
        ops = []; pages.push({ ops: ops, im: [] }); y = 40;
        if (L) { var pl = L.pdfPlace(ML, ML + CW, y, 170, 36, H); ops.push(pl.op); y += pl.h + 12; }
        T(ML, y + 16, "Foto-Bericht", 19, true);
        var pg = "Seite " + (i / 2 + 1) + " von " + Math.ceil(list.length / 2); T(ML + CW - wid(pg, false, 9), y + 16, pg, 9, false, "0.42 0.46 0.49");
        y += 32; T(ML, y, [k.name, k.nr ? "Kd-Nr " + k.nr : ""].filter(Boolean).join(" · "), 11, true);
        y += 14; T(ML, y, window.SPKunden.addressLine(k) || "", 10);
        if (plan.businessName || plan.employeeName) { y += 14; T(ML, y, [plan.businessName, plan.employeeName].filter(Boolean).join(" · "), 9, false, "0.42 0.46 0.49"); }
        y += 10; ops.push("0.78 0.60 0.26 RG 1.4 w " + f2(ML) + " " + f2(H - y) + " m " + f2(ML + CW) + " " + f2(H - y) + " l S"); y += 16;
      }
      var slot = (H - 44 - 150) / 2 - 10, note = wrap(f.note, 9.5, CW).slice(0, 2), maxH = slot - 20 - note.length * 12.5;
      var s = Math.min(CW / f.w, maxH / f.h), w = f.w * s, h = f.h * s;
      T(ML, y + 9, catName(f.cat), 10.5, true, "0.60 0.45 0.13"); T(ML + wid(catName(f.cat), true, 10.5) + 8, y + 9, fmtDay(f.date), 9.5, false, "0.42 0.46 0.49"); y += 16;
      ops.push("q " + f2(w) + " 0 0 " + f2(h) + " " + f2(ML) + " " + f2(H - y - h) + " cm /Im" + i + " Do Q"); pages[pages.length - 1].im.push(i); y += h + 4;
      note.forEach(function (t) { y += 11; T(ML, y, t, 9.5); }); y += 20;
    });
    /* Objekte: 1 Katalog, 2 Seiten, 3/4 Schriften, danach Bilder, Logo, Seiten */
    var objs = [null, null, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"];
    function img(src, w, h) { var b = atob(src.slice(src.indexOf(",") + 1)); objs.push("<< /Type /XObject /Subtype /Image /Width " + w + " /Height " + h + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + b.length + " >>\nstream\n" + b + "\nendstream"); return objs.length; }
    var nr = list.map(function (f) { return img(f.data, f.w, f.h); }), lo = L ? L.get() : null, ln = lo ? img(lo.src, lo.w, lo.h) : 0;
    var kids = pages.map(function (p) {
      var st = p.ops.join("\n");
      objs.push("<< /Length " + st.length + " >>\nstream\n" + st + "\nendstream");
      objs.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + W + " " + H + "] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << " + p.im.map(function (i) { return "/Im" + i + " " + nr[i] + " 0 R"; }).join(" ") + (ln ? " /SPLogo " + ln + " 0 R" : "") + " >> >> /Contents " + objs.length + " 0 R >>");
      return objs.length + " 0 R";
    });
    objs[0] = "<< /Type /Catalog /Pages 2 0 R >>"; objs[1] = "<< /Type /Pages /Kids [" + kids.join(" ") + "] /Count " + kids.length + " >>";
    var parts = ["%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n"], len = parts[0].length, off = [];
    objs.forEach(function (o, i) { var t = (i + 1) + " 0 obj\n" + o + "\nendobj\n"; off.push(len); len += t.length; parts.push(t); });
    parts.push("xref\n0 " + (objs.length + 1) + "\n0000000000 65535 f \n" + off.map(function (o) { return String(o).padStart(10, "0") + " 00000 n \n"; }).join("") + "trailer\n<< /Size " + (objs.length + 1) + " /Root 1 0 R >>\nstartxref\n" + len + "\n%%EOF");
    return new Blob(parts.map(function (t) { var a = new Uint8Array(t.length); for (var i = 0; i < t.length; i++) a[i] = t.charCodeAt(i) & 255; return a; }), { type: "application/pdf" });
  }
  function report(k, list) { deliver(reportPdf(k, list), "Foto-Bericht_" + String(k.name || k.nr || "Kunde").replace(/[^\wäöüÄÖÜß-]+/g, "_") + ".pdf", true); }

  window.SPFotos = {
    on: function () { return read().fotos; },
    open: openGallery,
    count: function (kid) { return counts[kid] || 0; },
    stats: function () { return { n: total, bytes: bytes }; },
    all: function () { return tx("readonly", function (s) { return s.getAll(); }).then(function (l) { return (l || []).map(unseal).filter(Boolean); }); },
    /* Fotos aus einer Sicherung ergänzen (gleiche Kennung = ersetzen); vorhandene bleiben */
    add: function (list) {
      var ok = (list || []).filter(function (f) { return f && f.id && f.kid && /^data:image\/jpeg;base64,/.test(f.data || "") && f.w > 0 && f.h > 0; });
      return tx("readwrite", function (s) { ok.forEach(function (f) { s.put(seal(f)); }); }).then(function () { return ok.length; });
    },
    removeFor: function (kid) { return byCustomer(kid).then(function (l) { return tx("readwrite", function (s) { l.forEach(function (f) { s.delete(f.id); }); }); }).then(recount).catch(function () {}); }
  };

  /* ============================================================
     ANRUFER-ERKENNUNG (App) UND KONTAKTE-DATEI (überall)
     ============================================================ */
  function native() { var C = window.Capacitor; return !!(C && C.isNativePlatform && C.isNativePlatform()); }
  function nat(method, o) {
    var C = window.Capacitor;
    if (C.isPluginAvailable && !C.isPluginAvailable("Anrufer")) return Promise.reject(new Error("fehlt"));
    try { return C.nativePromise ? C.nativePromise("Anrufer", method, o || {}) : C.registerPlugin("Anrufer")[method](o || {}); } catch (e) { return Promise.reject(e); }
  }
  function entries() {
    var P = window.SchornsteinPlanerTermine, K = window.SPKunden, m = {};
    if (!P || !P.phones || !K) return [];
    K.list().forEach(function (k) {
      P.phones(k.phone).forEach(function (p) {
        if (!/^\d{7,15}$/.test(p.intl)) return;
        (m[p.intl] = m[p.intl] || []).push([k.name || "Kunde", K.addressLine(k)].filter(Boolean).join(", "));
      });
    });
    return Object.keys(m).map(function (n) { return { n: n, l: ("🏠 " + m[n][0] + (m[n].length > 1 ? " (+" + (m[n].length - 1) + ")" : "")).slice(0, 90) }; })
      .sort(function (a, b) { return a.n.length - b.n.length || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0); });
  }
  var syncT = null;
  function sync() {
    if (!native()) return Promise.resolve(null);
    return nat("setEntries", { entries: read().anrufer ? entries() : [] }).then(function () { return nat("status"); }).catch(function (e) { return { error: String((e && e.message) || e) }; });
  }
  function later() { if (!native() || !read().anrufer) return; clearTimeout(syncT); syncT = setTimeout(sync, 2500); }
  window.addEventListener("sp-kunden-changed", later);

  function vcf() {
    var P = window.SchornsteinPlanerTermine, K = window.SPKunden, n = 0, v = function (s) { return icsEsc(s); };
    var out = K.list().map(function (k) {
      var ph = P.phones(k.phone); if (!ph.length) return "";
      n++;
      var last = K.lastName(k) || k.name || "", nm = String(k.name || "Kunde");
      return ["BEGIN:VCARD", "VERSION:3.0", "N:" + v(last) + ";" + v(nm === last ? "" : nm.replace(last, "").trim()) + ";;;", "FN:" + v(nm), "ORG:Schornsteinfeger-Kunde",
        "ADR;TYPE=HOME:;;" + v([k.street, k.house].filter(Boolean).join(" ")) + ";" + v(k.city) + ";;" + v(k.zip) + ";"]
        .concat(ph.map(function (p) { return "TEL;TYPE=" + (p.mobile ? "CELL" : "HOME") + ":" + p.dial; }), k.nr ? ["NOTE:" + v("Kd-Nr " + k.nr)] : [], "END:VCARD").join("\r\n");
    }).filter(Boolean).join("\r\n");
    return { n: n, text: out + "\r\n" };
  }
  window.SPAnrufer = { entries: entries, sync: sync, vcf: vcf, native: native };

  /* ============================================================
     EINSTELLUNGEN (👤 Meine Angaben)
     ============================================================ */
  function opt(key, title, text, inner) {
    return '<div class="ex-opt"><label><input type="checkbox" data-ex="' + key + '"><span>' + title + "<small>" + text + "</small></span></label>" + (inner ? '<div class="ex-in" data-ex-in="' + key + '">' + inner + "</div>" : "") + "</div>";
  }
  function mount() {
    var box = $("spExtrasBox"); if (!box) return;
    box.innerHTML =
      opt("qr", "🔳 QR-Code auf dem Anmeldezettel", "Der Kunde scannt ihn mit der Handykamera. Name und Anschrift des Kunden stehen nicht im Code.",
        '<div class="field"><label for="exQrArt">Was öffnet der Code?</label><select id="exQrArt"><option value="seite">Terminseite: anrufen, WhatsApp und Kalender</option><option value="anruf">Direkt anrufen</option><option value="kalender">Termin in den Kalender (ohne Internet)</option></select></div>') +
      opt("fotos", "📷 Fotos am Kunden", "Feuerstätte, Typenschild oder Mangel beim Kunden speichern. Den Knopf 📷 findest du im Termin und beim Kunden.") +
      opt("signWork", "✍️ Kunde bestätigt die Arbeiten mit Unterschrift", "Beim Abhaken eines Termins kann der Kunde auf dem Display unterschreiben. Daraus entsteht eine Arbeitsbestätigung als PDF.",
        '<label class="ex-sublab"><input type="checkbox" data-ex="signList"><span>Unterschriften auch in der Tagesabrechnung<small>Hinter jedem Kunden stehen in der Erledigt-Liste Unterschrift und Name. Bis zu 30 Häuser passen auf eine Seite.</small></span></label>') +
      opt("signReceipt", "🧾 Unterschrift auf Quittungen", "Der Kunde kann auf der Quittung unterschreiben, und deine eigene Unterschrift wird mitgedruckt.",
        '<div class="ex-own"><span id="exOwnPrev"></span><button type="button" class="btn btn-light" id="exOwnSet">✍️ Eigene Unterschrift hinterlegen</button><button type="button" class="btn btn-light" id="exOwnDel" hidden>Entfernen</button></div>') +
      (native()
        ? opt("anrufer", "📞 Anrufer-Erkennung", "Ruft ein Kunde an, zeigt das Handy Name und Adresse, auch wenn er nicht in deinen Kontakten steht. Dafür liegen Nummer, Name und Adresse außerhalb der Kennwortsperre auf dem Handy, sie verlassen es aber nicht.", '<div class="ex-sub" id="exCallState"></div><button type="button" class="btn btn-light" id="exCallGo" style="margin-top:8px" hidden></button>')
        : '<div class="ex-opt"><label style="cursor:default"><span>📞 Anrufer-Erkennung<small>Das geht nur in der App für iPhone und Android, ein Browser darf eingehende Anrufe nicht sehen.</small></span></label></div>') +
      '<div class="ex-opt"><label style="cursor:default"><span>📇 Kunden als Kontakte<small>Erstellt eine Kontakte-Datei mit allen Kunden, die eine Telefonnummer haben. Nach dem Einlesen zeigt jedes Handy beim Anruf den Namen.</small></span></label><button type="button" class="btn btn-light" id="exVcf" style="margin-top:10px">Kontakte-Datei erstellen</button></div>';

    function fill() {
      var o = read();
      box.querySelectorAll("[data-ex]").forEach(function (c) { c.checked = !!o[c.getAttribute("data-ex")]; });
      box.querySelectorAll("[data-ex-in]").forEach(function (d) { d.hidden = !o[d.getAttribute("data-ex-in")]; });
      $("exQrArt").value = o.qrArt;
      $("exOwnPrev").innerHTML = window.SPSign.svg(o.own); $("exOwnDel").hidden = !valid(o.own);
      $("exOwnSet").textContent = valid(o.own) ? "✍️ Neu unterschreiben" : "✍️ Eigene Unterschrift hinterlegen";
    }
    function callState(st) {
      var t = $("exCallState"), g = $("exCallGo"); if (!t || !st) return;
      g.hidden = true;
      if (st.error) { t.textContent = "Die Anrufer-Erkennung ist in dieser App-Version noch nicht enthalten."; return; }
      if (st.enabled) { t.textContent = "✓ Aktiv, " + (st.count || 0) + " Rufnummern."; return; }
      t.textContent = st.hint || "Noch eine Freigabe auf dem Handy nötig.";
      g.textContent = st.button || "Freigeben"; g.hidden = false;
    }
    box.addEventListener("change", function (e) {
      if (e.target.id === "exQrArt") { set("qrArt", e.target.value); return; }
      var k = e.target.getAttribute("data-ex"); if (!k) return;
      set(k, e.target.checked); fill();
      if (k === "anrufer") sync().then(callState);
    });
    box.addEventListener("click", function (e) {
      if (e.target.id === "exOwnSet") openSign({ title: "Eigene Unterschrift", text: "Sie wird auf deine Quittungen und Arbeitsbestätigungen gedruckt." }).then(function (s) { if (s) { set("own", { d: s.d, w: s.w, h: s.h }); fill(); } });
      if (e.target.id === "exOwnDel" && confirm("Eigene Unterschrift entfernen?")) { set("own", null); fill(); }
      if (e.target.id === "exCallGo") nat("enable").then(function () { return nat("status"); }).then(callState, function () {});
      if (e.target.id === "exVcf") {
        var v = vcf();
        if (!v.n) { alert("Es ist noch bei keinem Kunden eine Telefonnummer eingetragen."); return; }
        if (confirm(v.n + (v.n === 1 ? " Kunde wird" : " Kunden werden") + " in eine Kontakte-Datei geschrieben.\n\nNach dem Öffnen auf dem Handy stehen sie in deinen privaten Kontakten (und je nach Einstellung in iCloud oder Google). Fortfahren?")) deliver(new Blob([v.text], { type: "text/vcard" }), "Schornstein-Planer_Kontakte.vcf");
      }
    });
    fill();
    if (native() && read().anrufer) sync().then(callState);
    document.addEventListener("visibilitychange", function () { if (!document.hidden && native() && read().anrufer) nat("status").then(callState, function () {}); });
    window.addEventListener("sp-extras-changed", fill);
  }

  /* Vor dem Entsperren keine Daten anfassen */
  /* Fotos, die noch am Startkennwort hängen, nach und nach mit dem Schlüssel des eigenen Kennworts neu ablegen */
  function resealAll() {
    if (!window.spSec || !window.spSec.reseal) return Promise.resolve();
    return tx("readonly", function (s) { return s.getAllKeys(); }).then(function (keys) {
      return (keys || []).reduce(function (p, k) {
        return p.then(function () { return tx("readonly", function (s) { return s.get(k); }); }).then(function (r) {
          if (!r) return;
          var m = window.spSec.reseal(r.meta), d = window.spSec.reseal(r.data);
          if (!m && !d) return;
          if (m) r.meta = m; if (d) r.data = d;
          return tx("readwrite", function (s) { return s.put(r); });
        });
      }, Promise.resolve());
    }).catch(function (e) { console.warn("Fotos neu verschlüsseln:", e); });
  }
  /* App zurückgesetzt: auch die Nummern der Anrufer-Erkennung entfernen */
  window.addEventListener("sp-reset", function () { try { if (native()) nat("setEntries", { entries: [] }).catch(function () {}); } catch (e) {} });

  function start() { if (document.documentElement.classList.contains("sp-locked")) return; mount(); recount(); setTimeout(resealAll, 1500); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
