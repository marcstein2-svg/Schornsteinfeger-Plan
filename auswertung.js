/*! Schornstein Planer – © 2026 Marc-André Stein-Bakowski. Alle Rechte vorbehalten.
 *  Kopieren, Verändern, Weitergeben oder Verkaufen – auch in Teilen – nur mit
 *  vorheriger schriftlicher Zustimmung. Nutzungsbedingungen: https://www.schornstein-planer.de/#nutzung */
/* ============================================================
   AUFGABEN & AUSWERTUNG
   - Fällig:        Kunden, bei denen laut Intervall etwas ansteht
   - Wiedervorlage: „nicht angetroffen“ ohne Folgetermin
   - Auffälligkeiten mit Foto am Kunden (auch aus dem Termin heraus)
   - Restelisten:   Fortschritt, offene Häuser einplanen
   - Auswertung:    Woche / Monat
   (Die Arbeitszeit hat einen eigenen Menüpunkt: arbeitszeit.js)
   Alle Daten liegen nur im Browser (verschlüsselt, wenn gesperrt/entsperrt).
   ============================================================ */
(function () {
  "use strict";

  var host = document.getElementById("aufgabenView");
  if (!host) return;

  var K = window.SPKunden;
  var STATE_KEY = "schornstein-planer-v8";
  var MG_KEY = "schornstein-planer-maengel-v1";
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
  /* Im Team zählen für „Fällig“ und Restelisten auch die Termine der Kollegen (nicht für Kasse und Statistik) */
  function allApts() { var T = window.SPTeam; return T && T.active() ? appointments().concat(T.apts()) : appointments(); }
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
  function ui() {
    var u = Object.assign({ tab: "offen", dueUntil: "m0", dismissed: [] }, readJson(AU_KEY, {}));
    if (["offen", "listen", "auswertung"].indexOf(u.tab) < 0) u.tab = "offen";   /* „Arbeitszeit“ ist jetzt ein eigener Menüpunkt */
    return u;
  }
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
      if (a.kid === k.id && a.done && Array.isArray(a.works) && a.works.indexOf(w) >= 0 && !(a.noFuel && (w === "messung" || w === "feststoff")) && a.date > best) best = a.date;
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
    var apts = allApts(), today = todayIso(), limit = limitFor(opt, today), rows = [];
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
  function listCity(l) { return l.city || String(l.name || "").split(" · ")[0] || "Resteliste"; }
  function nk(s) { return String(s || "").toLowerCase().replace(/ß/g, "ss").replace(/strasse/g, "str").replace(/[^a-z0-9äöü]/g, ""); }
  function sameAddr(a, k) {
    if (!a.street || nk(a.street) !== nk(k.street) || nk(a.house) !== nk(k.house)) return false;
    return a.zip && k.zip ? String(a.zip).trim() === String(k.zip).trim() : nk(a.city) === nk(k.city);
  }
  /* „Unklar“: Häuser, die dieses Jahr nicht bearbeitet werden – gilt bis Jahresende, zählt nicht als Rest.
     Gemerkt pro Kundennummer, bleibt also auch erhalten, wenn eine neue Liste für den Ort eingelesen wird. */
  function unkMap() {
    var o = readJson(RL_KEY, {}), m = o && o.unklar && typeof o.unklar === "object" ? o.unklar : {}, y = new Date().getFullYear(), r = {};
    Object.keys(m).forEach(function (nr) { if (m[nr] && m[nr].y === y) r[nr] = m[nr]; });
    return r;
  }
  function unkSet(nr, patch) {
    var o = readJson(RL_KEY, { lists: [] }) || { lists: [] };
    if (!o.unklar || typeof o.unklar !== "object") o.unklar = {};
    if (patch === null) delete o.unklar[nr];
    else {
      o.unklar[nr] = Object.assign({ y: new Date().getFullYear(), d: todayIso(), g: "" }, o.unklar[nr] && o.unklar[nr].y === new Date().getFullYear() ? o.unklar[nr] : {}, patch);
      if (o.extern) delete o.extern[nr];            // unklar und „erledigt durch“ schließen sich aus
    }
    writeJson(RL_KEY, o);
  }

  /* Was am Haus noch zu tun ist (Kürzel wie bei den Terminen) – gemerkt pro Kundennummer, gilt bis Jahresende */
  var WK = [["kehrung", "K", "Kehren"], ["messung", "M", "Messen"], ["feststoff", "FSM", "Feststoffmessung"], ["schau", "FSS", "Feuerstättenschau"], ["other", "S", "Sonderarbeit"]];
  function wcode(w) {
    w = Array.isArray(w) ? w : [];
    var base = (w.indexOf("messung") >= 0 ? "M" : "") + (w.indexOf("kehrung") >= 0 ? "K" : "");
    return [base, w.indexOf("schau") >= 0 ? "FSS" : "", w.indexOf("feststoff") >= 0 ? "FSM" : "", w.indexOf("other") >= 0 ? "S" : ""].filter(Boolean).join("+");
  }
  function wkMap() {
    var o = readJson(RL_KEY, {}), m = o && o.arbeit && typeof o.arbeit === "object" ? o.arbeit : {}, y = new Date().getFullYear(), r = {};
    Object.keys(m).forEach(function (nr) { if (m[nr] && m[nr].y === y && Array.isArray(m[nr].w)) r[nr] = m[nr].w; });
    return r;
  }
  function wkSet(nr, list) {
    var o = readJson(RL_KEY, { lists: [] }) || { lists: [] };
    if (!o.arbeit || typeof o.arbeit !== "object") o.arbeit = {};
    if (!list || !list.length) delete o.arbeit[nr];
    else o.arbeit[nr] = { w: list[0] === "__none" ? ["__none"] : WK.map(function (x) { return x[0]; }).filter(function (k) { return list.indexOf(k) >= 0; }), y: new Date().getFullYear() };   // "__none" = bewusst nichts (statt der Arbeiten aus dem Termin)
    writeJson(RL_KEY, o);
  }

  /* „Erledigt durch Kollege / Chef / Aushilfe“: zählt als erledigt (wird von den Resten abgezogen), gilt bis Jahresende */
  var BY = ["Kollege", "Chef", "Aushilfe"];
  function extMap() {
    var o = readJson(RL_KEY, {}), m = o && o.extern && typeof o.extern === "object" ? o.extern : {}, y = new Date().getFullYear(), r = {};
    Object.keys(m).forEach(function (nr) { if (m[nr] && m[nr].y === y && BY.indexOf(m[nr].by) >= 0) r[nr] = m[nr]; });
    return r;
  }
  function extSet(nr, by) {
    var o = readJson(RL_KEY, { lists: [] }) || { lists: [] };
    if (!o.extern || typeof o.extern !== "object") o.extern = {};
    if (!by) delete o.extern[nr];
    else {
      o.extern[nr] = { by: by, d: todayIso(), y: new Date().getFullYear() };
      if (o.unklar) delete o.unklar[nr];
    }
    writeJson(RL_KEY, o);
  }

  /* ---------- Unklare Häuser: drucken, als PDF teilen, als Text ---------- */
  function unkData() {
    var groups = [], n = 0;
    restelisten().map(function (l) { return { l: l, p: listProgress(l) }; })
      .sort(function (a, b) { return listCity(a.l).localeCompare(listCity(b.l), "de"); })
      .forEach(function (o) {
        if (!o.p.unkRows.length) return;
        n += o.p.unkRows.length;
        groups.push({
          ort: listCity(o.l), zip: o.l.zip || "",
          rows: o.p.unkRows.map(function (r) {
            return { nr: r.k.nr, addr: addrOf({ street: r.k.street, house: r.k.house }), name: r.k.name || "", since: r.unk.d || "", grund: r.unk.g || "",
              termin: r.st === "plan" || r.st === "stale" ? fmtShort(r.date) + (r.time ? " " + r.time : "") : "" };
          })
        });
      });
    return { groups: groups, n: n };
  }
  function firmLine() {
    var st = appState().appointmentSettings || {};
    return [st.businessName, st.employeeName].map(function (x) { return String(x || "").trim(); }).filter(Boolean).join(" · ");
  }
  function unkText() {
    var d = unkData(), out = ["Unklare Häuser (Restelisten) – Stand " + fmtLong(todayIso()), "Werden dieses Jahr nicht bearbeitet.", ""];
    d.groups.forEach(function (g) {
      out.push(g.ort + " (" + g.rows.length + ")");
      g.rows.forEach(function (r) {
        out.push("• " + r.addr + " – Kd-Nr " + r.nr + (r.name ? ", " + r.name : "") + (r.grund ? " – Grund: " + r.grund : "") + (r.termin ? " – Termin " + r.termin : ""));
      });
      out.push("");
    });
    out.push("Gesamt: " + d.n + (d.n === 1 ? " Haus" : " Häuser") + " in " + d.groups.length + (d.groups.length === 1 ? " Ort" : " Orten"));
    var f = firmLine(); if (f) out.push(f);
    return out.join("\n");
  }

  /* Schlanke PDF-Erzeugung (Helvetica, WinAnsi) – funktioniert ohne Internet, mehrere Seiten */
  var HW = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,350,556,350,222,556,333,1000,556,556,333,1000,667,333,1000,350,611,350,350,222,222,333,333,350,556,1000,333,1000,500,333,944,350,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500];
  var HBW = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,350,556,350,278,556,500,1000,556,556,333,1000,667,333,1000,350,611,350,350,278,278,500,500,350,556,1000,333,1000,556,333,944,350,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556];
  var CP = { "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97 };
  function pb(str) {
    var o = "";
    Array.from(String(str == null ? "" : str)).forEach(function (ch) {
      var c = ch.codePointAt(0);
      if (c < 32) o += " ";
      else if (c < 128 || (c >= 160 && c <= 255)) o += ch;
      else if (CP[ch]) o += String.fromCharCode(CP[ch]);
      else { var d = ch.normalize("NFKD").replace(/[^\x20-\x7e]/g, ""); o += d; }
    });
    return o;
  }
  function tw(b, bold, size) { var t = bold ? HBW : HW, w = 0; for (var i = 0; i < b.length; i++) { var c = b.charCodeAt(i); w += c >= 32 && c <= 255 ? t[c - 32] || 556 : 556; } return (w * size) / 1000; }
  function pesc(b) { return b.replace(/([\\()])/g, "\\$1"); }
  function pcol(hex) { var n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) { return (v / 255).toFixed(3); }).join(" "); }
  function f2(v) { return Number(v).toFixed(2); }
  function wrapB(text, bold, size, maxW) {          // Zeilenumbruch nach Wörtern (in PDF-Bytes)
    var words = pb(text).split(/\s+/).filter(Boolean), lines = [], cur = "";
    words.forEach(function (w) {
      var t = cur ? cur + " " + w : w;
      if (tw(t, bold, size) <= maxW) { cur = t; return; }
      if (cur) lines.push(cur);
      while (tw(w, bold, size) > maxW && w.length > 1) { var k = w.length - 1; while (k > 1 && tw(w.slice(0, k), bold, size) > maxW) k--; lines.push(w.slice(0, k)); w = w.slice(k); }
      cur = w;
    });
    if (cur) lines.push(cur);
    return lines.length ? lines : [""];
  }

  function unkPdf() {
    var d = unkData(), W = 595.28, H = 841.89, ML = 40, CW = W - 2 * ML, pages = [], ops = null, y = 0, now = new Date();
    function T(x, yy, text, o) {
      o = o || {};
      var size = o.size || 9, bold = !!o.bold, b = o.raw ? text : pb(text);
      if (o.maxW) { while (b.length > 1 && tw(b, bold, size) > o.maxW) b = b.slice(0, -2) + "\x85"; }
      var w = tw(b, bold, size), xx = o.align === "right" ? x - w : x;
      ops.push("BT /" + (bold ? "F2" : "F1") + " " + f2(size) + " Tf " + pcol(o.color || "#1f2a33") + " rg " + f2(xx) + " " + f2(H - yy) + " Td (" + pesc(b) + ") Tj ET");
    }
    function R(x, yy, w, h, fill) { ops.push(pcol(fill) + " rg " + f2(x) + " " + f2(H - yy - h) + " " + f2(w) + " " + f2(h) + " re f"); }
    function Ln(x1, y1, x2, y2, color, lw) { ops.push(pcol(color) + " RG " + f2(lw) + " w " + f2(x1) + " " + f2(H - y1) + " m " + f2(x2) + " " + f2(H - y2) + " l S"); }
    var C = [{ t: "Kd-Nr", w: 66 }, { t: "Adresse", w: 138 }, { t: "Name", w: 92 }, { t: "seit", w: 40 }, { t: "Grund / Bemerkung", w: 0 }];
    C[4].w = CW - C.reduce(function (a, c) { return a + c.w; }, 0);
    var xs = [], xx = ML; C.forEach(function (c) { xs.push(xx); xx += c.w; });
    function head() {
      R(ML, y, CW, 17, "#1f2a33");
      C.forEach(function (c, i) { T(xs[i] + 5, y + 11.6, c.t, { size: 8, bold: true, color: "#ffffff" }); });
      y += 17;
    }
    function newPage(first) {
      ops = []; pages.push(ops); y = 46;
      if (first) {
        var LR = window.SPLogo && window.SPLogo.pdfTitleRow(ML, ML + CW, y, tw(pb("Unklare Häuser"), true, 19), tw(pb("Stand " + fmtLong(todayIso())), true, 11), H);   // Firmenlogo
        if (LR) ops.push(LR.op);
        T(LR ? LR.tx : ML, y, "Unklare Häuser", { size: 19, bold: true });
        T(LR ? LR.rx : ML + CW, y, "Stand " + fmtLong(todayIso()), { size: 11, bold: true, align: "right" });
        y += 10; Ln(ML, y, ML + CW, y, "#c9a14a", 1.4); y += 16;
        T(ML, y, "Restelisten – diese Häuser werden dieses Jahr nicht bearbeitet und zählen nicht als Resten.", { size: 9, color: "#4f5962", maxW: CW });
        var f = firmLine(); if (f) { y += 13; T(ML, y, f, { size: 9, bold: true, maxW: CW }); }
        y += 16;
      } else {
        T(ML, y, "Unklare Häuser – Fortsetzung", { size: 11, bold: true }); y += 14;
      }
      head();
    }
    function need(h) { if (y + h > H - 58) newPage(false); }
    newPage(true);
    d.groups.forEach(function (g) {
      need(20 + 16);
      R(ML, y, CW, 18, "#efe9f7");
      T(ML + 5, y + 12.4, g.ort + (g.zip ? " (" + g.zip + ")" : "") + " – " + g.rows.length + (g.rows.length === 1 ? " Haus" : " Häuser"), { size: 9.5, bold: true, color: "#3f2a63" });
      y += 18;
      g.rows.forEach(function (r) {
        var rem = wrapB(r.grund || "–", false, 9, C[4].w - 10);
        if (r.termin) rem = rem.concat(wrapB("Termin am " + r.termin + " im Kalender", false, 8, C[4].w - 10).map(function (t) { return "\x01" + t; }));
        var al = wrapB(r.addr, false, 9, C[1].w - 10).slice(0, 2), nl = wrapB(r.name || "–", false, 9, C[2].w - 10).slice(0, 2);
        var rh = Math.max(16, 6 + Math.max(rem.length, al.length, nl.length) * 11.2);
        need(rh);
        var ty = y + 11;
        T(xs[0] + 5, ty, r.nr, { size: 9, bold: true, maxW: C[0].w - 8 });
        al.forEach(function (t, i) { T(xs[1] + 5, ty + i * 11.2, t, { raw: true, size: 9, maxW: C[1].w - 8 }); });
        nl.forEach(function (t, i) { T(xs[2] + 5, ty + i * 11.2, t, { raw: true, size: 9, maxW: C[2].w - 8, color: r.name ? "#1f2a33" : "#8a9199" }); });
        T(xs[3] + 5, ty, r.since ? fmtShort(r.since) : "", { size: 9, maxW: C[3].w - 8 });
        rem.forEach(function (t, i) {
          var gray = t.charAt(0) === "\x01";
          T(xs[4] + 5, ty + i * 11.2, gray ? t.slice(1) : t, { raw: true, size: gray ? 8 : 9, color: gray ? "#1d4f80" : r.grund ? "#1f2a33" : "#8a9199" });
        });
        y += rh;
        Ln(ML, y, ML + CW, y, "#dfe3e6", 0.5);
      });
      y += 6;
    });
    need(24);
    y += 8;
    T(ML, y, "Gesamt: " + d.n + (d.n === 1 ? " unklares Haus" : " unklare Häuser") + " in " + d.groups.length + (d.groups.length === 1 ? " Ort" : " Orten"), { size: 10, bold: true });

    var stamp = pad(now.getDate()) + "." + pad(now.getMonth() + 1) + "." + now.getFullYear() + ", " + pad(now.getHours()) + ":" + pad(now.getMinutes()) + " Uhr";
    pages.forEach(function (pg, i) {
      ops = pg;
      Ln(ML, H - 40, ML + CW, H - 40, "#c9ced2", 0.5);
      T(ML, H - 28, "Erstellt am " + stamp + " mit dem Schornstein Planer", { size: 7.4, color: "#6c757d" });
      T(ML + CW, H - 28, "Seite " + (i + 1) + " von " + pages.length, { size: 7.4, color: "#6c757d", align: "right" });
    });
    var objs = ["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"], kids = [];
    pages.forEach(function (pg) {
      var stream = pg.join("\n"), pid = objs.length + 1;
      kids.push(pid + " 0 R");
      objs.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + W + " " + H + "] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " + (pid + 1) + " 0 R >>");
      objs.push("<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream");
    });
    objs[1] = "<< /Type /Pages /Kids [" + kids.join(" ") + "] /Count " + pages.length + " >>";
    if (window.SPLogo) window.SPLogo.pdfAttach(objs);
    objs.push("<< /Title (" + pesc(pb("Unklare Häuser – Stand " + fmtLong(todayIso()))) + ") /Creator (Schornstein Planer) /Producer (Schornstein Planer) >>");
    var pdf = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", offs = [];
    objs.forEach(function (ob, i) { offs.push(pdf.length); pdf += i + 1 + " 0 obj\n" + ob + "\nendobj\n"; });
    var xr = pdf.length;
    pdf += "xref\n0 " + (objs.length + 1) + "\n0000000000 65535 f \n" + offs.map(function (v) { return String(v).padStart(10, "0") + " 00000 n \n"; }).join("") +
      "trailer\n<< /Size " + (objs.length + 1) + " /Root 1 0 R /Info " + objs.length + " 0 R >>\nstartxref\n" + xr + "\n%%EOF";
    var bytes = new Uint8Array(pdf.length);
    for (var i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 255;
    return { blob: new Blob([bytes], { type: "application/pdf" }), name: "Unklare_Haeuser_" + todayIso() + ".pdf", pages: pages.length };
  }

  function unkHtml() {
    var d = unkData(), f = firmLine();
    var rows = d.groups.map(function (g) {
      return '<tr class="g"><td colspan="5">' + esc(g.ort) + (g.zip ? " (" + esc(g.zip) + ")" : "") + " – " + g.rows.length + (g.rows.length === 1 ? " Haus" : " Häuser") + "</td></tr>" +
        g.rows.map(function (r) {
          return "<tr><td><b>" + esc(r.nr) + "</b></td><td>" + esc(r.addr) + "</td><td>" + esc(r.name || "–") + "</td><td>" + esc(r.since ? fmtShort(r.since) : "") + "</td><td>" + (r.grund ? esc(r.grund) : '<span class="m">–</span>') + (r.termin ? '<div class="t">Termin am ' + esc(r.termin) + " im Kalender</div>" : "") + "</td></tr>";
        }).join("");
    }).join("");
    return '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Unklare Häuser</title><style>' +
      "@page{size:A4;margin:14mm 14mm 16mm}*{box-sizing:border-box}body{font-family:Helvetica,Arial,sans-serif;color:#1f2a33;font-size:10pt;margin:0}" +
      "h1{font-size:18pt;margin:0}.top{display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px solid #c9a14a;padding-bottom:5px}.top span{font-weight:700}" +
      ".sub{color:#4f5962;font-size:9pt;margin:8px 0 2px}.firm{font-weight:700;font-size:9pt;margin-bottom:10px}" +
      "table{width:100%;border-collapse:collapse;margin-top:8px}th{background:#1f2a33;color:#fff;text-align:left;font-size:8.5pt;padding:5px}td{padding:5px;border-bottom:1px solid #dfe3e6;vertical-align:top;font-size:9.5pt}" +
      "thead{display:table-header-group}tr{page-break-inside:avoid}tr.g td{background:#efe9f7;color:#3f2a63;font-weight:700;border:0}.m{color:#8a9199}.t{color:#1d4f80;font-size:8.5pt;margin-top:2px}" +
      ".sum{margin-top:12px;font-weight:700}.foot{margin-top:14px;color:#6c757d;font-size:8pt}" +
      "</style></head><body>" + (window.SPLogo ? window.SPLogo.topRow("<h1>Unklare Häuser</h1>", "<span>Stand " + esc(fmtLong(todayIso())) + "</span>") : "<div class=\"top\"><h1>Unklare Häuser</h1><span>Stand " + esc(fmtLong(todayIso())) + "</span></div>") +
      '<div class="sub">Restelisten – diese Häuser werden dieses Jahr nicht bearbeitet und zählen nicht als Resten.</div>' + (f ? '<div class="firm">' + esc(f) + "</div>" : "") +
      "<table><thead><tr><th style=\"width:13%\">Kd-Nr</th><th style=\"width:26%\">Adresse</th><th style=\"width:18%\">Name</th><th style=\"width:8%\">seit</th><th>Grund / Bemerkung</th></tr></thead><tbody>" + rows + "</tbody></table>" +
      '<div class="sum">Gesamt: ' + d.n + (d.n === 1 ? " unklares Haus" : " unklare Häuser") + " in " + d.groups.length + (d.groups.length === 1 ? " Ort" : " Orten") + "</div>" +
      '<div class="foot">Erstellt mit dem Schornstein Planer</div></body></html>';
  }

  function isIOS() { return window.navigator.standalone === true || /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); }
  function saveFile(doc) {
    var url = URL.createObjectURL(doc.blob), a = document.createElement("a");
    a.href = url; a.download = doc.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }
  function unkSharePdf() {
    var doc = unkPdf(), file = null;
    try { file = new File([doc.blob], doc.name, { type: "application/pdf" }); } catch (e) {}
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: "Unklare Häuser" }).catch(function (err) { if (!err || err.name !== "AbortError") { saveFile(doc); toast("PDF gespeichert"); } });
      return;
    }
    saveFile(doc);
    toast("PDF „" + doc.name + "“ gespeichert");
  }
  function unkPrint() {
    if (isIOS()) { unkSharePdf(); return; }          // iPhone/iPad: Drucken über das Teilen-Menü
    var old = document.getElementById("auPrintFrame"); if (old) old.remove();
    var fr = document.createElement("iframe");
    fr.id = "auPrintFrame"; fr.setAttribute("aria-hidden", "true");
    fr.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    document.body.appendChild(fr);
    var dd = fr.contentWindow.document; dd.open(); dd.write(unkHtml()); dd.close();
    setTimeout(function () { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { unkSharePdf(); } }, 250);
  }
  /* ---------- Offene Häuser drucken (z. B. für die Aushilfe) – auch die angemeldeten ---------- */
  function restData(onlyId, noApt) {
    var groups = [], n = 0, ang = 0;
    restelisten().filter(function (l) { return !onlyId || l.id === onlyId; }).map(function (l) { return { l: l, p: listProgress(l) }; })
      .sort(function (a, b) { return listCity(a.l).localeCompare(listCity(b.l), "de"); })
      .forEach(function (o) {
        if (!o.p.open.length) return;
        var ga = 0;
        var rows = o.p.open.filter(function (r) { return !noApt || (r.st !== "plan" && r.st !== "stale"); }).map(function (r) {   // „nur ohne Termin“: angemeldete weglassen
          var t = "", kind = "";
          if (r.st === "plan") { t = WD[parseIso(r.date).getDay()] + " " + fmtShort(r.date) + (r.time ? " " + r.time : ""); kind = "plan"; ga++; }
          else if (r.st === "stale") { t = "Termin " + fmtShort(r.date) + " (nicht abgehakt)"; kind = "plan"; ga++; }
          else if (r.st === "miss") { t = "nicht angetroffen " + fmtShort(r.date); kind = "miss"; }
          return { nr: r.k.nr, addr: addrOf({ street: r.k.street, house: r.k.house }), name: r.k.name || "", phone: r.k.phone || "", hint: r.k.hint || "", code: wcode(r.works), termin: t, kind: kind };
        });
        if (!rows.length) return;
        n += rows.length; ang += ga;
        groups.push({ ort: listCity(o.l), zip: o.l.zip || "", rows: rows, ang: ga });
      });
    return {
      groups: groups, n: n, ang: ang, noApt: !!noApt,
      title: noApt ? "Offene Häuser ohne Termin" : "Offene Häuser",
      sub: noApt ? "Restelisten – offene Häuser, die noch keinen Termin haben (auch nicht angetroffene). Erledigtes bitte abhaken." : "Restelisten – noch offene Häuser, auch die schon angemeldeten. Erledigtes bitte abhaken."
    };
  }
  function restGroupHead(d, g) { return g.ort + (g.zip ? " (" + g.zip + ")" : "") + " – " + g.rows.length + (d.noApt ? " ohne Termin" : " offen" + (g.ang ? ", davon " + g.ang + " angemeldet" : "")); }
  function restTotal(d) {
    return "Gesamt: " + d.n + (d.noApt ? (d.n === 1 ? " Haus ohne Termin" : " Häuser ohne Termin") : (d.n === 1 ? " offenes Haus" : " offene Häuser")) + " in " + d.groups.length + (d.groups.length === 1 ? " Ort" : " Orten") + (!d.noApt && d.ang ? ", davon " + d.ang + " angemeldet" : "");
  }
  var LEGEND = "K Kehren · M Messen · MK Messen + Kehren · FSM Feststoffmessung · FSS Feuerstättenschau · S Sonderarbeit";
  function restPdf(onlyId, noApt) {
    var d = restData(onlyId, noApt), W = 595.28, H = 841.89, ML = 36, CW = W - 2 * ML, pages = [], ops = null, y = 0, now = new Date();
    function T(x, yy, text, o) {
      o = o || {};
      var size = o.size || 9, bold = !!o.bold, b = o.raw ? text : pb(text);
      if (o.maxW) { while (b.length > 1 && tw(b, bold, size) > o.maxW) b = b.slice(0, -2) + "\x85"; }
      var w = tw(b, bold, size), xx = o.align === "right" ? x - w : x;
      ops.push("BT /" + (bold ? "F2" : "F1") + " " + f2(size) + " Tf " + pcol(o.color || "#1f2a33") + " rg " + f2(xx) + " " + f2(H - yy) + " Td (" + pesc(b) + ") Tj ET");
    }
    function R(x, yy, w, h, fill) { ops.push(pcol(fill) + " rg " + f2(x) + " " + f2(H - yy - h) + " " + f2(w) + " " + f2(h) + " re f"); }
    function Box(x, yy, w, h, color) { ops.push(pcol(color) + " RG 0.8 w " + f2(x) + " " + f2(H - yy - h) + " " + f2(w) + " " + f2(h) + " re S"); }
    function Ln(x1, y1, x2, y2, color, lw) { ops.push(pcol(color) + " RG " + f2(lw) + " w " + f2(x1) + " " + f2(H - y1) + " m " + f2(x2) + " " + f2(H - y2) + " l S"); }
    var C = [{ t: "", w: 18 }, { t: "Adresse", w: 118 }, { t: "Kunde", w: 112 }, { t: "Arbeit", w: 62 }, { t: "Termin", w: 84 }, { t: "Hinweis", w: 0 }];
    C[5].w = CW - C.reduce(function (a, c) { return a + c.w; }, 0);
    var xs = [], xx = ML; C.forEach(function (c) { xs.push(xx); xx += c.w; });
    function head() { R(ML, y, CW, 17, "#1f2a33"); C.forEach(function (c, i) { if (c.t) T(xs[i] + 4, y + 11.6, c.t, { size: 8, bold: true, color: "#ffffff" }); }); y += 17; }
    function newPage(first) {
      ops = []; pages.push(ops); y = 42;
      if (first) {
        var LR = window.SPLogo && window.SPLogo.pdfTitleRow(ML, ML + CW, y, tw(pb(d.title), true, 19), tw(pb("Stand " + fmtLong(todayIso())), true, 11), H);   // Firmenlogo
        if (LR) ops.push(LR.op);
        T(LR ? LR.tx : ML, y, d.title, { size: LR && tw(pb(d.title), true, 19) > LR.rx - LR.tx - tw(pb("Stand " + fmtLong(todayIso())), true, 11) - 16 ? 16 : 19, bold: true });
        T(LR ? LR.rx : ML + CW, y, "Stand " + fmtLong(todayIso()), { size: 11, bold: true, align: "right" });
        y += 10; Ln(ML, y, ML + CW, y, "#c9a14a", 1.4); y += 15;
        T(ML, y, d.sub, { size: 9, color: "#4f5962", maxW: CW });
        y += 14;
        var f = firmLine();
        T(ML, y, f || "", { size: 9, bold: true, maxW: CW / 2 });
        T(ML + CW / 2 + 10, y, "Übergeben an:", { size: 9, color: "#4f5962" });
        Ln(ML + CW / 2 + 75, y + 2, ML + CW, y + 2, "#4f5962", 0.6);
        y += 13;
        T(ML, y, LEGEND, { size: 7.4, color: "#6c757d", maxW: CW });
        y += 12;
      } else { T(ML, y, d.title + " – Fortsetzung", { size: 11, bold: true }); y += 14; }
      head();
    }
    function need(h) { if (y + h > H - 54) newPage(false); }
    newPage(true);
    d.groups.forEach(function (g) {
      need(18 + 20);
      R(ML, y, CW, 18, "#eef2f5");
      T(ML + 5, y + 12.4, restGroupHead(d, g), { size: 9.5, bold: true });
      y += 18;
      g.rows.forEach(function (r) {
        var al = wrapB(r.addr, true, 9, C[1].w - 8).slice(0, 2);
        var kl = [pb("Kd-Nr " + r.nr)].concat(r.name ? wrapB(r.name, false, 8.4, C[2].w - 8).slice(0, 2) : []).concat(r.phone ? [pb("Tel. " + r.phone)] : []);
        var tl = r.termin ? wrapB(r.termin, r.kind === "plan", 8.6, C[4].w - 8).slice(0, 2) : [pb("–")];
        var hl = r.hint ? wrapB(r.hint, false, 8.4, C[5].w - 8).slice(0, 4) : [];
        var rh = Math.max(20, 7 + Math.max(al.length * 11, kl.length * 10, tl.length * 10.5, hl.length * 10));
        need(rh);
        var ty = y + 11.5;
        Box(xs[0] + 4, y + 4.5, 9.5, 9.5, "#4f5962");
        al.forEach(function (t, i) { T(xs[1] + 4, ty + i * 11, t, { raw: true, size: 9, bold: true, maxW: C[1].w - 6 }); });
        kl.forEach(function (t, i) { T(xs[2] + 4, ty + i * 10, t, { raw: true, size: i ? 8.4 : 8.6, color: i ? "#4f5962" : "#1f2a33", maxW: C[2].w - 6 }); });
        T(xs[3] + 4, ty, r.code || "–", { size: 9.5, bold: true, color: r.code ? "#1f2a33" : "#8a9199", maxW: C[3].w - 6 });
        tl.forEach(function (t, i) { T(xs[4] + 4, ty + i * 10.5, t, { raw: true, size: 8.6, bold: r.kind === "plan", color: r.kind === "plan" ? "#1d4f80" : r.kind === "miss" ? "#8a4b00" : "#8a9199", maxW: C[4].w - 6 }); });
        hl.forEach(function (t, i) { T(xs[5] + 4, ty + i * 10, t, { raw: true, size: 8.4, color: "#4f5962", maxW: C[5].w - 6 }); });
        y += rh;
        Ln(ML, y, ML + CW, y, "#dfe3e6", 0.5);
      });
      y += 6;
    });
    need(22); y += 8;
    T(ML, y, restTotal(d), { size: 10, bold: true });
    var stamp = pad(now.getDate()) + "." + pad(now.getMonth() + 1) + "." + now.getFullYear() + ", " + pad(now.getHours()) + ":" + pad(now.getMinutes()) + " Uhr";
    pages.forEach(function (pg, i) {
      ops = pg;
      Ln(ML, H - 38, ML + CW, H - 38, "#c9ced2", 0.5);
      T(ML, H - 26, "Erstellt am " + stamp + " mit dem Schornstein Planer", { size: 7.4, color: "#6c757d" });
      T(ML + CW, H - 26, "Seite " + (i + 1) + " von " + pages.length, { size: 7.4, color: "#6c757d", align: "right" });
    });
    var objs = ["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"], kids = [];
    pages.forEach(function (pg) {
      var stream = pg.join("\n"), pid = objs.length + 1;
      kids.push(pid + " 0 R");
      objs.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + W + " " + H + "] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " + (pid + 1) + " 0 R >>");
      objs.push("<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream");
    });
    objs[1] = "<< /Type /Pages /Kids [" + kids.join(" ") + "] /Count " + pages.length + " >>";
    if (window.SPLogo) window.SPLogo.pdfAttach(objs);
    objs.push("<< /Title (" + pesc(pb(d.title + " – Stand " + fmtLong(todayIso()))) + ") /Creator (Schornstein Planer) /Producer (Schornstein Planer) >>");
    var pdf = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", offs = [];
    objs.forEach(function (ob, i) { offs.push(pdf.length); pdf += i + 1 + " 0 obj\n" + ob + "\nendobj\n"; });
    var xr = pdf.length;
    pdf += "xref\n0 " + (objs.length + 1) + "\n0000000000 65535 f \n" + offs.map(function (v) { return String(v).padStart(10, "0") + " 00000 n \n"; }).join("") +
      "trailer\n<< /Size " + (objs.length + 1) + " /Root 1 0 R /Info " + objs.length + " 0 R >>\nstartxref\n" + xr + "\n%%EOF";
    var bytes = new Uint8Array(pdf.length);
    for (var i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 255;
    var one = onlyId && d.groups.length === 1 ? "_" + d.groups[0].ort.replace(/[^A-Za-z0-9ÄÖÜäöüß-]+/g, "_") : "";
    return { blob: new Blob([bytes], { type: "application/pdf" }), name: "Offene_Haeuser" + (d.noApt ? "_ohne_Termin" : "") + one + "_" + todayIso() + ".pdf", pages: pages.length };
  }
  function restHtml(onlyId, noApt) {
    var d = restData(onlyId, noApt), f = firmLine();
    var rows = d.groups.map(function (g) {
      return '<tr class="g"><td colspan="6">' + esc(restGroupHead(d, g)) + "</td></tr>" +
        g.rows.map(function (r) {
          return '<tr><td class="c"><span class="bx"></span></td><td><b>' + esc(r.addr) + "</b></td><td>Kd-Nr " + esc(r.nr) + (r.name ? "<br><small>" + esc(r.name) + "</small>" : "") + (r.phone ? "<br><small>Tel. " + esc(r.phone) + "</small>" : "") +
            '</td><td class="k">' + esc(r.code || "–") + '</td><td class="' + (r.kind || "m") + '">' + esc(r.termin || "–") + "</td><td><small>" + esc(r.hint) + "</small></td></tr>";
        }).join("");
    }).join("");
    return '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>' + esc(d.title) + "</title><style>" +
      "@page{size:A4;margin:12mm 12mm 14mm}*{box-sizing:border-box}body{font-family:Helvetica,Arial,sans-serif;color:#1f2a33;font-size:10pt;margin:0}" +
      "h1{font-size:18pt;margin:0}.top{display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px solid #c9a14a;padding-bottom:5px}.top span{font-weight:700}" +
      ".sub{color:#4f5962;font-size:9pt;margin:8px 0 4px}.meta{display:flex;justify-content:space-between;gap:20px;font-size:9pt;margin-bottom:4px}.meta b{font-weight:700}.meta span{flex:1;border-bottom:1px solid #4f5962;margin-left:6px}" +
      ".leg{color:#6c757d;font-size:7.5pt;margin:4px 0 6px}" +
      "table{width:100%;border-collapse:collapse}th{background:#1f2a33;color:#fff;text-align:left;font-size:8.5pt;padding:5px}td{padding:5px;border-bottom:1px solid #dfe3e6;vertical-align:top;font-size:9.5pt}small{font-size:8pt;color:#4f5962}" +
      "thead{display:table-header-group}tr{page-break-inside:avoid}tr.g td{background:#eef2f5;font-weight:700;border:0}.c{width:22px}.bx{display:inline-block;width:11px;height:11px;border:1.2px solid #4f5962;margin-top:2px}" +
      ".k{font-weight:700}.plan{color:#1d4f80;font-weight:700}.miss{color:#8a4b00}.m{color:#8a9199}.sum{margin-top:12px;font-weight:700}" +
      "</style></head><body>" + (window.SPLogo ? window.SPLogo.topRow("<h1>" + esc(d.title) + "</h1>", "<span>Stand " + esc(fmtLong(todayIso())) + "</span>") : "<div class=\"top\"><h1>" + esc(d.title) + "</h1><span>Stand " + esc(fmtLong(todayIso())) + "</span></div>") +
      '<div class="sub">' + esc(d.sub) + "</div>" +
      '<div class="meta"><b>' + esc(f) + '</b><div style="display:flex;flex:1;max-width:50%">Übergeben an:<span></span></div></div>' +
      '<div class="leg">' + esc(LEGEND) + "</div>" +
      '<table><thead><tr><th></th><th style="width:24%">Adresse</th><th style="width:22%">Kunde</th><th style="width:8%">Arbeit</th><th style="width:16%">Termin</th><th>Hinweis</th></tr></thead><tbody>' + rows + "</tbody></table>" +
      '<div class="sum">' + esc(restTotal(d)) + "</div></body></html>";
  }
  function shareDoc(doc, title) {
    var file = null;
    try { file = new File([doc.blob], doc.name, { type: "application/pdf" }); } catch (e) {}
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: title }).catch(function (err) { if (!err || err.name !== "AbortError") { saveFile(doc); toast("PDF gespeichert"); } });
      return;
    }
    saveFile(doc);
    toast("PDF „" + doc.name + "“ gespeichert");
  }
  function printHtml(html, fallback) {
    if (isIOS()) { fallback(); return; }               // iPhone/iPad: Drucken über das Teilen-Menü
    var old = document.getElementById("auPrintFrame"); if (old) old.remove();
    var fr = document.createElement("iframe");
    fr.id = "auPrintFrame"; fr.setAttribute("aria-hidden", "true");
    fr.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    document.body.appendChild(fr);
    var dd = fr.contentWindow.document; dd.open(); dd.write(html); dd.close();
    setTimeout(function () { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { fallback(); } }, 250);
  }

  function flushUnkInputs() {                         // noch nicht übernommene Gründe vor dem Drucken speichern
    var m = unkMap();
    Array.prototype.forEach.call(body.querySelectorAll("[data-unkg]"), function (i) {
      var nr = i.getAttribute("data-unkg"), v = i.value.trim().slice(0, 200);
      if (m[nr] && (m[nr].g || "") !== v) unkSet(nr, { g: v });
    });
  }

  /* Stand jedes Hauses der Liste – live aus dem Terminkalender (über Kundennummer, Kunde oder Adresse) */
  function listProgress(l) {
    var apts = allApts(), today = todayIso(), byNr = {}, unk = unkMap(), ext = extMap(), wks = wkMap();
    customers().forEach(function (c) { if (c.nr) byNr[c.nr] = c; });
    var res = { total: 0, done: 0, ext: 0, plan: 0, stale: 0, miss: 0, free: 0, unk: 0, open: [], rows: [], unkRows: [] };
    (l.nrs || []).forEach(function (nr) {
      var k = byNr[nr];
      if (!k) return;
      var doneA = null, planA = null, staleA = null, missA = null, last = "";
      apts.forEach(function (a) {
        if (!((a.kid && a.kid === k.id) || (a.knr && String(a.knr) === nr) || (!a.kid && !a.knr && sameAddr(a, k)))) return;
        var at = a.date + " " + (a.time || "");
        if (a.done) {
          if (a.date >= l.date) { if (!doneA || at > doneA.date + " " + (doneA.time || "")) doneA = a; }
          else if (a.date > last) last = a.date;
          return;
        }
        if (a.missed) { if (a.date >= l.date && (!missA || a.date > missA.date)) missA = a; return; }
        if (a.date >= today) { if (!planA || at < planA.date + " " + (planA.time || "")) planA = a; return; }
        if (a.date >= l.date && (!staleA || a.date > staleA.date)) staleA = a;
      });
      var row = { k: k, nr: nr, st: "free", date: "", time: "", apt: "", last: last, plan: planA ? planA.date : "", miss: !!missA };
      var use = doneA || planA || staleA || missA;
      if (use) { row.date = use.date; row.time = use.time || ""; row.apt = use.mate ? "" : use.id; row.mate = use.mate || ""; }
      row.wk = wks[nr] || null;                              // von Hand gewählt
      row.aptWorks = (planA || staleA || missA || {}).works || null;
      row.works = row.wk || (Array.isArray(row.aptWorks) ? row.aptWorks : []);
      row.st = doneA ? "done" : planA ? "plan" : staleA ? "stale" : missA ? "miss" : "free";
      res.rows.push(row);
      if (row.st !== "done" && ext[nr]) {               // von Kollege/Chef/Aushilfe erledigt → zählt als erledigt
        row.ext = ext[nr]; row.st = "ext"; res.total++; res.done++; res.ext++; return;
      }
      if (row.st !== "done" && unk[nr]) { row.unk = unk[nr]; res.unk++; res.unkRows.push(row); return; }   // unklar: zählt nicht mit
      res.total++;
      res[row.st]++;
      if (row.st !== "done") res.open.push(row);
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
    ".au-chip.plan{background:#e6effa;color:#1d4f80}" +
    /* Restelisten kompakt: Gesamtübersicht + ein aufklappbarer Eintrag pro Ort */
    ".au-rlsum-h{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}" +
    ".au-rlsum-h h3{margin:0}" +
    ".au-rlsum-h .btn{min-height:38px;padding:6px 14px;font-size:.88rem}" +
    ".au-grid.au-rlkpis{grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:12px 0 6px}" +
    ".au-rlkpis .au-kpi{text-align:center;padding:9px 4px;display:flex;flex-direction:column;align-items:center;justify-content:center}.au-rlkpis .au-kpi b{font-size:1.45rem;line-height:1.2}.au-rlkpis .au-kpi span{line-height:1.25}" +
    ".au-rlo-meta{display:flex;align-items:center;gap:8px}.au-rlo-meta .au-sub{flex:1;min-width:0}" +
    ".au-rlo-del{border:0;background:none;font-size:1rem;cursor:pointer;padding:6px;border-radius:8px;opacity:.65}.au-rlo-del:hover,.au-rlo-del:focus-visible{opacity:1;background:#f1f3f4}" +
    ".au-rlo-b .au-row .btn{min-height:40px}" +
    ".au-kpi-plan{background:#f3f7fc;border-color:#dde8f5}.au-kpi-plan b{color:#1d4f80}" +
    ".au-rlorte{padding:4px 10px}" +
    ".au-rlo{border-top:1px solid #eef0f2;border-radius:10px}.au-rlo:first-child{border-top:0}" +
    ".au-rlo-h{display:grid;grid-template-columns:16px minmax(0,1fr) auto;gap:8px;align-items:center;width:100%;border:0;background:none;padding:11px 2px;font:inherit;color:inherit;text-align:left;cursor:pointer;border-radius:10px}" +
    ".au-rlo-h:hover,.au-rlo-h:focus-visible{background:#f7f9fb;outline:none}" +
    ".au-rlo-h .au-chev{justify-self:center;margin:0}" +
    ".au-rlo:not(.exp) .au-rlo-h .au-chev{transform:rotate(-45deg)}" +
    ".au-rlo-n{min-width:0}.au-rlo-n b{display:block;font-size:.98rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
    ".au-rlo-n small{display:block;color:#6c757d;font-size:.76rem;margin-top:1px}" +
    ".au-rlo-bar{display:block;height:3px;border-radius:9px;background:#eef0f2;margin-top:5px;overflow:hidden;max-width:180px}.au-rlo-bar i{display:block;height:100%;background:#2d8a4a}" +
    ".au-rlo-c{display:flex;flex-direction:column;align-items:flex-end;gap:3px}.au-rlo-c .au-chip{margin:0;white-space:nowrap}" +
    ".au-rlo-b{padding:0 2px 12px 26px}" +
    ".au-rlo.au-new{animation:auNew 1.6s ease-out}" +
    "@media (max-width:600px){.au-rlo-b{padding-left:4px}.au-rlsum-h .btn{flex:0 0 auto}.au-rlo-b .au-row .btn{flex:1 1 0;justify-content:center;padding-left:8px;padding-right:8px}}" +
    ".au-rlst{margin:2px 0 0}" +
    ".au-rlseg{margin:10px 0 4px}" +
    ".au-rlimain.au-go{cursor:pointer;border-radius:10px;margin:-6px -6px -6px 0;padding:6px 6px 6px 0;transition:background .15s}" +
    ".au-rlimain.au-go:hover,.au-rlimain.au-go:focus-visible{background:#f4f7fa;outline:none}" +
    ".au-goar{color:#9aa3aa;font-weight:700;margin-left:4px}" +
    ".au-item.au-rli{grid-template-columns:auto minmax(0,1fr);gap:8px}" +
    ".au-rlimain{display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0}" +
    ".au-rlic{text-align:right;flex:0 0 auto}" +
    ".au-unk{display:flex;flex-direction:column;align-items:center;gap:1px;cursor:pointer;min-width:42px}" +
    ".au-unk small{font-size:.66rem;font-weight:700;color:#8a9298}" +
    ".au-rli.is-unk .au-t{color:#6c757d}" +
    ".au-rli.is-ext .au-t{color:#2d6a35}" +
    ".au-rlby{grid-column:2;margin-top:-2px;display:flex;align-items:center;gap:6px;flex-wrap:wrap}" +
    ".au-wk{display:inline-flex;gap:3px}" +
    ".au-wkb{border:1px solid #d5dbe0;background:#fff;color:#8a9298;border-radius:6px;font:inherit;font-size:.68rem;font-weight:800;padding:2px 5px;min-width:24px;line-height:1.3;cursor:pointer}" +
    ".au-wkb.on{background:#1f2a33;border-color:#1f2a33;color:#fff}.au-wkb.on.apt{background:#e6effa;border-color:#b9cde5;color:#1d4f80}" +
    ".au-wkb:focus-visible{outline:2px solid #c9a14a;outline-offset:1px}" +
    "@media (pointer:coarse){.au-wkb{font-size:.74rem;padding:4px 7px;min-width:30px}}" +
    ".au-rlout{margin-top:10px;align-items:center}.au-rlout .btn{min-height:38px;padding:6px 12px;font-size:.86rem}" +
    ".au-rlnoapt{display:inline-flex;align-items:center;gap:6px;font-size:.84rem;font-weight:700;color:#4f5962;cursor:pointer}.au-rlnoapt input{width:18px;height:18px;margin:0;accent-color:#1f2a33}" +
    "@media (max-width:600px){.au-rlnoapt{flex:1 1 100%;margin-top:2px}}" +
    "@media (max-width:600px){.au-rlout .btn{flex:1 1 0;justify-content:center;padding-left:6px;padding-right:6px}}" +
    ".au-by{font:inherit;font-size:.76rem;font-weight:700;color:#4f5962;background:#fff;border:1px solid #d5dbe0;border-radius:999px;padding:3px 8px;max-width:100%;cursor:pointer}" +
    ".au-by.on{background:#e4f3e6;border-color:#bfe0c5;color:#2d6a35}" +
    "@media (pointer:coarse){.au-by{font-size:16px;font-weight:600;padding:4px 10px}}" +
    ".au-unk-tip{margin:0 0 2px}" +
    ".au-chip.unk{background:#efe9f7;color:#5b3f86}" +
    ".au-kpi-unk{font:inherit;color:inherit;background:#fff;cursor:pointer;transition:border-color .15s,background .15s}" +
    ".au-kpi-unk b{color:#5b3f86}.au-kpi-unk:hover,.au-kpi-unk:focus-visible{border-color:#cbbde3;outline:none}.au-kpi-unk.on{background:#f6f2fb;border-color:#cbbde3}" +
    ".au-unkbox{margin-top:10px;padding-top:10px;border-top:1px solid #eef0f2}" +
    ".au-unk-h{display:flex;flex-direction:column;gap:2px;margin-bottom:6px}" +
    ".au-unk-ort{font-weight:800;font-size:.84rem;margin:10px 0 2px;color:#5b3f86}" +
    ".au-unk-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 10px;align-items:center;padding:8px 0;border-top:1px solid #f1f3f4}" +
    ".au-unk-a{display:flex;flex-direction:column;min-width:0}.au-unk-a .au-chip{align-self:flex-start}" +
    ".au-unk-off{min-height:36px;padding:4px 12px;font-size:.84rem}" +
    ".au-unk-out{margin:4px 0 2px}.au-unk-out .btn{min-height:38px;padding:6px 12px;font-size:.86rem}" +
    "@media (max-width:600px){.au-unk-out .btn{flex:1 1 0;justify-content:center;padding-left:4px;padding-right:4px;font-size:.8rem}}" +
    ".au-unk-g{grid-column:1/-1;width:100%;box-sizing:border-box;min-height:38px;font-size:16px}" +
    ".au-chk{width:20px;height:20px}" +
    "@keyframes auNew{0%{box-shadow:0 0 0 3px rgba(201,161,74,.55)}100%{box-shadow:0 0 0 0 rgba(201,161,74,0)}}" +
    ".au-card.au-new{animation:auNew 1.6s ease-out}" +
    "@media (prefers-reduced-motion:reduce){.au-card.au-new,.au-rlo.au-new{animation:none}}" +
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

  var view = { evMode: "week", evRef: todayIso(), openRL: {}, rlAll: {}, rlExp: {} };

  function counts() {
    var u = ui();
    var due = dueRows(u.dueUntil).length, fu = followUps().length, mg = mgAll().filter(function (m) { return !m.done; }).length;
    return { due: due, fu: fu, mg: mg, all: due + fu + mg };
  }

  function render() {
    var u = ui(), c = counts();
    var tabs = [["offen", "Offen", c.all], ["listen", "Restelisten", 0], ["auswertung", "Auswertung", 0]];
    tabsEl.innerHTML = tabs.map(function (t) {
      return '<button type="button" class="au-tab' + (u.tab === t[0] ? " on" : "") + '" data-tab="' + t[0] + '">' + t[1] + (t[2] ? '<span class="au-cnt">' + t[2] + "</span>" : "") + "</button>";
    }).join("");
    if (u.tab === "listen") renderListen();
    else if (u.tab === "auswertung") renderAuswertung();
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
  var WD = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
  function rlChip(r) {
    var by = r.mate ? " · " + esc(r.mate) : "";
    if (r.st === "done") return '<span class="au-chip ok">✓ erledigt ' + esc(fmtShort(r.date)) + by + "</span>";
    if (r.st === "ext") return '<span class="au-chip ok">✓ ' + esc(r.ext.by) + "</span>";
    if (r.st === "plan") return '<span class="au-chip plan">📅 ' + esc(WD[parseIso(r.date).getDay()] + " " + fmtShort(r.date) + (r.time ? " · " + r.time : "")) + by + "</span>";
    if (r.st === "stale") return '<span class="au-chip late">Termin ' + esc(fmtShort(r.date)) + by + " – nicht abgehakt</span>";
    if (r.st === "miss") return '<span class="au-chip late">nicht angetroffen ' + esc(fmtShort(r.date)) + by + "</span>";
    return '<span class="au-chip none">kein Termin</span>';
  }
  function renderListen() {
    var lists = restelisten().map(function (l) { return { l: l, p: listProgress(l) }; });
    lists.sort(function (x, y) {                                   // Orte mit Resten zuerst, sonst nach Name
      var ox = x.p.open.length ? 0 : 1, oy = y.p.open.length ? 0 : 1;
      return ox - oy || listCity(x.l).localeCompare(listCity(y.l), "de");
    });
    var tot = { open: 0, ang: 0, free: 0, miss: 0, orte: 0, unk: 0 };
    lists.forEach(function (o) { tot.open += o.p.open.length; tot.ang += o.p.plan + o.p.stale; tot.free += o.p.free + o.p.miss; tot.unk += o.p.unk; if (o.p.open.length) tot.orte++; });
    if (view.newRL) view.rlExp[view.newRL] = true;

    var html = '<div class="au-card au-rlsum"><div class="au-rlsum-h"><h3>📄 Restelisten</h3><button type="button" class="btn btn-gold" data-a="rladd">📄 Resteliste einlesen</button></div>';
    if (!lists.length) {
      html += '<div class="au-empty">Noch keine Liste eingelesen. Danach siehst du hier pro Ort, wie viele Häuser noch offen und wie viele schon angemeldet sind – und kannst die offenen direkt einplanen. Kunden, die schon in der Kundenverwaltung sind, kommen trotzdem in die Liste; eine neue Liste für denselben Ort ersetzt die alte.</div></div>';
      body.innerHTML = html; view.newRL = null; return;
    }
    html += '<div class="au-grid au-rlkpis">' +
      '<div class="au-kpi"><b>' + tot.open + '</b><span>Resten gesamt</span></div>' +
      '<div class="au-kpi au-kpi-plan"><b>' + tot.ang + '</b><span>angemeldet</span></div>' +
      '<div class="au-kpi"><b>' + tot.free + '</b><span>ohne Termin</span></div>' +
      '<button type="button" class="au-kpi au-kpi-unk' + (view.unkOpen ? " on" : "") + '" data-a="unkview" aria-expanded="' + !!view.unkOpen + '" title="Häuser, die dieses Jahr nicht bearbeitet werden"><b>' + tot.unk + '</b><span>unklar</span></button></div>' +
      '<div class="au-sub">' + (tot.open ? "in " + tot.orte + (tot.orte === 1 ? " Ort" : " Orten") : '🎉 Bezirk abgeschlossen – <button type="button" class="au-yaybtn" data-a="yay">nochmal feiern</button>') + "</div>" +
      (tot.open ? '<div class="au-row au-rlout"><button type="button" class="btn btn-light" data-a="restprint">🖨 Offene Häuser drucken</button><button type="button" class="btn btn-light" data-a="restpdf">📤 PDF teilen</button>' +
        '<label class="au-rlnoapt"><input type="checkbox" data-restnoapt' + (ui().restNoApt ? " checked" : "") + '> nur Häuser ohne Termin</label></div>' : "");
    if (view.unkOpen) {
      html += '<div class="au-unkbox au-fbody' + (view.unkJust ? " anim" : "") + '"><div class="au-unk-h"><strong>Unklar</strong><span class="au-sub">Werden dieses Jahr nicht bearbeitet und zählen nicht als Resten. Die Markierung gilt bis Jahresende.</span></div>' +
        (tot.unk ? '<div class="au-row au-unk-out"><button type="button" class="btn btn-light" data-a="unkprint">🖨 Drucken</button><button type="button" class="btn btn-light" data-a="unkpdf">📤 PDF teilen</button><button type="button" class="btn btn-light" data-a="unktext">💬 Als Text</button></div>' : "");
      if (!tot.unk) html += '<div class="au-empty">Noch kein Haus als unklar markiert. So geht’s: Ort aufklappen → „Häuser anzeigen“ → beim Haus das Häkchen „unklar“ setzen.</div>';
      lists.forEach(function (o) {
        if (!o.p.unkRows.length) return;
        html += '<div class="au-unk-ort">' + esc(listCity(o.l)) + " · " + o.p.unkRows.length + "</div>";
        html += o.p.unkRows.map(function (r) {
          return '<div class="au-unk-row"><span class="au-unk-a"><span class="au-t">' + esc(addrOf({ street: r.k.street, house: r.k.house })) + '</span><span class="au-sub">Kd-Nr ' + esc(r.k.nr) + (r.k.name ? " · " + esc(r.k.name) : "") + (r.unk.d ? " · seit " + esc(fmtShort(r.unk.d)) : "") + "</span>" +
            (r.st === "plan" || r.st === "stale" ? rlChip(r) : "") + "</span>" +
            '<button type="button" class="btn btn-light au-unk-off" data-a="unkoff" data-nr="' + esc(r.nr) + '">wieder offen</button>' +
            '<input class="au-inp au-unk-g" data-unkg="' + esc(r.nr) + '" value="' + esc(r.unk.g || "") + '" placeholder="Grund / Bemerkung (optional)" maxlength="200" aria-label="Grund oder Bemerkung"></div>';
        }).join("");
      });
      html += "</div>";
    }
    html += "</div>";

    html += '<div class="au-card au-rlorte">';
    lists.forEach(function (o) {
      var l = o.l, p = o.p, id = l.id, exp = !!view.rlExp[id], open = !!view.openRL[id], all = !!view.rlAll[id];
      var pct = p.total ? Math.round((p.done / p.total) * 100) : 0, ang = p.plan + p.stale, free = p.free + p.miss;
      html += '<div class="au-rlo' + (exp ? " exp" : "") + (view.newRL === id ? " au-new" : "") + '" data-rl="' + esc(id) + '">' +
        '<button type="button" class="au-rlo-h" data-a="rlexp" aria-expanded="' + exp + '">' +
          '<span class="au-chev" aria-hidden="true"></span>' +
          '<span class="au-rlo-n"><b>' + esc(listCity(l)) + '</b><small>' + p.done + " von " + p.total + " erledigt" + (p.unk ? " · " + p.unk + " unklar" : "") + " · Liste vom " + esc(fmtShort(l.date)) + '</small><i class="au-rlo-bar"><i style="width:' + pct + '%"></i></i></span>' +
          '<span class="au-rlo-c">' + (p.open.length
            ? '<span class="au-chip none">' + p.open.length + " offen</span>" + (ang ? '<span class="au-chip plan">📅 ' + ang + " angemeldet</span>" : "")
            : p.unk ? '<span class="au-chip unk">' + p.unk + " unklar</span>" : '<span class="au-chip ok">✓ fertig</span>') + "</span>" +
        "</button>";
      if (exp) {
        html += '<div class="au-rlo-b au-fbody' + (view.rlJust === id ? " anim" : "") + '">' +
          '<div class="au-rlo-meta"><span class="au-sub">Resteliste vom ' + esc(fmtLong(l.date)) + (l.zip ? " · PLZ " + esc(l.zip) : "") + " · " + p.total + (p.total === 1 ? " Haus" : " Häuser") + '</span>' +
            (p.open.length ? '<button type="button" class="au-rlo-del" data-a="restprint1" aria-label="Offene Häuser dieses Orts drucken" title="Offene Häuser drucken (z. B. für die Aushilfe)">🖨</button><button type="button" class="au-rlo-del" data-a="restpdf1" aria-label="Offene Häuser dieses Orts als PDF teilen" title="Als PDF teilen">📤</button>' : "") +
            '<button type="button" class="au-rlo-del" data-a="rldel" aria-label="Liste löschen" title="Liste löschen">🗑</button></div>' +
          (p.open.length ? '<div class="au-rlst">' +
            (p.plan ? '<span class="au-chip plan">📅 ' + p.plan + " mit Termin</span>" : "") +
            (p.stale ? '<span class="au-chip late">' + p.stale + " Termin nicht abgehakt</span>" : "") +
            (p.miss ? '<span class="au-chip late">' + p.miss + " nicht angetroffen</span>" : "") +
            (p.free ? '<span class="au-chip none">' + p.free + " ohne Termin</span>" : "") + "</div>" : "") +
          (p.ext || p.unk ? '<div class="au-rlst">' + (p.ext ? '<span class="au-chip ok">✓ ' + p.ext + " von Kollege/Chef/Aushilfe erledigt</span>" : "") + (p.unk ? '<span class="au-chip unk">' + p.unk + " unklar – zählen nicht mit</span>" : "") + "</div>" : "") +
          '<div class="au-row"><button type="button" class="btn btn-light" data-a="rltoggle" aria-expanded="' + open + '">' + (open ? "Häuser ausblenden" : "Häuser anzeigen") + "</button>" +
          (free ? '<button type="button" class="btn btn-primary" data-a="rlplan">' + (free === 1 ? "1 Haus einplanen" : free + " Häuser einplanen") + "</button>" : "") + "</div>";
        if (open) {
          var shown = all ? p.rows : p.open;
          html += '<div class="au-seg au-rlseg"><button type="button" data-rlf="open" class="' + (all ? "" : "on") + '">Offen (' + p.open.length + ')</button><button type="button" data-rlf="all" class="' + (all ? "on" : "") + '">Alle (' + p.rows.length + ")</button></div>" +
            (p.open.length ? '<div class="au-sub au-unk-tip">Häkchen „unklar“ = wird dieses Jahr nicht bearbeitet · „Erledigt durch …“ = hat ein Kollege, der Chef oder die Aushilfe gemacht</div>' : "");
          if (!shown.length) html += '<div class="au-empty">' + (p.unk ? "Keine offenen Häuser mehr – " + p.unk + " unklar (unter „Alle“)." : "Alle Häuser dieser Liste sind erledigt 🎉") + "</div>";
          html += shown.map(function (r) {
            var go = !!r.apt && !r.unk && r.st !== "ext";
            var wkb = r.st === "done" || r.st === "ext" ? "" : '<span class="au-wk" role="group" aria-label="Noch zu tun">' + WK.map(function (x) {
              var on = r.works.indexOf(x[0]) >= 0, fromApt = on && !r.wk;
              return '<button type="button" class="au-wkb' + (on ? " on" : "") + (fromApt ? " apt" : "") + '" data-wk="' + esc(r.nr) + '" data-w="' + x[0] + '" aria-pressed="' + on + '" title="' + x[2] + (fromApt ? " (aus dem Termin)" : "") + '">' + x[1] + "</button>";
            }).join("") + "</span>";
            var bySel = r.st === "done" ? "" : '<div class="au-rlby">' + wkb + '<select class="au-by' + (r.ext ? " on" : "") + '" data-by="' + esc(r.nr) + '" aria-label="Erledigt durch">' +
              '<option value="">' + (r.ext ? "✕ zurücknehmen" : "✓ Erledigt durch …") + "</option>" +
              BY.map(function (x) { return '<option value="' + x + '"' + (r.ext && r.ext.by === x ? " selected" : "") + ">" + (r.ext && r.ext.by === x ? "✓ Erledigt durch " + x : x) + "</option>"; }).join("") + "</select></div>";
            return '<div class="au-item au-rli' + (r.unk ? " is-unk" : "") + (r.st === "ext" ? " is-ext" : "") + '">' +
              (r.st === "done" ? "<span></span>" : '<label class="au-unk" title="Wird dieses Jahr nicht bearbeitet – zählt nicht als Rest"><input type="checkbox" class="au-chk" data-unk="' + esc(r.nr) + '"' + (r.unk ? " checked" : "") + "><small>unklar</small></label>") +
              '<span class="au-rlimain' + (go ? " au-go" : "") + '"' + (go ? ' data-apt="' + esc(r.apt) + '" role="button" tabindex="0" title="Im Terminkalender zeigen"' : "") + '><span><span class="au-t">' + esc(addrOf({ street: r.k.street, house: r.k.house })) + '</span><div class="au-sub">Kd-Nr ' + esc(r.k.nr) + (r.k.name ? " · " + esc(r.k.name) : "") + (r.unk && r.unk.g ? " · " + esc(r.unk.g) : "") + (r.st !== "done" && r.st !== "ext" && !r.unk && r.last ? " · zuletzt erledigt " + esc(fmtLong(r.last)) : "") + "</div></span>" +
              '<span class="au-rlic">' + (r.unk ? '<span class="au-chip unk">unklar</span>' : rlChip(r)) + (go ? '<span class="au-goar" aria-hidden="true">›</span>' : "") + "</span></span>" + bySel + "</div>";
          }).join("");
        }
        html += "</div>";
      }
      html += "</div>";
    });
    html += "</div>";
    body.innerHTML = html;
    view.newRL = null;
    view.rlJust = null;
    view.unkJust = false;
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

  /* ---------- Ereignisse ---------- */
  host.addEventListener("click", function (e) {
    var tab = e.target.closest("[data-tab]");
    if (tab) { var u0 = ui(); u0.tab = tab.getAttribute("data-tab"); saveUi(u0); render(); return; }
    var fold = e.target.closest("[data-fold]");
    if (fold) { var uf = ui(), fk = fold.getAttribute("data-fold"); uf.folded = Object.assign({}, uf.folded); uf.folded[fk] = !uf.folded[fk]; saveUi(uf); view.justOpened = uf.folded[fk] ? null : fk; render(); view.justOpened = null; var nb = body.querySelector('[data-fold="' + fk + '"]'); if (nb) nb.focus({ preventScroll: true }); return; }
    var ev = e.target.closest("[data-ev]");
    if (ev) { view.evMode = ev.getAttribute("data-ev"); render(); return; }
    var rlf = e.target.closest("[data-rlf]");
    if (rlf) { var rlid = rlf.closest("[data-rl]").getAttribute("data-rl"); view.rlAll[rlid] = rlf.getAttribute("data-rlf") === "all"; render(); return; }
    var wkB = e.target.closest("[data-wk]");
    if (wkB) {
      var wnr = wkB.getAttribute("data-wk"), ww = wkB.getAttribute("data-w"), pr0 = null;
      restelisten().some(function (l) { var hit = listProgress(l).rows.filter(function (r) { return r.nr === wnr; })[0]; if (hit) pr0 = hit; return !!hit; });
      var cur = pr0 ? pr0.works.slice() : [];
      if (cur.indexOf(ww) >= 0) cur = cur.filter(function (x) { return x !== ww; }); else cur.push(ww);
      wkSet(wnr, cur.length ? cur : (pr0 && pr0.aptWorks && pr0.aptWorks.length ? ["__none"] : []));
      render();
      return;
    }
    var go = e.target.closest("[data-apt]");
    if (go) { if (window.spGotoAppointment) window.spGotoAppointment(go.getAttribute("data-apt")); return; }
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
    } else if (a === "rladd") {
      if (window.SPRestelisten && window.SPRestelisten.open) window.SPRestelisten.open();
      else alert("Das Einlesen ist nicht verfügbar. Bitte die Seite neu laden.");
    } else if (a === "unkview") {
      view.unkOpen = !view.unkOpen; view.unkJust = view.unkOpen; render();
      var ub = body.querySelector('[data-a="unkview"]'); if (ub) ub.focus({ preventScroll: true });
    } else if (a === "unkprint" || a === "unkpdf" || a === "unktext") {
      flushUnkInputs();
      if (a === "unkprint") unkPrint(); else if (a === "unkpdf") unkSharePdf(); else shareText(unkText(), "Unklare Häuser");
    } else if (a === "restprint" || a === "restpdf" || a === "restprint1" || a === "restpdf1") {
      var oneId = /1$/.test(a) ? b.closest("[data-rl]").getAttribute("data-rl") : null, noA = !!ui().restNoApt;
      if (!restData(oneId, noA).n) { toast(noA ? "Alle offenen Häuser haben schon einen Termin." : "Keine offenen Häuser."); return; }
      if (/^restprint/.test(a)) printHtml(restHtml(oneId, noA), function () { shareDoc(restPdf(oneId, noA), noA ? "Offene Häuser ohne Termin" : "Offene Häuser"); });
      else shareDoc(restPdf(oneId, noA), noA ? "Offene Häuser ohne Termin" : "Offene Häuser");
    } else if (a === "yay") {
      celebrate();
    } else if (a === "unkoff") {
      unkSet(b.getAttribute("data-nr"), null); render(); checkYay();
    } else if (a === "rlexp") {
      var ide = b.closest("[data-rl]").getAttribute("data-rl");
      view.rlExp[ide] = !view.rlExp[ide]; view.rlJust = view.rlExp[ide] ? ide : null; render();
      var hb = body.querySelector('[data-rl="' + ide + '"] .au-rlo-h'); if (hb) hb.focus({ preventScroll: true });
    } else if (a === "rltoggle") {
      var id1 = b.closest("[data-rl]").getAttribute("data-rl"); view.openRL[id1] = !view.openRL[id1]; render();
    } else if (a === "rlplan") {
      var l = restelisten().filter(function (x) { return x.id === b.closest("[data-rl]").getAttribute("data-rl"); })[0];
      if (l) {
        var pr = listProgress(l), apts = allApts(), map2 = {};
        var todo = pr.open.filter(function (o) { return o.st === "free" || o.st === "miss"; }), ids2 = todo.map(function (o) { return o.k.id; });   // nur Häuser ohne Termin
        todo.forEach(function (o) {
          var w = {};
          if (o.wk && o.wk.length && o.wk[0] !== "__none") o.wk.forEach(function (x) { w[x] = true; });   // von Hand gewählt
          else dueItems(o.k, apts, todayIso(), endOfMonthIso(todayIso(), 1)).forEach(function (it) { w[it.w] = true; });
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
    }
  });

  host.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var go = e.target.closest && e.target.closest("[data-apt]");
    if (go && e.target === go) { e.preventDefault(); if (window.spGotoAppointment) window.spGotoAppointment(go.getAttribute("data-apt")); }
  });

  host.addEventListener("change", function (e) {
    var t = e.target;
    if (t.hasAttribute && t.hasAttribute("data-unk")) { unkSet(t.getAttribute("data-unk"), t.checked ? {} : null); render(); checkYay(); return; }
    if (t.hasAttribute && t.hasAttribute("data-by")) { extSet(t.getAttribute("data-by"), t.value); render(); checkYay(); return; }
    if (t.hasAttribute && t.hasAttribute("data-restnoapt")) { var uu = ui(); uu.restNoApt = t.checked; saveUi(uu); return; }
    if (t.hasAttribute && t.hasAttribute("data-unkg")) { unkSet(t.getAttribute("data-unkg"), { g: t.value.trim().slice(0, 200) }); return; }   // Grund: ohne Neuzeichnen speichern
    if (t.id === "auDueUntil") { var u = ui(); u.dueUntil = t.value; saveUi(u); render(); return; }
  });

  /* Beim Einblenden der Ansicht neu zeichnen (Daten können sich in den anderen Ansichten geändert haben) */
  new MutationObserver(function () {
    if (!host.classList.contains("hub-hide")) render();
  }).observe(host, { attributes: true, attributeFilter: ["class"] });

  window.addEventListener("storage", function () { if (!host.classList.contains("hub-hide")) render(); });

  /* Neue Resteliste eingelesen (hier oder unter „Kunden“) → Übersicht aktualisieren und die neue Liste kurz hervorheben */
  window.addEventListener("sp-restelisten-geaendert", function (e) {
    view.newRL = e && e.detail ? e.detail.id : null;
    if (!host.classList.contains("hub-hide")) render();
  });

  /* ===== 🎉 Bezirk geschafft: letzte offene Rest erledigt → Glückwunsch mit Feuerwerk ===== */
  function restTotals() {
    var t = { open: 0, done: 0, ext: 0, unk: 0, orte: 0, lists: 0 };
    restelisten().forEach(function (l) {
      var p = listProgress(l);
      if (!p.total && !p.unk) return;
      t.lists++; t.orte++;
      t.open += p.open.length; t.done += p.done; t.ext += p.ext; t.unk += p.unk;
    });
    return t;
  }
  var lastOpenN = null;
  function checkYay() {
    var t = restTotals();
    if (lastOpenN != null && lastOpenN > 0 && t.open === 0 && t.lists > 0) setTimeout(function () { celebrate(t); }, 650);
    lastOpenN = t.open;
  }
  function celebrate(t) {
    t = t || restTotals();
    var old = document.getElementById("spYay"); if (old) old.remove();
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var ov = document.createElement("div");
    ov.id = "spYay"; ov.className = "sp-yay"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-labelledby", "spYayT");
    ov.innerHTML = '<canvas class="sp-yay-fx" aria-hidden="true"></canvas><div class="sp-yay-card">' +
      '<div class="sp-yay-big" aria-hidden="true">🎉</div><h2 id="spYayT">Du hast es geschafft!</h2>' +
      "<p>Alle Restelisten für " + new Date().getFullYear() + " sind abgearbeitet – der Bezirk ist für dieses Jahr abgeschlossen. Herzlichen Glückwunsch!</p>" +
      '<div class="sp-yay-stats"><div><b>' + t.done + "</b><span>" + (t.done === 1 ? "Haus" : "Häuser") + " erledigt</span></div><div><b>" + t.orte + "</b><span>" + (t.orte === 1 ? "Ort" : "Orte") + "</span></div>" +
      (t.unk ? "<div><b>" + t.unk + "</b><span>unklar</span></div>" : "") + "</div>" +
      (t.ext ? '<p class="sp-yay-small">davon ' + t.ext + " von Kollege, Chef oder Aushilfe erledigt</p>" : "") +
      '<div class="sp-yay-acts"><button type="button" class="btn btn-gold" data-yay="close">Danke! 🎆</button>' +
      (window.spOpenYearClose ? '<button type="button" class="btn btn-light" data-yay="year">🗓 Jahr abschließen …</button>' : "") + "</div></div>";
    document.body.appendChild(ov);
    var stop = reduce ? function () {} : fireworks(ov.querySelector("canvas"));
    function close() { stop(); ov.classList.add("out"); setTimeout(function () { ov.remove(); }, 260); document.removeEventListener("keydown", onKey); }
    function onKey(e) { if (e.key === "Escape") close(); }
    document.addEventListener("keydown", onKey);
    ov.addEventListener("click", function (e) {
      var b = e.target.closest("[data-yay]");
      if (!b) return;
      close();
      if (b.getAttribute("data-yay") === "year" && window.spOpenYearClose) setTimeout(window.spOpenYearClose, 280);
    });
    var cb = ov.querySelector("[data-yay=close]"); if (cb) cb.focus({ preventScroll: true });
  }
  /* Kleines Feuerwerk auf einer Leinwand – Raketen steigen auf und zerplatzen in bunten Funken */
  function fireworks(cv) {
    var ctx = cv.getContext("2d"), dpr = Math.min(2, window.devicePixelRatio || 1), W = 0, H = 0, rockets = [], sparks = [], t0 = performance.now(), last = t0, raf = 0, alive = true;
    var COLS = ["#f4c542", "#ff6b6b", "#5ec8ff", "#7be07b", "#d68cff", "#ffffff", "#ff9f43"];
    function size() { W = cv.clientWidth; H = cv.clientHeight; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    size(); window.addEventListener("resize", size);
    function launch() {
      rockets.push({ x: W * (0.15 + Math.random() * 0.7), y: H + 10, vx: (Math.random() - 0.5) * 60, vy: -(H * (0.95 + Math.random() * 0.3)), ty: H * (0.07 + Math.random() * 0.2), c: COLS[(Math.random() * COLS.length) | 0] });
    }
    function burst(r) {
      var n = 46 + ((Math.random() * 30) | 0), sp = 110 + Math.random() * 110, c2 = Math.random() < 0.35 ? COLS[(Math.random() * COLS.length) | 0] : r.c;
      for (var i = 0; i < n; i++) {
        var a = (i / n) * Math.PI * 2 + Math.random() * 0.2, v = sp * (0.55 + Math.random() * 0.45);
        sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, decay: 0.45 + Math.random() * 0.3, c: i % 3 ? r.c : c2 });
      }
    }
    var nextAt = 0;
    function frame(now) {
      if (!alive) return;
      var dt = Math.min(0.05, (now - last) / 1000), el = (now - t0) / 1000; last = now;
      if (el < 6.5 && now >= nextAt) { launch(); if (Math.random() < 0.35) launch(); nextAt = now + 260 + Math.random() * 380; }
      ctx.globalCompositeOperation = "destination-out"; ctx.fillStyle = "rgba(0,0,0,0.22)"; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = "lighter";
      rockets = rockets.filter(function (r) {
        r.vy += 260 * dt; r.x += r.vx * dt; r.y += r.vy * dt;
        ctx.fillStyle = r.c; ctx.beginPath(); ctx.arc(r.x, r.y, 2.2, 0, 6.283); ctx.fill();
        if (r.vy >= -40 || r.y <= r.ty) { burst(r); return false; }
        return true;
      });
      sparks = sparks.filter(function (p) {
        p.vx *= 0.985; p.vy = p.vy * 0.985 + 90 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= p.decay * dt;
        if (p.life <= 0) return false;
        ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, 1.8 + p.life * 1.2, 0, 6.283); ctx.fill(); ctx.globalAlpha = 1;
        return true;
      });
      if (el > 6.5 && !rockets.length && !sparks.length) { ctx.clearRect(0, 0, W, H); alive = false; return; }
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    return function () { alive = false; cancelAnimationFrame(raf); window.removeEventListener("resize", size); };
  }
  (function () {
    var st = document.createElement("style");
    st.textContent =
      ".sp-yay{position:fixed;inset:0;z-index:10050;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(12,18,26,.72);animation:spYayIn .3s ease-out}" +
      ".sp-yay.out{opacity:0;transition:opacity .25s}" +
      ".sp-yay-fx{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}" +
      ".sp-yay-card{position:relative;max-width:420px;width:100%;background:#fff;border-radius:22px;padding:24px 22px 20px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.35);animation:spYayPop .55s cubic-bezier(.2,.9,.25,1.25)}" +
      ".sp-yay-big{font-size:3.2rem;line-height:1;animation:spYayWig 1.2s ease-in-out .3s 2}" +
      ".sp-yay-card h2{margin:10px 0 6px;font-size:1.5rem}" +
      ".sp-yay-card p{margin:0 0 12px;color:#4f5962;line-height:1.5}.sp-yay-card .sp-yay-small{font-size:.82rem;margin-top:-4px}" +
      ".sp-yay-stats{display:flex;gap:8px;justify-content:center;margin:4px 0 12px}.sp-yay-stats div{flex:1;background:#f7f3e7;border-radius:12px;padding:8px 4px}.sp-yay-stats b{display:block;font-size:1.5rem;color:#8a6a1f}.sp-yay-stats span{font-size:.76rem;color:#4f5962}" +
      ".sp-yay-acts{display:flex;flex-direction:column;gap:8px}.sp-yay-acts .btn{min-height:46px;justify-content:center}" +
      "@keyframes spYayIn{from{opacity:0}to{opacity:1}}@keyframes spYayPop{0%{transform:scale(.6);opacity:0}100%{transform:none;opacity:1}}" +
      "@keyframes spYayWig{0%,100%{transform:rotate(0)}25%{transform:rotate(-14deg) scale(1.1)}75%{transform:rotate(12deg) scale(1.1)}}" +
      ".au-yaybtn{border:0;background:none;padding:0;font:inherit;color:#8a6a1f;font-weight:800;cursor:pointer;text-decoration:underline}" +
      "@media (prefers-reduced-motion:reduce){.sp-yay,.sp-yay-card,.sp-yay-big{animation:none}}";
    document.head.appendChild(st);
  })();
  setTimeout(function () { lastOpenN = restTotals().open; }, 0);
  window.addEventListener("sp-termin-erledigt", function () { setTimeout(checkYay, 0); });
  window.addEventListener("sp-restelisten-geaendert", function () { lastOpenN = restTotals().open; });   // neue Liste: nur neu zählen

  window.SPAufgaben = {
    celebrate: celebrate,
    render: render,
    dueRows: dueRows,
    dueItems: dueItems,
    followUps: followUps,
    listProgress: listProgress,
    unkText: unkText,
    restPdf: restPdf,
    restHtml: restHtml,
    unkPdf: unkPdf,
    unkHtml: unkHtml,
    stats: stats,
    counts: counts
  };

  render();
})();
