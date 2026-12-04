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
    var name = (p.name || "").trim(), firm = (p.firm || st.businessName || "").trim(), addr = (st.businessAddress || "").trim();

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
    T(ML, y, "Arbeitszeitnachweis", { size: 19, bold: true });
    T(ML + CW, y, monthTitle(m), { size: 15, bold: true, align: "right" });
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
    ".az-uh{display:flex;align-items:center;justify-content:space-between;gap:10px}.az-uh h3{margin:0}" +
    ".az-ugrid{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}" +
    ".az-ugrid .az-kpi{text-align:center;padding:10px 4px}.az-ugrid .az-kpi b{font-size:1.45rem;line-height:1.2}.az-ugrid .az-kpi span{display:block;line-height:1.3}" +
    ".az-ugrid .az-kpi small{display:block;font-size:.7rem;color:#8a9298;margin-top:2px;line-height:1.3}" +
    ".az-kpi-u{background:#eef7f0;border-color:#d3eadb}.az-kpi-u b{color:#2d6a35}.az-kpi-u.neg{background:#fdeeee;border-color:#f3cccc}.az-kpi-u.neg b{color:#b03a2e}" +
    ".az-carry{display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:12px;background:#f3f7fc;border:1px solid #dde8f5;color:#1d4f80;font-size:.86rem;margin-top:2px}" +
    ".az-carry b{font-size:1.15rem}.az-carry span{flex:1;min-width:0}.az-carry small{display:block;color:#4f6f91;font-size:.76rem}" +
    ".az-uform{margin-top:10px}" +
    ".az-types{display:flex;gap:6px;flex-wrap:wrap}" +
    ".az-tchip{border:1px solid #d5dbe0;background:#fff;color:#1f2a33;border-radius:999px;padding:7px 13px;font:inherit;font-size:.88rem;font-weight:700;cursor:pointer;min-height:38px;transition:background .15s,border-color .15s}" +
    ".az-tchip:hover{border-color:#b9c1c8}.az-tchip[aria-checked=true]{background:#1f2a33;border-color:#1f2a33;color:#fff}" +
    ".az-tchip[data-type=urlaub][aria-checked=true]{background:#2d8a4a;border-color:#2d8a4a}" +
    ".az-range{align-items:flex-end;padding:10px;border-radius:12px;background:#f4faf6;border:1px solid #d3eadb}" +
    ".az-range[hidden],.az-row[hidden]{display:none}" +
    ".az-range label{flex:1 1 150px}.az-range .btn{flex:1 1 150px;min-height:42px}" +
    "@keyframes azFlash{from{background:#fbf5e8}to{background:transparent}}" +
    ".az-flash{animation:azFlash .9s ease-out}" +
    "@media(max-width:600px){.az-form{grid-template-columns:1fr}.az-acts .btn{flex:1 1 100%;justify-content:center}.az-times label{flex:1 1 0}.az-times .az-inp{width:100%}}" +
    "@media (prefers-reduced-motion:reduce){.az-flash{animation:none}}";
  document.head.appendChild(css);

  var view = { day: todayIso(), month: monthOf(todayIso()) };

  var TYPE_LBL = { arbeit: "Arbeit", urlaub: "🏖 Urlaub", krank: "Krank", feiertag: "Feiertag", frei: "Frei" };
  host.innerHTML =
    '<div class="az-card" id="azUrlaub"><div id="azUTop"></div><div id="azUForm"></div></div>' +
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
    '<div class="az-row az-range" id="azRange" hidden><label>Urlaub bis (für mehrere Tage)<input type="date" class="az-inp" id="azUntil"></label>' +
    '<button type="button" class="btn btn-light" data-a="urange">🏖 Zeitraum eintragen</button></div>' +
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
    '<details class="az-card az-set" id="azSet"><summary><span>⚙ Angaben für den Nachweis &amp; reguläre Arbeitszeit</span></summary><div id="azSetBody"></div></details>';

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
    $("azDayName").textContent = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"][parseIso(d).getDay()] + (d === todayIso() ? " (heute)" : d === addDaysIso(todayIso(), -1) ? " (gestern)" : "");
    $("azType").value = type;
    syncTypes(type);
    $("azUntil").min = addDaysIso(d, 1);
    if ($("azUntil").value && $("azUntil").value <= d) $("azUntil").value = "";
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
    $("azRange").hidden = type !== "urlaub";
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
  function renderUrlaub() {
    var o = az(), y = Number(view.month.slice(0, 4)), r = urlaubYear(o, y), html;
    html = '<div class="az-uh"><h3>🏖 Urlaub ' + y + "</h3>" + (r ? '<button type="button" class="az-link" data-a="uedit" aria-expanded="' + !!view.uEdit + '">' + (view.uEdit ? "Fertig" : "Urlaubstage ändern") + "</button>" : "") + "</div>";
    if (!r) {
      html += '<div class="az-sub" style="margin-top:4px">Trag ein, wie viele Urlaubstage du im Jahr hast – dann siehst du hier, wie viele du schon genommen hast und wie viele noch übrig sind.</div>';
    } else {
      var subT = [];
      if (r.usedCarry) subT.push("davon " + numDe(r.usedCarry) + " aus Resturlaub");
      if (r.fut) subT.push(numDe(r.fut) + " noch geplant");
      if (r.vor) subT.push(numDe(r.vor) + " vorab eingetragen");
      html += '<div class="az-grid az-ugrid">' +
        '<div class="az-kpi az-kpi-u' + (r.newLeft < 0 ? " neg" : "") + '"><b>' + numDe(r.newLeft) + "</b><span>Tage übrig</span></div>" +
        '<div class="az-kpi"><b>' + numDe(r.taken) + "</b><span>genommen</span>" + (subT.length ? "<small>" + esc(subT.join(" · ")) + "</small>" : "") + "</div>" +
        '<div class="az-kpi"><b>' + numDe(r.anspruch) + "</b><span>Anspruch " + y + "</span></div></div>";
      if (r.carry > 0) html += '<div class="az-carry"><b>' + numDe(r.carryLeft) + "</b><span>Resturlaub aus " + (y - 1) + " übrig<small>" + dayWord(r.carry) + " übertragen" + (r.usedCarry ? " · " + numDe(r.usedCarry) + " davon genommen" : "") + " – wird zuerst verbraucht</small></span></div>";
      if (r.newLeft < 0) html += '<div class="az-warn">Es ist mehr Urlaub eingetragen, als für ' + y + " zur Verfügung steht.</div>";
    }
    $("azUTop").innerHTML = html;
    var showForm = !r || !!view.uEdit, key = showForm ? y + (r ? "e" : "n") : "";
    if (view.uFormKey !== key || !showForm) {
      var ae = document.activeElement;
      if (showForm && ae && $("azUForm").contains(ae) && view.uFormKey && view.uFormKey.slice(0, 4) === String(y)) return;   // gerade in einem Feld – nicht neu aufbauen
      view.uFormKey = key;
      if (!showForm) { $("azUForm").innerHTML = ""; return; }
      var u = uCfg(o), an = uAnspruch(u, y), ac = autoCarry(o, y), cv = u.carry[y] != null && u.carry[y] !== "" ? u.carry[y] : "";
      $("azUForm").innerHTML = '<div class="az-form az-uform">' +
        "<label>Urlaubstage im Jahr " + y + '<input class="az-inp" id="azUTage" type="number" min="0" max="60" step="0.5" inputmode="decimal" value="' + esc(an == null ? "" : an) + '" placeholder="z. B. 30"></label>' +
        "<label>Resturlaub aus " + (y - 1) + '<input class="az-inp" id="azUCarry" type="number" min="0" max="60" step="0.5" inputmode="decimal" value="' + esc(cv) + '" placeholder="' + (ac ? "automatisch: " + numDe(ac) : "0") + '"></label>' +
        '<label class="wide">Schon genommen in ' + y + ", aber nicht in der App eingetragen (optional)" + '<input class="az-inp" id="azUVor" type="number" min="0" max="60" step="0.5" inputmode="decimal" value="' + esc(u.vor[y] != null && u.vor[y] !== "" ? u.vor[y] : "") + '" placeholder="0"></label>' +
        "</div>" +
        '<p class="az-hint">Einen Urlaubstag trägst du unten unter „Tag eintragen“ mit <strong>🏖 Urlaub</strong> ein – für mehrere Tage am Stück mit „Urlaub bis“. ' +
        "Gezählt werden nur deine Arbeitstage; Wochenenden und Feiertage zählen nicht. Beim Jahreswechsel startet der Zähler neu – übrige Tage werden automatisch als Resturlaub ins nächste Jahr übernommen und dort extra angezeigt.</p>";
    }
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

  /* ---------- Einstellungen ---------- */
  function renderSet() {
    var o = az(), st = appSettings(), p = o.person;
    $("azSetBody").innerHTML =
      '<div class="az-form">' +
      '<label class="wide">Dein vollständiger Name (wie im Arbeitsvertrag)<input class="az-inp" id="azName" autocomplete="name" value="' + esc(p.name || "") + '" placeholder="Vor- und Nachname"></label>' +
      '<label>Arbeitgeber (Betrieb)<input class="az-inp" id="azFirm" value="' + esc(p.firm || st.businessName || "") + '" placeholder="Name des Betriebs"></label>' +
      '<label>Personalnummer (optional)<input class="az-inp" id="azNr" value="' + esc(p.nr || "") + '"></label>' +
      '<label class="wide">E-Mail des Chefs (für „Per Mail an Chef“)<input class="az-inp" id="azBoss" type="email" inputmode="email" value="' + esc(p.boss || st.bossEmail || "") + '" placeholder="chef@beispiel.de"></label>' +
      '<label class="wide az-remind-set"><span><input type="checkbox" id="azRemind"' + (o.remind === false ? "" : " checked") + '> ⏰ Erinnern, die Arbeitszeit zu starten, sobald der erste Termin des Tages erledigt ist</span></label>' +
      '<label>Stunden pro Woche<input class="az-inp" id="azSoll" type="number" min="1" max="60" step="0.5" inputmode="decimal" value="' + esc(o.soll) + '"></label>' +
      '<label class="wide">Arbeitstage<span class="az-days">' + [1, 2, 3, 4, 5, 6].map(function (n) {
        return '<label><input type="checkbox" data-wd="' + n + '"' + (o.wdays.indexOf(n) >= 0 ? " checked" : "") + "> " + DAYS[n] + "</label>";
      }).join("") + "</span></label>" +
      "</div>" +
      '<p class="az-hint">Für Teilzeit Stunden und Arbeitstage anpassen – das Soll wird gleichmäßig auf die gewählten Tage verteilt. ' +
      "Überstunden zählen nur aus eingetragenen Tagen; Urlaub, Krank und Feiertag gelten als Soll erfüllt.</p>";
    $("azSet").querySelector("summary span").textContent = "⚙ Angaben für den Nachweis & Arbeitszeit · " + numDe(o.soll) + " Std. an " + o.wdays.length + " Tagen";
    if (!(p.name || "").trim()) $("azSet").open = true;
  }

  function renderAll() {
    renderToday();
    fillEdit();
    renderMonth();
    renderSet();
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
    alert("Bitte zuerst deinen vollständigen Namen eintragen (wie im Arbeitsvertrag). Er steht im Nachweis.");
    $("azSet").open = true;
    var n = $("azName");
    n.scrollIntoView({ block: "center" });
    n.focus();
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
    var o = az(), st = appSettings(), to = ((o.person.boss || st.bossEmail || "") + "").trim();
    if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/.test(to)) {
      alert("Bitte zuerst die E-Mail-Adresse des Chefs eintragen.");
      $("azSet").open = true;
      var b = $("azBoss"); b.scrollIntoView({ block: "center" }); b.focus();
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
    else if (a === "uedit") { view.uEdit = !view.uEdit; renderUrlaub(); if (view.uEdit) { var ti = $("azUTage"); if (ti) ti.focus({ preventScroll: true }); } }
    else if (a === "urange") urlaubRange();
    else if (a === "pdf") sharePdf();
    else if (a === "mail") mailBoss();
    else if (a === "text") copyText();
  });

  /* Urlaub für mehrere Tage: nur Arbeitstage; Feiertage werden als Feiertag eingetragen, belegte Tage bleiben */
  function urlaubRange() {
    var from = view.day, until = $("azUntil").value;
    if (!until || until <= from) { toast("Bitte bei „Urlaub bis“ ein Datum nach dem " + fmtShort(from) + " wählen."); $("azUntil").focus(); return; }
    if (parseIso(until) - parseIso(from) > 92 * 86400000) { toast("Bitte höchstens 3 Monate auf einmal eintragen."); return; }
    var o = az(), n = 0, hol = 0, skip = 0;
    for (var d = from; d <= until; d = addDaysIso(d, 1)) {
      if (!isWorkday(o, d)) continue;
      var e = o.days[d], t = e ? e.type || "arbeit" : "", h = holidayName(d);
      if (e && t !== "urlaub" && !(t === "arbeit" && !e.start && !e.end)) { if (!(h && t === "feiertag")) skip++; continue; }   // schon belegt (Arbeit, Krank …)
      if (h) { if (!e) { saveDay(d, { type: "feiertag", start: "", end: "", note: h }); hol++; } continue; }
      if (t !== "urlaub") saveDay(d, { type: "urlaub", start: "", end: "", note: (e && e.note) || "" });
      n++;
      o = az();
    }
    $("azUntil").value = "";
    renderToday(); fillEdit(); renderMonth();
    toast("🏖 Urlaub " + fmtShort(from) + "–" + fmtShort(until) + ": " + dayWord(n) + (hol ? " · " + hol + " Feiertag" + (hol > 1 ? "e" : "") : "") + (skip ? " · " + skip + " schon belegt" : ""));
  }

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

  $("azUrlaub").addEventListener("change", function (e) {
    var t = e.target, id = t.id;
    if (id !== "azUTage" && id !== "azUCarry" && id !== "azUVor") return;
    var o = az(), u = uCfg(o), y = Number(view.month.slice(0, 4)), raw = String(t.value).replace(",", ".").trim(), v = raw === "" ? "" : Math.max(0, Math.min(60, Math.round(Number(raw) * 2) / 2));
    if (raw !== "" && !isFinite(Number(raw))) return;
    var map = id === "azUTage" ? u.tage : id === "azUCarry" ? u.carry : u.vor;
    if (id === "azUTage" && v !== "" && !urlaubYear(o, y)) view.uEdit = true;   // erste Angabe: Formular offen lassen (Resturlaub usw.)
    if (v === "") delete map[y]; else map[y] = v;
    o.urlaub = u;
    azSave(o);
    afterSave();
  });

  $("azSet").addEventListener("change", function (e) {
    var t = e.target, o = az();
    if (t.getAttribute("data-wd")) {
      var n = Number(t.getAttribute("data-wd")), set = o.wdays.slice();
      if (t.checked) { if (set.indexOf(n) < 0) set.push(n); } else set = set.filter(function (x) { return x !== n; });
      if (!set.length) { t.checked = true; toast("Mindestens ein Arbeitstag muss gewählt sein."); return; }
      o.wdays = set.sort();
    } else if (t.id === "azSoll") {
      var v = Number(String(t.value).replace(",", "."));
      o.soll = v > 0 ? v : DEFAULT_SOLL;
    } else if (t.id === "azName") o.person.name = t.value.trim();
    else if (t.id === "azFirm") o.person.firm = t.value.trim();
    else if (t.id === "azNr") o.person.nr = t.value.trim();
    else if (t.id === "azBoss") o.person.boss = t.value.trim();
    else if (t.id === "azRemind") { o.remind = t.checked; if (t.checked) delete o.remindSkip; }
    else return;
    azSave(o);
    $("azSet").querySelector("summary span").textContent = "⚙ Angaben für den Nachweis & Arbeitszeit · " + numDe(o.soll) + " Std. an " + o.wdays.length + " Tagen";
    afterSave();
  });

  /* Beim Einblenden neu zeichnen (z. B. nach Mitternacht oder Änderungen in einem anderen Tab) */
  new MutationObserver(function () {
    if (!host.classList.contains("hub-hide")) { renderToday(); fillEdit(); renderMonth(); }
  }).observe(host, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("storage", function (e) {
    if (e.key === AZ_KEY && !host.classList.contains("hub-hide")) { renderToday(); fillEdit(); renderMonth(); }
  });

  /* ============================================================
     ERINNERUNG: Arbeitszeit starten, sobald der erste Termin erledigt ist
     (abschaltbar unter „Angaben für den Nachweis“ oder direkt im Hinweis)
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
        o.remind = false; azSave(o); renderSet();
        toast("Erinnerung ausgeschaltet – wieder einschalten unter Arbeitszeit → Angaben");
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
    bossMail: function () { return (az().person.boss || "").trim(); },
    dayCalc: function (date, e, soll, wdays) { var o = az(); return dayCalc(date, e, soll != null ? soll : o.soll, wdays || o.wdays); },
    urlaub: function (y) { return urlaubYear(az(), y || new Date().getFullYear()); },
    buildPdf: buildPdf, monthSums: monthSums, az: az, render: renderAll, setDay: setDay
  };

  renderAll();
})();
