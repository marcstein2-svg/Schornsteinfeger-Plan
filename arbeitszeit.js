/*! Schornstein Planer – © 2026 Marc-André Stein-Bakowski. Alle Rechte vorbehalten.
 *  Kopieren, Verändern, Weitergeben oder Verkaufen – auch in Teilen – nur mit
 *  vorheriger schriftlicher Zustimmung. Nutzungsbedingungen: https://www.schornstein-planer.de/#nutzung */
/* ============================================================
   ARBEITSZEIT
   - Beginn, Ende, Pause je Tag (auch Urlaub, Krank, Feiertag, Frei)
   - Überstunden nach eigenem Wochen-Soll und Arbeitstagen
   - Monatsnachweis als PDF (zum Teilen, Ausdrucken, per Mail an den Chef)
   Jede Eintragung bekommt einen Zeitstempel („erfasst am“), spätere
   Änderungen werden im Nachweis kenntlich gemacht.
   Alle Daten liegen nur im Browser (verschlüsselt).
   ============================================================ */
(function () {
  "use strict";

  var host = document.getElementById("arbeitszeitView");
  if (!host) return;

  var AZ_KEY = "schornstein-planer-arbeitszeit-v1";
  var STATE_KEY = "schornstein-planer-v8";
  var DEFAULT_SOLL = 38.5;
  var LATE_DAYS = 7;

  /* ---------- Helfer ---------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function iso(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parseIso(s) { var p = String(s).split("-"); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2] || 1)); }
  function todayIso() { return iso(new Date()); }
  function addDaysIso(s, n) { var d = parseIso(s); d.setDate(d.getDate() + n); return iso(d); }
  function monthOf(s) { return String(s).slice(0, 7); }
  function monthFirst(m) { return m + "-01"; }
  function monthLast(m) { var d = parseIso(m + "-01"); return iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)); }
  function addMonth(m, n) { var d = parseIso(m + "-01"); d.setMonth(d.getMonth() + n); return iso(d).slice(0, 7); }
  function fmtShort(s) { var p = String(s).split("-"); return p[2] + "." + p[1] + "."; }
  function fmtLong(s) { var p = String(s).split("-"); return p[2] + "." + p[1] + "." + p[0]; }
  function fmtStamp(isoStr, withTime) {
    var d = new Date(isoStr);
    if (isNaN(d)) return "";
    return pad(d.getDate()) + "." + pad(d.getMonth() + 1) + "." + d.getFullYear() + (withTime ? ", " + pad(d.getHours()) + ":" + pad(d.getMinutes()) + " Uhr" : "");
  }
  var MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
  var DAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
  function monthTitle(m) { var d = parseIso(m + "-01"); return MONTHS[d.getMonth()] + " " + d.getFullYear(); }
  function fmtHM(min, plus) {
    var neg = min < 0, m = Math.abs(Math.round(min));
    return (neg ? "−" : plus ? "+" : "") + Math.floor(m / 60) + ":" + pad(m % 60) + " h";
  }
  function hm(min) { var m = Math.max(0, Math.round(min)); return Math.floor(m / 60) + ":" + pad(m % 60); }
  function toMin(t) { var m = /^(\d{1,2}):(\d{2})/.exec(t || ""); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
  function nowHM() { var d = new Date(); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function numDe(n) { return String(n).replace(".", ","); }

  function readJson(key, def) {
    try { var v = JSON.parse(localStorage.getItem(key) || "null"); return v && typeof v === "object" ? v : def; } catch (e) { return def; }
  }
  function appSettings() { var s = readJson(STATE_KEY, {}); return (s && s.appointmentSettings) || {}; }

  function toast(msg) {
    var t = document.createElement("div");
    t.className = "az-toast";
    t.setAttribute("role", "status");
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 3200);
  }

  /* ---------- Daten ---------- */
  var AZ_TYPES = { arbeit: "Arbeit", urlaub: "Urlaub", krank: "Krank", feiertag: "Feiertag", frei: "Frei (Überstundenabbau)" };

  function az() {
    var o = readJson(AZ_KEY, {});
    if (!o.days || typeof o.days !== "object") o.days = {};
    o.soll = Number(o.soll) > 0 ? Number(o.soll) : DEFAULT_SOLL;
    o.wdays = Array.isArray(o.wdays) && o.wdays.length ? o.wdays.filter(function (x) { return x >= 1 && x <= 6; }) : [1, 2, 3, 4, 5];
    if (!o.wdays.length) o.wdays = [1, 2, 3, 4, 5];
    if (!o.person || typeof o.person !== "object") o.person = {};
    return o;
  }
  function azSave(o) {
    try { localStorage.setItem(AZ_KEY, JSON.stringify(o)); return true; } catch (e) { alert("Die Arbeitszeit konnte nicht gespeichert werden (Speicher voll oder gesperrt)."); return false; }
  }

  function dayCalc(date, e, soll, wdays) {
    e = e || {};
    var wl = Array.isArray(wdays) && wdays.length ? wdays : [1, 2, 3, 4, 5];
    var wd = parseIso(date).getDay(), sollDay = wl.indexOf(wd) >= 0 ? (soll / wl.length) * 60 : 0;
    var type = e.type || "arbeit";
    if (type === "urlaub" || type === "krank" || type === "feiertag") return { ist: sollDay, soll: sollDay, saldo: 0, credit: true, work: 0 };
    if (type === "frei") return { ist: 0, soll: sollDay, saldo: -sollDay, work: 0 };
    var s = toMin(e.start), en = toMin(e.end);
    if (s == null || en == null) return { ist: 0, soll: sollDay, saldo: 0, open: true, work: 0 };
    var m = en - s;
    if (m < 0) m += 1440;
    m -= Number(e.pause) || 0;
    if (m < 0) m = 0;
    return { ist: m, soll: sollDay, saldo: m - sollDay, work: m };
  }

  function meta(x) { var c = Object.assign({}, x); delete c.rec; delete c.chg; return JSON.stringify(c); }

  /* Speichert einen Tag. Erste Eintragung = „erfasst am“, jede Änderung = „geändert am“. */
  function saveDay(d, patch) {
    var o = az(), old = o.days[d] || {}, x = Object.assign({}, old, patch);
    var empty = (x.type || "arbeit") === "arbeit" && !x.start && !x.end && !(x.note || "").trim();
    var now = new Date().toISOString();
    if (empty) delete o.days[d];
    else {
      if (!x.rec) x.rec = now;
      if (old.rec && meta(old) !== meta(x)) x.chg = now;
      o.days[d] = x;
    }
    azSave(o);
    return o;
  }

  /* ---------- Urlaub: Anspruch pro Jahr, genommene Tage, Resturlaub ins nächste Jahr ---------- */
  function stateCode() { var el = document.getElementById("state"); return (el && el.value) || readJson(STATE_KEY, {}).state || "HE"; }
  var holCache = {};
  function holidayName(d) {
    var y = String(d).slice(0, 4), st = stateCode(), k = y + st;
    if (!holCache[k]) {
      var m = {};
      try { if (typeof window.getHolidays === "function") window.getHolidays(Number(y), st).forEach(function (h) { m[h.date] = h.name; }); } catch (e) {}
      holCache[k] = m;
    }
    return holCache[k][d] || "";
  }
  function isWorkday(o, d) { return o.wdays.indexOf(parseIso(d).getDay()) >= 0; }
  function uCfg(o) {
    var u = o.urlaub && typeof o.urlaub === "object" ? o.urlaub : {};
    ["tage", "carry", "vor"].forEach(function (k) { if (!u[k] || typeof u[k] !== "object") u[k] = {}; });
    return u;
  }
  function uAnspruch(u, y) {
    var v = null;
    Object.keys(u.tage).map(Number).sort(function (a, b) { return a - b; }).forEach(function (k) { if (k <= y && u.tage[k] !== "" && u.tage[k] != null) v = Number(u.tage[k]); });
    return v;
  }
  function uStart(u) { var ks = Object.keys(u.tage).map(Number).filter(function (k) { return u.tage[k] !== "" && u.tage[k] != null; }); return ks.length ? Math.min.apply(null, ks) : null; }
  /* Urlaub zählt nur an eigenen Arbeitstagen, die kein Feiertag sind */
  function uTaken(o, y) {
    var all = 0, fut = 0, t = todayIso();
    Object.keys(o.days).forEach(function (k) {
      if (k.slice(0, 4) !== String(y) || o.days[k].type !== "urlaub" || !isWorkday(o, k) || holidayName(k)) return;
      all++; if (k > t) fut++;
    });
    return { all: all, fut: fut };
  }
  function urlaubYear(o, y, depth) {
    var u = uCfg(o), an = uAnspruch(u, y), st = uStart(u);
    if (an == null || st == null || y < st) return null;
    var tk = uTaken(o, y), vor = Number(u.vor[y]) || 0, taken = tk.all + vor, carry, auto = u.carry[y] == null || u.carry[y] === "";
    if (!auto) carry = Number(u.carry[y]) || 0;
    else if (y <= st || (depth || 0) > 40) carry = 0;
    else { var prev = urlaubYear(o, y - 1, (depth || 0) + 1); carry = prev ? Math.max(0, prev.left) : 0; }
    var usedCarry = Math.min(carry, taken), usedNew = taken - usedCarry;   // Resturlaub wird zuerst verbraucht
    return { year: y, anspruch: an, carry: carry, carryAuto: auto, taken: taken, app: tk.all, vor: vor, fut: tk.fut, usedCarry: usedCarry, usedNew: usedNew, newLeft: an - usedNew, carryLeft: carry - usedCarry, left: an + carry - taken };
  }
  function autoCarry(o, y) {
    var u = uCfg(o), st = uStart(u);
    if (st == null || y <= st) return 0;
    var prev = urlaubYear(o, y - 1);
    return prev ? Math.max(0, prev.left) : 0;
  }

  function lateChange(d, e) {
    if (!e || !e.chg) return false;
    return iso(new Date(e.chg)) > addDaysIso(d, LATE_DAYS);
  }

  function monthSums(o, m) {
    var from = monthFirst(m), to = monthLast(m), r = { ist: 0, work: 0, credit: 0, soll: 0, n: {}, open: 0, days: [] };
    Object.keys(o.days).filter(function (k) { return k >= from && k <= to; }).sort().forEach(function (k) {
      var e = o.days[k], c = dayCalc(k, e, o.soll, o.wdays), t = e.type || "arbeit";
      r.days.push(k);
      r.n[t] = (r.n[t] || 0) + 1;
      if (c.open) { r.open++; return; }
      r.ist += c.ist; r.soll += c.soll; r.work += c.work;
      if (c.credit) r.credit += c.ist;
    });
    r.saldo = r.ist - r.soll;
    return r;
  }

  function wdaysText(w) {
    var s = w.slice().sort();
    var cont = s.every(function (x, i) { return i === 0 || x === s[i - 1] + 1; });
    if (cont && s.length > 2) return DAYS[s[0]] + "–" + DAYS[s[s.length - 1]];
    return s.map(function (x) { return DAYS[x]; }).join(", ");
  }

  /* ============================================================
     PDF (eigene, schlanke Erzeugung – funktioniert auch ohne Internet)
     ============================================================ */
  var HW = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,350,556,350,222,556,333,1000,556,556,333,1000,667,333,1000,350,611,350,350,222,222,333,333,350,556,1000,333,1000,500,333,944,350,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500];
  var HBW = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,350,556,350,278,556,500,1000,556,556,333,1000,667,333,1000,350,611,350,350,278,278,500,500,350,556,1000,333,1000,556,333,944,350,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556];
  var CP = { "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97 };
  var TR = { "−": "-", "→": "->", "✓": "", " ": " ", " ": " ", "​": "" };

  function pb(str) {
    var o = "";
    Array.from(String(str == null ? "" : str)).forEach(function (ch) {
      var c = ch.codePointAt(0);
      if (c < 32) o += " ";
      else if (c < 128 || (c >= 160 && c <= 255)) o += ch;
      else if (CP[ch]) o += String.fromCharCode(CP[ch]);
      else if (TR[ch] !== undefined) o += TR[ch];
      else { var d = ch.normalize("NFKD").replace(/[^\x20-\x7e]/g, ""); o += d || "?"; }
    });
    return o;
  }
  function tw(bytes, bold, size) {
    var t = bold ? HBW : HW, w = 0;
    for (var i = 0; i < bytes.length; i++) { var c = bytes.charCodeAt(i); w += c >= 32 && c <= 255 ? t[c - 32] || 556 : 556; }
    return (w * size) / 1000;
  }
  function pesc(bytes) { return bytes.replace(/([\\()])/g, "\\$1"); }
  function col(hex) { var n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) { return (v / 255).toFixed(3); }).join(" "); }
  function f2(v) { return Number(v).toFixed(2); }

  function buildPdf(m) {
    var o = az(), st = appSettings(), p = o.person || {};
    var W = 595.28, H = 841.89, ML = 36, CW = W - 2 * ML, ops = [];
    var name = (p.name || "").trim(), firm = (st.businessName || p.firm || "").trim(), addr = (st.businessAddress || "").trim();

    function T(x, y, text, opt) {
      opt = opt || {};
      var size = opt.size || 9, bold = !!opt.bold, b = pb(text);
      if (opt.maxW) { while (b.length > 1 && tw(b, bold, size) > opt.maxW) b = b.slice(0, -2) + "\x85"; }
      var w = tw(b, bold, size), xx = opt.align === "right" ? x - w : opt.align === "center" ? x - w / 2 : x;
      ops.push("BT /" + (bold ? "F2" : "F1") + " " + f2(size) + " Tf " + col(opt.color || "#1f2a33") + " rg " + f2(xx) + " " + f2(H - y) + " Td (" + pesc(b) + ") Tj ET");
      return w;
    }
    function R(x, y, w, h, fill) { ops.push(col(fill) + " rg " + f2(x) + " " + f2(H - y - h) + " " + f2(w) + " " + f2(h) + " re f"); }
    function L(x1, y1, x2, y2, color, lw) { ops.push(col(color || "#c9ced2") + " RG " + f2(lw || 0.5) + " w " + f2(x1) + " " + f2(H - y1) + " m " + f2(x2) + " " + f2(H - y2) + " l S"); }

    var y = 46;
    var LR = window.SPLogo && window.SPLogo.pdfTitleRow(ML, ML + CW, y, tw(pb("Arbeitszeitnachweis"), true, 19), tw(pb(monthTitle(m)), true, 15), H);   // Firmenlogo
    if (LR) ops.push(LR.op);
    T(LR ? LR.tx : ML, y, "Arbeitszeitnachweis", { size: 19, bold: true });
    T(LR ? LR.rx : ML + CW, y, monthTitle(m), { size: 15, bold: true, align: "right" });
    y += 10;
    L(ML, y, ML + CW, y, "#c9a14a", 1.4);
    y += 18;

    var lx = ML, rx = ML + CW / 2 + 6, lw = CW / 2 - 6;
    function info(x, yy, label, val) {
      T(x, yy, label, { size: 7.5, color: "#6c757d", bold: true });
      T(x, yy + 11, val || "–", { size: 10, bold: !!val, maxW: lw });
    }
    info(lx, y, "ARBEITNEHMER/IN", name);
    info(rx, y, "ARBEITGEBER", firm);
    y += 28;
    if (p.nr || addr) {
      info(lx, y, "PERSONALNUMMER", p.nr || "");
      info(rx, y, "ANSCHRIFT DES BETRIEBS", addr);
      y += 28;
    }
    info(lx, y, "ZEITRAUM", fmtLong(monthFirst(m)) + " – " + fmtLong(monthLast(m)));
    info(rx, y, "REGELMÄSSIGE ARBEITSZEIT", numDe(o.soll) + " Std./Woche (" + wdaysText(o.wdays) + ")");
    y += 32;

    /* Tabelle */
    var C = [
      { k: "d", t: "Datum", w: 62 },
      { k: "b", t: "Beginn", w: 46, a: "c" },
      { k: "e", t: "Ende", w: 46, a: "c" },
      { k: "p", t: "Pause", w: 42, a: "c" },
      { k: "z", t: "Arbeitszeit", w: 58, a: "r" },
      { k: "n", t: "Art / Bemerkung", w: 0 },
      { k: "r", t: "erfasst am", w: 66 }
    ];
    var fixed = C.reduce(function (s, c) { return s + c.w; }, 0);
    C[5].w = CW - fixed;
    var xs = [], x = ML;
    C.forEach(function (c) { xs.push(x); x += c.w; });

    var RH = 15.2;
    R(ML, y, CW, 17, "#1f2a33");
    C.forEach(function (c, i) {
      var cx = c.a === "c" ? xs[i] + c.w / 2 : c.a === "r" ? xs[i] + c.w - 6 : xs[i] + 5;
      T(cx, y + 11.5, c.t, { size: 7.8, bold: true, color: "#ffffff", align: c.a === "c" ? "center" : c.a === "r" ? "right" : "left" });
    });
    y += 17;

    var notes = [];
    var from = parseIso(monthFirst(m)), last = parseIso(monthLast(m));
    for (var d = new Date(from); d <= last; d.setDate(d.getDate() + 1)) {
      var k = iso(d), e = o.days[k], wd = d.getDay(), c = e ? dayCalc(k, e, o.soll, o.wdays) : null;
      if (wd === 0 || wd === 6) R(ML, y, CW, RH, "#f1f3f4");
      var cells = { d: DAYS[wd] + " " + fmtShort(k), b: "", e: "", p: "", z: "", n: "", r: "" };
      if (e) {
        var t = e.type || "arbeit";
        if (t === "arbeit") {
          cells.b = e.start || "–";
          cells.e = e.end || "–";
          cells.p = e.start || e.end ? hm(Number(e.pause) || 0) : "";
          cells.z = c.open ? "offen" : hm(c.work);
          cells.n = (e.note || "").trim();
        } else {
          cells.b = "–"; cells.e = "–"; cells.p = "–"; cells.z = "–";
          cells.n = AZ_TYPES[t] + (c.credit && c.ist ? " (" + hm(c.ist) + " h angerechnet)" : t === "frei" && c.soll ? " (−" + hm(c.soll) + " h)" : "") + (e.note ? " · " + e.note : "");
        }
        cells.r = e.rec ? fmtStamp(e.rec) : "–";
        if (lateChange(k, e)) { cells.r += " *"; notes.push(DAYS[wd] + " " + fmtShort(k) + ": zuletzt geändert am " + fmtStamp(e.chg, true)); }
      }
      C.forEach(function (cc, i) {
        var v = cells[cc.k];
        if (!v) return;
        var cx = cc.a === "c" ? xs[i] + cc.w / 2 : cc.a === "r" ? xs[i] + cc.w - 6 : xs[i] + 5;
        T(cx, y + 10.6, v, { size: 8.4, bold: cc.k === "z" && v !== "–", align: cc.a === "c" ? "center" : cc.a === "r" ? "right" : "left", maxW: cc.w - 9, color: cc.k === "r" ? "#4f5962" : "#1f2a33" });
      });
      L(ML, y + RH, ML + CW, y + RH, "#e3e6e8", 0.4);
      y += RH;
    }
    /* senkrechte Linien */
    var top = y - RH * last.getDate() - 17;
    xs.slice(1).forEach(function (xx) { L(xx, top, xx, y, "#d5dbe0", 0.4); });
    L(ML, top, ML, y, "#d5dbe0", 0.4);
    L(ML + CW, top, ML + CW, y, "#d5dbe0", 0.4);

    /* Summen */
    var s = monthSums(o, m);
    y += 10;
    var boxH = 44;
    R(ML, y, CW, boxH, "#f4f5f6");
    var bx = ML + 10, cw4 = (CW - 20) / 4;
    [["TATSÄCHLICH GEARBEITET", hm(s.work) + " h"], ["URLAUB / KRANK / FEIERTAG", hm(s.credit) + " h"], ["SOLL (ERFASSTE TAGE)", hm(s.soll) + " h"], ["SALDO / ÜBERSTUNDEN", fmtHM(s.saldo, true)]].forEach(function (v, i) {
      T(bx + i * cw4, y + 15, v[0], { size: 6.6, bold: true, color: "#6c757d", maxW: cw4 - 6 });
      T(bx + i * cw4, y + 32, v[1], { size: 12, bold: true });
    });
    y += boxH + 12;

    var small = [];
    small.push("Arbeitszeit = Ende − Beginn − Pause. „erfasst am“ = Datum der ersten Eintragung in der App.");
    if (s.n.urlaub || s.n.krank || s.n.feiertag || s.n.frei) small.push("Tage: " + [["urlaub", "Urlaub"], ["krank", "Krank"], ["feiertag", "Feiertag"], ["frei", "Frei"]].filter(function (x) { return s.n[x[0]]; }).map(function (x) { return x[1] + " " + s.n[x[0]]; }).join(" · ") + (s.open ? " · ohne Ende: " + s.open : ""));
    else if (s.open) small.push("Tage ohne eingetragenes Ende: " + s.open);
    small.forEach(function (t) { T(ML, y, t, { size: 7.6, color: "#4f5962", maxW: CW }); y += 11; });
    if (notes.length) {
      T(ML, y, "* Nachträglich geändert (mehr als " + LATE_DAYS + " Tage nach dem Arbeitstag):", { size: 7.6, bold: true, color: "#4f5962" }); y += 10.5;
      notes.slice(0, 6).forEach(function (t) { T(ML + 8, y, t, { size: 7.4, color: "#4f5962", maxW: CW - 8 }); y += 10; });
      if (notes.length > 6) { T(ML + 8, y, "… und " + (notes.length - 6) + " weitere", { size: 7.4, color: "#4f5962" }); y += 10; }
    }

    /* Unterschriften */
    var sy = Math.max(y + 26, H - 96);
    var half = CW / 2 - 14;
    [[ML, "Arbeitnehmer/in"], [ML + CW / 2 + 14, "Arbeitgeber"]].forEach(function (v) {
      L(v[0], sy, v[0] + half, sy, "#1f2a33", 0.6);
      T(v[0], sy + 10, "Datum, Unterschrift " + v[1], { size: 7.6, color: "#4f5962" });
    });

    /* Fußzeile */
    var now = new Date();
    L(ML, H - 40, ML + CW, H - 40, "#c9ced2", 0.5);
    T(ML, H - 28, "Erstellt am " + fmtStamp(now.toISOString(), true) + " mit dem Schornstein Planer" + (name ? " · " + name : ""), { size: 7.4, color: "#6c757d", maxW: CW - 60 });
    T(ML + CW, H - 28, "Seite 1 von 1", { size: 7.4, color: "#6c757d", align: "right" });

    var stream = ops.join("\n");
    var pdfDate = "D:" + now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds());
    var tz = -now.getTimezoneOffset();
    pdfDate += (tz >= 0 ? "+" : "-") + pad(Math.floor(Math.abs(tz) / 60)) + "'" + pad(Math.abs(tz) % 60) + "'";
    var objs = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [5 0 R] /Count 1 >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + W + " " + H + "] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents 6 0 R >>",
      "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
      "<< /Title (" + pesc(pb("Arbeitszeitnachweis " + monthTitle(m) + (name ? " – " + name : ""))) + ") /Author (" + pesc(pb(name || "")) + ") /Creator (Schornstein Planer) /Producer (Schornstein Planer) /CreationDate (" + pdfDate + ") >>"
    ];
    if (window.SPLogo) window.SPLogo.pdfAttach(objs);   // Bild wird Objekt 8 (Info bleibt 7)
    var pdf = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", offs = [];
    objs.forEach(function (ob, i) { offs.push(pdf.length); pdf += i + 1 + " 0 obj\n" + ob + "\nendobj\n"; });
    var xr = pdf.length;
    pdf += "xref\n0 " + (objs.length + 1) + "\n0000000000 65535 f \n" + offs.map(function (v) { return String(v).padStart(10, "0") + " 00000 n \n"; }).join("") +
      "trailer\n<< /Size " + (objs.length + 1) + " /Root 1 0 R /Info 7 0 R >>\nstartxref\n" + xr + "\n%%EOF";
    var bytes = new Uint8Array(pdf.length);
    for (var i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 255;
    var fileName = "Arbeitszeitnachweis_" + m + (name ? "_" + name.replace(/[^A-Za-z0-9ÄÖÜäöüß-]+/g, "_").replace(/_+$/, "") : "") + ".pdf";
    return { blob: new Blob([bytes], { type: "application/pdf" }), name: fileName, sums: s };
  }

  function monthText(m) {
    var o = az(), s = monthSums(o, m), lines = ["Arbeitszeit " + monthTitle(m) + ((o.person.name || "").trim() ? " – " + o.person.name.trim() : ""), ""];
    s.days.forEach(function (k) {
      var x = o.days[k], y = dayCalc(k, x, o.soll, o.wdays);
      lines.push(DAYS[parseIso(k).getDay()] + " " + fmtShort(k) + "  " + (x.type && x.type !== "arbeit" ? AZ_TYPES[x.type] : (x.start || "–") + "–" + (x.end || "–") + ", Pause " + (x.pause || 0) + " Min.") + "  =  " + (y.open ? "–" : fmtHM(y.ist)) + (x.note ? "  (" + x.note + ")" : ""));
    });
    lines.push("", "Gesamt: " + fmtHM(s.ist) + " · Soll: " + fmtHM(s.soll) + " · Saldo: " + fmtHM(s.saldo, true));
    return lines.join("\n");
  }

  /* ============================================================
     OBERFLÄCHE
     ============================================================ */
  var css = document.createElement("style");
  css.textContent =
    ".az-card{background:var(--card,#fff);border:1px solid var(--border,#e3e6e8);border-radius:14px;padding:14px;margin-bottom:14px}" +
    ".az-card h3{margin:0 0 4px;font-size:1rem}" +
    ".az-sub{color:#6c757d;font-size:.8rem}" +
    ".az-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0}" +
    ".az-row>label{display:flex;flex-direction:column;gap:3px;font-size:.78rem;color:#6c757d;font-weight:700}" +
    ".az-inp{padding:9px;border:1px solid #d5dbe0;border-radius:10px;font:inherit;font-size:16px;background:#fff;color:inherit;min-width:0;box-sizing:border-box}" +
    ".az-nav{display:flex;align-items:center;gap:8px;margin-bottom:6px}.az-nav strong{flex:1;text-align:center}" +
    ".az-chip{display:inline-block;margin:3px 6px 0 0;padding:3px 9px;border-radius:999px;background:#e4f3e6;color:#2d6a35;font-size:.8rem;font-weight:700}" +
    ".az-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin:10px 0}" +
    ".az-kpi{border:1px solid #eef0f2;border-radius:12px;padding:10px}.az-kpi b{display:block;font-size:1.25rem}.az-kpi span{font-size:.76rem;color:#6c757d}" +
    ".az-table{width:100%;border-collapse:collapse;font-size:.88rem}.az-table td,.az-table th{padding:7px 4px;border-top:1px solid #eef0f2;text-align:left}.az-table th{font-size:.74rem;color:#6c757d}" +
    ".az-table td.r,.az-table th.r{text-align:right}.az-table tr[data-day]{cursor:pointer}.az-table tr[data-day]:hover td{background:#fafbfb}" +
    ".az-table tr.sel td{background:#fbf5e8}" +
    ".az-sum{font-size:.95rem;margin-top:4px}.az-sum strong{font-size:1.1rem}" +
    ".az-warn{margin-top:6px;padding:7px 10px;border-radius:10px;background:#fff4e0;color:#7a4600;font-size:.8rem}" +
    ".az-warn[hidden]{display:none}" +
    ".az-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}" +
    ".az-acts .btn{display:inline-flex;align-items:center;gap:6px}" +
    ".az-link{border:0;background:none;padding:6px 2px;color:#6c757d;font:inherit;font-size:.82rem;text-decoration:underline;cursor:pointer}" +
    ".az-status{margin-top:10px;padding:8px 10px;border-radius:10px;background:#eef6ff;color:#1d4f80;font-size:.84rem}" +
    ".az-status[hidden]{display:none}" +
    ".az-hint{margin-top:12px;font-size:.78rem;color:#6c757d;line-height:1.5}" +
    ".az-set>summary{cursor:pointer;list-style:none;display:flex;align-items:center;justify-content:space-between;gap:10px;font-weight:700}" +
    ".az-set>summary::-webkit-details-marker{display:none}" +
    ".az-set>summary::after{content:'';width:8px;height:8px;border-right:2px solid #6c757d;border-bottom:2px solid #6c757d;transform:rotate(45deg);transition:transform .2s ease;margin-right:4px}" +
    ".az-set[open]>summary::after{transform:rotate(-135deg)}" +
    ".az-form{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}" +
    ".az-form label{display:flex;flex-direction:column;gap:4px;font-size:.78rem;font-weight:700;color:#4f5962}" +
    ".az-form .wide{grid-column:1/-1}" +
    ".az-days{display:flex;gap:6px;flex-wrap:wrap}" +
    ".az-days label{flex-direction:row;align-items:center;gap:5px;padding:5px 10px;border-radius:999px;background:#f1f3f4;cursor:pointer;font-size:.82rem}" +
    ".az-toast{position:fixed;left:12px;right:12px;bottom:24px;margin:0 auto;width:max-content;max-width:calc(100vw - 24px);box-sizing:border-box;background:#1f2a33;color:#fff;padding:10px 16px;border-radius:12px;z-index:10050;font-size:.9rem;box-shadow:0 8px 28px rgba(0,0,0,.28)}" +
    ".az-empty{color:#6c757d;font-size:.9rem;padding:8px 0}" +
    ".az-remind-set span{display:flex;align-items:flex-start;gap:8px;font-weight:700;color:#1f2a33;line-height:1.4}" +
    ".az-remind-set input{width:18px;height:18px;flex:0 0 18px;margin-top:1px}" +
    "@keyframes azRemIn{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}" +
    ".az-rem{position:fixed;left:12px;right:12px;bottom:18px;margin:0 auto;max-width:420px;box-sizing:border-box;z-index:10040;background:#fff;color:#1f2a33;border:1px solid #e3e6e8;border-radius:16px;box-shadow:0 18px 44px rgba(15,20,25,.28);padding:14px;animation:azRemIn .28s cubic-bezier(.2,.8,.2,1)}" +
    ".az-rem-h{display:flex;gap:10px;align-items:flex-start}" +
    ".az-rem-ic{width:38px;height:38px;flex:0 0 38px;display:grid;place-items:center;border-radius:11px;background:#f3ecdb;font-size:1.2rem}" +
    ".az-rem-h div{flex:1;min-width:0}.az-rem-h strong{display:block;font-size:1rem}.az-rem-h small{display:block;color:#6c757d;font-size:.82rem;margin-top:2px;line-height:1.4}" +
    ".az-rem-x{border:0;background:none;font-size:1.1rem;color:#6c757d;cursor:pointer;padding:2px 6px;line-height:1}" +
    ".az-rem-row{display:flex;gap:8px;align-items:flex-end;margin-top:12px}" +
    ".az-rem-row label{display:flex;flex-direction:column;gap:3px;font-size:.76rem;font-weight:700;color:#6c757d}" +
    ".az-rem-row .btn{flex:1;min-height:44px}" +
    ".az-rem-foot{display:flex;justify-content:space-between;gap:8px;margin-top:8px;flex-wrap:wrap}" +
    "@media (prefers-reduced-motion:reduce){.az-rem{animation:none}}" +
    /* Urlaub */
    ".az-uh{display:flex;align-items:center;justify-content:space-between;gap:10px}.az-uh h3{margin:0;display:flex;align-items:center;gap:4px}" +
    ".az-uyn{display:inline-flex;align-items:center;gap:2px}.az-uyb{border:1px solid #d5dbe0;background:#fff;border-radius:8px;width:28px;height:28px;font:inherit;font-weight:700;color:#4f5962;cursor:pointer;line-height:1;padding:0}" +
    ".az-uyb:hover,.az-uyb:focus-visible{border-color:#9aa3aa;outline:none}" +
    ".az-uother{margin:6px 0 0;font-size:.8rem;color:#1d4f80;font-weight:700}.az-uother .az-link{padding:0;font-size:.8rem}" +
    ".az-unext{display:block;width:100%;margin-top:10px;padding:9px 12px;border:1px dashed #b9cbe0;border-radius:12px;background:#f6f9fd;color:#1d4f80;font:inherit;font-size:.86rem;font-weight:700;text-align:left;cursor:pointer}" +
    ".az-unext:hover,.az-unext:focus-visible{background:#eef4fb;outline:none}" +
    ".az-ugrid{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}" +
    ".az-ugrid .az-kpi{text-align:center;padding:10px 4px}.az-ugrid .az-kpi b{font-size:1.45rem;line-height:1.2}.az-ugrid .az-kpi span{display:block;line-height:1.3}" +
    ".az-ugrid .az-kpi small{display:block;font-size:.7rem;color:#8a9298;margin-top:2px;line-height:1.3}" +
    ".az-kpi-u{background:#eef7f0;border-color:#d3eadb}.az-kpi-u b{color:#2d6a35}.az-kpi-u.neg{background:#fdeeee;border-color:#f3cccc}.az-kpi-u.neg b{color:#b03a2e}" +
    ".az-carry{display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:12px;background:#f3f7fc;border:1px solid #dde8f5;color:#1d4f80;font-size:.86rem;margin-top:2px}" +
    ".az-carry b{font-size:1.15rem}.az-carry span{flex:1;min-width:0}.az-carry small{display:block;color:#4f6f91;font-size:.76rem}" +
    ".az-setrow{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:.86rem;color:#4f5962}.az-setrow>span{flex:1 1 220px;line-height:1.5}" +
    ".az-setrow .btn{min-height:40px}.az-miss{color:#b03a2e;font-weight:700}" +
    ".az-types{display:flex;gap:6px;flex-wrap:wrap}" +
    ".az-tchip{border:1px solid #d5dbe0;background:#fff;color:#1f2a33;border-radius:999px;padding:7px 13px;font:inherit;font-size:.88rem;font-weight:700;cursor:pointer;min-height:38px;transition:background .15s,border-color .15s}" +
    ".az-tchip:hover{border-color:#b9c1c8}.az-tchip[aria-checked=true]{background:#1f2a33;border-color:#1f2a33;color:#fff}" +
    ".az-tchip[data-type=urlaub][aria-checked=true]{background:#2d8a4a;border-color:#2d8a4a}" +
    ".az-row[hidden],.az-urange[hidden],.az-uhint[hidden]{display:none}" +
    ".az-uhint{margin:2px 0 4px;font-size:.8rem;color:#8a4b00}.az-uhint .az-link{color:#2d6a35;font-weight:700;padding-left:0}" +
    ".az-urange{margin-top:12px;padding:12px;border-radius:12px;background:#f4faf6;border:1px solid #d3eadb}" +
    ".az-urh{display:flex;align-items:center;justify-content:space-between;gap:8px}" +
    ".az-urdates{align-items:flex-end}.az-urdates label{flex:1 1 140px}.az-urdates .az-inp{width:100%}" +
    ".az-urprev{font-size:.84rem;line-height:1.45;color:#1f2a33;min-height:1.2em}.az-urprev b{color:#2d6a35}.az-urprev .m{color:#6c757d}.az-urprev .w{color:#8a4b00}" +
    ".az-uracts .btn{flex:1 1 150px;min-height:42px}" +
    ".az-uper{margin-top:10px}.az-uper h4{margin:0 0 4px;font-size:.84rem;color:#4f5962}" +
    ".az-uprow{display:flex;align-items:center;gap:8px;padding:7px 0;border-top:1px solid #eef0f2;font-size:.9rem}.az-uprow:first-of-type{border-top:0}" +
    ".az-uprow span{flex:1;min-width:0}.az-uprow small{display:block;color:#6c757d;font-size:.76rem}" +
    ".az-uprow .az-rem-x{font-size:.95rem}" +
    ".az-uacts{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.az-uacts .btn{min-height:40px}" +
    ".az-uacts .az-uadd{flex:1 1 100%}" +
    ".az-uacts .az-uout{flex:1 1 0;padding-left:8px;padding-right:8px;font-size:.86rem;justify-content:center}" +
    "@keyframes azFlash{from{background:#fbf5e8}to{background:transparent}}" +
    ".az-flash{animation:azFlash .9s ease-out}" +
    "@media(max-width:600px){.az-form{grid-template-columns:1fr}.az-acts .btn{flex:1 1 100%;justify-content:center}.az-times label{flex:1 1 0}.az-times .az-inp{width:100%}}" +
    "@media (prefers-reduced-motion:reduce){.az-flash{animation:none}}";
  document.head.appendChild(css);

  var view = { day: todayIso(), month: monthOf(todayIso()) };

  var TYPE_LBL = { arbeit: "Arbeit", urlaub: "🏖 Urlaub", krank: "Krank", feiertag: "Feiertag", frei: "Frei" };
  host.innerHTML =
    '<div class="az-card" id="azUrlaub"><div id="azUTop"></div>' +
    '<div class="az-urange" id="azURange" hidden><div class="az-urh"><strong>🏖 Urlaub eintragen</strong><button type="button" class="az-rem-x" data-a="urclose" aria-label="Schließen" title="Schließen">✕</button></div>' +
    '<div class="az-row az-urdates"><label>von<input type="date" class="az-inp" id="azUFrom"></label><label>bis<input type="date" class="az-inp" id="azUTo"></label></div>' +
    '<div class="az-urprev" id="azUPrev" aria-live="polite"></div>' +
    '<div class="az-row az-uracts"><button type="button" class="btn btn-primary" data-a="urapply">🏖 Urlaub eintragen</button><button type="button" class="btn btn-light" data-a="urdel">Zeitraum löschen</button></div></div>' +
    "</div>" +
    '<div class="az-card" id="azToday"></div>' +
    '<div class="az-card" id="azEdit">' +
    '<h3>Tag eintragen oder ändern</h3>' +
    '<div class="az-nav"><button type="button" class="btn btn-light" data-a="prev" aria-label="Vortag">‹</button>' +
    '<input type="date" class="az-inp" id="azDate" style="flex:1" aria-label="Datum"><button type="button" class="btn btn-light" data-a="next" aria-label="nächster Tag">›</button></div>' +
    '<div class="az-sub" id="azDayName"></div>' +
    '<div class="az-row"><div class="az-types" role="radiogroup" aria-label="Art des Tages">' +
    Object.keys(AZ_TYPES).map(function (t) { return '<button type="button" class="az-tchip" role="radio" aria-checked="false" data-type="' + t + '" title="' + AZ_TYPES[t] + '">' + TYPE_LBL[t] + "</button>"; }).join("") + "</div>" +
    '<select class="az-inp" id="azType" hidden aria-hidden="true" tabindex="-1">' +
    Object.keys(AZ_TYPES).map(function (t) { return '<option value="' + t + '">' + AZ_TYPES[t] + "</option>"; }).join("") + "</select></div>" +
    '<div class="az-uhint" id="azUHint" hidden><span id="azUNote"></span><button type="button" class="az-link" data-a="uropen">Mehrere Tage am Stück? Urlaub von – bis eintragen</button></div>' +
    '<div class="az-row az-times" id="azTimes">' +
    '<label>Beginn<input type="time" class="az-inp" id="azStart"></label>' +
    '<label>Ende<input type="time" class="az-inp" id="azEnd"></label>' +
    '<label>Pause (Min.)<input type="number" class="az-inp" id="azPause" min="0" max="240" step="5" inputmode="numeric" style="width:96px"></label></div>' +
    '<div class="az-row"><input type="text" class="az-inp" id="azNote" maxlength="80" placeholder="Bemerkung (optional), z. B. Berufsschule, Lehrgang" style="flex:1"></div>' +
    '<div class="az-sum" id="azSum"></div>' +
    '<div class="az-warn" id="azWarn" hidden></div>' +
    '<div class="az-sub" id="azStamp" style="margin-top:6px"></div>' +
    "</div>" +
    '<div class="az-card" id="azMonth"></div>' +
    '<div class="az-card az-setlink" id="azSetLink"></div>';

  var $ = function (id) { return host.querySelector("#" + id); };

  /* ---------- Heute ---------- */
  function renderToday() {
    var o = az(), t = todayIso(), e = o.days[t] || {}, c = dayCalc(t, e, o.soll, o.wdays), type = e.type || "arbeit";
    var html = '<h3>⏱ Heute</h3><div class="az-sub">' + DAYS[new Date().getDay()] + " " + fmtLong(t) + '</div><div class="az-row">';
    if (type !== "arbeit") html += '<span class="az-chip">' + esc(AZ_TYPES[type]) + "</span>";
    else {
      html += !e.start ? '<button type="button" class="btn btn-primary" data-a="start">▶ Arbeitsbeginn</button>' : '<span class="az-chip">Beginn ' + esc(e.start) + "</span>";
      if (e.start && !e.end) html += '<button type="button" class="btn btn-gold" data-a="end">■ Feierabend</button>';
      if (e.end) html += '<span class="az-chip">Ende ' + esc(e.end) + '</span><span class="az-chip">' + fmtHM(c.ist) + "</span>";
    }
    html += "</div>";
    $("azToday").innerHTML = html;
  }

  /* ---------- Tag bearbeiten (Felder bleiben bestehen, damit die Zeitauswahl nicht verschwindet) ---------- */
  function fillEdit() {
    var o = az(), d = view.day, e = o.days[d] || {}, type = e.type || "arbeit";
    if ($("azDate").value !== d) $("azDate").value = d;
    $("azDayName").textContent = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"][parseIso(d).getDay()] + (d === todayIso() ? " (heute)" : d === addDaysIso(todayIso(), -1) ? " (gestern)" : "") + (holidayName(d) ? " · Feiertag: " + holidayName(d) : "");
    $("azType").value = type;
    syncTypes(type);
    $("azStart").value = e.start || "";
    $("azEnd").value = e.end || "";
    $("azPause").value = e.pause != null ? e.pause : 30;
    $("azNote").value = e.note || "";
    updateSum();
  }

  function syncTypes(type) {
    Array.prototype.forEach.call(host.querySelectorAll(".az-tchip"), function (b) { b.setAttribute("aria-checked", String(b.getAttribute("data-type") === type)); });
  }
  function updateSum() {
    var o = az(), d = view.day, e = o.days[d], type = (e && e.type) || $("azType").value || "arbeit", c = dayCalc(d, e || { type: type }, o.soll, o.wdays);
    $("azTimes").hidden = type !== "arbeit";
    $("azUHint").hidden = type !== "urlaub";
    $("azUNote").textContent = type !== "urlaub" ? "" : holidayName(d) ? "Feiertag (" + holidayName(d) + ") – zählt nicht als Urlaubstag. " : !isWorkday(o, d) ? "Kein Arbeitstag – zählt nicht als Urlaubstag. " : "";
    syncTypes(type);
    var txt;
    if (!e) txt = '<span class="az-sub">Noch nichts eingetragen' + (c.soll ? " · Soll " + fmtHM(c.soll) : "") + "</span>";
    else if (c.open) txt = '<strong>–</strong> <span class="az-sub">Ende fehlt noch' + (c.soll ? " · Soll " + fmtHM(c.soll) : "") + "</span>";
    else txt = "<strong>" + fmtHM(c.ist) + '</strong> <span class="az-sub">' + (c.credit ? "angerechnet" : "gearbeitet") + (c.soll ? " · Soll " + fmtHM(c.soll) : "") + " · " + fmtHM(c.saldo, true) + "</span>";
    $("azSum").innerHTML = txt;
    /* Pausen nach Arbeitszeitgesetz: über 6 Std. 30 Min., über 9 Std. 45 Min. */
    var warn = "";
    if (e && type === "arbeit" && !c.open) {
      var brutto = c.work + (Number(e.pause) || 0), pz = Number(e.pause) || 0;
      if (c.work > 9 * 60 && pz < 45) warn = "Hinweis: Bei mehr als 9 Std. Arbeit sind mindestens 45 Min. Pause vorgeschrieben.";
      else if (c.work > 6 * 60 && pz < 30) warn = "Hinweis: Bei mehr als 6 Std. Arbeit sind mindestens 30 Min. Pause vorgeschrieben.";
      if (brutto > 0 && c.work > 10 * 60) warn = "Hinweis: Mehr als 10 Std. Arbeit am Tag sind nur in Ausnahmen erlaubt.";
    }
    $("azWarn").textContent = warn;
    $("azWarn").hidden = !warn;
    $("azStamp").textContent = e && e.rec ? "Erfasst am " + fmtStamp(e.rec, true) + (e.chg ? " · zuletzt geändert am " + fmtStamp(e.chg, true) : "") : "";
  }

  function readEdit() {
    var t = $("azType").value;
    return {
      type: t,
      start: t === "arbeit" ? $("azStart").value : "",
      end: t === "arbeit" ? $("azEnd").value : "",
      pause: Math.max(0, Math.min(240, Math.round(Number($("azPause").value) || 0))),
      note: $("azNote").value.trim()
    };
  }

  /* ---------- Urlaub (oben) ---------- */
  function dayWord(n) { return numDe(n) + (Math.abs(n) === 1 ? " Tag" : " Tage"); }
  var WD2 = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
  function dShort(d) { return WD2[parseIso(d).getDay()] + " " + fmtShort(d); }
  function isAutoHol(e, d) { return e && e.type === "feiertag" && (e.auto || (holidayName(d) && e.note === holidayName(d))); }

  /* Was würde ein Zeitraum von–bis bedeuten? (Arbeitstage, Feiertage, belegte Tage) */
  function rangeScan(from, to) {
    var o = az(), r = { n: 0, perYear: {}, hol: [], busy: [], have: 0, del: 0, off: 0 };
    for (var d = from; d <= to; d = addDaysIso(d, 1)) {
      var e = o.days[d], t = e ? e.type || "arbeit" : "", h = holidayName(d);
      if (e && (t === "urlaub" || isAutoHol(e, d))) r.del++;
      if (!isWorkday(o, d)) { r.off++; continue; }
      if (h) { r.hol.push({ d: d, name: h }); continue; }
      if (e && t !== "urlaub" && !(t === "arbeit" && !e.start && !e.end)) { r.busy.push({ d: d, t: AZ_TYPES[t] || t }); continue; }
      if (t === "urlaub") r.have++;
      r.n++;
      var y = d.slice(0, 4); r.perYear[y] = (r.perYear[y] || 0) + 1;
    }
    return r;
  }
  function rangeVals() {
    var f = $("azUFrom").value, t = $("azUTo").value;
    if (f && !t) t = f;
    return { f: f, t: t };
  }
  function rangePreview() {
    var v = rangeVals(), el = $("azUPrev");
    if (!v.f) { el.innerHTML = '<span class="m">Ersten und letzten Urlaubstag wählen – Wochenenden und Feiertage werden automatisch herausgerechnet.</span>'; return; }
    if (v.t < v.f) { el.innerHTML = '<span class="w">„bis“ liegt vor „von“.</span>'; return; }
    if (parseIso(v.t) - parseIso(v.f) > 92 * 86400000) { el.innerHTML = '<span class="w">Bitte höchstens 3 Monate auf einmal.</span>'; return; }
    var r = rangeScan(v.f, v.t), ys = Object.keys(r.perYear).sort(), parts = [];
    parts.push("<b>" + dayWord(r.n).replace("Tag", "Urlaubstag") + "</b>" + (ys.length > 1 ? " (" + ys.map(function (y) { return numDe(r.perYear[y]) + " in " + y; }).join(", ") + ")" : ""));
    if (r.hol.length) parts.push("Feiertag" + (r.hol.length > 1 ? "e" : "") + ": " + r.hol.map(function (x) { return fmtShort(x.d) + " " + x.name; }).join(", ") + " – zählen nicht");
    if (r.off) parts.push('<span class="m">' + r.off + (r.off === 1 ? " freier Tag (Wochenende)" : " freie Tage (Wochenende)") + " zählen nicht</span>");
    if (r.busy.length) parts.push('<span class="w">' + r.busy.map(function (x) { return fmtShort(x.d) + " " + x.t; }).join(", ") + " – bleibt so</span>");
    el.innerHTML = esc(fmtLong(v.f)) + (v.t !== v.f ? " – " + esc(fmtLong(v.t)) : "") + ": " + parts.map(function (p, i) { return i ? p : p; }).join(" · ");
  }
  function openRange(from, to) {
    var box = $("azURange");
    box.hidden = false;
    $("azUFrom").value = from || $("azUFrom").value || "";
    $("azUTo").value = to || (from && (!$("azUTo").value || $("azUTo").value < from) ? from : $("azUTo").value) || "";
    rangePreview();
    if (box.getBoundingClientRect().top < 60 || box.getBoundingClientRect().bottom > window.innerHeight) box.scrollIntoView({ block: "center", behavior: "smooth" });
    if (!$("azUFrom").value) $("azUFrom").focus({ preventScroll: true });
  }
  function rangeApply() {
    var v = rangeVals();
    if (!v.f) { toast("Bitte den ersten Urlaubstag (von) wählen."); $("azUFrom").focus(); return; }
    if (v.t < v.f) { toast("„bis“ liegt vor „von“."); return; }
    if (parseIso(v.t) - parseIso(v.f) > 92 * 86400000) { toast("Bitte höchstens 3 Monate auf einmal eintragen."); return; }
    var o = az(), n = 0, hol = 0, skip = 0;
    for (var d = v.f; d <= v.t; d = addDaysIso(d, 1)) {
      if (!isWorkday(o, d)) continue;
      var e = o.days[d], t = e ? e.type || "arbeit" : "", h = holidayName(d);
      if (h) { if (!e || (t === "arbeit" && !e.start && !e.end) || t === "urlaub") { saveDay(d, { type: "feiertag", start: "", end: "", note: h, auto: true }); hol++; } continue; }
      if (e && t !== "urlaub" && !(t === "arbeit" && !e.start && !e.end)) { skip++; continue; }   // schon belegt (Arbeit, Krank …)
      if (t !== "urlaub") saveDay(d, { type: "urlaub", start: "", end: "", note: (e && e.note) || "" });
      n++;
      o = az();
    }
    $("azURange").hidden = true;
    $("azUFrom").value = ""; $("azUTo").value = "";
    renderToday(); fillEdit(); renderMonth();
    toast("🏖 Urlaub " + fmtShort(v.f) + (v.t !== v.f ? "–" + fmtShort(v.t) : "") + ": " + dayWord(n) + (hol ? " · " + hol + " Feiertag" + (hol > 1 ? "e" : "") + " berücksichtigt" : "") + (skip ? " · " + skip + " schon belegt" : ""));
  }
  function rangeDelete(f, t, ask) {
    var o = az(), list = [];
    for (var d = f; d <= t; d = addDaysIso(d, 1)) { var e = o.days[d]; if (e && (e.type === "urlaub" || isAutoHol(e, d))) list.push(d); }
    var nU = list.filter(function (d) { return o.days[d].type === "urlaub"; }).length;
    if (!list.length) { toast("In diesem Zeitraum ist kein Urlaub eingetragen."); return false; }
    if (ask && !confirm("Urlaub vom " + fmtLong(f) + (t !== f ? " bis " + fmtLong(t) : "") + " löschen? (" + nU + " Urlaubseintr" + (nU === 1 ? "ag" : "äge") + ")")) return false;
    list.forEach(function (d) { var x = az(); delete x.days[d]; azSave(x); });
    renderToday(); fillEdit(); renderMonth();
    toast("Urlaub " + fmtShort(f) + (t !== f ? "–" + fmtShort(t) : "") + " gelöscht");
    return true;
  }

  /* Zusammenhängende Urlaubszeiträume eines Jahres (Wochenenden/Feiertage dazwischen unterbrechen nicht) */
  function uPeriods(o, y) {
    var ds = Object.keys(o.days).filter(function (k) { return k.slice(0, 4) === String(y) && o.days[k].type === "urlaub" && isWorkday(o, k) && !holidayName(k); }).sort(), out = [], cur = null;
    function nextCount(d) { var x = addDaysIso(d, 1), i = 0; while (i++ < 20 && (!isWorkday(o, x) || holidayName(x))) x = addDaysIso(x, 1); return x; }
    ds.forEach(function (d) {
      if (cur && nextCount(cur.to) === d) { cur.to = d; cur.n++; return; }
      cur = { from: d, to: d, n: 1 }; out.push(cur);
    });
    out.forEach(function (p) {
      p.hol = [];
      for (var d = p.from; d <= p.to; d = addDaysIso(d, 1)) if (holidayName(d) && isWorkday(o, d)) p.hol.push({ d: d, name: holidayName(d) });
    });
    return out;
  }
  function perText(p) { return dShort(p.from) + (p.to !== p.from ? " – " + dShort(p.to) : "") + p.to.slice(0, 4); }

  /* ---------- Urlaubsübersicht drucken / teilen ---------- */
  function urlaubDoc(y) {
    var o = az(), r = urlaubYear(o, y), ps = uPeriods(o, y), t = todayIso(), st = appSettings(), p = o.person || {};
    return {
      y: y, r: r, name: (p.name || "").trim(), firm: (st.businessName || p.firm || "").trim(), nr: (p.nr || "").trim(),
      plan: ps.filter(function (x) { return x.to >= t; }), done: ps.filter(function (x) { return x.to < t; }),
      takenPast: r ? r.taken - r.fut : ps.filter(function (x) { return x.to < t; }).reduce(function (a, x) { return a + x.n; }, 0),
      fut: r ? r.fut : ps.filter(function (x) { return x.to >= t; }).reduce(function (a, x) { return a + x.n; }, 0)
    };
  }
  function urlaubText(y) {
    var d = urlaubDoc(y), L = ["Urlaubsübersicht " + y + (d.name ? " – " + d.name : "")];
    if (d.r) L.push("Anspruch " + numDe(d.r.anspruch) + (d.r.carry ? " · Resturlaub aus " + (y - 1) + ": " + numDe(d.r.carry) : "") + " · genommen " + numDe(d.takenPast) + " · geplant " + numDe(d.fut) + " · verbleibend " + numDe(d.r.left));
    function line(x) { return "• " + perText(x) + ": " + numDe(x.n) + (x.n === 1 ? " Urlaubstag" : " Urlaubstage") + (x.hol.length ? " (Feiertag " + x.hol.map(function (h) { return fmtShort(h.d); }).join(", ") + ")" : ""); }
    L.push("", "Geplant:");
    if (d.plan.length) d.plan.forEach(function (x) { L.push(line(x)); }); else L.push("– kein Urlaub geplant");
    if (d.done.length || (d.r && d.r.vor)) {
      L.push("", "Bereits genommen:");
      d.done.forEach(function (x) { L.push(line(x)); });
      if (d.r && d.r.vor) L.push("• " + dayWord(d.r.vor) + " vorab (nicht in der App eingetragen)");
    }
    if (d.firm) L.push("", d.firm);
    return L.join("\n");
  }
  function pdfKit() {
    var W = 595.28, H = 841.89, pages = [], ops = null;
    var k = {
      W: W, H: H, pages: pages,
      page: function () { ops = []; pages.push(ops); },
      use: function (pg) { ops = pg; },
      raw: function (op) { ops.push(op); },
      T: function (x, y, text, opt) {
        opt = opt || {};
        var size = opt.size || 9, bold = !!opt.bold, b = opt.raw ? text : pb(text);
        if (opt.maxW) { while (b.length > 1 && tw(b, bold, size) > opt.maxW) b = b.slice(0, -2) + "\x85"; }
        var w = tw(b, bold, size), xx = opt.align === "right" ? x - w : opt.align === "center" ? x - w / 2 : x;
        ops.push("BT /" + (bold ? "F2" : "F1") + " " + f2(size) + " Tf " + col(opt.color || "#1f2a33") + " rg " + f2(xx) + " " + f2(H - y) + " Td (" + pesc(b) + ") Tj ET");
        return w;
      },
      R: function (x, y, w, h, fill) { ops.push(col(fill) + " rg " + f2(x) + " " + f2(H - y - h) + " " + f2(w) + " " + f2(h) + " re f"); },
      L: function (x1, y1, x2, y2, color, lw) { ops.push(col(color || "#c9ced2") + " RG " + f2(lw || 0.5) + " w " + f2(x1) + " " + f2(H - y1) + " m " + f2(x2) + " " + f2(H - y2) + " l S"); },
      wrap: function (text, bold, size, maxW) {
        var words = pb(text).split(/\s+/).filter(Boolean), lines = [], cur = "";
        words.forEach(function (w) { var t2 = cur ? cur + " " + w : w; if (tw(t2, bold, size) <= maxW) cur = t2; else { if (cur) lines.push(cur); cur = w; } });
        if (cur) lines.push(cur);
        return lines.length ? lines : [""];
      },
      blob: function (title, author) {
        var objs = ["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"], kids = [];
        pages.forEach(function (pg) {
          var stream = pg.join("\n"), pid = objs.length + 1;
          kids.push(pid + " 0 R");
          objs.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + W + " " + H + "] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " + (pid + 1) + " 0 R >>");
          objs.push("<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream");
        });
        objs[1] = "<< /Type /Pages /Kids [" + kids.join(" ") + "] /Count " + pages.length + " >>";
        if (window.SPLogo) window.SPLogo.pdfAttach(objs);
        objs.push("<< /Title (" + pesc(pb(title)) + ") /Author (" + pesc(pb(author || "")) + ") /Creator (Schornstein Planer) /Producer (Schornstein Planer) >>");
        var pdf = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", offs = [];
        objs.forEach(function (ob, i) { offs.push(pdf.length); pdf += i + 1 + " 0 obj\n" + ob + "\nendobj\n"; });
        var xr = pdf.length;
        pdf += "xref\n0 " + (objs.length + 1) + "\n0000000000 65535 f \n" + offs.map(function (v) { return String(v).padStart(10, "0") + " 00000 n \n"; }).join("") +
          "trailer\n<< /Size " + (objs.length + 1) + " /Root 1 0 R /Info " + objs.length + " 0 R >>\nstartxref\n" + xr + "\n%%EOF";
        var bytes = new Uint8Array(pdf.length);
        for (var i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 255;
        return new Blob([bytes], { type: "application/pdf" });
      }
    };
    return k;
  }
  function buildUrlaubPdf(y) {
    var d = urlaubDoc(y), k = pdfKit(), ML = 40, CW = k.W - 2 * ML, yy = 0, now = new Date();
    var C = [{ t: "Zeitraum", w: 200 }, { t: "Urlaubstage", w: 74 }, { t: "Hinweis", w: 0 }];
    C[2].w = CW - C[0].w - C[1].w;
    function head() { k.R(ML, yy, CW, 17, "#1f2a33"); var x = ML; C.forEach(function (c) { k.T(x + 6, yy + 11.6, c.t, { size: 8, bold: true, color: "#ffffff" }); x += c.w; }); yy += 17; }
    function newPage() { k.page(); yy = 46; k.T(ML, yy, "Urlaubsübersicht " + y + " – Fortsetzung", { size: 11, bold: true }); yy += 16; }
    function need(h) { if (yy + h > k.H - 64) newPage(); }
    k.page(); yy = 46;
    var LR = window.SPLogo && window.SPLogo.pdfTitleRow(ML, ML + CW, yy, tw(pb("Urlaubsübersicht"), true, 19), tw(pb(String(y)), true, 15), k.H);   // Firmenlogo
    if (LR) k.raw(LR.op);
    k.T(LR ? LR.tx : ML, yy, "Urlaubsübersicht", { size: 19, bold: true });
    k.T(LR ? LR.rx : ML + CW, yy, String(y), { size: 15, bold: true, align: "right" });
    yy += 10; k.L(ML, yy, ML + CW, yy, "#c9a14a", 1.4); yy += 18;
    function info(x, label, val, w) { k.T(x, yy, label, { size: 7.5, color: "#6c757d", bold: true }); k.T(x, yy + 11, val || "–", { size: 10, bold: !!val, maxW: w }); }
    var half = CW / 2 - 6;
    info(ML, "ARBEITNEHMER/IN", d.name, half); info(ML + CW / 2 + 6, "ARBEITGEBER", d.firm, half); yy += 28;
    info(ML, "PERSONALNUMMER", d.nr, half); info(ML + CW / 2 + 6, "STAND", fmtLong(todayIso()), half); yy += 32;
    /* Kennzahlen */
    var K = d.r ? [["Anspruch " + y, d.r.anspruch], ["Resturlaub " + (y - 1), d.r.carry], ["genommen", d.takenPast], ["geplant", d.fut], ["verbleibend", d.r.left]] : [["genommen", d.takenPast], ["geplant", d.fut]];
    var bw = (CW - (K.length - 1) * 8) / K.length;
    K.forEach(function (kv, i) {
      var x = ML + i * (bw + 8), last = d.r && i === K.length - 1;
      k.R(x, yy, bw, 42, last ? "#eef7f0" : "#f4f6f7");
      k.T(x + bw / 2, yy + 20, numDe(kv[1]), { size: 15, bold: true, align: "center", color: last ? (kv[1] < 0 ? "#b03a2e" : "#2d6a35") : "#1f2a33" });
      k.T(x + bw / 2, yy + 34, kv[0], { size: 7.6, align: "center", color: "#4f5962", maxW: bw - 6 });
    });
    yy += 58;
    function section(title, list, empty) {
      need(40);
      k.T(ML, yy, title, { size: 11.5, bold: true }); yy += 8;
      head();
      if (!list.length) { k.T(ML + 6, yy + 12, empty, { size: 9, color: "#8a9199" }); yy += 18; k.L(ML, yy, ML + CW, yy, "#dfe3e6", 0.5); yy += 16; return; }
      list.forEach(function (x) {
        var hint = x.hol ? (x.hol.length ? "Feiertag" + (x.hol.length > 1 ? "e" : "") + ": " + x.hol.map(function (h) { return fmtShort(h.d) + " " + h.name; }).join(", ") : "") : x.hint || "";
        var hl = hint ? k.wrap(hint, false, 8.6, C[2].w - 12) : [""], rh = Math.max(18, 7 + hl.length * 11);
        need(rh);
        k.T(ML + 6, yy + 12, x.label || perText(x), { size: 9.5, bold: true, maxW: C[0].w - 10 });
        k.T(ML + C[0].w + C[1].w - 14, yy + 12, numDe(x.n), { size: 9.5, bold: true, align: "right" });
        hl.forEach(function (t, i) { k.T(ML + C[0].w + C[1].w + 6, yy + 12 + i * 11, t, { raw: true, size: 8.6, color: "#4f5962" }); });
        yy += rh; k.L(ML, yy, ML + CW, yy, "#dfe3e6", 0.5);
      });
      var sum = list.reduce(function (a, x) { return a + x.n; }, 0);
      yy += 13; k.T(ML + C[0].w + C[1].w - 14, yy, "Summe " + numDe(sum), { size: 9, bold: true, align: "right" }); yy += 18;
    }
    section("Geplanter Urlaub", d.plan, "Kein Urlaub geplant.");
    var done = d.done.slice();
    if (d.r && d.r.vor) done.push({ label: "vorab (nicht in der App eingetragen)", n: d.r.vor, hint: "" });
    section("Bereits genommen", done, "Noch kein Urlaub genommen.");
    /* Unterschriften */
    need(70);
    yy += 30;
    [[ML, "Datum, Unterschrift Arbeitnehmer/in"], [ML + CW / 2 + 12, "Genehmigt: Datum, Unterschrift Arbeitgeber"]].forEach(function (v) {
      k.L(v[0], yy, v[0] + CW / 2 - 12, yy, "#4f5962", 0.6);
      k.T(v[0], yy + 11, v[1], { size: 7.6, color: "#4f5962" });
    });
    var stamp = pad(now.getDate()) + "." + pad(now.getMonth() + 1) + "." + now.getFullYear() + ", " + pad(now.getHours()) + ":" + pad(now.getMinutes()) + " Uhr";
    k.pages.forEach(function (pg, i) {
      k.use(pg);
      k.L(ML, k.H - 40, ML + CW, k.H - 40, "#c9ced2", 0.5);
      k.T(ML, k.H - 28, "Erstellt am " + stamp + " mit dem Schornstein Planer" + (d.name ? " · " + d.name : ""), { size: 7.4, color: "#6c757d", maxW: CW - 70 });
      k.T(ML + CW, k.H - 28, "Seite " + (i + 1) + " von " + k.pages.length, { size: 7.4, color: "#6c757d", align: "right" });
    });
    var fname = "Urlaub_" + y + (d.name ? "_" + d.name.replace(/[^A-Za-z0-9ÄÖÜäöüß-]+/g, "_").replace(/_+$/, "") : "") + ".pdf";
    return { blob: k.blob("Urlaubsübersicht " + y + (d.name ? " – " + d.name : ""), d.name), name: fname, pages: k.pages.length };
  }
  function urlaubHtml(y) {
    var d = urlaubDoc(y);
    function rows(list, empty) {
      if (!list.length) return '<tr><td colspan="3" class="m">' + empty + "</td></tr>";
      return list.map(function (x) {
        var hint = x.hol ? x.hol.map(function (h) { return fmtShort(h.d) + " " + h.name; }).join(", ") : "";
        return "<tr><td><b>" + esc(x.label || perText(x)) + '</b></td><td class="r"><b>' + numDe(x.n) + "</b></td><td>" + (hint ? "Feiertag" + (x.hol.length > 1 ? "e" : "") + ": " + esc(hint) : "") + "</td></tr>";
      }).join("") + '<tr class="s"><td></td><td class="r">Summe ' + numDe(list.reduce(function (a, x) { return a + x.n; }, 0)) + "</td><td></td></tr>";
    }
    var done = d.done.slice(); if (d.r && d.r.vor) done.push({ label: "vorab (nicht in der App eingetragen)", n: d.r.vor });
    var K = d.r ? [["Anspruch " + y, d.r.anspruch], ["Resturlaub " + (y - 1), d.r.carry], ["genommen", d.takenPast], ["geplant", d.fut], ["verbleibend", d.r.left]] : [["genommen", d.takenPast], ["geplant", d.fut]];
    return '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Urlaubsübersicht ' + y + "</title><style>" +
      "@page{size:A4;margin:14mm 14mm 16mm}*{box-sizing:border-box}body{font-family:Helvetica,Arial,sans-serif;color:#1f2a33;font-size:10pt;margin:0}" +
      ".top{display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px solid #c9a14a;padding-bottom:5px}h1{font-size:18pt;margin:0}.top span{font-size:14pt;font-weight:700}" +
      ".info{display:grid;grid-template-columns:1fr 1fr;gap:8px 16px;margin:12px 0}.info small{display:block;font-size:7pt;font-weight:700;color:#6c757d}.info b{font-size:10pt}" +
      ".k{display:flex;gap:8px;margin:6px 0 14px}.k div{flex:1;background:#f4f6f7;border-radius:6px;text-align:center;padding:7px 4px}.k div:last-child{background:#eef7f0}.k b{display:block;font-size:14pt}.k span{font-size:7.5pt;color:#4f5962}" +
      "h2{font-size:11.5pt;margin:14px 0 4px}table{width:100%;border-collapse:collapse}th{background:#1f2a33;color:#fff;text-align:left;font-size:8.5pt;padding:5px 6px}td{padding:6px;border-bottom:1px solid #dfe3e6;vertical-align:top;font-size:9.5pt}" +
      ".r{text-align:right}.m{color:#8a9199}tr.s td{border:0;font-weight:700;font-size:9pt}tr{page-break-inside:avoid}" +
      ".sig{display:flex;gap:24px;margin-top:46px}.sig div{flex:1;border-top:1px solid #4f5962;padding-top:3px;font-size:7.5pt;color:#4f5962}.foot{margin-top:18px;font-size:7.5pt;color:#6c757d}" +
      "</style></head><body>" + (window.SPLogo ? window.SPLogo.topRow("<h1>Urlaubsübersicht</h1>", "<span>" + y + "</span>") : '<div class="top"><h1>Urlaubsübersicht</h1><span>' + y + "</span></div>") +
      '<div class="info"><div><small>ARBEITNEHMER/IN</small><b>' + esc(d.name || "–") + "</b></div><div><small>ARBEITGEBER</small><b>" + esc(d.firm || "–") + "</b></div>" +
      "<div><small>PERSONALNUMMER</small><b>" + esc(d.nr || "–") + "</b></div><div><small>STAND</small><b>" + esc(fmtLong(todayIso())) + "</b></div></div>" +
      '<div class="k">' + K.map(function (kv) { return "<div><b>" + numDe(kv[1]) + "</b><span>" + esc(kv[0]) + "</span></div>"; }).join("") + "</div>" +
      '<h2>Geplanter Urlaub</h2><table><thead><tr><th style="width:42%">Zeitraum</th><th class="r" style="width:14%">Urlaubstage</th><th>Hinweis</th></tr></thead><tbody>' + rows(d.plan, "Kein Urlaub geplant.") + "</tbody></table>" +
      '<h2>Bereits genommen</h2><table><thead><tr><th style="width:42%">Zeitraum</th><th class="r" style="width:14%">Urlaubstage</th><th>Hinweis</th></tr></thead><tbody>' + rows(done, "Noch kein Urlaub genommen.") + "</tbody></table>" +
      '<div class="sig"><div>Datum, Unterschrift Arbeitnehmer/in</div><div>Genehmigt: Datum, Unterschrift Arbeitgeber</div></div>' +
      '<div class="foot">Erstellt am ' + esc(fmtLong(todayIso())) + " mit dem Schornstein Planer</div></body></html>";
  }
  function isIOS() { return window.navigator.standalone === true || /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); }
  function urlaubSharePdf(y) {
    var doc = buildUrlaubPdf(y), file = null;
    try { file = new File([doc.blob], doc.name, { type: "application/pdf" }); } catch (e) {}
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: "Urlaubsübersicht " + y }).catch(function (err) { if (!err || err.name !== "AbortError") { download(doc); toast("PDF gespeichert"); } });
      return;
    }
    download(doc);
    toast("PDF „" + doc.name + "“ gespeichert");
  }
  function urlaubPrint(y) {
    if (isIOS()) { urlaubSharePdf(y); return; }        // iPhone/iPad: Drucken über das Teilen-Menü
    var old = document.getElementById("azPrintFrame"); if (old) old.remove();
    var fr = document.createElement("iframe");
    fr.id = "azPrintFrame"; fr.setAttribute("aria-hidden", "true");
    fr.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    document.body.appendChild(fr);
    var dd = fr.contentWindow.document; dd.open(); dd.write(urlaubHtml(y)); dd.close();
    setTimeout(function () { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { urlaubSharePdf(y); } }, 250);
  }
  function urlaubShareText(y) {
    var text = urlaubText(y);
    if (navigator.share) { navigator.share({ title: "Urlaubsübersicht " + y, text: text }).catch(function () {}); return; }
    var ok = function () { toast("Urlaubsübersicht als Text kopiert"); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, function () { alert(text); }); else alert(text);
  }
  /* Jahr der Urlaubskarte: folgt dem angezeigten Monat, lässt sich aber mit ‹ › eigens umschalten (z. B. nächstes Jahr) */
  function uYear() {
    var my = Number(view.month.slice(0, 4));
    if (view.uY == null || view.uYM !== my) { view.uY = my; view.uYM = my; }
    return view.uY;
  }
  function hasUrlaub(o, y) { return Object.keys(o.days).some(function (k) { return k.slice(0, 4) === String(y) && o.days[k].type === "urlaub"; }); }
  function renderUrlaub() {
    var o = az(), y = uYear(), r = urlaubYear(o, y), html;
    html = '<div class="az-uh"><h3>🏖 Urlaub <span class="az-uyn"><button type="button" class="az-uyb" data-a="uyear" data-d="-1" aria-label="Urlaub Vorjahr">‹</button><span>' + y + '</span><button type="button" class="az-uyb" data-a="uyear" data-d="1" aria-label="Urlaub nächstes Jahr">›</button></span></h3>' +
      (r ? '<button type="button" class="az-link" data-a="uang" data-y="' + y + '">Urlaubstage ändern</button>' : "") + "</div>";
    if (y !== new Date().getFullYear()) html += '<div class="az-uother">' + (y > new Date().getFullYear() ? "Planung für " + y : "Rückblick " + y) + ' · <button type="button" class="az-link" data-a="uyear" data-d="0">zurück zu ' + new Date().getFullYear() + "</button></div>";
    if (!r) {
      html += '<div class="az-sub" style="margin-top:4px">Trag unter 👤 Meine Angaben ein, wie viele Urlaubstage du im Jahr hast – dann siehst du hier, wie viele du schon genommen hast und wie viele noch übrig sind.</div>' +
        '<button type="button" class="btn btn-light" data-a="uang" data-y="' + y + '" style="margin-top:8px">Urlaubstage eintragen ›</button>';
    } else {
      var subT = [];
      if (r.usedCarry) subT.push("davon " + numDe(r.usedCarry) + " aus Resturlaub");
      if (r.fut) subT.push(numDe(r.fut) + " noch geplant");
      if (r.vor) subT.push(numDe(r.vor) + " vorab eingetragen");
      html += '<div class="az-grid az-ugrid">' +
        '<div class="az-kpi az-kpi-u' + (r.newLeft < 0 ? " neg" : "") + '"><b>' + numDe(r.newLeft) + "</b><span>Tage übrig</span></div>" +
        '<div class="az-kpi"><b>' + numDe(r.taken) + "</b><span>" + (r.taken > 0 && r.fut === r.taken && !r.vor ? "geplant" : "genommen") + "</span>" + (subT.length ? "<small>" + esc(subT.join(" · ").replace(/^davon (\S+) aus Resturlaub · \1 noch geplant$/, "davon $1 aus Resturlaub")) + "</small>" : "") + "</div>" +
        '<div class="az-kpi"><b>' + numDe(r.anspruch) + "</b><span>Anspruch " + y + "</span></div></div>";
      if (r.carry > 0) html += '<div class="az-carry"><b>' + numDe(r.carryLeft) + "</b><span>Resturlaub aus " + (y - 1) + " übrig<small>" + dayWord(r.carry) + " übertragen" + (r.usedCarry ? " · " + numDe(r.usedCarry) + " davon genommen" : "") + " – wird zuerst verbraucht</small></span></div>";
      if (r.newLeft < 0) html += '<div class="az-warn">Es ist mehr Urlaub eingetragen, als für ' + y + " zur Verfügung steht.</div>";
    }
    var plan = uPeriods(o, y).filter(function (p) { return p.to >= todayIso(); }), any = hasUrlaub(o, y);
    if (plan.length) html += '<div class="az-uper"><h4>Geplant</h4>' + plan.map(function (p) {
      return '<div class="az-uprow"><span><b>' + esc(perText(p)) + "</b> · " + dayWord(p.n) + (p.hol.length ? "<small>Feiertag" + (p.hol.length > 1 ? "e" : "") + ": " + esc(p.hol.map(function (h) { return fmtShort(h.d) + " " + h.name; }).join(", ")) + " – zählen nicht</small>" : "") + "</span>" +
        '<button type="button" class="az-rem-x" data-a="urdelp" data-f="' + p.from + '" data-t="' + p.to + '" aria-label="Urlaub ' + esc(perText(p)) + ' löschen" title="Löschen">✕</button></div>';
    }).join("") + "</div>";
    html += '<div class="az-uacts"><button type="button" class="btn btn-gold az-uadd" data-a="uropen">＋ Urlaub eintragen (von – bis)</button>' +
      (any || r ? '<button type="button" class="btn btn-light az-uout" data-a="uprint" aria-label="Urlaub ' + y + ' drucken">🖨 Drucken</button><button type="button" class="btn btn-light az-uout" data-a="updf" aria-label="Urlaub ' + y + ' als PDF teilen">📤 PDF teilen</button><button type="button" class="btn btn-light az-uout" data-a="utext" aria-label="Urlaub ' + y + ' als Text teilen">💬 Als Text</button>' : "") + "</div>";
    var nx = new Date().getFullYear() + 1;
    if (y < nx && hasUrlaub(o, nx)) {
      var nn = uPeriods(o, nx).reduce(function (a, p) { return a + p.n; }, 0);
      html += '<button type="button" class="az-unext" data-a="uyear" data-to="' + nx + '">📅 Urlaub ' + nx + ": " + dayWord(nn) + " geplant – anzeigen, drucken oder teilen ›</button>";
    }
    $("azUTop").innerHTML = html;
  }

  /* ---------- Monat ---------- */
  function renderMonth() {
    var o = az(), m = view.month, s = monthSums(o, m);
    var html = '<div class="az-nav"><button type="button" class="btn btn-light" data-a="mprev" aria-label="Vormonat">‹</button><strong>' + monthTitle(m) + '</strong><button type="button" class="btn btn-light" data-a="mnext" aria-label="nächster Monat">›</button></div>' +
      '<div class="az-grid">' +
      '<div class="az-kpi"><b>' + fmtHM(s.ist) + '</b><span>gearbeitet + angerechnet</span></div>' +
      '<div class="az-kpi"><b>' + fmtHM(s.soll) + '</b><span>Soll (erfasste Tage)</span></div>' +
      '<div class="az-kpi"><b>' + fmtHM(s.saldo, true) + '</b><span>Überstunden</span></div>' +
      "</div>";
    if (s.days.length) {
      html += '<table class="az-table"><tr><th>Tag</th><th>Zeit</th><th class="r">Std.</th></tr>' + s.days.map(function (k) {
        var x = o.days[k], y = dayCalc(k, x, o.soll, o.wdays);
        var t = x.type && x.type !== "arbeit" ? AZ_TYPES[x.type] : (x.start || "–") + "–" + (x.end || "–") + (x.pause ? " (" + x.pause + " Min. Pause)" : "");
        return '<tr data-day="' + k + '"' + (k === view.day ? ' class="sel"' : "") + "><td>" + DAYS[parseIso(k).getDay()] + " " + fmtShort(k) + "</td><td>" + esc(t) + (x.note ? '<div class="az-sub">' + esc(x.note) + "</div>" : "") + '</td><td class="r">' + (y.open ? "–" : fmtHM(y.ist)) + "</td></tr>";
      }).join("") + "</table>";
    } else html += '<div class="az-empty">Für diesen Monat ist noch nichts eingetragen.</div>';
    html += '<div class="az-acts"><button type="button" class="btn btn-primary" data-a="pdf">📄 PDF erstellen</button>' +
      '<button type="button" class="btn btn-light" data-a="mail">✉️ Per Mail an Chef</button></div>' +
      '<button type="button" class="az-link" data-a="text">Als Text kopieren</button>' +
      '<div class="az-status" id="azStatus"' + (view.status ? "" : " hidden") + ">" + esc(view.status || "") + "</div>" +
      '<p class="az-hint">Für eine Kontrolle (z. B. durch den Zoll): Beginn, Ende und Dauer spätestens bis zum 7. Tag nach dem Arbeitstag eintragen, ' +
      "den Nachweis am besten von dir und dem Chef unterschreiben und mindestens 2 Jahre aufbewahren. " +
      "Im PDF steht bei jedem Tag, wann er eingetragen wurde; spätere Änderungen werden mit * gekennzeichnet.</p>";
    $("azMonth").innerHTML = html;
    renderUrlaub();
  }

  /* ---------- „Meine Angaben“ (Felder stehen dort, hier nur füllen und speichern) ---------- */
  var ang = document.getElementById("angabenView");
  function A(id) { return document.getElementById(id); }
  function setVal(id, v) { var el = A(id); if (el && document.activeElement !== el) el.value = v == null ? "" : v; }
  function fillAngaben() {
    if (!ang) return;
    var o = az(), p = o.person, u = uCfg(o), y = view.angY || new Date().getFullYear();
    setVal("azName", p.name || "");
    setVal("azNr", p.nr || "");
    setVal("azSoll", o.soll);
    Array.prototype.forEach.call(ang.querySelectorAll("[data-wd]"), function (c) { c.checked = o.wdays.indexOf(Number(c.getAttribute("data-wd"))) >= 0; });
    if (A("azRemind")) A("azRemind").checked = o.remind !== false;
    if (A("azUYear")) A("azUYear").textContent = y;
    Array.prototype.forEach.call(ang.querySelectorAll(".azUY"), function (x) { x.textContent = y; });
    Array.prototype.forEach.call(ang.querySelectorAll(".azUY1"), function (x) { x.textContent = y - 1; });
    var tg = u.tage[y], an = uAnspruch(u, y), ac = autoCarry(o, y);
    setVal("azUTage", tg != null && tg !== "" ? tg : "");
    if (A("azUTage")) A("azUTage").placeholder = an != null ? "wie bisher: " + numDe(an) : "z. B. 30";
    setVal("azUCarry", u.carry[y] != null && u.carry[y] !== "" ? u.carry[y] : "");
    if (A("azUCarry")) A("azUCarry").placeholder = ac ? "automatisch: " + numDe(ac) : "0";
    setVal("azUVor", u.vor[y] != null && u.vor[y] !== "" ? u.vor[y] : "");
  }
  function renderSetLink() {
    var o = az(), p = o.person, st = appSettings(), nm = (p.name || "").trim();
    var wd = o.wdays.length === 5 && o.wdays.join() === "1,2,3,4,5" ? "Mo–Fr" : o.wdays.map(function (x) { return DAYS[x]; }).join(", ");
    $("azSetLink").innerHTML = '<div class="az-setrow"><span>⚙ <b>' + numDe(o.soll) + " Std./Woche</b> an " + esc(wd) +
      (nm ? " · Nachweis auf <b>" + esc(nm) + "</b>" : ' · <span class="az-miss">Name für den Nachweis fehlt</span>') +
      ((st.bossEmail || p.boss) ? "" : ' · <span class="az-miss">E-Mail des Chefs fehlt</span>') + "</span>" +
      '<button type="button" class="btn btn-light" data-a="angaben">👤 Meine Angaben ›</button></div>';
  }

  function renderAll() {
    renderToday();
    fillEdit();
    renderMonth();
    renderSetLink();
    fillAngaben();
  }

  /* Wird gerade getippt/geklickt (Finger oder Maus unten), erst danach neu zeichnen –
     sonst verschwindet der Knopf unter dem Finger, wenn ein Feld beim Verlassen speichert. */
  var ptr = { down: false, pending: false, timer: 0 };
  function flush() {
    clearTimeout(ptr.timer);
    if (!ptr.pending) return;
    ptr.pending = false;
    renderToday();
    renderMonth();   // zeichnet auch die Urlaubsübersicht neu
  }
  document.addEventListener("pointerdown", function () { ptr.down = true; }, true);
  function release() {
    ptr.down = false;
    if (ptr.pending) setTimeout(flush, 0);
  }
  document.addEventListener("pointerup", release, true);
  document.addEventListener("pointercancel", release, true);

  function afterSave() {
    updateSum();
    ptr.pending = true;
    if (ptr.down) { clearTimeout(ptr.timer); ptr.timer = setTimeout(flush, 2000); return; }
    flush();
  }

  function setDay(d, flash) {
    view.day = d;
    if (monthOf(d) !== view.month) view.month = monthOf(d);
    fillEdit();
    renderMonth();
    if (flash) {
      var c = $("azEdit");
      c.classList.remove("az-flash"); void c.offsetWidth; c.classList.add("az-flash");
      if (c.getBoundingClientRect().top < 0 || c.getBoundingClientRect().top > window.innerHeight - 120) c.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  }

  /* ---------- Teilen / Mail ---------- */
  function status(msg) { view.status = msg || ""; var el = $("azStatus"); if (!el) return; el.textContent = view.status; el.hidden = !view.status; }

  function needName() {
    var o = az();
    if ((o.person.name || "").trim()) return false;
    alert("Bitte zuerst unter „Meine Angaben“ deinen vollständigen Namen eintragen (wie im Arbeitsvertrag). Er steht im Nachweis.");
    if (window.spGoAngaben) window.spGoAngaben("azName");
    return true;
  }

  function download(doc) {
    var url = URL.createObjectURL(doc.blob), a = document.createElement("a");
    a.href = url; a.download = doc.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }

  function sharePdf() {
    if (needName()) return;
    var doc = buildPdf(view.month), file = new File([doc.blob], doc.name, { type: "application/pdf" });
    status("");
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: "Arbeitszeitnachweis " + monthTitle(view.month) }).catch(function (err) {
        if (!err || err.name !== "AbortError") { download(doc); status("Die PDF-Datei „" + doc.name + "“ wurde gespeichert."); }
      });
      return;
    }
    download(doc);
    status("Die PDF-Datei „" + doc.name + "“ wurde gespeichert (Ordner „Downloads“).");
  }

  function mailBoss() {
    if (needName()) return;
    var o = az(), st = appSettings(), to = ((st.bossEmail || o.person.boss || "") + "").trim();
    if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/.test(to)) {
      alert("Bitte zuerst unter „Meine Angaben“ die E-Mail-Adresse des Chefs eintragen.");
      if (window.spGoAngaben) window.spGoAngaben("spBossEmail");
      return;
    }
    var doc = buildPdf(view.month), s = doc.sums, name = o.person.name.trim();
    var subject = "Arbeitszeitnachweis " + monthTitle(view.month) + " – " + name;
    var lines = ["Hallo,", "", "anbei mein Arbeitszeitnachweis für " + monthTitle(view.month) + ".", "",
      "Gearbeitet: " + fmtHM(s.work) + (s.credit ? " · angerechnet (Urlaub/Krank/Feiertag): " + fmtHM(s.credit) : ""),
      "Soll: " + fmtHM(s.soll) + " · Saldo: " + fmtHM(s.saldo, true), "", "Viele Grüße", name];
    var body = lines.join("\n");
    var file = new File([doc.blob], doc.name, { type: "application/pdf" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      var go = function () {
        status("Wähle im Teilen-Fenster dein E-Mail-Programm. Die Adresse des Chefs (" + to + ") ist in die Zwischenablage kopiert – falls sie nicht eingetragen ist, einfach einfügen.");
        navigator.share({ files: [file], title: subject, text: body }).catch(function (err) { if (err && err.name === "AbortError") status(""); });
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(to).then(go, go);
      else go();
      return;
    }
    download(doc);
    status("Die PDF-Datei „" + doc.name + "“ wurde gespeichert (Ordner „Downloads“). Bitte in der gleich geöffneten E-Mail als Anhang einfügen.");
    setTimeout(function () { window.location.href = "mailto:" + encodeURIComponent(to).replace(/%40/g, "@") + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body); }, 400);
  }

  function copyText() {
    var text = monthText(view.month);
    var ok = function () { toast("Monat als Text kopiert"); };
    var fb = function () {
      var ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); ok(); } catch (e) { alert(text); }
      ta.remove();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, fb); else fb();
  }

  /* ---------- Ereignisse ---------- */
  host.addEventListener("click", function (e) {
    var row = e.target.closest("[data-day]");
    if (row) { setDay(row.getAttribute("data-day"), true); return; }
    var tc = e.target.closest(".az-tchip");
    if (tc) { $("azType").value = tc.getAttribute("data-type"); syncTypes(tc.getAttribute("data-type")); onEdit({ target: $("azType") }); return; }
    var b = e.target.closest("[data-a]");
    if (!b) return;
    var a = b.getAttribute("data-a");
    if (a === "start" || a === "end") {
      var t = todayIso(), cur = az().days[t] || {}, patch = { type: "arbeit", pause: cur.pause != null ? cur.pause : 30 };
      patch[a] = nowHM();
      saveDay(t, patch);
      view.day = t; view.month = monthOf(t);
      fillEdit(); renderToday(); renderMonth();
    } else if (a === "prev" || a === "next") setDay(addDaysIso(view.day, a === "prev" ? -1 : 1));
    else if (a === "mprev" || a === "mnext") { view.month = addMonth(view.month, a === "mprev" ? -1 : 1); view.status = ""; renderMonth(); }
    else if (a === "uang") { view.angY = Number(b.getAttribute("data-y")) || new Date().getFullYear(); fillAngaben(); if (window.spGoAngaben) window.spGoAngaben("azUTage"); }
    else if (a === "angaben") { if (window.spGoAngaben) window.spGoAngaben(az().person.name ? "azSoll" : "azName"); }
    else if (a === "uropen") { var tp = $("azType").value === "urlaub" && b.closest("#azEdit") ? view.day : ""; openRange(tp || ""); }
    else if (a === "urclose") $("azURange").hidden = true;
    else if (a === "urapply") rangeApply();
    else if (a === "urdel") { var rv = rangeVals(); if (!rv.f) { toast("Bitte von und bis wählen."); return; } if (rangeDelete(rv.f, rv.t, true)) { $("azURange").hidden = true; } }
    else if (a === "urdelp") rangeDelete(b.getAttribute("data-f"), b.getAttribute("data-t"), true);
    else if (a === "uprint" || a === "updf" || a === "utext") { var uy = uYear(); if (a === "uprint") urlaubPrint(uy); else if (a === "updf") urlaubSharePdf(uy); else urlaubShareText(uy); }
    else if (a === "uyear") {
      uYear();
      var dd = Number(b.getAttribute("data-d")), to = Number(b.getAttribute("data-to"));
      view.uY = to ? to : dd === 0 ? new Date().getFullYear() : Math.max(2000, Math.min(2100, view.uY + dd));
      renderUrlaub();
    }
    else if (a === "pdf") sharePdf();
    else if (a === "mail") mailBoss();
    else if (a === "text") copyText();
  });

  function onEdit(e) {
    var id = e.target.id;
    if (id === "azDate") { if (e.target.value) setDay(e.target.value); return; }
    if (id === "azType" || id === "azStart" || id === "azEnd" || id === "azPause" || id === "azNote") {
      saveDay(view.day, readEdit());
      afterSave();
    }
  }
  $("azEdit").addEventListener("change", onEdit);
  $("azEdit").addEventListener("input", function (e) {
    if (e.target.id === "azStart" || e.target.id === "azEnd" || e.target.id === "azPause" || e.target.id === "azNote") onEdit(e);
  });

  ["input", "change"].forEach(function (ev) {
    $("azURange").addEventListener(ev, function (e) {
      if (e.target.id === "azUFrom" && $("azUFrom").value && (!$("azUTo").value || $("azUTo").value < $("azUFrom").value)) $("azUTo").value = $("azUFrom").value;
      if (e.target.id === "azUFrom" || e.target.id === "azUTo") { $("azUTo").min = $("azUFrom").value || ""; rangePreview(); }
    });
  });

  if (ang) {
    ang.addEventListener("change", function (e) {
      var t = e.target, id = t.id, o = az();
      if (id === "azUTage" || id === "azUCarry" || id === "azUVor") {
        var u = uCfg(o), y = view.angY || new Date().getFullYear(), raw = String(t.value).replace(",", ".").trim();
        if (raw !== "" && !isFinite(Number(raw))) return;
        var v = raw === "" ? "" : Math.max(0, Math.min(60, Math.round(Number(raw) * 2) / 2));
        var map = id === "azUTage" ? u.tage : id === "azUCarry" ? u.carry : u.vor;
        if (v === "") delete map[y]; else map[y] = v;
        o.urlaub = u;
        azSave(o);
        fillAngaben(); renderMonth();
        return;
      }
      if (t.getAttribute("data-wd")) {
        var n = Number(t.getAttribute("data-wd")), set = o.wdays.slice();
        if (t.checked) { if (set.indexOf(n) < 0) set.push(n); } else set = set.filter(function (x) { return x !== n; });
        if (!set.length) { t.checked = true; toast("Mindestens ein Arbeitstag muss gewählt sein."); return; }
        o.wdays = set.sort();
      } else if (id === "azSoll") {
        var sv = Number(String(t.value).replace(",", "."));
        o.soll = sv > 0 && sv <= 80 ? sv : DEFAULT_SOLL;
        t.value = o.soll;
      } else if (id === "azName") o.person.name = t.value.trim();
      else if (id === "azNr") o.person.nr = t.value.trim();
      else if (id === "azRemind") { o.remind = t.checked; if (t.checked) delete o.remindSkip; }
      else return;
      azSave(o);
      renderSetLink(); fillEdit(); renderMonth();
    });
    ang.addEventListener("input", function (e) {           // Namen sofort speichern (falls die Seite ohne Verlassen des Felds gewechselt wird)
      var id = e.target.id;
      if (id !== "azName" && id !== "azNr") return;
      var o = az(); o.person[id === "azName" ? "name" : "nr"] = e.target.value.trim(); azSave(o); renderSetLink();
    });
    ang.addEventListener("click", function (e) {
      var b = e.target.closest("[data-ang-y]");
      if (!b) return;
      view.angY = (view.angY || new Date().getFullYear()) + Number(b.getAttribute("data-ang-y"));
      fillAngaben();
    });
    new MutationObserver(function () {
      if (!ang.classList.contains("hub-hide")) fillAngaben();
    }).observe(ang, { attributes: true, attributeFilter: ["class"] });
  }

  /* Beim Einblenden neu zeichnen (z. B. nach Mitternacht oder Änderungen in einem anderen Tab) */
  new MutationObserver(function () {
    if (!host.classList.contains("hub-hide")) { renderToday(); fillEdit(); renderMonth(); renderSetLink(); }
  }).observe(host, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("storage", function (e) {
    if (e.key === AZ_KEY && !host.classList.contains("hub-hide")) { renderToday(); fillEdit(); renderMonth(); renderSetLink(); }
    if (e.key === AZ_KEY && ang && !ang.classList.contains("hub-hide")) fillAngaben();
  });

  /* ============================================================
     ERINNERUNG: Arbeitszeit starten, sobald der erste Termin erledigt ist
     (abschaltbar unter „Meine Angaben“ oder direkt im Hinweis)
     ============================================================ */
  function closeRemind() { var r = document.getElementById("azRemCard"); if (r) r.remove(); }

  function showRemind(suggest) {
    closeRemind();
    var r = document.createElement("div");
    r.id = "azRemCard";
    r.className = "az-rem";
    r.setAttribute("role", "dialog");
    r.setAttribute("aria-label", "Arbeitszeit starten");
    r.innerHTML =
      '<div class="az-rem-h"><span class="az-rem-ic" aria-hidden="true">⏱</span><div><strong>Arbeitszeit starten?</strong>' +
      "<small>Du hast heute den ersten Termin erledigt – die Arbeitszeit läuft noch nicht. Wann hast du angefangen?</small></div>" +
      '<button type="button" class="az-rem-x" data-r="later" aria-label="Später" title="Später">✕</button></div>' +
      '<div class="az-rem-row"><label>Beginn<input type="time" class="az-inp" id="azRemTime" value="' + esc(suggest) + '"></label>' +
      '<button type="button" class="btn btn-primary" data-r="start">▶ Beginn eintragen</button></div>' +
      '<div class="az-rem-foot"><button type="button" class="az-link" data-r="today">Heute nicht mehr fragen</button>' +
      '<button type="button" class="az-link" data-r="never">Nicht mehr erinnern</button></div>';
    r.addEventListener("click", function (e) {
      var b = e.target.closest("[data-r]");
      if (!b) return;
      var w = b.getAttribute("data-r"), o = az(), t = todayIso();
      if (w === "start") {
        var v = r.querySelector("#azRemTime").value || nowHM(), cur = o.days[t] || {};
        saveDay(t, { type: "arbeit", start: v, pause: cur.pause != null ? cur.pause : 30 });
        closeRemind();
        renderToday(); fillEdit(); renderMonth();
        toast("Arbeitsbeginn " + v + " Uhr eingetragen");
        return;
      }
      if (w === "today") { o.remindSkip = t; azSave(o); }
      if (w === "never") {
        o.remind = false; azSave(o); fillAngaben();
        toast("Erinnerung ausgeschaltet – wieder einschalten unter 👤 Meine Angaben");
      }
      closeRemind();
    });
    document.body.appendChild(r);
  }

  window.addEventListener("sp-termin-erledigt", function (e) {
    var d = e && e.detail, t = todayIso();
    if (!d || d.date !== t || d.eod) return;            // nur Termine von heute; beim letzten Termin übernimmt das Feierabend-Fenster
    var o = az();
    if (o.remind === false || o.remindSkip === t) return;
    var day = o.days[t] || {};
    if ((day.type || "arbeit") !== "arbeit" || day.start) return;   // läuft schon oder Urlaub/Krank …
    var m = toMin(d.firstTime || d.time);
    var sug = m == null ? nowHM() : (function (x) { x = Math.max(0, x - (Number(d.firstTravel) || 0)); return pad(Math.floor(x / 60)) + ":" + pad(x % 60); })(m);
    setTimeout(function () { showRemind(sug); }, 250);
  });

  window.SPArbeitszeit = {
    todayEntry: function () { return az().days[todayIso()] || null; },
    setToday: function (patch) { saveDay(todayIso(), patch); renderToday(); fillEdit(); renderMonth(); },
    remindEnabled: function () { return az().remind !== false; },
    bossMail: function () { return (appSettings().bossEmail || az().person.boss || "").trim(); },
    dayCalc: function (date, e, soll, wdays) { var o = az(); return dayCalc(date, e, soll != null ? soll : o.soll, wdays || o.wdays); },
    urlaub: function (y) { return urlaubYear(az(), y || new Date().getFullYear()); },
    urlaubPdf: buildUrlaubPdf, urlaubText: urlaubText, urlaubHtml: urlaubHtml, urlaubPeriods: function (y) { return uPeriods(az(), y); },
    buildPdf: buildPdf, monthSums: monthSums, az: az, render: renderAll, setDay: setDay
  };

  renderAll();
})();
