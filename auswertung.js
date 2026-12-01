/* ============================================================
   AUFGABEN & AUSWERTUNG
   - Fällig:        Kunden, bei denen laut Intervall etwas ansteht
   - Wiedervorlage: „nicht angetroffen“ ohne Folgetermin
   - Auffälligkeiten mit Foto am Kunden (auch aus dem Termin heraus)
   - Restelisten:   Fortschritt, offene Häuser einplanen
   - Auswertung:    Woche / Monat
   - Arbeitszeit:   Beginn, Ende, Pause, Überstunden
   Alle Daten liegen nur im Browser (verschlüsselt, wenn gesperrt/entsperrt).
   ============================================================ */
(function () {
  "use strict";

  var host = document.getElementById("aufgabenView");
  if (!host) return;

  var K = window.SPKunden;
  var STATE_KEY = "schornstein-planer-v8";
  var MG_KEY = "schornstein-planer-maengel-v1";
  var AZ_KEY = "schornstein-planer-arbeitszeit-v1";
  var AU_KEY = "schornstein-planer-aufgaben-v1";
  var RL_KEY = "schornstein-planer-restelisten-v1";

  /* ---------- Helfer ---------- */

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function iso(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parseIso(s) { var p = String(s).split("-"); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])); }
  function todayIso() { return iso(new Date()); }
  function fmtShort(s) { var p = String(s).split("-"); return p[2] + "." + p[1] + "."; }
  function fmtLong(s) { var p = String(s).split("-"); return p[2] + "." + p[1] + "." + p[0]; }
  var MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
  var DAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
  function addMonths(s, n) {
    var d = parseIso(s), day = d.getDate();
    var r = new Date(d.getFullYear(), d.getMonth() + n, 1);
    var last = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate();
    r.setDate(Math.min(day, last));
    return iso(r);
  }
  function addDaysIso(s, n) { var d = parseIso(s); d.setDate(d.getDate() + n); return iso(d); }
  function endOfMonthIso(s, plus) { var d = parseIso(s); return iso(new Date(d.getFullYear(), d.getMonth() + (plus || 0) + 1, 0)); }
  function mondayOf(s) { var d = parseIso(s), w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return iso(d); }
  function fmtEUR(n) { return (Math.round(n * 100) / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €"; }
  function fmtHM(min) {
    var neg = min < 0, m = Math.abs(Math.round(min));
    return (neg ? "−" : "") + Math.floor(m / 60) + ":" + pad(m % 60) + " h";
  }

  function readJson(key, def) {
    try { var v = JSON.parse(localStorage.getItem(key) || "null"); return v && typeof v === "object" ? v : def; } catch (e) { return def; }
  }
  function writeJson(key, obj) {
    try { localStorage.setItem(key, JSON.stringify(obj)); return true; } catch (e) { return false; }
  }

  function appState() { return readJson(STATE_KEY, {}); }
  function appointments() { var a = appState().appointments; return Array.isArray(a) ? a : []; }
  function customers() { return K ? K.list() : []; }
  function custById(id) { return K ? K.get(id) : null; }

  function toast(msg) {
    var t = document.createElement("div");
    t.className = "au-toast";
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 2600);
  }

  function copyText(text, okMsg) {
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); toast(okMsg || "In die Zwischenablage kopiert"); } catch (e) { alert(text); }
      ta.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { toast(okMsg || "In die Zwischenablage kopiert"); }, fallback);
    else fallback();
  }
  function shareText(text, title) {
    if (navigator.share) { navigator.share({ text: text, title: title || "" }).catch(function () {}); return; }
    copyText(text, "Text kopiert – jetzt z. B. in WhatsApp einfügen");
  }

  function addrOf(o) {
    var s = [o.street, o.house].filter(Boolean).join(" ");
    var c = [o.zip, o.city].filter(Boolean).join(" ");
    return [s, c].filter(Boolean).join(", ");
  }
  function nameOf(k) { return k.name || "ohne Namen"; }

  /* ---------- Einstellungen der Ansicht ---------- */
  function ui() { return Object.assign({ tab: "offen", dueUntil: "m0", dismissed: [] }, readJson(AU_KEY, {})); }
  function saveUi(u) { writeJson(AU_KEY, u); }

  /* ============================================================
     AUFFÄLLIGKEITEN (Notiz + Foto am Kunden)
     ============================================================ */
  function mgAll() { var o = readJson(MG_KEY, { items: [] }); return Array.isArray(o.items) ? o.items : []; }
  function mgSave(items) {
    if (!writeJson(MG_KEY, { version: 1, items: items })) {
      alert("Der Speicher ist voll. Bitte erledigte Auffälligkeiten mit Foto löschen.");
      return false;
    }
    return true;
  }
  function mgOpenCount(kid) { return mgAll().filter(function (m) { return m.kid === kid && !m.done; }).length; }

  function compressPhoto(file) {
    return new Promise(function (resolve, reject) {
      function draw(src, w, h) {
        var max = 900, sc = Math.min(1, max / Math.max(w, h));
        var c = document.createElement("canvas");
        c.width = Math.round(w * sc); c.height = Math.round(h * sc);
        var ctx = c.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(src, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/jpeg", 0.6));
      }
      if (window.createImageBitmap) {
        createImageBitmap(file, { imageOrientation: "from-image" }).then(function (bm) { draw(bm, bm.width, bm.height); }, viaImg);
      } else viaImg();
      function viaImg() {
        var url = URL.createObjectURL(file), im = new Image();
        im.onload = function () { draw(im, im.naturalWidth, im.naturalHeight); URL.revokeObjectURL(url); };
        im.onerror = function () { URL.revokeObjectURL(url); reject(new Error("img")); };
        im.src = url;
      }
    });
  }

  function viewPhoto(src) {
    var ov = document.createElement("div");
    ov.className = "au-bg au-photo";
    ov.innerHTML = '<img alt="Foto" src="' + src + '"><button type="button" class="btn btn-light">Schließen</button>';
    ov.addEventListener("click", function () { ov.remove(); });
    document.body.appendChild(ov);
  }

  function openMaengel(kid, onChange) {
    var k = custById(kid);
    if (!k) return;
    var photo = "";
    var ov = document.createElement("div");
    ov.className = "au-bg";

    function items() {
      return mgAll().filter(function (m) { return m.kid === kid; }).sort(function (a, b) {
        return (a.done === b.done ? 0 : a.done ? 1 : -1) || String(b.date).localeCompare(String(a.date));
      });
    }

    function draw() {
      var list = items();
      ov.innerHTML =
        '<div class="au-sheet" role="dialog" aria-modal="true" aria-label="Auffälligkeiten">' +
        '<div class="au-sh-head"><div><strong>📝 Auffälligkeiten</strong><div class="au-sub">' + esc(nameOf(k) + " · " + addrOf(k)) + "</div></div>" +
        '<button type="button" class="btn btn-light" data-a="close">Schließen</button></div>' +
        '<div class="au-sh-body">' +
        '<textarea id="auMgText" rows="2" placeholder="Was ist dir aufgefallen? z. B. Rußbrand-Spuren, Schornsteinkopf beschädigt …"></textarea>' +
        '<div class="au-row">' +
        '<label class="btn btn-light au-file">📷 Foto<input id="auMgFile" type="file" accept="image/*" hidden></label>' +
        '<span id="auMgPh" class="au-sub">' + (photo ? "Foto angehängt ✓" : "") + "</span>" +
        '<span style="flex:1"></span><button type="button" class="btn btn-primary" data-a="add">Speichern</button></div>' +
        (list.length ? '<div class="au-list">' + list.map(function (m) {
          return '<div class="au-mg' + (m.done ? " done" : "") + '" data-id="' + esc(m.id) + '">' +
            (m.photo ? '<img class="au-thumb" data-a="photo" alt="Foto" src="' + m.photo + '">' : "") +
            '<div class="au-mg-t"><div class="au-sub">' + esc(fmtLong(m.date)) + (m.done ? " · erledigt " + esc(fmtLong(m.doneDate || m.date)) : "") + "</div>" + esc(m.text || "(nur Foto)") + "</div>" +
            '<div class="au-mg-b"><button type="button" class="btn btn-light" data-a="toggle">' + (m.done ? "Wieder offen" : "Erledigt") + '</button>' +
            '<button type="button" class="btn btn-light" data-a="del" aria-label="Löschen">🗑</button></div></div>';
        }).join("") + "</div>" : '<p class="au-sub" style="margin-top:12px">Noch nichts eingetragen.</p>') +
        "</div></div>";
    }
    draw();

    function done() { if (onChange) onChange(); }

    ov.addEventListener("change", function (e) {
      if (e.target.id !== "auMgFile") return;
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      document.getElementById("auMgPh").textContent = "Foto wird vorbereitet …";
      compressPhoto(f).then(function (d) { photo = d; document.getElementById("auMgPh").textContent = "Foto angehängt ✓"; }, function () { photo = ""; document.getElementById("auMgPh").textContent = "Foto konnte nicht gelesen werden"; });
    });
    ov.addEventListener("click", function (e) {
      var b = e.target.closest("[data-a]");
      if (!b) { if (e.target === ov) { ov.remove(); done(); } return; }
      var a = b.getAttribute("data-a"), row = b.closest(".au-mg"), id = row ? row.getAttribute("data-id") : null;
      if (a === "close") { ov.remove(); done(); return; }
      if (a === "photo") { var m0 = mgAll().filter(function (m) { return m.id === id; })[0]; if (m0) viewPhoto(m0.photo); return; }
      var all = mgAll();
      if (a === "add") {
        var txt = (document.getElementById("auMgText").value || "").trim();
        if (!txt && !photo) { document.getElementById("auMgText").focus(); return; }
        all.push({ id: "mg" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), kid: kid, date: todayIso(), text: txt, photo: photo, done: false });
        if (!mgSave(all)) return;
        photo = ""; draw(); done(); return;
      }
      if (a === "toggle") {
        all.forEach(function (m) { if (m.id === id) { m.done = !m.done; m.doneDate = m.done ? todayIso() : ""; } });
        if (mgSave(all)) { draw(); done(); }
        return;
      }
      if (a === "del") {
        if (!confirm("Diese Auffälligkeit löschen?")) return;
        if (mgSave(all.filter(function (m) { return m.id !== id; }))) { draw(); done(); }
      }
    });
    document.body.appendChild(ov);
  }

  function mgSummaryText() {
    var open = mgAll().filter(function (m) { return !m.done; });
    if (!open.length) return "";
    var lines = ["Auffälligkeiten (offen) – Stand " + fmtLong(todayIso()), ""];
    open.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); }).forEach(function (m) {
      var k = custById(m.kid);
      lines.push("• " + fmtLong(m.date) + " – " + (k ? (k.name ? k.name + ", " : "") + addrOf(k) + " (Kd-Nr " + k.nr + ")" : "(Kunde nicht mehr vorhanden)"));
      lines.push("  " + (m.text || "(nur Foto)") + (m.photo ? " [Foto vorhanden]" : ""));
    });
    return lines.join("\n");
  }

  window.SPMaengel = { open: openMaengel, count: mgOpenCount };

  /* ============================================================
     EINPLANEN (Übergabe an die automatische Terminplanung)
     ============================================================ */
  function planWith(ids, workMap) {
    if (!ids.length) return;
    if (typeof window.spAutoPlanWith !== "function") { alert("Die automatische Einplanung ist nicht verfügbar. Bitte die Seite neu laden."); return; }
    location.hash = "#termine";
    setTimeout(function () { window.spAutoPlanWith(ids, workMap || {}); }, 120);
  }

  /* ============================================================
     FÄLLIG (Intervalle)
     ============================================================ */
  var WORK_LABEL = { kehrung: "Kehrung", messung: "Messung", feststoff: "Feststoffmessung", schau: "Feuerstättenschau" };

  function lastDone(k, w, apts) {
    var best = (k.last && k.last[w]) || "";
    apts.forEach(function (a) {
      if (a.kid === k.id && a.done && Array.isArray(a.works) && a.works.indexOf(w) >= 0 && a.date > best) best = a.date;
    });
    return best;
  }
  function plannedDate(k, w, apts, today) {
    var best = "";
    apts.forEach(function (a) {
      if (a.kid === k.id && !a.done && !a.missed && a.date >= today && Array.isArray(a.works) && a.works.indexOf(w) >= 0 && (!best || a.date < best)) best = a.date;
    });
    return best;
  }
  function limitFor(opt, today) {
    if (opt === "m1") return endOfMonthIso(today, 1);
    if (opt === "m3") return addMonths(today, 3);
    if (opt === "m6") return addMonths(today, 6);
    return endOfMonthIso(today, 0);
  }

  var MON = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
  function winValid(w) { return Array.isArray(w) && w[0] >= 1 && w[0] <= 12 && w[1] >= 1 && w[1] <= 12; }
  function winText(w) { return MON[w[0] - 1] + (w[0] !== w[1] ? "–" + MON[w[1] - 1] : ""); }
  function winInstance(year, w) {
    var ey = w[1] >= w[0] ? year : year + 1;
    return { start: year + "-" + pad(w[0]) + "-01", end: iso(new Date(ey, w[1], 0)), t: winText(w) };
  }
  function stateText(inst, today) {
    if (inst.end < today) return { text: "überfällig" + (inst.t ? " · Zeitraum " + inst.t : " seit " + fmtShort(inst.end)), cls: "late" };
    if (inst.start <= today) return { text: inst.t ? "jetzt im Zeitraum " + inst.t + " (bis " + fmtShort(inst.end) + ")" : "fällig", cls: "" };
    return { text: "ab " + fmtShort(inst.start) + (inst.t ? " · Zeitraum " + inst.t : ""), cls: "" };
  }

  /* Liefert, was bei diesem Kunden für diese Tätigkeit als Nächstes ansteht (oder null) */
  function dueItem(k, w, apts, today, limit) {
    var c = (k.cycle || {})[w];
    if (!c || plannedDate(k, w, apts, today)) return null;
    var last = lastDone(k, w, apts), ty = parseIso(today).getFullYear(), res = null, inst, st;
    var none = { w: w, start: "", end: "", last: "", text: "kein Stand", cls: "none" };

    if (w === "schau") {
      if (!last) return none;
      var e = addMonths(last, 36), l = addMonths(last, 60);
      if (e > limit) return null;
      return { w: w, start: e, end: l, last: last, cls: l < today ? "late" : "",
        text: (l < today ? "überfällig, spätestens war " + fmtLong(l) : e > today ? "ab " + fmtLong(e) + " möglich, spätestens " + fmtLong(l) : "jetzt möglich, spätestens " + fmtLong(l)) + " · macht der Chef" };
    }

    if (w === "kehrung") {
      var n = Number(c.n) || 1, wins = (c.win || []).slice(0, n), all = wins.length === n && wins.every(winValid);
      if (all) {
        var cands = [], back = addMonths(today, -Math.round(12 / n));
        for (var y = ty - 1; y <= ty + 1; y++) wins.forEach(function (wi) { cands.push(winInstance(y, wi)); });
        cands.sort(function (a, b) { return a.start < b.start ? -1 : 1; });
        for (var i = 0; i < cands.length; i++) {
          var ci = cands[i];
          if (ci.end >= (last ? back : today) && ci.start <= limit && (!last || last < ci.start)) { inst = ci; break; }
        }
        if (!inst) return null;
        st = stateText(inst, today);
        return { w: w, start: inst.start, end: inst.end, last: last, text: st.text + (last ? "" : " · kein Stand"), cls: st.cls };
      }
      if (!last) return none;
      var due = addMonths(last, Math.round(12 / n));
      if (due > limit) return null;
      st = stateText({ start: due, end: due, t: "" }, today);
      return { w: w, start: due, end: due, last: last, text: due < today ? "überfällig seit " + fmtShort(due) : "fällig " + fmtShort(due), cls: st.cls };
    }

    /* Messung / Feststoffmessung */
    var years = w === "messung" ? Number(c.years) || 1 : 2, win = c.win && winValid(c.win[0]) ? c.win[0] : null;
    if (!last) return none;
    if (win) inst = winInstance(parseIso(last).getFullYear() + years, win);
    else { var d2 = addMonths(last, years * 12); inst = { start: d2, end: d2, t: "" }; }
    if (inst.start > limit) return null;
    st = stateText(inst, today);
    return { w: w, start: inst.start, end: inst.end, last: last, text: inst.t ? st.text : (inst.end < today ? "überfällig seit " + fmtShort(inst.end) : "fällig " + fmtShort(inst.start)), cls: st.cls };
  }

  function dueItems(k, apts, today, limit) {
    var items = [];
    ["kehrung", "messung", "feststoff", "schau"].forEach(function (w) {
      var it = dueItem(k, w, apts, today, limit);
      if (it) items.push(it);
    });
    return items;
  }

  function dueRows(opt) {
    var apts = appointments(), today = todayIso(), limit = limitFor(opt, today), rows = [];
    customers().forEach(function (k) {
      var items = dueItems(k, apts, today, limit);
      if (items.length) rows.push({ k: k, items: items });
    });
    return rows;
  }

  /* ============================================================
     WIEDERVORLAGE (nicht angetroffen ohne Folgetermin)
     ============================================================ */
  function followUps() {
    var apts = appointments(), u = ui(), dis = {};
    (u.dismissed || []).forEach(function (id) { dis[id] = true; });
    return apts.filter(function (a) {
      return a.missed && !a.done && !dis[a.id] && !apts.some(function (x) { return x.prevId === a.id; });
    }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
  }
  function custOfApt(a) {
    var k = a.kid ? custById(a.kid) : null;
    if (k) return k;
    var key = function (n, s, h) { return (n || "").toLowerCase() + "|" + (s || "").toLowerCase() + "|" + (h || "").toLowerCase(); };
    return customers().filter(function (c) { return key(c.name, c.street, c.house) === key(a.customer, a.street, a.house); })[0] || null;
  }

  /* ============================================================
     RESTELISTEN
     ============================================================ */
  function restelisten() { var o = readJson(RL_KEY, { lists: [] }); return Array.isArray(o.lists) ? o.lists : []; }
  function listProgress(l) {
    var apts = appointments(), today = todayIso(), res = { total: 0, done: 0, open: [] };
    (l.nrs || []).forEach(function (nr) {
      var k = customers().filter(function (c) { return c.nr === nr; })[0];
      if (!k) return;
      res.total++;
      var dn = apts.some(function (a) { return a.kid === k.id && a.done && a.date >= l.date; });
      if (dn) { res.done++; return; }
      var plan = "", miss = false;
      apts.forEach(function (a) {
        if (a.kid !== k.id) return;
        if (!a.done && !a.missed && a.date >= today && (!plan || a.date < plan)) plan = a.date;
        if (a.missed && a.date >= l.date) miss = true;
      });
      res.open.push({ k: k, plan: plan, miss: miss });
    });
    return res;
  }

  /* ============================================================
     AUSWERTUNG (Woche / Monat)
     ============================================================ */
  function rangeOf(mode, ref) {
    if (mode === "week") { var f = mondayOf(ref); return { from: f, to: addDaysIso(f, 6), title: "KW " + isoWeek(f) + " · " + fmtShort(f) + "–" + fmtLong(addDaysIso(f, 6)) }; }
    var d = parseIso(ref), first = iso(new Date(d.getFullYear(), d.getMonth(), 1));
    return { from: first, to: endOfMonthIso(ref, 0), title: MONTHS[d.getMonth()] + " " + d.getFullYear() };
  }
  function isoWeek(s) {
    var d = parseIso(s); d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
    var w1 = new Date(d.getFullYear(), 0, 4);
    return 1 + Math.round(((d - w1) / 86400000 - 3 + ((w1.getDay() + 6) % 7)) / 7);
  }
  function stats(from, to) {
    var all = appointments(), st = appState();
    var inR = function (a) { return a.date >= from && a.date <= to; };
    var list = all.filter(function (a) { return inR(a) && !(a.missed && all.some(function (x) { return x.prevId === a.id && inR(x); })); });
    var r = { total: list.length, done: 0, missed: 0, work: { kehrung: 0, messung: 0, feststoff: 0, schau: 0 }, bar: 0, rechn: 0, exp: 0, give: 0, days: {} };
    list.forEach(function (a) {
      var d = r.days[a.date] || (r.days[a.date] = { total: 0, done: 0, bar: 0 });
      d.total++;
      if (a.missed && !a.done) r.missed++;
      if (a.done) {
        r.done++; d.done++;
        (Array.isArray(a.works) ? a.works : []).forEach(function (w) { if (r.work[w] != null) r.work[w]++; });
        if (a.invoice === "bar" && a.amount > 0) { r.bar += a.amount; d.bar += a.amount; }
        else if (a.invoice && a.invoice !== "bar") r.rechn++;
      }
    });
    (Array.isArray(st.cashExpenses) ? st.cashExpenses : []).forEach(function (x) { if (inR(x)) r.exp += Number(x.amount) || 0; });
    (Array.isArray(st.cashHandovers) ? st.cashHandovers : []).forEach(function (x) { if (inR(x)) r.give += Number(x.amount) || 0; });
    return r;
  }

  /* ============================================================
     ARBEITSZEIT
     ============================================================ */
  var AZ_TYPES = { arbeit: "Arbeit", urlaub: "Urlaub", krank: "Krank", feiertag: "Feiertag", frei: "Frei (Überstundenabbau)" };
  var DEFAULT_SOLL = 38.5;
  function az() {
    var o = readJson(AZ_KEY, { soll: DEFAULT_SOLL, days: {} });
    if (!o.days || typeof o.days !== "object") o.days = {};
    o.soll = Number(o.soll) > 0 ? Number(o.soll) : DEFAULT_SOLL;
    o.wdays = Array.isArray(o.wdays) && o.wdays.length ? o.wdays.filter(function (x) { return x >= 1 && x <= 6; }) : [1, 2, 3, 4, 5];
    if (!o.wdays.length) o.wdays = [1, 2, 3, 4, 5];
    return o;
  }
  function azSave(o) { writeJson(AZ_KEY, o); }
  function toMin(t) { var m = /^(\d{1,2}):(\d{2})$/.exec(t || ""); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
  function dayCalc(date, e, soll, wdays) {
    var wl = Array.isArray(wdays) && wdays.length ? wdays : [1, 2, 3, 4, 5], wd = parseIso(date).getDay(), sollDay = wl.indexOf(wd) >= 0 ? (soll / wl.length) * 60 : 0;
    var type = e.type || "arbeit";
    if (type === "urlaub" || type === "krank" || type === "feiertag") return { ist: sollDay, soll: sollDay, saldo: 0 };
    if (type === "frei") return { ist: 0, soll: sollDay, saldo: -sollDay };
    var s = toMin(e.start), en = toMin(e.end);
    if (s == null || en == null) return { ist: 0, soll: sollDay, saldo: 0, open: true };
    var m = en - s; if (m < 0) m += 1440;
    m -= Number(e.pause) || 0;
    if (m < 0) m = 0;
    return { ist: m, soll: sollDay, saldo: m - sollDay };
  }
  function nowHM() { var d = new Date(); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }

  /* ============================================================
     OBERFLÄCHE
     ============================================================ */
  var css = document.createElement("style");
  css.textContent =
    ".au-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px}" +
    ".au-tab{border:1px solid var(--border,#d5dbe0);background:#fff;border-radius:999px;padding:8px 14px;font:inherit;font-weight:700;font-size:.88rem;cursor:pointer;color:inherit}" +
    ".au-tab.on{background:#1f2a33;color:#fff;border-color:#1f2a33}" +
    ".au-cnt{display:inline-block;min-width:18px;padding:0 6px;margin-left:6px;border-radius:999px;background:#c9791b;color:#fff;font-size:.72rem;line-height:18px;text-align:center}" +
    ".au-tab.on .au-cnt{background:#d8b45a;color:#1f2a33}" +
    ".au-card{background:var(--card,#fff);border:1px solid var(--border,#e3e6e8);border-radius:14px;padding:14px;margin-bottom:14px}" +
    ".au-card h3{margin:0 0 4px;font-size:1rem}" +
    ".au-card h3.au-fh{margin:-6px -6px 4px}" +
    ".au-card.shut{padding-top:10px;padding-bottom:10px}" +
    ".au-card.shut h3.au-fh{margin-bottom:-6px}" +
    ".au-fold{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;padding:6px;border:0;border-radius:10px;background:transparent;color:inherit;font:inherit;font-size:1rem;font-weight:700;text-align:left;cursor:pointer;transition:background-color .15s ease}" +
    "@media (hover:hover){.au-fold:hover{background:#f3f5f7}}" +
    ".au-fold:focus-visible{outline:2px solid var(--gold,#c9a14a);outline-offset:1px}" +
    ".au-n{display:inline-block;min-width:20px;padding:0 7px;margin-left:4px;border-radius:999px;background:#eef0f2;color:#4b5560;font-size:.76rem;line-height:20px;text-align:center;vertical-align:1px}" +
    ".au-chev{width:9px;height:9px;flex:0 0 9px;margin-right:4px;border-right:2px solid #6c757d;border-bottom:2px solid #6c757d;transform:translateY(-2px) rotate(45deg);transition:transform .22s cubic-bezier(.2,.8,.2,1)}" +
    ".au-fold[aria-expanded=false] .au-chev{transform:rotate(-45deg)}" +
    "@keyframes auOpen{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}" +
    ".au-fbody.anim{animation:auOpen .22s ease-out}" +
    "@media (prefers-reduced-motion:reduce){.au-fbody{animation:none}.au-chev{transition:none}}" +
    ".au-sub{color:#6c757d;font-size:.8rem}" +
    ".au-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0}" +
    ".au-item{display:grid;grid-template-columns:auto 1fr auto;gap:10px;align-items:center;padding:9px 0;border-top:1px solid #eef0f2}" +
    ".au-item:first-of-type{border-top:0}" +
    ".au-item.nochk{grid-template-columns:1fr auto}" +
    ".au-t{font-weight:700;font-size:.92rem}" +
    ".au-chip{display:inline-block;margin:3px 6px 0 0;padding:2px 8px;border-radius:999px;background:#f1f3f4;font-size:.76rem;font-weight:700}" +
    ".au-chip.late{background:#fdeccf;color:#8a4b00}.au-chip.none{background:#eef0f2;color:#6c757d}.au-chip.ok{background:#e4f3e6;color:#2d6a35}" +
    ".au-chk{width:20px;height:20px}" +
    ".au-bar{height:8px;border-radius:99px;background:#eef0f2;overflow:hidden;margin:8px 0}" +
    ".au-bar i{display:block;height:100%;background:#2d8a4a}" +
    ".au-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin:10px 0}" +
    ".au-kpi{border:1px solid #eef0f2;border-radius:12px;padding:10px}.au-kpi b{display:block;font-size:1.25rem}.au-kpi span{font-size:.76rem;color:#6c757d}" +
    ".au-table{width:100%;border-collapse:collapse;font-size:.88rem}.au-table td,.au-table th{padding:6px 4px;border-top:1px solid #eef0f2;text-align:left}.au-table th{font-size:.74rem;color:#6c757d}" +
    ".au-table td.r,.au-table th.r{text-align:right}" +
    ".au-inp{padding:9px;border:1px solid #d5dbe0;border-radius:10px;font:inherit;font-size:16px;background:#fff;min-width:0;box-sizing:border-box}" +
    ".au-nav{display:flex;align-items:center;gap:8px;margin-bottom:10px}.au-nav strong{flex:1;text-align:center}" +
    ".au-seg{display:inline-flex;border:1px solid #d5dbe0;border-radius:999px;overflow:hidden}.au-seg button{border:0;background:#fff;padding:6px 12px;font:inherit;font-weight:700;font-size:.84rem;cursor:pointer}.au-seg button.on{background:#1f2a33;color:#fff}" +
    ".au-set{margin:12px 0 4px}.au-set summary{cursor:pointer}.au-empty{color:#6c757d;font-size:.9rem;padding:8px 0}" +
    ".au-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#1f2a33;color:#fff;padding:10px 16px;border-radius:12px;z-index:10050;font-size:.9rem;box-shadow:0 6px 24px rgba(0,0,0,.25)}" +
    ".au-bg{position:fixed;inset:0;z-index:10002;background:rgba(20,25,30,.55);display:flex;align-items:center;justify-content:center;padding:14px}" +
    ".au-sheet{background:#fff;border-radius:16px;width:min(560px,100%);max-height:100%;display:flex;flex-direction:column;overflow:hidden}" +
    ".au-sh-head{display:flex;justify-content:space-between;gap:10px;align-items:flex-start;padding:14px 16px;border-bottom:1px solid #eef0f2}" +
    ".au-sh-body{padding:14px 16px;overflow:auto}" +
    ".au-sh-body textarea{width:100%;box-sizing:border-box;padding:10px;border:1px solid #d5dbe0;border-radius:10px;font:inherit;font-size:16px}" +
    ".au-file{cursor:pointer}" +
    ".au-list{margin-top:12px}" +
    ".au-mg{display:grid;grid-template-columns:auto 1fr auto;gap:10px;align-items:start;padding:10px 0;border-top:1px solid #eef0f2}" +
    ".au-mg.done{opacity:.55}" +
    ".au-mg:not(:has(.au-thumb)){grid-template-columns:1fr auto}" +
    ".au-thumb{width:64px;height:64px;object-fit:cover;border-radius:10px;cursor:zoom-in;border:1px solid #e3e6e8}" +
    ".au-mg-b{display:flex;flex-direction:column;gap:6px}" +
    ".au-photo{z-index:10060;flex-direction:column;gap:12px}.au-photo img{max-width:100%;max-height:80vh;border-radius:10px;background:#fff}" +
    "@media(max-width:600px){.au-tabs{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;gap:5px;margin:0 -2px 12px;padding:2px}.au-tabs::-webkit-scrollbar{display:none}.au-tab{flex:0 0 auto;padding:7px 10px;font-size:.82rem}.au-bg{padding:0;align-items:stretch}.au-sheet{border-radius:0;width:100%}}";
  document.head.appendChild(css);

  host.innerHTML = '<div class="au-tabs" id="auTabs"></div><div id="auBody"></div>';
  var tabsEl = host.querySelector("#auTabs"), body = host.querySelector("#auBody");

  var view = { azDate: todayIso(), evMode: "week", evRef: todayIso(), openRL: {} };

  function counts() {
    var u = ui();
    var due = dueRows(u.dueUntil).length, fu = followUps().length, mg = mgAll().filter(function (m) { return !m.done; }).length;
    return { due: due, fu: fu, mg: mg, all: due + fu + mg };
  }

  function render() {
    var u = ui(), c = counts();
    var tabs = [["offen", "Offen", c.all], ["listen", "Restelisten", 0], ["auswertung", "Auswertung", 0], ["zeit", "Arbeitszeit", 0]];
    tabsEl.innerHTML = tabs.map(function (t) {
      return '<button type="button" class="au-tab' + (u.tab === t[0] ? " on" : "") + '" data-tab="' + t[0] + '">' + t[1] + (t[2] ? '<span class="au-cnt">' + t[2] + "</span>" : "") + "</button>";
    }).join("");
    if (u.tab === "listen") renderListen();
    else if (u.tab === "auswertung") renderAuswertung();
    else if (u.tab === "zeit") renderZeit();
    else renderOffen();
  }

  /* ---------- Tab: Offen ---------- */
  /* einklappbare Überschrift für die Bereiche unter „Offen“ */
  function foldHead(key, title, n, u) {
    var shut = !!(u.folded && u.folded[key]);
    return '<h3 class="au-fh"><button type="button" class="au-fold" data-fold="' + key + '" aria-expanded="' + !shut + '">' +
      '<span>' + title + (n ? ' <span class="au-n">' + n + "</span>" : "") + '</span><span class="au-chev" aria-hidden="true"></span></button></h3>';
  }
  function isShut(key, u) { return !!(u.folded && u.folded[key]); }

  function renderOffen() {
    var u = ui(), today = todayIso(), html = "";

    /* Fällig */
    var due = dueRows(u.dueUntil), anyCycle = customers().some(function (k) { return k.cycle && Object.keys(k.cycle).length; });
    html += '<div class="au-card' + (isShut("due", u) ? " shut" : "") + '">' + foldHead("due", "🔁 Fällig", due.length, u);
    if (!isShut("due", u)) {
    html += '<div class="au-fbody' + (view.justOpened === "due" ? " anim" : "") + '"><div class="au-row"><span class="au-sub">bis</span><select class="au-inp" id="auDueUntil">' +
      [["m0", "Ende dieses Monats"], ["m1", "Ende nächsten Monats"], ["m3", "in 3 Monaten"], ["m6", "in 6 Monaten"]].map(function (o) { return '<option value="' + o[0] + '"' + (u.dueUntil === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") +
      "</select></div>";
    if (!anyCycle) html += '<div class="au-empty">Noch keine Intervalle eingetragen. Unter „Kunden“ → „Intervalle für Ort“ legst du sie für einen ganzen Ort fest, oder du öffnest einen einzelnen Kunden.</div>';
    else if (!due.length) html += '<div class="au-empty">Nichts fällig in diesem Zeitraum. 🎉</div>';
    else {
      html += due.map(function (r) {
        return '<label class="au-item"><input type="checkbox" class="au-chk" data-due="' + esc(r.k.id) + '" checked>' +
          '<span><span class="au-t">' + esc(nameOf(r.k)) + '</span><div class="au-sub">' + esc(addrOf(r.k)) + " · Kd-Nr " + esc(r.k.nr) + "</div>" +
          r.items.map(function (it) { return '<span class="au-chip ' + it.cls + '">' + esc(WORK_LABEL[it.w] + " · " + it.text) + "</span>"; }).join("") + "</span><span></span></label>";
      }).join("");
      html += '<div class="au-row"><button type="button" class="btn btn-light" data-a="duesel">Alle an/abwählen</button><span style="flex:1"></span><button type="button" class="btn btn-primary" data-a="dueplan">Ausgewählte einplanen</button></div>';
    }
    html += "</div>";
    }
    html += "</div>";

    /* Wiedervorlage */
    var fu = followUps();
    html += '<div class="au-card' + (isShut("fu", u) ? " shut" : "") + '">' + foldHead("fu", "🚪 Wiedervorlage", fu.length, u);
    if (!isShut("fu", u)) {
    html += '<div class="au-fbody' + (view.justOpened === "fu" ? " anim" : "") + '"><div class="au-sub">Nicht angetroffen, noch kein neuer Termin</div>';
    if (!fu.length) html += '<div class="au-empty">Alles erledigt – kein offener Fall.</div>';
    else html += fu.map(function (a) {
      var att = Number(a.attempt) > 1 ? Number(a.attempt) : 1, k = custOfApt(a);
      return '<div class="au-item nochk" data-fu="' + esc(a.id) + '"><span><span class="au-t">' + esc(a.customer || (k && k.name) || "Ohne Namen") + '</span><div class="au-sub">' + esc(addrOf(a)) + "</div>" +
        '<span class="au-chip late">' + att + ". Versuch am " + esc(fmtShort(a.date)) + "</span>" +
        (att >= 3 ? '<span class="au-chip late">3× nicht da – Chef/Brief</span>' : "") + "</span>" +
        '<span class="au-mg-b">' + (k ? '<button type="button" class="btn btn-primary" data-a="fuplan">Einplanen</button>' : "") + '<button type="button" class="btn btn-light" data-a="fudone">Erledigt</button></span></div>';
    }).join("");
    html += "</div>";
    }
    html += "</div>";

    /* Auffälligkeiten */
    var mg = mgAll().filter(function (m) { return !m.done; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    html += '<div class="au-card' + (isShut("mg", u) ? " shut" : "") + '">' + foldHead("mg", "📝 Auffälligkeiten", mg.length, u);
    if (!isShut("mg", u)) {
    html += '<div class="au-fbody' + (view.justOpened === "mg" ? " anim" : "") + '"><div class="au-sub">Notizen und Fotos aus den Terminen (im Termin: 📝)</div>';
    if (!mg.length) html += '<div class="au-empty">Keine offenen Auffälligkeiten.</div>';
    else {
      html += mg.map(function (m) {
        var k = custById(m.kid);
        return '<div class="au-item nochk" data-mg="' + esc(m.kid) + '"><span><span class="au-t">' + esc(k ? nameOf(k) : "Kunde gelöscht") + '</span><div class="au-sub">' + esc(fmtLong(m.date) + (k ? " · " + addrOf(k) : "")) + "</div>" +
          '<div style="font-size:.9rem;margin-top:2px">' + esc(m.text || "(nur Foto)") + (m.photo ? " 📷" : "") + '</div></span><span>' + (k ? '<button type="button" class="btn btn-light" data-a="mgopen">Öffnen</button>' : "") + "</span></div>";
      }).join("");
      html += '<div class="au-row"><button type="button" class="btn btn-light" data-a="mgshare">📤 Zusammenfassung für den Chef</button></div>';
    }
    html += "</div>";
    }
    html += "</div>";
    body.innerHTML = html;
  }

  /* ---------- Tab: Restelisten ---------- */
  function renderListen() {
    var lists = restelisten().slice().sort(function (a, b) { return String(b.created).localeCompare(String(a.created)); }), html = "";
    if (!lists.length) html = '<div class="au-card"><h3>📄 Restelisten</h3><div class="au-empty">Noch keine Liste. Unter „Kunden“ → „Resteliste einlesen“ wird jede eingelesene Liste hier gespeichert. Dann siehst du, wie viele Häuser schon erledigt sind und was noch fehlt.</div></div>';
    lists.forEach(function (l) {
      var p = listProgress(l), pct = p.total ? Math.round((p.done / p.total) * 100) : 0, open = !!view.openRL[l.id];
      html += '<div class="au-card" data-rl="' + esc(l.id) + '"><h3>' + esc(l.name) + '</h3><div class="au-sub">eingelesen am ' + esc(fmtLong(l.date)) + "</div>" +
        '<div class="au-bar"><i style="width:' + pct + '%"></i></div><div><strong>' + p.done + " von " + p.total + "</strong> erledigt" + (p.open.length ? " · " + p.open.length + " offen" : " 🎉") + "</div>" +
        '<div class="au-row">' + (p.open.length ? '<button type="button" class="btn btn-light" data-a="rltoggle">' + (open ? "Offene ausblenden" : "Offene anzeigen") + '</button><button type="button" class="btn btn-primary" data-a="rlplan">Offene einplanen</button>' : "") +
        '<span style="flex:1"></span><button type="button" class="btn btn-light" data-a="rldel" aria-label="Liste löschen">🗑</button></div>';
      if (open) html += p.open.map(function (o) {
        return '<div class="au-item nochk"><span><span class="au-t">' + esc(addrOf({ street: o.k.street, house: o.k.house })) + '</span><div class="au-sub">Kd-Nr ' + esc(o.k.nr) + (o.k.name ? " · " + esc(o.k.name) : "") + "</div></span>" +
          "<span>" + (o.plan ? '<span class="au-chip ok">geplant ' + esc(fmtShort(o.plan)) + "</span>" : o.miss ? '<span class="au-chip late">nicht angetroffen</span>' : '<span class="au-chip none">offen</span>') + "</span></div>";
      }).join("");
      html += "</div>";
    });
    body.innerHTML = html;
  }

  /* ---------- Tab: Auswertung ---------- */
  function renderAuswertung() {
    var r = rangeOf(view.evMode, view.evRef), s = stats(r.from, r.to), days = Object.keys(s.days).sort();
    var html = '<div class="au-card"><div class="au-nav"><button type="button" class="btn btn-light" data-a="evprev" aria-label="zurück">‹</button><strong>' + esc(r.title) + '</strong><button type="button" class="btn btn-light" data-a="evnext" aria-label="weiter">›</button></div>' +
      '<div class="au-row" style="justify-content:center"><div class="au-seg"><button type="button" data-ev="week" class="' + (view.evMode === "week" ? "on" : "") + '">Woche</button><button type="button" data-ev="month" class="' + (view.evMode === "month" ? "on" : "") + '">Monat</button></div></div>' +
      '<div class="au-grid">' +
      '<div class="au-kpi"><b>' + s.done + "/" + s.total + '</b><span>Häuser erledigt</span></div>' +
      '<div class="au-kpi"><b>' + s.missed + '</b><span>nicht angetroffen</span></div>' +
      '<div class="au-kpi"><b>' + s.work.kehrung + '</b><span>Kehrungen</span></div>' +
      '<div class="au-kpi"><b>' + s.work.messung + '</b><span>Messungen</span></div>' +
      (s.work.feststoff ? '<div class="au-kpi"><b>' + s.work.feststoff + '</b><span>Feststoffmessungen</span></div>' : "") +
      (s.work.schau ? '<div class="au-kpi"><b>' + s.work.schau + '</b><span>Feuerstättenschauen</span></div>' : "") +
      '<div class="au-kpi"><b>' + esc(fmtEUR(s.bar)) + '</b><span>bar kassiert</span></div>' +
      (s.rechn ? '<div class="au-kpi"><b>' + s.rechn + '</b><span>auf Rechnung</span></div>' : "") +
      (s.exp ? '<div class="au-kpi"><b>' + esc(fmtEUR(s.exp)) + '</b><span>Ausgaben</span></div>' : "") +
      (s.give ? '<div class="au-kpi"><b>' + esc(fmtEUR(s.give)) + '</b><span>dem Chef übergeben</span></div>' : "") +
      "</div>";
    if (days.length) {
      html += '<table class="au-table"><tr><th>Tag</th><th class="r">erledigt</th><th class="r">bar</th></tr>' + days.map(function (d) {
        var x = s.days[d];
        return "<tr><td>" + DAYS[parseIso(d).getDay()] + " " + esc(fmtShort(d)) + '</td><td class="r">' + x.done + "/" + x.total + '</td><td class="r">' + (x.bar ? esc(fmtEUR(x.bar)) : "–") + "</td></tr>";
      }).join("") + "</table>";
    } else html += '<div class="au-empty">In diesem Zeitraum gibt es keine Termine.</div>';
    html += "</div>";
    body.innerHTML = html;
  }

  /* ---------- Tab: Arbeitszeit ---------- */
  function renderZeit() {
    var o = az(), today = todayIso(), d = view.azDate, e = o.days[d] || {}, c = dayCalc(d, e, o.soll, o.wdays);
    var ref = parseIso(d), mFrom = iso(new Date(ref.getFullYear(), ref.getMonth(), 1)), mTo = endOfMonthIso(d, 0);
    var tdy = o.days[today] || {}, html = "";

    html += '<div class="au-card"><h3>⏱ Heute</h3><div class="au-sub">' + DAYS[new Date().getDay()] + " " + esc(fmtLong(today)) + "</div><div class=\"au-row\">" +
      (!tdy.start ? '<button type="button" class="btn btn-primary" data-a="azstart">▶ Arbeitsbeginn</button>' : '<span class="au-chip ok">Beginn ' + esc(tdy.start) + "</span>") +
      (tdy.start && !tdy.end ? '<button type="button" class="btn btn-gold" data-a="azend">■ Feierabend</button>' : "") +
      (tdy.end ? '<span class="au-chip ok">Ende ' + esc(tdy.end) + "</span>" : "") + "</div></div>";

    html += '<div class="au-card"><div class="au-nav"><button type="button" class="btn btn-light" data-a="azprev" aria-label="Vortag">‹</button><input type="date" class="au-inp" id="azDate" value="' + esc(d) + '" style="flex:1"><button type="button" class="btn btn-light" data-a="aznext" aria-label="nächster Tag">›</button></div>' +
      '<div class="au-row"><select class="au-inp" id="azType">' + Object.keys(AZ_TYPES).map(function (t) { return '<option value="' + t + '"' + ((e.type || "arbeit") === t ? " selected" : "") + ">" + AZ_TYPES[t] + "</option>"; }).join("") + "</select></div>" +
      '<div class="au-row"' + ((e.type || "arbeit") !== "arbeit" ? ' hidden' : "") + ' id="azTimes"><label class="au-sub">Beginn<br><input type="time" class="au-inp" id="azStart" value="' + esc(e.start || "") + '"></label>' +
      '<label class="au-sub">Ende<br><input type="time" class="au-inp" id="azEnd" value="' + esc(e.end || "") + '"></label>' +
      '<label class="au-sub">Pause (Min.)<br><input type="number" class="au-inp" id="azPause" min="0" max="240" step="5" value="' + (e.pause != null ? esc(e.pause) : "30") + '" style="width:90px"></label></div>' +
      '<div><strong>' + (c.open ? "–" : fmtHM(c.ist)) + '</strong> <span class="au-sub">gearbeitet' + (c.soll ? " · Soll " + fmtHM(c.soll) : "") + (c.open || !o.days[d] ? "" : " · " + (c.saldo >= 0 ? "+" : "") + fmtHM(c.saldo)) + "</span></div></div>";

    /* Monatsübersicht */
    var keys = Object.keys(o.days).filter(function (k) { return k >= mFrom && k <= mTo; }).sort(), ist = 0, sollSum = 0;
    keys.forEach(function (k) { var x = dayCalc(k, o.days[k], o.soll, o.wdays); if (!x.open) { ist += x.ist; sollSum += x.soll; } });
    html += '<div class="au-card"><h3>' + MONTHS[ref.getMonth()] + " " + ref.getFullYear() + '</h3><div class="au-grid">' +
      '<div class="au-kpi"><b>' + fmtHM(ist) + '</b><span>gearbeitet</span></div><div class="au-kpi"><b>' + fmtHM(sollSum) + '</b><span>Soll (erfasste Tage)</span></div><div class="au-kpi"><b>' + (ist - sollSum >= 0 ? "+" : "") + fmtHM(ist - sollSum) + '</b><span>Überstunden</span></div></div>';
    if (keys.length) html += '<table class="au-table"><tr><th>Tag</th><th>Zeit</th><th class="r">Std.</th></tr>' + keys.map(function (k) {
      var x = o.days[k], y = dayCalc(k, x, o.soll, o.wdays), t = x.type && x.type !== "arbeit" ? AZ_TYPES[x.type] : (x.start || "–") + "–" + (x.end || "–") + (x.pause ? " (" + x.pause + " Min. Pause)" : "");
      return '<tr data-azday="' + k + '" style="cursor:pointer"><td>' + DAYS[parseIso(k).getDay()] + " " + esc(fmtShort(k)) + "</td><td>" + esc(t) + '</td><td class="r">' + (y.open ? "–" : fmtHM(y.ist)) + "</td></tr>";
    }).join("") + "</table>";
    else html += '<div class="au-empty">Für diesen Monat ist noch nichts eingetragen.</div>';
    html += '<details class="au-set"' + (o.soll !== DEFAULT_SOLL || o.wdays.length !== 5 ? " open" : "") + '><summary class="au-sub">⚙ Reguläre Arbeitszeit: <strong>' + esc(String(o.soll).replace(".", ",")) + ' Std./Woche</strong> an ' + o.wdays.length + ' Tagen</summary>' +
      '<div class="au-row"><label class="au-sub">Stunden pro Woche <input type="number" class="au-inp" id="azSoll" min="1" max="60" step="0.5" value="' + esc(o.soll) + '" style="width:80px"></label></div>' +
      '<div class="au-row">' + [1, 2, 3, 4, 5, 6].map(function (n) { return '<label class="au-chip" style="cursor:pointer"><input type="checkbox" data-wd="' + n + '"' + (o.wdays.indexOf(n) >= 0 ? " checked" : "") + '> ' + DAYS[n] + "</label>"; }).join("") + '</div>' +
      '<div class="au-sub">Für Teilzeit: Stunden und Arbeitstage anpassen. Das Soll wird gleichmäßig auf die gewählten Tage verteilt.</div></details>' +
      '<div class="au-row"><span style="flex:1"></span><button type="button" class="btn btn-light" data-a="azcopy">📤 Monat teilen</button></div>' +
      '<div class="au-sub">Überstunden werden nur aus den Tagen berechnet, die du einträgst. Urlaub, Krank und Feiertag zählen als Soll erfüllt.</div></div>';
    body.innerHTML = html;
  }

  function azMonthText() {
    var o = az(), ref = parseIso(view.azDate), from = iso(new Date(ref.getFullYear(), ref.getMonth(), 1)), to = endOfMonthIso(view.azDate, 0);
    var keys = Object.keys(o.days).filter(function (k) { return k >= from && k <= to; }).sort(), ist = 0, sollSum = 0;
    var lines = ["Arbeitszeit " + MONTHS[ref.getMonth()] + " " + ref.getFullYear(), ""];
    keys.forEach(function (k) {
      var x = o.days[k], y = dayCalc(k, x, o.soll, o.wdays); if (!y.open) { ist += y.ist; sollSum += y.soll; }
      lines.push(DAYS[parseIso(k).getDay()] + " " + fmtShort(k) + "  " + (x.type && x.type !== "arbeit" ? AZ_TYPES[x.type] : (x.start || "–") + "–" + (x.end || "–") + ", Pause " + (x.pause || 0) + " Min.") + "  =  " + (y.open ? "–" : fmtHM(y.ist)));
    });
    lines.push("", "Gesamt: " + fmtHM(ist) + " · Soll: " + fmtHM(sollSum) + " · Saldo: " + (ist - sollSum >= 0 ? "+" : "") + fmtHM(ist - sollSum));
    return lines.join("\n");
  }

  /* ---------- Ereignisse ---------- */
  host.addEventListener("click", function (e) {
    var tab = e.target.closest("[data-tab]");
    if (tab) { var u0 = ui(); u0.tab = tab.getAttribute("data-tab"); saveUi(u0); render(); return; }
    var fold = e.target.closest("[data-fold]");
    if (fold) { var uf = ui(), fk = fold.getAttribute("data-fold"); uf.folded = Object.assign({}, uf.folded); uf.folded[fk] = !uf.folded[fk]; saveUi(uf); view.justOpened = uf.folded[fk] ? null : fk; render(); view.justOpened = null; var nb = body.querySelector('[data-fold="' + fk + '"]'); if (nb) nb.focus({ preventScroll: true }); return; }
    var ev = e.target.closest("[data-ev]");
    if (ev) { view.evMode = ev.getAttribute("data-ev"); render(); return; }
    var azd = e.target.closest("[data-azday]");
    if (azd) { view.azDate = azd.getAttribute("data-azday"); render(); window.scrollTo(0, 0); return; }
    var b = e.target.closest("[data-a]");
    if (!b) return;
    var a = b.getAttribute("data-a"), u = ui();

    if (a === "duesel") {
      var cks = body.querySelectorAll("[data-due]"), any = Array.prototype.some.call(cks, function (c) { return !c.checked; });
      cks.forEach(function (c) { c.checked = any; });
    } else if (a === "dueplan") {
      var ids = [], map = {}, due = dueRows(u.dueUntil);
      body.querySelectorAll("[data-due]").forEach(function (c) { if (c.checked) ids.push(c.getAttribute("data-due")); });
      if (!ids.length) return toast("Bitte erst Kunden auswählen.");
      due.forEach(function (r) { if (ids.indexOf(r.k.id) >= 0) { map[r.k.id] = {}; r.items.forEach(function (it) { map[r.k.id][it.w] = true; }); } });
      planWith(ids, map);
    } else if (a === "fuplan") {
      var fa = appointments().filter(function (x) { return x.id === b.closest("[data-fu]").getAttribute("data-fu"); })[0], fk = fa ? custOfApt(fa) : null;
      if (fk) planWith([fk.id], fa && Array.isArray(fa.works) ? (function () { var m = {}; m[fk.id] = {}; fa.works.forEach(function (w) { m[fk.id][w] = true; }); return m; })() : {});
    } else if (a === "fudone") {
      u.dismissed = (u.dismissed || []).concat([b.closest("[data-fu]").getAttribute("data-fu")]); saveUi(u); render();
    } else if (a === "mgopen") {
      openMaengel(b.closest("[data-mg]").getAttribute("data-mg"), render);
    } else if (a === "mgshare") {
      shareText(mgSummaryText(), "Auffälligkeiten");
    } else if (a === "rltoggle") {
      var id1 = b.closest("[data-rl]").getAttribute("data-rl"); view.openRL[id1] = !view.openRL[id1]; render();
    } else if (a === "rlplan") {
      var l = restelisten().filter(function (x) { return x.id === b.closest("[data-rl]").getAttribute("data-rl"); })[0];
      if (l) {
        var pr = listProgress(l), apts = appointments(), map2 = {}, ids2 = pr.open.map(function (o) { return o.k.id; });
        pr.open.forEach(function (o) {
          var w = {};
          dueItems(o.k, apts, todayIso(), endOfMonthIso(todayIso(), 1)).forEach(function (it) { w[it.w] = true; });
          map2[o.k.id] = w;
        });
        planWith(ids2, map2);
      }
    } else if (a === "rldel") {
      if (!confirm("Diese Liste aus der Übersicht entfernen? Die Kunden bleiben erhalten.")) return;
      var rid = b.closest("[data-rl]").getAttribute("data-rl"), ro = readJson(RL_KEY, { lists: [] });
      ro.lists = (ro.lists || []).filter(function (x) { return x.id !== rid; }); writeJson(RL_KEY, ro); render();
    } else if (a === "evprev" || a === "evnext") {
      var dir = a === "evprev" ? -1 : 1;
      view.evRef = view.evMode === "week" ? addDaysIso(view.evRef, 7 * dir) : addMonths(iso(new Date(parseIso(view.evRef).getFullYear(), parseIso(view.evRef).getMonth(), 1)), dir);
      render();
    } else if (a === "azstart" || a === "azend") {
      var o = az(), t = todayIso(), x = o.days[t] || { type: "arbeit", pause: 30 };
      if (a === "azstart") x.start = nowHM(); else x.end = nowHM();
      o.days[t] = x; azSave(o); view.azDate = t; render();
    } else if (a === "azprev" || a === "aznext") {
      view.azDate = addDaysIso(view.azDate, a === "azprev" ? -1 : 1); render();
    } else if (a === "azcopy") {
      shareText(azMonthText(), "Arbeitszeit");
    }
  });

  host.addEventListener("change", function (e) {
    var t = e.target;
    if (t.id === "auDueUntil") { var u = ui(); u.dueUntil = t.value; saveUi(u); render(); return; }
    if (t.id === "azDate") { if (t.value) { view.azDate = t.value; render(); } return; }
    if (t.getAttribute && t.getAttribute("data-wd")) {
      var o1 = az(), n1 = Number(t.getAttribute("data-wd")), set = o1.wdays.slice();
      if (t.checked) { if (set.indexOf(n1) < 0) set.push(n1); } else set = set.filter(function (x) { return x !== n1; });
      if (!set.length) { t.checked = true; return toast("Mindestens ein Arbeitstag muss gewählt sein."); }
      o1.wdays = set.sort(); azSave(o1); render(); return;
    }
    if (t.id === "azSoll") { var o0 = az(); o0.soll = Number(String(t.value).replace(",", ".")) > 0 ? Number(String(t.value).replace(",", ".")) : DEFAULT_SOLL; azSave(o0); render(); return; }
    if (t.id === "azType" || t.id === "azStart" || t.id === "azEnd" || t.id === "azPause") {
      var o = az(), d = view.azDate, x = o.days[d] || {};
      x.type = host.querySelector("#azType").value;
      x.start = host.querySelector("#azStart").value;
      x.end = host.querySelector("#azEnd").value;
      x.pause = Math.max(0, Math.min(240, Math.round(Number(host.querySelector("#azPause").value) || 0)));
      if (x.type === "arbeit" && !x.start && !x.end && !x.pause) delete o.days[d]; else o.days[d] = x;
      azSave(o); render();
    }
  });

  /* Beim Einblenden der Ansicht neu zeichnen (Daten können sich in den anderen Ansichten geändert haben) */
  new MutationObserver(function () {
    if (!host.classList.contains("hub-hide")) render();
  }).observe(host, { attributes: true, attributeFilter: ["class"] });

  window.addEventListener("storage", function () { if (!host.classList.contains("hub-hide")) render(); });

  window.SPAufgaben = {
    render: render,
    dueRows: dueRows,
    dueItems: dueItems,
    followUps: followUps,
    listProgress: listProgress,
    stats: stats,
    dayCalc: dayCalc,
    counts: counts
  };

  render();
})();
