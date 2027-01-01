/*! Schornstein Planer – © 2026 Marc-André Stein-Bakowski. Alle Rechte vorbehalten.
 *  Kopieren, Verändern, Weitergeben oder Verkaufen – auch in Teilen – nur mit
 *  vorheriger schriftlicher Zustimmung. Nutzungsbedingungen: https://www.schornstein-planer.de/#nutzung */
/* Schornstein Planer – Kundenverwaltung
 *
 * Gemeinsame Kundenliste für Terminplaner und Luftverbund-Rechner.
 *
 * Programme (Auswahl oben in der Kundenverwaltung):
 *   Hottgenroth:  HHHH.ZZZ   (0001.000 bis 9999.999)
 *   Dexheimer:    OO-SSS-HHHH (Ortschaft – Straße – Hausnummer, z. B. 02-001-0001)
 *
 * Kundennummern Hottgenroth:  HHHH.ZZZ   (0001.000 bis 9999.999)
 *   HHHH = laufende Nummer des Hauses (1 bis 9999)
 *   ZZZ  = Zusatz für Einschübe (000 bis 999)
 *   Anzeige ohne führende Nullen: 1.000 · 2.000 · 10.000 · 1000.000
 *   Einschub nach 2.000 -> 2.001, nach 10.000 -> 10.001 usw.
 *
 * Schnittstelle für andere Module:
 *   window.SPKunden.pick(function (kunde) { ... })
 *   window.SPKunden.addressLine(kunde)   -> "Straße 12a, 12345 Ort"
 *   window.SPKunden.exportData() / importData(obj)
 */
(function () {
  "use strict";

  if (window.SPKunden) return;

  var KEY = "schornstein-planer-kunden-v1";
  var MAX_HAUS = 9999;

  var coll = new Intl.Collator("de", { numeric: true, sensitivity: "base" });

  function E(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function pad3(n) {
    return String(n).padStart(3, "0");
  }

  function uid() {
    return "k-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  }

  /* ============================================================
     KUNDENNUMMERN
     ============================================================ */

  /* "2.001" / "2001" / "0002.001" -> { haus: 2, zus: 1 } oder null */
  var PROG_KEY = "schornstein-planer-kunden-programm";
  var PROGS = {
    hottgenroth: { name: "Hottgenroth", ex: "2.001" },
    dexheimer: { name: "Dexheimer", ex: "02-001-0001" }
  };

  function getProg() {
    try {
      var v = localStorage.getItem(PROG_KEY);

      return PROGS[v] ? v : "hottgenroth";
    } catch (e) {
      return "hottgenroth";
    }
  }

  function setProg(v) {
    if (!PROGS[v]) return;

    try {
      localStorage.setItem(PROG_KEY, v);
    } catch (e) {}
  }

  /* "02-001-0001" / "2-1-1" / "020010001" -> { dex:true, ort, str, haus } */
  function parseDex(t) {
    var m = /^(\d{1,2})-(\d{1,3})-(\d{1,4})$/.exec(t);

    if (!m && /^\d{9}$/.test(t)) m = [0, t.slice(0, 2), t.slice(2, 5), t.slice(5)];

    if (!m) return null;

    var o = parseInt(m[1], 10);
    var sr = parseInt(m[2], 10);
    var h = parseInt(m[3], 10);

    if (o < 1 || sr < 1 || h < 1) return null;

    return { dex: true, ort: o, str: sr, haus: h };
  }

  function progOfNr(nr) {
    var p = parseNr(nr);

    return p && p.dex ? "dexheimer" : "hottgenroth";
  }

  function parseNr(s) {
    var t0 = String(s == null ? "" : s).trim().replace(/\s+/g, "");
    var dx = parseDex(t0);

    if (dx) return dx;

    var t = t0.replace(",", ".");
    var m = /^(\d{1,4})(?:\.(\d{3}))?$/.exec(t);

    if (!m) return null;

    var haus = parseInt(m[1], 10);
    var zus = m[2] ? parseInt(m[2], 10) : 0;

    if (haus < 1 || haus > MAX_HAUS) return null;

    return { haus: haus, zus: zus };
  }

  function fmtNr(p) {
    if (p.dex) return String(p.ort).padStart(2, "0") + "-" + pad3(p.str) + "-" + String(p.haus).padStart(4, "0");

    return p.haus + "." + pad3(p.zus);
  }

  function nrSort(k) {
    var p = parseNr(k.nr);

    if (p && p.dex) return 1e10 + p.ort * 1e7 + p.str * 1e4 + p.haus;

    return p ? p.haus * 1000 + p.zus : Infinity;
  }

  /* ============================================================
     SPEICHER
     ============================================================ */

  /* Koordinate (Zahl innerhalb der Grenzen) oder null */
  function coord(v, max) {
    var n = typeof v === "string" ? parseFloat(v.replace(",", ".")) : v;

    return typeof n === "number" && isFinite(n) && Math.abs(n) <= max ? n : null;
  }

  /* Wunschzeiten: [{ days:[0-6], from:"HH:MM", to:"HH:MM" }] – 0 = Sonntag … 6 = Samstag */
  function cleanWishes(w) {
    if (!Array.isArray(w)) return [];

    return w
      .map(function (r) {
        var days = (Array.isArray(r && r.days) ? r.days : [])
          .map(Number)
          .filter(function (d, i, a) {
            return d >= 0 && d <= 6 && a.indexOf(d) === i;
          });

        return {
          days: days,
          from: r && /^\d{2}:\d{2}$/.test(r.from) ? r.from : "00:00",
          to: r && /^\d{2}:\d{2}$/.test(r.to) ? r.to : "23:59"
        };
      })
      .filter(function (r) {
        return r.days.length;
      });
  }

  var WD_ORDER = [1, 2, 3, 4, 5, 6, 0];
  var WD_NAME = { 1: "Mo", 2: "Di", 3: "Mi", 4: "Do", 5: "Fr", 6: "Sa", 0: "So" };

  function toMinutes(t) {
    var p = String(t || "0:0").split(":");

    return (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1], 10) || 0);
  }

  /* Wunschzeiten als Text, z. B. "Fr ab 14:00 Uhr; Mo–Mi 08:00–12:00 Uhr" */
  function wishText(c) {
    return cleanWishes(c && c.wishes)
      .map(function (r) {
        var idx = WD_ORDER.filter(function (d) {
          return r.days.indexOf(d) >= 0;
        });
        var parts = [];
        var i = 0;

        while (i < idx.length) {
          var j = i;

          while (j + 1 < idx.length && WD_ORDER.indexOf(idx[j + 1]) === WD_ORDER.indexOf(idx[j]) + 1) j++;

          parts.push(j - i >= 2 ? WD_NAME[idx[i]] + "–" + WD_NAME[idx[j]] : idx.slice(i, j + 1).map(function (d) { return WD_NAME[d]; }).join(", "));
          i = j + 1;
        }

        var open = r.from === "00:00";
        var end = r.to === "23:59";
        var t = open && end ? "ganztags" : open ? "bis " + r.to + " Uhr" : end ? "ab " + r.from + " Uhr" : r.from + "–" + r.to + " Uhr";

        return parts.join(", ") + " " + t;
      })
      .join("; ");
  }

  /* Zeitfenster des Kunden an einem Wochentag (Minuten) – null = keine Wünsche, jederzeit möglich */
  function wishWindows(c, weekday) {
    var w = cleanWishes(c && c.wishes);

    if (!w.length) return null;

    return w
      .filter(function (r) {
        return r.days.indexOf(weekday) >= 0;
      })
      .map(function (r) {
        return [toMinutes(r.from), toMinutes(r.to)];
      });
  }

  /* Intervalle je Tätigkeit (Monate, 0 = keins) und „zuletzt gemacht am“ */
  var CYC_WORKS = [
    ["kehrung", "🧹 Kehrung"],
    ["messung", "📏 Messung"],
    ["feststoff", "🔥 Feststoffmessung"],
    ["schau", "👁 Feuerstättenschau"]
  ];
  var MONTHS_S = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

  /* Modell je Kunde (cycle):
     kehrung   {n: 1–4 pro Jahr, win: [[von, bis], …]}   (Monate 1–12, [0,0] = beliebig)
     messung   {years: 1 | 2 | 3, win: [[von, bis]]}
     feststoff {win: [[von, bis]]}                      (immer alle 2 Jahre)
     schau     {}                                        (frühestens nach 3, spätestens nach 5 Jahren) */
  function cleanWin(a, count) {
    var r = [];

    for (var i = 0; i < count; i++) {
      var p = Array.isArray(a) && Array.isArray(a[i]) ? a[i] : [0, 0];
      var f = Math.round(Number(p[0]) || 0);
      var t = Math.round(Number(p[1]) || 0);

      if (!(f >= 1 && f <= 12 && t >= 1 && t <= 12)) {
        f = 0;
        t = 0;
      }

      r.push([f, t]);
    }

    return r;
  }

  function cleanCycle(c) {
    var o = {};

    if (!c || typeof c !== "object") return o;

    var v = c.kehrung;

    if (v && typeof v === "object") {
      var n = Math.round(Number(v.n) || 0);

      if (n >= 1) {
        n = Math.min(4, n);
        o.kehrung = { n: n, win: cleanWin(v.win, n) };
      }
    } else if (Number(v) > 0) {
      var n2 = Math.max(1, Math.min(4, Math.round(12 / Number(v))));

      o.kehrung = { n: n2, win: cleanWin(null, n2) };
    }

    v = c.messung;

    if (v && typeof v === "object") {
      var y = Math.round(Number(v.years) || 0);

      if (y >= 1) o.messung = { years: Math.min(3, y), win: cleanWin(v.win, 1) };
    } else if (Number(v) > 0) {
      o.messung = { years: Math.max(1, Math.min(3, Math.round(Number(v) / 12))), win: cleanWin(null, 1) };
    }

    v = c.feststoff;

    if ((v && typeof v === "object") || Number(v) > 0) {
      o.feststoff = { win: cleanWin(v && typeof v === "object" ? v.win : null, 1) };
    }

    if (c.schau && (typeof c.schau === "object" || Number(c.schau) > 0)) o.schau = {};

    return o;
  }

  function winOptions() {
    return '<option value="0">beliebig</option>' + MONTHS_S.map(function (m, i) { return '<option value="' + (i + 1) + '">' + m + "</option>"; }).join("");
  }

  function winRow(w, i, label) {
    return (
      '<div class="kv-wr" data-wrow="' + w + ":" + i + '"><span>' + label + "</span>" +
      '<select data-wf="' + w + ":" + i + '" aria-label="' + label + ' von">' + winOptions() + "</select><span>bis</span>" +
      '<select data-wt="' + w + ":" + i + '" aria-label="' + label + ' bis">' + winOptions() + "</select></div>"
    );
  }

  function cycFormHtml(withLast) {
    function head(w, label, opts) {
      return (
        '<div class="kv-cw" data-cw="' + w + '"><div class="kv-cw-h"><span class="kv-cyc-l">' + label + "</span>" +
        '<select data-c="' + w + '" aria-label="' + label + '">' +
        opts.map(function (o) { return '<option value="' + o[0] + '">' + o[1] + "</option>"; }).join("") +
        "</select></div>"
      );
    }

    var last = function (w) {
      return withLast ? '<div class="kv-wr"><span>zuletzt gemacht am</span><input type="date" data-last="' + w + '" aria-label="zuletzt gemacht am"></div>' : "";
    };

    return (
      head("kehrung", "🧹 Kehrung", [[0, "keine"], [1, "1× im Jahr"], [2, "2× im Jahr"], [3, "3× im Jahr"], [4, "4× im Jahr"]]) +
      '<div data-cbody="kehrung">' + [0, 1, 2, 3].map(function (i) { return winRow("kehrung", i, (i + 1) + ". Zeitraum"); }).join("") + last("kehrung") + "</div></div>" +
      head("messung", "📏 Messung", [[0, "keine"], [1, "jährlich"], [2, "alle 2 Jahre"], [3, "alle 3 Jahre"]]) +
      '<div data-cbody="messung">' + winRow("messung", 0, "Zeitraum im Jahr") + last("messung") + "</div></div>" +
      head("feststoff", "🔥 Feststoffmessung", [[0, "keine"], [1, "alle 2 Jahre"]]) +
      '<div data-cbody="feststoff">' + winRow("feststoff", 0, "Zeitraum im Jahr") + last("feststoff") + "</div></div>" +
      head("schau", "👁 Feuerstättenschau", [[0, "keine"], [1, "nach 3–5 Jahren"]]) +
      '<div data-cbody="schau">' + last("schau") + '<p class="kv-hint" style="margin:2px 0 0">Frühestens nach 3, spätestens nach 5 Jahren. Die Schau macht der Chef – du meldest nur an.</p></div></div>'
    );
  }

  function syncCyc(ov) {
    ["kehrung", "messung", "feststoff", "schau"].forEach(function (w) {
      var v = Number(ov.querySelector('[data-c="' + w + '"]').value) || 0;

      ov.querySelector('[data-cbody="' + w + '"]').hidden = !v;

      if (w === "kehrung") {
        for (var i = 0; i < 4; i++) ov.querySelector('[data-wrow="kehrung:' + i + '"]').hidden = i >= v;
      }
    });
  }

  function fillCyc(ov, k) {
    var c = (k && k.cycle) || {};
    var set = function (sel, v) { ov.querySelector(sel).value = String(v); };

    set('[data-c="kehrung"]', c.kehrung ? c.kehrung.n : 0);
    set('[data-c="messung"]', c.messung ? c.messung.years : 0);
    set('[data-c="feststoff"]', c.feststoff ? 1 : 0);
    set('[data-c="schau"]', c.schau ? 1 : 0);

    [["kehrung", c.kehrung && c.kehrung.win, 4], ["messung", c.messung && c.messung.win, 1], ["feststoff", c.feststoff && c.feststoff.win, 1]].forEach(function (x) {
      for (var i = 0; i < x[2]; i++) {
        var p = (x[1] && x[1][i]) || [0, 0];

        set('[data-wf="' + x[0] + ":" + i + '"]', p[0]);
        set('[data-wt="' + x[0] + ":" + i + '"]', p[1]);
      }
    });

    CYC_WORKS.forEach(function (w) {
      var inp = ov.querySelector('[data-last="' + w[0] + '"]');

      if (inp) inp.value = (k && k.last && k.last[w[0]]) || "";
    });
    syncCyc(ov);

    if (!ov._cycBound) {
      ov._cycBound = true;
      ov.addEventListener("change", function (e) {
        if (e.target && e.target.matches && e.target.matches("[data-c]")) syncCyc(ov);
      });
    }
  }

  function readCyc(ov) {
    var val = function (sel) { return Number(ov.querySelector(sel).value) || 0; };
    var wins = function (w, n) {
      var r = [];

      for (var i = 0; i < n; i++) r.push([val('[data-wf="' + w + ":" + i + '"]'), val('[data-wt="' + w + ":" + i + '"]')]);

      return r;
    };
    var c = {};
    var n = val('[data-c="kehrung"]');
    var y = val('[data-c="messung"]');

    if (n) c.kehrung = { n: n, win: wins("kehrung", n) };
    if (y) c.messung = { years: y, win: wins("messung", 1) };
    if (val('[data-c="feststoff"]')) c.feststoff = { win: wins("feststoff", 1) };
    if (val('[data-c="schau"]')) c.schau = {};

    return cleanCycle(c);
  }

  function cleanLast(l) {
    var o = {};
    CYC_WORKS.forEach(function (w) {
      var v = String((l && l[w[0]]) || "");
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) o[w[0]] = v;
    });
    return o;
  }

  /* Betrag für „zahlt direkt vor Ort“: Zahl mit 2 Nachkommastellen oder 0 (= kein Betrag) */
  function payAmt(v) {
    if (typeof v === "string") v = v.replace(/[\s€]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
    var n = Number(v);

    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
  }

  function clean(k) {
    if (!k || typeof k !== "object") return null;

    var p = parseNr(k.nr);

    if (!p) return null;

    return Object.assign({
      id: String(k.id || uid()),
      nr: fmtNr(p),
      name: String(k.name || ""),
      street: String(k.street || ""),
      house: String(k.house || ""),
      zip: String(k.zip || ""),
      city: String(k.city || ""),
      phone: String(k.phone || ""),
      anrede: ANREDE_KEYS.indexOf(k.anrede) > 0 ? k.anrede : "",
      nachname: String(k.nachname || "").replace(/\s+/g, " ").trim().slice(0, 60),
      waReg: k.waReg === true || k.waReg === "true",
      email: String(k.email || "").trim() || ((String(k.phone || "").match(/[^\s,;<>()]+@[^\s,;<>()]+\.[^\s,;<>()]+/) || [""])[0]),
      mailReg: (k.mailReg === true || k.mailReg === "true") && !(k.waReg === true || k.waReg === "true"),
      postReg: k.postReg === "karte" || k.postReg === "brief" ? k.postReg : "",
      group: String(k.group || "").trim().slice(0, 60),
      notes: String(k.notes || ""),
      hint: String(k.hint || ""),
      bossNote: String(k.bossNote || ""),
      payDirect: k.payDirect === true || k.payDirect === "true",
      payAmount: payAmt(k.payAmount),
      wishes: cleanWishes(k.wishes),
      lat: coord(k.lat, 90),
      lon: coord(k.lon, 180),
      travelBefore: Math.max(0, Math.min(240, Math.round(Number(k.travelBefore) || 0))),
      travelAfter: Math.max(0, Math.min(240, Math.round(Number(k.travelAfter) || 0))),
      cycle: cleanCycle(k.cycle),
      last: cleanLast(k.last),
      created: k.created || new Date().toISOString(),
      updated: k.updated || new Date().toISOString()
    }, ownerFields(k));
  }

  /* ---------- Eigentümer, der nicht im Haus wohnt ---------- */
  /* Früher ein einziges Textfeld: „Max Müller, Hauptstr. 12, 50667 Köln“ -> Name, Straße, Hausnummer, PLZ, Ort */
  function parseOwner(raw) {
    var s = String(raw || "").replace(/[ \t]+/g, " ").trim(), o = { name: "", street: "", house: "", zip: "", city: "" }, m, st = "";
    if (!s) return o;
    var p = s.split(/\s*[,;\n]\s*/).filter(Boolean), z = -1;
    p.forEach(function (t, i) { if (z < 0 && /^(D-?\s?)?\d{5}(\s|$)/i.test(t)) z = i; });
    if (z >= 0) {
      m = p[z].match(/^(?:D-?\s?)?(\d{5})\s*(.*)$/i); o.zip = m[1]; o.city = m[2] || p[z + 1] || "";
      if (z > 0) { st = p[z - 1]; o.name = p.slice(0, z - 1).join(", "); }
    } else if ((m = s.match(/^(.*\d+\s?[a-z]?)\s+(\d{5})\s+(.+)$/i))) {
      o.zip = m[2]; o.city = m[3]; p = m[1].split(/\s*,\s*/); st = p.pop(); o.name = p.join(", ");
    } else st = s;
    m = st.match(/^(.*?[^\s\d])\s+(\d+\s?[a-z]?(?:\s?[-\/]\s?\d+\s?[a-z]?)?)$/i);
    o.street = m ? m[1] : st; o.house = m ? m[2] : "";
    return o;
  }
  function ownerFields(k) {
    var g = function (v, n) { return String(v || "").replace(/\s+/g, " ").trim().slice(0, n || 80); };
    var o = { name: g(k.ownerName), street: g(k.ownerStreet), house: g(k.ownerHouse, 20), zip: g(k.ownerZip, 10), city: g(k.ownerCity) };
    if (!o.name && !o.street && !o.house && !o.zip && !o.city) o = parseOwner(k.ownerAddr);
    return {
      ownerName: o.name, ownerAnrede: ANREDE_KEYS.indexOf(k.ownerAnrede) > 0 ? k.ownerAnrede : "",
      ownerStreet: o.street, ownerHouse: o.house, ownerZip: o.zip, ownerCity: o.city,
      ownerAddr: [[o.street, o.house].filter(Boolean).join(" "), [o.zip, o.city].filter(Boolean).join(" ")].filter(Boolean).join(", ")
    };
  }
  /* Wohnt der Eigentümer woanders? null = nein. same: oben steht schon sein eigener Name */
  function ownerOf(k) {
    if (!k) return null;
    var o = ownerFields(k);
    if (!o.ownerName && !o.ownerAddr) return null;
    var n = function (s) { var p = splitName(s); return (p.first + " " + p.last).trim().toLowerCase(); };
    var same = !o.ownerName || n(o.ownerName) === n(k.name);
    return {
      name: same ? k.name || o.ownerName : o.ownerName, anrede: same ? k.anrede || o.ownerAnrede : o.ownerAnrede, nachname: same ? k.nachname : "", same: same,
      street: [o.ownerStreet, o.ownerHouse].filter(Boolean).join(" "), town: [o.ownerZip, o.ownerCity].filter(Boolean).join(" "), city: o.ownerCity
    };
  }

  /* ---------- Anrede für WhatsApp, SMS und E-Mail ---------- */
  var ANREDEN = [
    ["", "automatisch aus dem Namen"],
    ["herr", "Herr"],
    ["frau", "Frau"],
    ["familie", "Familie"],
    ["eheleute", "Frau und Herr"],
    ["divers", "Neutral – Vor- und Nachname"],
    ["firma", "Firma / Verwaltung"]
  ];
  var ANREDE_KEYS = ANREDEN.map(function (a) { return a[0]; });
  /* "Herr Dr. Hans Müller", "Müller, Hans", "Familie von der Heide" … -> Anrede, Vorname, Nachname */
  function splitName(raw) {
    var s = String(raw || "").replace(/\s+/g, " ").trim(), key = "", m;
    if (!s) return { key: "", first: "", last: "" };
    if (/\b(gmbh|kg|ag|ohg|gbr|ug|e\.\s?v|weg|hausverwaltung|verwaltung|gemeinde|verbandsgemeinde|kirchengemeinde|stadtwerke|firma|genossenschaft)\b|^fa\.\s/i.test(s)) return { key: "firma", first: "", last: s };
    if ((m = s.match(/^(herrn?|hr\.?)\s*(und|u\.|&)\s*(frau|fr\.?)\s+/i)) || (m = s.match(/^(frau|fr\.?)\s*(und|u\.|&)\s*(herrn?|hr\.?)\s+/i)) || (m = s.match(/^(eheleute|ehel\.)\s+/i))) key = "eheleute";
    else if ((m = s.match(/^(familie|fam\.)\s*/i))) key = "familie";
    else if ((m = s.match(/^(herrn?|hr\.)\s+/i))) key = "herr";
    else if ((m = s.match(/^(frau|fr\.)\s+/i))) key = "frau";
    if (m) s = s.slice(m[0].length).trim();
    var first = "", last = "";
    if (s.indexOf(",") > 0) {
      last = s.split(",")[0].trim();
      first = s.split(",").slice(1).join(" ").trim();
    } else {
      if (!key && /\s(und|u\.|&)\s/i.test(s)) key = "eheleute";
      var w = s.split(" "), title = [];
      while (w.length > 1 && /^(dr\.?|prof\.?|dr\.-ing\.?)$/i.test(w[0])) title.push(w.shift());
      var i = w.length - 1;
      while (i > 0 && /^(von|van|de|der|den|zu|zum|zur|vom|ten|ter|du|di|da|le|la|del)$/i.test(w[i - 1])) i--;
      last = w.slice(i).join(" ");
      first = w.slice(0, i).join(" ");
      if (title.length) last = title.join(" ") + " " + last;
    }
    return { key: key, first: first, last: last };
  }
  /* kind: "msg" (WhatsApp/SMS) oder "mail" */
  function salutation(k, kind) {
    var mail = kind === "mail";
    var generic = mail ? "Sehr geehrte Kundin, sehr geehrter Kunde," : "Guten Tag,";
    if (!k) return generic;
    var sp = splitName(k.name), key = k.anrede || sp.key, last = String(k.nachname || "").trim() || sp.last;
    var full = ((sp.first && !/\s(und|u\.|&)\s/i.test(sp.first) ? sp.first + " " : "") + last).trim();
    if (key === "firma") return mail ? "Sehr geehrte Damen und Herren," : "Guten Tag,";
    if (!last) return generic;
    if (key === "herr") return (mail ? "Sehr geehrter Herr " : "Guten Tag Herr ") + last + ",";
    if (key === "frau") return (mail ? "Sehr geehrte Frau " : "Guten Tag Frau ") + last + ",";
    if (key === "familie") return (mail ? "Sehr geehrte Familie " : "Guten Tag Familie ") + last + ",";
    if (key === "eheleute") return mail ? "Sehr geehrte Frau " + last + ", sehr geehrter Herr " + last + "," : "Guten Tag Frau und Herr " + last + ",";
    return "Guten Tag " + full + ",";
  }
  function lastNameOf(k) { return k ? String(k.nachname || "").trim() || splitName(k.name).last : ""; }

  function load() {
    try {
      var o = JSON.parse(localStorage.getItem(KEY) || "null");

      if (o && Array.isArray(o.kunden)) {
        return o.kunden.map(clean).filter(Boolean);
      }
    } catch (e) {}

    return [];
  }

  var kunden = load();

  function persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ version: 1, kunden: kunden }));
    } catch (e) {
      alert("Die Kundenliste konnte nicht gespeichert werden (Speicher voll oder gesperrt).");
    }

    try {
      window.dispatchEvent(new CustomEvent("sp-kunden-changed"));
    } catch (e) {}
  }

  window.addEventListener("storage", function (e) {
    if (e.key === KEY) {
      kunden = load();
      refreshAll();
    }
  });

  /* ============================================================
     NUMMERN VERGEBEN
     ============================================================ */

  function nextMainNr() {
    var used = {};
    var max = 0;

    kunden.forEach(function (k) {
      var p = parseNr(k.nr);

      if (!p || p.dex) return;

      used[p.haus] = true;

      if (p.haus > max) max = p.haus;
    });

    if (max < MAX_HAUS) return fmtNr({ haus: max + 1, zus: 0 });

    for (var h = 1; h <= MAX_HAUS; h++) {
      if (!used[h]) return fmtNr({ haus: h, zus: 0 });
    }

    return null;
  }

  /* Dexheimer: nächste Nummer OO-SSS-HHHH – Ort und Straße von vorhandenen Kunden übernehmen, sonst die nächste freie */
  function nextDexNr(ctx) {
    ctx = ctx || {};

    var city = String(ctx.city || "").trim().toLowerCase();
    var street = String(ctx.street || "").trim().toLowerCase();
    var list = [];

    kunden.forEach(function (k) {
      var p = parseNr(k.nr);

      if (p && p.dex) list.push({ k: k, p: p });
    });

    var ort = 0;
    var maxOrt = 0;

    list.forEach(function (x) {
      if (x.p.ort > maxOrt) maxOrt = x.p.ort;

      if (!ort && city && String(x.k.city || "").trim().toLowerCase() === city) ort = x.p.ort;
    });

    if (!ort) ort = maxOrt ? (city ? maxOrt + 1 : maxOrt) : 1;

    var inOrt = list.filter(function (x) {
      return x.p.ort === ort;
    });
    var str = 0;
    var maxStr = 0;

    inOrt.forEach(function (x) {
      if (x.p.str > maxStr) maxStr = x.p.str;

      if (!str && street && String(x.k.street || "").trim().toLowerCase() === street) str = x.p.str;
    });

    if (!str) str = maxStr ? (street ? maxStr + 1 : maxStr) : 1;

    var used = {};
    var maxH = 0;

    inOrt.forEach(function (x) {
      if (x.p.str !== str) return;

      used[x.p.haus] = true;

      if (x.p.haus > maxH) maxH = x.p.haus;
    });

    var hn = parseInt(String(ctx.house || "").replace(/^\D+/, ""), 10);
    var haus = hn >= 1 && hn <= 9999 && !used[hn] ? hn : maxH + 1;

    if (ort > 99 || str > 999 || haus > 9999) return null;

    return fmtNr({ dex: true, ort: ort, str: str, haus: haus });
  }

  /* Einschub nach einem vorhandenen Kunden: gleiche Hausnummer, nächster freier Zusatz */
  function nextInsertNr(afterNr) {
    var base = parseNr(afterNr);

    if (!base) return null;

    var maxZus = base.zus;

    kunden.forEach(function (k) {
      var p = parseNr(k.nr);

      if (p && p.haus === base.haus && p.zus > maxZus) maxZus = p.zus;
    });

    if (maxZus >= 999) return null;

    return fmtNr({ haus: base.haus, zus: maxZus + 1 });
  }

  function checkNr(input, ownId, prog) {
    var p = parseNr(input);
    var want = prog || getProg();

    if (!p || (p.dex ? "dexheimer" : "hottgenroth") !== want) {
      return {
        error:
          want === "dexheimer"
            ? "Bitte eine Kundennummer im Dexheimer-Format eingeben: Ortschaft-Straße-Hausnummer, z. B. 02-001-0001."
            : "Bitte eine Kundennummer von 1.000 bis 9999.999 eingeben (drei Stellen nach dem Punkt, z. B. 2.001)."
      };
    }

    var nr = fmtNr(p);
    var dup = kunden.filter(function (k) {
      return k.nr === nr && k.id !== ownId;
    })[0];

    if (dup) {
      return {
        error: "Die Kundennummer " + nr + " ist schon vergeben (" + (dup.name || "ohne Namen") + ")."
      };
    }

    return { nr: nr };
  }

  /* ============================================================
     HILFSFUNKTIONEN
     ============================================================ */

  function streetLine(k) {
    return [k.street, k.house].filter(Boolean).join(" ");
  }

  function cityLine(k) {
    return [k.zip, k.city].filter(Boolean).join(" ");
  }

  function addressLine(k) {
    return [streetLine(k), cityLine(k)].filter(Boolean).join(", ");
  }

  /* Hausnummer natürlich sortieren: 2, 2a, 10, 10b */
  function houseCmp(a, b) {
    var ma = /^(\d+)\s*(.*)$/.exec(String(a || "").trim());
    var mb = /^(\d+)\s*(.*)$/.exec(String(b || "").trim());

    if (ma && mb) {
      var d = parseInt(ma[1], 10) - parseInt(mb[1], 10);

      return d || coll.compare(ma[2], mb[2]);
    }

    if (ma) return -1;
    if (mb) return 1;

    return coll.compare(a || "", b || "");
  }

  function emptyLast(a, b) {
    if (!a && b) return 1;
    if (a && !b) return -1;

    return coll.compare(a, b);
  }

  function custCmp(a, b) {
    return (
      emptyLast(a.city, b.city) ||
      emptyLast(a.street, b.street) ||
      houseCmp(a.house, b.house) ||
      coll.compare(a.name, b.name) ||
      nrSort(a) - nrSort(b)
    );
  }

  var NO_CITY = "(ohne Ort)";
  var NO_STREET = "(ohne Straße)";

  function cityOf(k) {
    return k.city || NO_CITY;
  }

  function streetOf(k) {
    return k.street || NO_STREET;
  }

  function matches(k, q) {
    var s = q.trim().toLowerCase();

    if (!s) return true;

    var hay = [k.name, k.street, k.house, k.city, k.zip, k.phone, k.email, k.nr, k.hint]
      .join(" ")
      .toLowerCase();

    if (hay.indexOf(s.replace(",", ".")) >= 0) return true;

    /* Nummernsuche: "2001" findet 2.001, "20" findet 20.000 */
    var digits = s.replace(/[^\d]/g, "");

    if (digits && /^[\d.,\s]+$/.test(s)) {
      var p = parseNr(k.nr);

      if (p && p.dex && (pad2(p.ort) + pad3(p.str) + String(p.haus).padStart(4, "0")).indexOf(digits) === 0) return true;

      if (p && !p.dex && (p.haus + pad3(p.zus)).indexOf(digits) === 0) return true;
    }

    return false;
  }

  function byId(id) {
    return (
      kunden.filter(function (k) {
        return k.id === id;
      })[0] || null
    );
  }

  /* ============================================================
     STYLES
     ============================================================ */

  var css = document.createElement("style");

  css.id = "kvStyle";
  css.textContent =
    ".kv-card{padding:22px}" +
    ".kv-head{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap;margin-bottom:16px}" +
    ".kv-head h2{margin:0 0 4px;font-size:1.3rem}" +
    ".kv-head p{margin:0;color:var(--muted);font-size:.9rem}" +
    ".kv-tools{display:flex;gap:8px;flex-wrap:wrap}" +
    ".kv-more{position:relative;flex:0 0 auto}" +
    ".kv-undo{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:12px;padding:10px 12px;border:1px solid var(--border);border-radius:12px;background:#f7f8f9;font-size:.84rem}" +
    ".kv-undo[hidden]{display:none}" +
    ".kv-undo div{display:flex;flex-direction:column;gap:2px;min-width:0}" +
    ".kv-undo small{color:var(--muted);font-size:.74rem}" +
    "@keyframes kvToastIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}" +
    ".kv-toast{position:fixed;left:12px;right:12px;bottom:24px;margin:0 auto;width:max-content;display:flex;align-items:center;gap:12px;max-width:min(560px,calc(100vw - 24px));box-sizing:border-box;background:#1f2a33;color:#fff;padding:10px 12px 10px 16px;border-radius:12px;z-index:10050;font-size:.9rem;box-shadow:0 8px 28px rgba(0,0,0,.28);animation:kvToastIn .22s ease-out}" +
    ".kv-toast button{flex:0 0 auto;border:0;border-radius:9px;padding:7px 12px;background:var(--gold);color:#1f2a33;font:inherit;font-weight:800;cursor:pointer;white-space:nowrap}" +
    "@media (prefers-reduced-motion:reduce){.kv-toast{animation:none}}" +
    ".kv-more>summary{list-style:none;cursor:pointer;display:inline-flex;align-items:center;gap:7px;white-space:nowrap}" +
    ".kv-more>summary::-webkit-details-marker{display:none}" +
    ".kv-more>summary::after{content:'\\25BE';font-size:.72rem;opacity:.7;transition:transform .2s ease}" +
    ".kv-more[open]>summary::after{transform:rotate(180deg)}" +
    ".kv-more .kv-tools{position:absolute;right:0;top:calc(100% + 6px);z-index:60;flex-direction:column;flex-wrap:nowrap;gap:2px;min-width:250px;padding:6px;background:#fff;border:1px solid var(--border);border-radius:12px;box-shadow:0 16px 36px rgba(15,20,25,.18)}" +
    ".kv-more .kv-tools .btn{display:flex;align-items:center;justify-content:flex-start;width:100%;text-align:left;background:transparent;font-weight:700;box-sizing:border-box;white-space:nowrap}" +
    ".kv-more .kv-tools .btn:hover{background:#f3f5f7;transform:none}" +
    ".kv-bar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px}" +
    ".kv-search{flex:1 1 230px;min-width:0;padding:12px;border:1px solid #d5dbe0;border-radius:10px;font-size:16px;background:#fff;color:var(--text);outline:none}" +
    ".kv-search:focus{border-color:var(--gold);box-shadow:0 0 0 3px rgba(199,154,66,.13)}" +
    ".kv-crumbs{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 12px}" +
    ".kv-crumb{border:0;background:#edf0f2;border-radius:999px;padding:8px 13px;font-weight:750;font-size:.86rem;color:var(--dark);cursor:pointer}" +
    ".kv-crumb.on{background:var(--dark);color:#fff}" +
    ".kv-sep{color:var(--muted)}" +
    ".kv-list{display:flex;flex-direction:column;gap:8px}" +
    ".kv-row{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;text-align:left;padding:12px 14px;min-height:54px;border:1px solid var(--border);border-left:4px solid var(--gold);border-radius:12px;background:#fff;color:var(--text);cursor:pointer;font:inherit}" +
    ".kv-row:hover,.kv-row:focus-visible{background:#fffaf0;outline:none}" +
    ".kv-prog{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 14px}" +
    ".kv-prog-l{font-size:.78rem;font-weight:800;color:var(--muted);text-transform:uppercase;letter-spacing:.05em;margin-right:2px}" +
    ".kv-progb{display:flex;align-items:center;justify-content:center;width:170px;border:1px solid #d5d9dd;background:#fff;border-radius:12px;padding:8px 14px;min-height:44px;font:inherit;color:var(--text);cursor:pointer;text-align:center}" +
    ".kv-progb strong{font-size:.95rem}" +
    ".kv-progb:hover{border-color:var(--gold)}" +
    "@media (max-width:600px){.kv-prog-l{flex:0 0 100%}.kv-progb{flex:1 1 0;width:auto;min-width:0}}" +
    ".kv-progb.on{background:var(--dark);border-color:var(--dark);color:#fff}" +
    ".kv-apt{display:inline-block;margin-left:8px;padding:1px 8px;border-radius:999px;background:#f1f3f5;color:#7a6a45;font-size:.72rem;font-weight:700;line-height:1.5;vertical-align:1px;cursor:pointer;white-space:nowrap}" +
    ".kv-apt:hover,.kv-apt:focus-visible{background:#f7ecd2;color:#4d3d17;outline:none}" +
    ".kv-popbg{position:fixed;inset:0;z-index:10000;background:rgba(20,25,30,.4);display:flex;align-items:center;justify-content:center;padding:16px}" +
    ".kv-pop{background:#fff;border-radius:16px;padding:14px 16px 16px;width:100%;max-width:350px;max-height:80vh;overflow:auto;box-shadow:0 12px 40px rgba(0,0,0,.28)}" +
    ".kv-pop-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px}" +
    ".kv-pop-head strong{font-size:.95rem;color:var(--text)}" +
    ".kv-pop-x{border:0;background:#f1f3f5;border-radius:50%;width:30px;height:30px;font:inherit;font-size:.95rem;line-height:1;color:#5c6670;cursor:pointer}" +
    ".kv-pop-it{padding:10px 0;border-top:1px solid #eceff1}" +
    ".kv-pop-it:first-of-type{border-top:0}" +
    ".kv-pop-when{font-weight:800;font-size:1.05rem}" +
    ".kv-pop-line{margin-top:3px;font-size:.88rem;color:var(--text)}" +
    ".kv-pop-line.m{color:var(--muted);font-size:.8rem}" +
    ".kv-main{min-width:0;display:block}" +
    ".kv-main strong{font-size:1rem}" +
    ".kv-hn{display:inline-block;min-width:3.2ch;margin-right:8px;font-weight:850}" +
    ".kv-sub{display:block;margin-top:2px;color:var(--muted);font-size:.8rem}" +
    ".kv-count{flex:0 0 auto;background:#f0f2f4;border-radius:999px;padding:4px 11px;font-weight:800;font-size:.8rem;color:var(--dark)}" +
    ".kv-nr{flex:0 0 auto;font-weight:800;font-size:.86rem;color:#7d5b20;white-space:nowrap}" +
    ".kv-empty{padding:20px;text-align:center;color:var(--muted);border:1px dashed var(--border);border-radius:12px}" +
    ".kv-foot{margin-top:12px;color:var(--muted);font-size:.8rem}" +
    ".kv-overlay{position:fixed;inset:0;z-index:10000;background:rgba(20,25,30,.55);display:flex;align-items:center;justify-content:center;padding:14px}" +
    ".kv-overlay.top{z-index:10001}" +
    ".kv-sheet{width:min(760px,100%);max-height:92vh;display:flex;flex-direction:column;background:#fff;border-radius:17px;box-shadow:0 20px 60px rgba(0,0,0,.28);padding:18px;overflow:hidden}" +
    ".kv-sheet-head{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px}" +
    ".kv-sheet-head h3{margin:0;font-size:1.15rem}" +
    ".kv-sheet-body{overflow:auto;min-height:0;-webkit-overflow-scrolling:touch}" +
    ".kv-form{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}" +
    ".kv-form .wide{grid-column:1 / -1}" +
    ".kv-form input,.kv-form select,.kv-form textarea{font-size:16px}" +
    ".kv-hint{margin:4px 0 0;color:var(--muted);font-size:.78rem}" +
    ".kv-wa{display:flex;align-items:center;gap:10px;font-weight:800;cursor:pointer}" +
    ".kv-wa input{width:22px;height:22px;flex:0 0 22px}" +
    ".kv-grpinfo{font-size:.86rem;font-weight:700;color:#7a5200;line-height:1.5}" +
    ".kv-grpinfo .btn{min-height:38px;padding:6px 12px;margin-top:6px}" +
    ".kv-grppick{margin:8px 0 4px;min-height:44px}" +
    ".kv-grpm{display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;margin:2px 0}" +
    ".kv-grpm .btn{min-height:30px;padding:2px 10px;margin:0}" +
    ".kv-chips{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}" +
    ".kv-chips .btn{min-height:38px;padding:6px 11px;font-size:.84rem}" +
    ".kv-cyc{display:flex;flex-direction:column;gap:10px}" +
    ".kv-pay{padding:10px 12px;border:1px solid var(--border);border-radius:12px;background:#f6faf6}" +
    ".kv-pay-chk{display:flex!important;align-items:center;gap:8px;font-weight:800;cursor:pointer}" +
    ".kv-pay-chk input{width:20px;height:20px}" +
    ".kv-pay-amt{margin-top:8px;max-width:200px}" +
    ".kv-pay-amt[hidden]{display:none}" +
    ".kv-cyc-l{font-size:.88rem;font-weight:700;white-space:nowrap}" +
    ".kv-cw{border:1px solid #e3e6e8;border-radius:12px;padding:10px}" +
    ".kv-cw-h{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}" +
    ".kv-cw [data-cbody]{margin-top:8px;display:flex;flex-direction:column;gap:6px}" +
    ".kv-wr{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:.84rem;color:#555}" +
    ".kv-wr>span:first-child{min-width:130px}" +
    ".kv-cw [hidden],.kv-wr[hidden]{display:none!important}" +
    ".kv-cyc select,.kv-cyc input{min-width:0;box-sizing:border-box;padding:8px;border:1px solid #d5dbe0;border-radius:10px;font:inherit;font-size:15px;background:#fff}" +
    ".kv-own-t{display:block;margin-bottom:8px}.kv-seg{display:grid;grid-template-columns:1fr 1fr;gap:8px}.kv-seg.drei{grid-template-columns:repeat(3,1fr)}" +
    ".kv-seg button{border:1.5px solid #d5dadf;background:#fff;border-radius:12px;padding:10px 12px;min-height:46px;text-align:left;font:inherit;color:inherit;cursor:pointer}.kv-seg.drei button{text-align:center;padding:10px 4px}.kv-seg button.on{border-color:#c79a42;background:#fbf0d6;box-shadow:inset 0 0 0 1px #c79a42}.kv-seg b{display:block;font-size:.92rem}.kv-seg span{display:block;font-size:.76rem;line-height:1.35;color:#5f6870;margin-top:2px}" +
    ".kv-own-grid{display:grid;grid-template-columns:minmax(0,1fr) 110px;gap:10px 12px;margin-top:14px}.kv-own-grid .w{grid-column:1/-1}.kv-own-po{display:grid;grid-template-columns:110px minmax(0,1fr);gap:12px}.kv-own-grid input,.kv-own-grid select{width:100%}" +
    ".kv-env{margin-top:12px;max-width:360px;background:#fff;border:1px solid #ddd3bb;border-radius:10px;padding:11px 15px;box-shadow:0 3px 10px rgba(60,45,20,.1);line-height:1.45}.kv-env small{display:block;color:#5f6870;font-weight:700;font-size:.74rem;margin-bottom:3px}" +
    ".kv-hintbox{padding:10px 12px;border:1px solid #ecd9a8;border-radius:12px;background:#fffaf0}" +
    ".kv-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:16px}" +
    ".kv-pickbtn{display:inline-flex;align-items:center;gap:8px}" +
    ".kv-chk{flex:0 0 24px;width:24px;height:24px;margin-right:12px;border:2px solid #b7bec5;border-radius:7px;background:#fff;position:relative}" +
    ".kv-chk.on{background:var(--gold);border-color:var(--gold)}" +
    ".kv-chk.on::after{content:'';position:absolute;left:7px;top:2px;width:6px;height:12px;border:solid #22272d;border-width:0 3px 3px 0;transform:rotate(45deg)}" +
    ".kv-row.sel{background:#fffaf0;border-color:var(--gold)}" +
    ".kv-multi-tools{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px}" +
    ".kv-multi-tools .btn{min-height:40px}" +
    ".kv-item{display:flex;flex-direction:column;gap:4px}" +
    ".kv-works{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 0 4px;padding:8px 10px;border:1px dashed var(--gold);border-radius:10px;background:#fffdf7}" +
    ".kv-works[hidden]{display:none}" +
    ".kv-chip{min-height:38px;padding:4px 12px;border:1px solid #c9ced2;border-radius:999px;background:#fff;font:inherit;font-size:.82rem;font-weight:700;color:var(--text);cursor:pointer}" +
    ".kv-chip.on{border-color:var(--gold);background:#fbf5e7}" +
    ".kv-chip.on::before{content:'✓ '}" +
    ".kv-wtext{flex:1 1 180px;min-width:0;padding:7px 10px;border:1px solid #c9ced2;border-radius:10px;font-size:16px}" +
    ".kv-wtext[hidden]{display:none}" +
    ".kv-quick{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 0 10px}" +
    ".kv-quick strong{font-size:.82rem;margin-right:2px}" +
    ".kv-travel{display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap;font-size:.8rem;font-weight:700;color:#4f5962}" +
    ".kv-travel input{width:58px;padding:6px;border:1px solid #c9ced2;border-radius:8px;font-size:16px;text-align:center}" +
    ".kv-wish{border:1px solid var(--border);border-radius:10px;padding:8px;margin-bottom:8px;background:#fbfbfc}" +
    ".kv-wd{display:flex;gap:4px;flex-wrap:wrap}" +
    ".kv-wdb{min-width:42px;min-height:40px;border:1px solid #c9ced2;border-radius:8px;background:#fff;font:inherit;font-weight:800;cursor:pointer}" +
    ".kv-wdb.on{background:var(--gold);border-color:var(--gold);color:#22272d}" +
    ".kv-wt{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:8px}" +
    ".kv-wt label{display:flex;align-items:center;gap:6px;font-size:.85rem;font-weight:700}" +
    ".kv-wt input{padding:6px 8px;border:1px solid #c9ced2;border-radius:8px;font-size:16px}" +
    ".kv-wrm{margin-left:auto;min-width:40px;min-height:38px;border:0;border-radius:8px;background:#fdecec;color:#a02f2f;font-weight:800;cursor:pointer}" +
    ".kv-sheet-foot{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px;padding-top:12px;border-top:1px solid var(--border)}" +
    ".kv-sheet-foot strong{font-size:.95rem}" +
    "@media (max-width:600px){.kv-head{flex-wrap:nowrap;align-items:center;margin-bottom:12px}.kv-head>div:first-child{min-width:0}.kv-more-l{display:none}.kv-head p{display:none}.kv-head h2{margin:0;font-size:1.15rem}.kv-wr>span:first-child{min-width:100%}.kv-card{padding:14px}.kv-form{grid-template-columns:1fr}.kv-overlay{padding:0;align-items:stretch}.kv-sheet{max-height:100vh;height:100%;border-radius:0}.kv-actions .btn{flex:1}}";

  document.head.appendChild(css);

  /* ============================================================
     LISTE (Ort -> Straße -> Hausnummer + Name) MIT SUCHE
     ============================================================ */

  var browsers = [];

  /* Offene Termine (vom Terminplaner geliefert): Kunden mit Termin bekommen einen dezenten „Termin“-Button */
  var aptFn = null, aptCache = null, aptDirty = false;
  function aptIndex() {
    if (aptCache) return aptCache;
    var byId = {}, byNr = {}, list = [];
    try { list = aptFn ? aptFn() || [] : []; } catch (e) { list = []; }
    list.forEach(function (a) {
      if (a.kid) (byId[a.kid] = byId[a.kid] || []).push(a);
      else if (a.knr) (byNr[a.knr] = byNr[a.knr] || []).push(a);
    });
    aptCache = { byId: byId, byNr: byNr };
    return aptCache;
  }
  function aptsOf(k) {
    var ix = aptIndex();
    return (ix.byId[k.id] || []).concat(k.nr && ix.byNr[k.nr] ? ix.byNr[k.nr] : []);
  }
  function aptsChanged() {
    aptCache = null;
    aptDirty = true;
    flushApts();
  }
  function flushApts() {
    var v = document.getElementById("kundenView");
    if (aptDirty && v && v.offsetParent !== null) {
      aptDirty = false;
      refreshAll();
    }
  }

  /* mode: "manage" (Kundenverwaltung) oder "pick" (Auswahl) */
  function mountBrowser(host, mode, onPick, opts) {
    var st = { q: "", ort: null, str: null };
    var multi = mode === "multi";
    var sel = (opts && opts.sel) || new Set();

    function changed() {
      if (opts && opts.onChange) opts.onChange();
    }

    /* Tätigkeit direkt bei der Auswahl (nur Mehrfachauswahl mit opts.work) */
    var wk = multi && opts && opts.work ? opts.work : null;

    function chipsHtml(id) {
      var w = wk.getWork(id);

      return (
        wk.types
          .map(function (t) {
            return '<button type="button" class="kv-chip' + (w[t.k] ? " on" : "") + '" data-kvw="' + t.k + '">' + E(t.l) + "</button>";
          })
          .join("") +
        '<input class="kv-wtext" type="text" maxlength="40" placeholder="Eigener Text, z. B. Feuerstättenschau" aria-label="Sonstige Arbeit" value="' +
        E(w.text || "") +
        '"' +
        (w.other ? "" : " hidden") +
        ">" +
        (wk.travel
          ? '<span class="kv-travel">🚗 Fahrt <input class="kv-tb" type="number" min="0" max="240" step="5" inputmode="numeric" placeholder="0" value="' +
            (w.tb || "") +
            '" aria-label="Fahrtzeit vorher in Minuten"> vor · <input class="kv-ta" type="number" min="0" max="240" step="5" inputmode="numeric" placeholder="0" value="' +
            (w.ta || "") +
            '" aria-label="Fahrtzeit nachher in Minuten"> nach (Min.)</span>'
          : "")
      );
    }

    function item(k, rowHtml) {
      if (!wk) return rowHtml;

      var on = sel.has(k.id);

      return (
        '<div class="kv-item" data-id="' + E(k.id) + '">' + rowHtml +
        '<div class="kv-works"' + (on ? "" : " hidden") + ">" + (on ? chipsHtml(k.id) : "") + "</div></div>"
      );
    }

    host.innerHTML =
      '<div class="kv-bar">' +
      '<input class="kv-search" type="search" placeholder="Suchen: Name oder Kundennummer" ' +
      'autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Kunden suchen">' +
      '<button type="button" class="btn btn-gold" data-kv="new">+ Neuer Kunde</button>' +
      "</div>" +
      (multi
        ? '<div class="kv-multi-tools">' +
          '<button type="button" class="btn btn-light" data-kv="selall">Alle angezeigten auswählen</button>' +
          '<button type="button" class="btn btn-light" data-kv="selnone">Auswahl leeren</button>' +
          "</div>"
        : "") +
      (wk
        ? '<div class="kv-quick"><strong>Tätigkeit für alle Ausgewählten:</strong>' +
          wk.types
            .filter(function (t) {
              return t.k !== "other";
            })
            .map(function (t) {
              return '<button type="button" class="kv-chip" data-kvq="' + t.k + '">' + E(t.l) + "</button>";
            })
            .join("") +
          '<button type="button" class="kv-chip" data-kvq="none">Zurücksetzen</button></div>'
        : "") +
      '<div class="kv-body"></div>';

    var input = host.querySelector(".kv-search");
    var body = host.querySelector(".kv-body");

    function crumbs() {
      var h = '<div class="kv-crumbs">';

      h +=
        '<button type="button" class="kv-crumb' +
        (st.ort == null ? " on" : "") +
        '" data-kv="up0">Alle Orte</button>';

      if (st.ort != null) {
        h +=
          '<span class="kv-sep">›</span><button type="button" class="kv-crumb' +
          (st.str == null ? " on" : "") +
          '" data-kv="up1">' +
          E(st.ort) +
          "</button>";
      }

      if (st.str != null) {
        h +=
          '<span class="kv-sep">›</span><button type="button" class="kv-crumb on" data-kv="up2">' +
          E(st.str) +
          "</button>";
      }

      return h + "</div>";
    }

    function groupRows(list, keyFn, attr) {
      var map = {};
      var chosen = {};
      var order = [];

      list.forEach(function (k) {
        var key = keyFn(k);

        if (!map[key]) {
          map[key] = 0;
          chosen[key] = 0;
          order.push(key);
        }

        map[key]++;

        if (multi && sel.has(k.id)) chosen[key]++;
      });

      return order
        .map(function (key) {
          return (
            '<button type="button" class="kv-row" data-kv="' +
            attr +
            '" data-v="' +
            E(key) +
            '"><span class="kv-main"><strong>' +
            E(key) +
            '</strong></span><span class="kv-count">' +
            (multi && chosen[key] ? chosen[key] + " von " + map[key] + " gewählt" : map[key] + (map[key] === 1 ? " Kunde" : " Kunden")) +
            "</span></button>"
          );
        })
        .join("");
    }

    function chk(k) {
      return multi ? '<span class="kv-chk' + (sel.has(k.id) ? " on" : "") + '"></span>' : "";
    }

    function aptTag(k) {
      if (mode !== "manage") return "";

      var l = aptsOf(k);

      if (!l.length) return "";

      return (
        ' <span class="kv-apt" role="button" tabindex="0" data-kv="apt" data-id="' + E(k.id) + '" title="Angemeldet – Termin ansehen">📅 ' +
        E(l[0].dateShort || l[0].date) + (l.length > 1 ? " +" + (l.length - 1) : "") + "</span>"
      );
    }

    function houseRow(k) {
      return item(k, houseButton(k));
    }

    function searchRow(k) {
      return item(k, searchButton(k));
    }

    function houseButton(k) {
      return (
        '<button type="button" class="kv-row' + (multi && sel.has(k.id) ? " sel" : "") + '" data-kv="cust" data-id="' +
        E(k.id) +
        '">' + chk(k) + '<span class="kv-main"><strong><span class="kv-hn">' +
        E(k.house || "–") +
        "</span>" +
        E(k.name || "(ohne Namen)") +
        (k.waReg ? " 💬" : "") +
        (k.mailReg ? " 📧" : "") +
        (k.group ? " 🏘" : "") +
        (ownerOf(k) ? " 📬" : "") +
        aptTag(k) +
        "</strong>" +
        (cityLine(k) ? '<span class="kv-sub">' + E(cityLine(k)) + "</span>" : "") +
        '</span><span class="kv-nr">Kd-Nr ' +
        E(k.nr) +
        "</span></button>"
      );
    }

    function searchButton(k) {
      return (
        '<button type="button" class="kv-row' + (multi && sel.has(k.id) ? " sel" : "") + '" data-kv="cust" data-id="' +
        E(k.id) +
        '">' + chk(k) + '<span class="kv-main"><strong>' +
        E(streetLine(k) || "(ohne Straße)") +
        "</strong> · " +
        E(k.name || "(ohne Namen)") +
        (k.waReg ? " 💬" : "") +
        (k.mailReg ? " 📧" : "") +
        (k.group ? " 🏘" : "") +
        (ownerOf(k) ? " 📬" : "") +
        aptTag(k) +
        '<span class="kv-sub">' +
        E(cityLine(k) || NO_CITY) +
        '</span></span><span class="kv-nr">Kd-Nr ' +
        E(k.nr) +
        "</span></button>"
      );
    }

    function shown() {
      var a = kunden.slice().sort(custCmp);

      if (mode !== "manage") return a;

      var pr = getProg();

      return a.filter(function (k) {
        return progOfNr(k.nr) === pr;
      });
    }

    function update() {
      var all = shown();
      var html = "";
      var q = st.q.trim();

      if (!all.length) {
        body.innerHTML =
          '<div class="kv-empty">' +
          (mode === "manage" ? "Noch keine Kunden im Programm " + PROGS[getProg()].name + " angelegt." : "Noch keine Kunden angelegt.") +
          "<br>Mit „+ Neuer Kunde“ den ersten Kunden anlegen.</div>";
        return;
      }

      if (q) {
        var found = all.filter(function (k) {
          return matches(k, q);
        });

        html =
          '<div class="kv-list">' +
          (found.length
            ? found.map(searchRow).join("")
            : '<div class="kv-empty">Kein Kunde gefunden.' + otherHit(q) + "</div>") +
          "</div>" +
          '<div class="kv-foot">' +
          found.length +
          " von " +
          all.length +
          " Kunden</div>";

        body.innerHTML = html;
        return;
      }

      /* Ebenen, die inzwischen leer sind, verlassen */
      if (
        st.ort != null &&
        !all.some(function (k) {
          return cityOf(k) === st.ort;
        })
      ) {
        st.ort = null;
        st.str = null;
      }

      if (
        st.str != null &&
        !all.some(function (k) {
          return cityOf(k) === st.ort && streetOf(k) === st.str;
        })
      ) {
        st.str = null;
      }

      if (st.ort == null) {
        html = crumbs() + '<div class="kv-list">' + groupRows(all, cityOf, "ort") + "</div>";
      } else if (st.str == null) {
        var inCity = all.filter(function (k) {
          return cityOf(k) === st.ort;
        });

        html =
          crumbs() + '<div class="kv-list">' + groupRows(inCity, streetOf, "str") + "</div>";
      } else {
        var inStreet = all.filter(function (k) {
          return cityOf(k) === st.ort && streetOf(k) === st.str;
        });

        html = crumbs() + '<div class="kv-list">' + inStreet.map(houseRow).join("") + "</div>";
      }

      html +=
        '<div class="kv-foot">' + all.length + (all.length === 1 ? " Kunde" : " Kunden") +
        (mode === "manage" ? " im Programm " + E(PROGS[getProg()].name) : " insgesamt") + "</div>";

      body.innerHTML = html;
    }

    /* Treffer im anderen Programm anzeigen (nur Verwaltung) */
    function otherHit(q) {
      if (mode !== "manage") return "";

      var pr = getProg();
      var other = pr === "dexheimer" ? "hottgenroth" : "dexheimer";
      var n = kunden.filter(function (k) {
        return progOfNr(k.nr) === other && matches(k, q);
      }).length;

      return n
        ? '<br><button type="button" class="btn btn-light" style="margin-top:8px" data-kv="swprog" data-v="' + other + '">' +
            n + (n === 1 ? " Treffer" : " Treffer") + " im Programm " + E(PROGS[other].name) + " ansehen</button>"
        : "";
    }

    /* Kunden der aktuellen Ansicht (Suchergebnis, Straße, Ort oder alle) */
    function visibleList() {
      var all = shown();
      var q = st.q.trim();

      if (q) {
        return all.filter(function (k) {
          return matches(k, q);
        });
      }

      return all.filter(function (k) {
        return (
          (st.ort == null || cityOf(k) === st.ort) &&
          (st.str == null || streetOf(k) === st.str)
        );
      });
    }

    input.addEventListener("input", function () {
      st.q = input.value;
      update();
    });

    host.addEventListener("click", function (e) {
      var t = e.target.closest("[data-kv]");

      if (!t || !host.contains(t)) return;

      var a = t.getAttribute("data-kv");

      if (a === "swprog") {
        setProg(t.getAttribute("data-v"));
        refreshAll();
        return;
      }

      if (a === "new") {
        openEditor(null, {
          onSaved: function (k) {
            if (mode === "pick" && onPick) onPick(k);

            if (multi) {
              sel.add(k.id);
              update();
              changed();
            }
          }
        });
      } else if (a === "apt") {
        showApts(byId(t.getAttribute("data-id")));
      } else if (a === "selall") {
        visibleList().forEach(function (k) {
          sel.add(k.id);
        });
        update();
        changed();
      } else if (a === "selnone") {
        sel.clear();
        update();
        changed();
      } else if (a === "up0") {
        st.ort = null;
        st.str = null;
        update();
      } else if (a === "up1") {
        st.str = null;
        update();
      } else if (a === "ort") {
        st.ort = t.getAttribute("data-v");
        st.str = null;
        update();
      } else if (a === "str") {
        st.str = t.getAttribute("data-v");
        update();
      } else if (a === "cust") {
        var k = byId(t.getAttribute("data-id"));

        if (!k) return;

        if (multi) {
          if (sel.has(k.id)) sel.delete(k.id);
          else sel.add(k.id);

          t.classList.toggle("sel", sel.has(k.id));

          var box = t.querySelector(".kv-chk");

          if (box) box.classList.toggle("on", sel.has(k.id));

          if (wk) {
            var itemEl = t.closest(".kv-item");
            var wEl = itemEl && itemEl.querySelector(".kv-works");

            if (wEl) {
              if (sel.has(k.id)) {
                wEl.innerHTML = chipsHtml(k.id);
                wEl.hidden = false;
              } else {
                wEl.hidden = true;
                wEl.innerHTML = "";
              }
            }
          }

          changed();
        } else if (mode === "pick") {
          if (onPick) onPick(k);
        } else {
          openEditor(k, {});
        }
      }
    });

    host.addEventListener("keydown", function (e) {
      var ap = e.target.closest && e.target.closest('[data-kv="apt"]');

      if (ap && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        e.stopPropagation();
        showApts(byId(ap.getAttribute("data-id")));
      }
    });

    if (wk) {
      host.addEventListener("click", function (e) {
        var c = e.target.closest("[data-kvw]");

        if (c) {
          var itemEl = c.closest(".kv-item");
          var w = wk.getWork(itemEl.getAttribute("data-id"));
          var key = c.getAttribute("data-kvw");

          w[key] = !w[key];
          c.classList.toggle("on", !!w[key]);

          if (key === "other") {
            var inp = itemEl.querySelector(".kv-wtext");

            inp.hidden = !w.other;

            if (w.other) inp.focus();
          }

          changed();
          return;
        }

        var q = e.target.closest("[data-kvq]");

        if (q) {
          var kind = q.getAttribute("data-kvq");
          var scroller = host.closest(".kv-sheet-body");
          var top = scroller ? scroller.scrollTop : 0;

          sel.forEach(function (id) {
            var w2 = wk.getWork(id);

            if (kind === "none") {
              wk.types.forEach(function (t) {
                w2[t.k] = false;
              });
              w2.text = "";
            } else {
              w2[kind] = true;
            }
          });

          update();

          if (scroller) scroller.scrollTop = top;

          changed();
        }
      });

      host.addEventListener("input", function (e) {
        var inp = e.target.closest(".kv-wtext");

        if (!inp) return;

        wk.getWork(inp.closest(".kv-item").getAttribute("data-id")).text = inp.value;
      });

      host.addEventListener("input", function (e) {
        var tin = e.target.closest(".kv-tb, .kv-ta");

        if (!tin) return;

        var w3 = wk.getWork(tin.closest(".kv-item").getAttribute("data-id"));

        w3[tin.classList.contains("kv-tb") ? "tb" : "ta"] = Math.max(0, Math.min(240, Math.round(Number(tin.value) || 0)));
      });
    }

    var api = { update: update, host: host };

    browsers.push(api);
    update();

    return api;
  }

  function refreshAll() {
    browsers = browsers.filter(function (b) {
      return document.body.contains(b.host);
    });

    browsers.forEach(function (b) {
      b.update();
    });

    if (typeof renderProg === "function") renderProg();
  }

  /* ============================================================
     KUNDE ANLEGEN / BEARBEITEN
     ============================================================ */

  function openEditor(k, opts) {
    var isNew = !k;
    var ov = document.createElement("div");

    ov.className = "kv-overlay top";

    var formProg = k ? progOfNr(k.nr) : getProg();
    var dexForm = formProg === "dexheimer";

    var insertOptions = kunden
      .filter(function (c) {
        return progOfNr(c.nr) === "hottgenroth";
      })
      .sort(function (a, b) {
        return nrSort(a) - nrSort(b);
      })
      .map(function (c) {
        return (
          '<option value="' +
          E(c.nr) +
          '">' +
          E(c.nr + " · " + (c.name || "ohne Namen") + (c.street ? " (" + streetLine(c) + ")" : "")) +
          "</option>"
        );
      })
      .join("");

    ov.innerHTML =
      '<div class="kv-sheet" role="dialog" aria-modal="true">' +
      '<div class="kv-sheet-head"><h3>' +
      (isNew ? "Neuer Kunde" : "Kunde bearbeiten") +
      "</h3>" +
      (!isNew && window.SPFotos && window.SPFotos.on() ? '<button type="button" class="btn btn-light" data-x="fotos" style="margin-left:auto">📷 Fotos<span id="kvFotoN">' + (window.SPFotos.count(k.id) ? " (" + window.SPFotos.count(k.id) + ")" : "") + "</span></button>" : "") +
      '<button type="button" class="btn btn-light" data-x="close">Schließen</button></div>' +
      '<div class="kv-sheet-body"><div class="kv-form">' +
      '<div class="field"><label for="kvNr">Kundennummer</label>' +
      '<input id="kvNr" type="text" inputmode="' + (dexForm ? "text" : "decimal") + '" autocomplete="off">' +
      '<p class="kv-hint">' +
      (dexForm
        ? "Dexheimer: Ortschaft-Straße-Hausnummer, z. B. 02-001-0001"
        : "Format 1.000 bis 9999.999") +
      "</p></div>" +
      (isNew && !dexForm
        ? '<div class="field"><label for="kvIns">Einschub nach Kunde</label>' +
          '<select id="kvIns"><option value="">– nein, neuer Kunde am Ende –</option>' +
          insertOptions +
          '</select><p class="kv-hint">Z. B. nach 2.000 wird 2.001 vergeben.</p></div>'
        : "<div></div>") +
      '<div class="field wide"><label for="kvName" id="kvNameL">Name (Eigentümer)</label>' +
      '<input id="kvName" type="text" placeholder="Vor- und Nachname" autocomplete="off"></div>' +
      '<div class="field"><label for="kvAnrede">Anrede</label><select id="kvAnrede">' +
      ANREDEN.map(function (a) { return '<option value="' + a[0] + '">' + E(a[1]) + "</option>"; }).join("") +
      "</select></div>" +
      '<div class="field"><label for="kvNach">Nachname für die Anrede</label><input id="kvNach" type="text" autocomplete="off" maxlength="60"></div>' +
      '<div class="field wide"><p class="kv-hint" id="kvAnredePrev" style="margin-top:-4px"></p></div>' +
      '<div class="field"><label for="kvStreet">Straße</label><input id="kvStreet" type="text" autocomplete="off"></div>' +
      '<div class="field"><label for="kvHouse">Hausnummer</label><input id="kvHouse" type="text" autocomplete="off"></div>' +
      '<div class="field"><label for="kvZip">PLZ</label><input id="kvZip" type="text" inputmode="numeric" autocomplete="off"></div>' +
      '<div class="field"><label for="kvCity">Ort</label><input id="kvCity" type="text" autocomplete="off"></div>' +
      '<div class="field wide kv-hintbox" id="kvOwnSec"><strong class="kv-own-t">Wo wohnt der Eigentümer?</strong>' +
      '<div class="kv-seg" role="group" aria-label="Wo wohnt der Eigentümer?"><button type="button" data-own="0"><b>🏠 Im Haus</b><span>Post geht an die Adresse oben</span></button><button type="button" data-own="1"><b>📬 Woanders</b><span>Post geht an eine andere Adresse</span></button></div>' +
      '<div id="kvOwnBox" hidden><div class="kv-own-grid">' +
      '<div class="w"><label for="kvOwnName">Name des Eigentümers</label><input id="kvOwnName" type="text" autocomplete="off"></div>' +
      '<div class="w" id="kvOwnAnrW"><label for="kvOwnAnr">Anrede</label><select id="kvOwnAnr">' +
      ANREDEN.map(function (a) { return '<option value="' + a[0] + '">' + E(a[1]) + "</option>"; }).join("") + "</select></div>" +
      '<div><label for="kvOwnStreet">Straße</label><input id="kvOwnStreet" type="text" autocomplete="off"></div>' +
      '<div><label for="kvOwnHouse">Nr.</label><input id="kvOwnHouse" type="text" autocomplete="off"></div>' +
      '<div class="w kv-own-po"><div><label for="kvOwnZip">PLZ</label><input id="kvOwnZip" type="text" inputmode="numeric" autocomplete="off"></div>' +
      '<div><label for="kvOwnCity">Ort</label><input id="kvOwnCity" type="text" autocomplete="off"></div></div></div>' +
      '<label style="margin-top:12px">So meldest du ihn an</label><div class="kv-seg drei" role="group" aria-label="So meldest du ihn an"><button type="button" data-ownvia="brief"><b>✉️ Brief</b></button><button type="button" data-ownvia="karte"><b>📮 Postkarte</b></button><button type="button" data-ownvia=""><b>🖨 Zettel</b></button></div>' +
      '<p class="kv-hint" id="kvOwnVia"></p>' +
      '<div class="kv-env"><small>So steht es auf dem Umschlag</small><div id="kvOwnPrev"></div></div><p class="kv-hint" id="kvOwnInfo"></p></div></div>' +
      '<div class="field wide"><label for="kvPhone">Telefon</label><input id="kvPhone" type="text" inputmode="tel" autocomplete="off"></div>' +
      '<div class="field wide"><label for="kvEmail">E-Mail</label><input id="kvEmail" type="email" inputmode="email" autocomplete="off" placeholder="name@beispiel.de"></div>' +
      '<div class="field wide kv-hintbox"><label class="kv-wa"><input type="checkbox" id="kvWa"><span>💬 Anmeldung immer per WhatsApp (statt Zettel)</span></label>' +
      '<label class="kv-wa" style="margin-top:8px"><input type="checkbox" id="kvMail"><span>📧 Anmeldung immer per E-Mail (statt Zettel)</span></label>' +
      '<p class="kv-hint">Termine dieses Kunden kommen nicht in den Druckpool, sondern in den WhatsApp- bzw. Mail-Pool. Dafür oben die Handynummer bzw. die E-Mail-Adresse eintragen.</p>' +
      '<label for="kvPost" style="margin-top:12px">✉️ Auf Papier anmelden mit</label><select id="kvPost"><option value="">Zettel zum Einwerfen</option><option value="karte">📮 Postkarte</option><option value="brief">✉️ Brief</option></select>' +
      '<p class="kv-hint">Karten und Briefe gehen an die Adresse des Kunden. Wohnt der Eigentümer woanders, stell das oben unter „Wo wohnt der Eigentümer?“ ein.</p></div>' +
      '<div class="field wide kv-hintbox"><label for="kvGroup">🏘 Gruppe – mehrere Häuser desselben Kunden</label>' +
      '<input id="kvGroup" type="text" list="kvGroupList" maxlength="60" autocomplete="off" placeholder="z. B. Müller Hof (bei allen Häusern gleich eintragen)">' +
      '<datalist id="kvGroupList"></datalist>' +
      '<p class="kv-hint">Häuser mit gleichem Gruppennamen werden am selben Tag direkt hintereinander eingeplant und zusammen angemeldet (ein Zettel / eine Nachricht).</p>' +
      '<button type="button" class="btn btn-gold kv-grppick" data-x="grppick">👥 Kunden für die Gruppe auswählen</button>' +
      '<div id="kvGroupInfo" class="kv-grpinfo"></div></div>' +
      '<div class="field wide kv-hintbox"><label for="kvHint">💡 Hinweise für unterwegs <span class="kv-hint" style="font-weight:600">(nur für dich – erscheinen im Kalender und in der Tagesübersicht, nie auf dem Zettel)</span></label>' +
      '<div class="kv-chips" id="kvHintChips">' +
      '<button type="button" class="btn btn-light" data-chip="🔑 Schlüssel: ">🔑 Schlüssel</button>' +
      '<button type="button" class="btn btn-light" data-chip="🐕 Hund vorhanden">🐕 Hund</button>' +
      '<button type="button" class="btn btn-light" data-chip="📞 Vorher anrufen">📞 Vorher anrufen</button>' +
      '<button type="button" class="btn btn-light" data-chip="🪜 Dachausstieg schwierig">🪜 Dachausstieg</button>' +
      '<button type="button" class="btn btn-light" data-chip="🔔 Klingel defekt – bitte anrufen">🔔 Klingel defekt</button></div>' +
      '<textarea id="kvHint" rows="3" placeholder="z. B. Schlüssel beim Nachbarn Nr. 12, Hund im Garten, Zugang über Hof …"></textarea></div>' +
      '<div class="field wide"><label for="kvNotes">Besonderheiten <span class="kv-hint" style="font-weight:600">(erscheinen als „Hinweis“ auf dem Anmeldezettel für den Kunden)</span></label>' +
      '<textarea id="kvNotes" rows="2" placeholder="Nur Dinge, die der Kunde auf dem Zettel lesen soll"></textarea></div>' +
      '<div class="field wide kv-pay"><label class="kv-pay-chk"><input type="checkbox" id="kvPay"> <span>💶 Zahlt direkt vor Ort</span></label>' +
      '<div class="kv-pay-amt" id="kvPayWrap" hidden><label for="kvPayAmt">Betrag (€)</label><input id="kvPayAmt" inputmode="decimal" placeholder="z. B. 45,00" autocomplete="off"></div>' +
      '<p class="kv-hint" style="margin:6px 0 0">Steht freundlich formuliert auf dem Anmeldezettel und in der WhatsApp-Nachricht – mit Betrag, wenn eingetragen. Wird in neue Termine übernommen.</p></div>' +
      '<div class="field wide"><label>Wunschzeiten (wann ist der Kunde am besten erreichbar?)</label>' +
      '<div id="kvWishes"></div>' +
      '<button type="button" class="btn btn-light" data-x="wish" style="margin-top:6px">＋ Wunschzeit hinzufügen</button>' +
      '<p class="kv-hint">z. B. Freitag ab 14:00 Uhr. Bei der automatischen Terminvergabe wird der Kunde nur dann eingeplant.</p></div>' +
      '<div class="field wide"><label>Standort (für die Routenplanung)</label>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<input id="kvLat" type="text" inputmode="decimal" placeholder="Breite, z. B. 50.5870" autocomplete="off" style="flex:1 1 140px">' +
      '<input id="kvLon" type="text" inputmode="decimal" placeholder="Länge, z. B. 8.6781" autocomplete="off" style="flex:1 1 140px"></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">' +
      '<button type="button" class="btn btn-light" data-x="gps">📍 Aktuellen Standort übernehmen</button>' +
      '<button type="button" class="btn btn-light" data-x="geo">🔎 Adresse online suchen</button></div>' +
      '<p class="kv-hint" id="kvLocInfo">Aktuellen Standort übernehmen, wenn du vor dem Haus stehst – oder die Adresse über OpenStreetMap suchen (Internet nötig, die Adresse wird dabei an OpenStreetMap gesendet).</p></div>' +
      '<div class="field"><label for="kvTb">Standard-Fahrtzeit vorher (Min.)</label><input id="kvTb" type="number" min="0" max="240" step="5" inputmode="numeric" placeholder="0"></div>' +
      '<div class="field"><label for="kvTa">Standard-Fahrtzeit nachher (Min.)</label><input id="kvTa" type="number" min="0" max="240" step="5" inputmode="numeric" placeholder="0"></div>' +
      '<div class="field wide"><label>🔁 Intervalle <span class="kv-hint" style="font-weight:600">(daraus entsteht die Liste „Fällig“ unter Aufgaben)</span></label>' +
      '<div class="kv-cyc">' + cycFormHtml(true) + "</div>" +
      '<p class="kv-hint">„Zuletzt gemacht am“ nur eintragen, wenn es vor der App war – erledigte Termine in der App zählen automatisch mit. Für einen ganzen Ort gleichzeitig: Kundenverwaltung → „Intervalle für Ort“.</p></div>' +
      '<div class="field wide"><label for="kvBoss">Bemerkung für den Chef (nur im Chef-Ausdruck)</label>' +
      '<textarea id="kvBoss" rows="2" placeholder="z. B. zahlt immer bar, Rechnung immer per Post …"></textarea></div>' +
      "</div>" +
      '<div class="kv-actions">' +
      '<button type="button" class="btn btn-light" data-x="close">Abbrechen</button>' +
      (isNew ? "" : '<button type="button" class="btn btn-danger" data-x="del">Löschen</button>') +
      '<button type="button" class="btn btn-primary" data-x="save">Speichern</button>' +
      "</div></div></div>";

    document.body.appendChild(ov);

    function f(id) {
      return ov.querySelector("#" + id);
    }

    f("kvNr").value = k ? k.nr : (dexForm ? nextDexNr({}) : nextMainNr()) || "";

    /* Dexheimer: Nummer-Vorschlag folgt Ort / Straße / Hausnummer, solange die Nummer nicht von Hand geändert wurde */
    if (isNew && dexForm) {
      var nrTouched = false;

      f("kvNr").addEventListener("input", function () {
        nrTouched = true;
      });

      ["kvCity", "kvStreet", "kvHouse"].forEach(function (id) {
        f(id).addEventListener("input", function () {
          if (nrTouched) return;

          var sug = nextDexNr({ city: f("kvCity").value, street: f("kvStreet").value, house: f("kvHouse").value });

          if (sug) f("kvNr").value = sug;
        });
      });
    }
    f("kvName").value = k ? k.name : "";
    f("kvAnrede").value = k ? k.anrede || "" : "";
    f("kvNach").value = k ? k.nachname || "" : "";
    var anredePrev = function () {
      var t = { name: f("kvName").value, anrede: f("kvAnrede").value, nachname: f("kvNach").value };
      var g = splitName(t.name);
      f("kvNach").placeholder = g.last ? "aus dem Namen: " + g.last : "z. B. Müller";
      var auto = !t.anrede && g.key ? " (erkannt: " + ANREDEN[ANREDE_KEYS.indexOf(g.key)][1] + ")" : "";
      f("kvAnredePrev").innerHTML = "So wird angeschrieben" + E(auto) + ": WhatsApp/SMS „<strong>" + E(salutation(t, "msg")) + "</strong>“ · E-Mail „<strong>" + E(salutation(t, "mail")) + "</strong>“";
    };
    ["kvName", "kvAnrede", "kvNach"].forEach(function (id) { f(id).oninput = anredePrev; f(id).onchange = anredePrev; });
    anredePrev();
    f("kvStreet").value = k ? k.street : "";
    f("kvHouse").value = k ? k.house : "";
    f("kvZip").value = k ? k.zip : "";
    f("kvCity").value = k ? k.city : "";
    f("kvPhone").value = k ? k.phone : "";
    f("kvWa").checked = !!(k && k.waReg);
    f("kvEmail").value = k ? k.email || "" : "";
    f("kvMail").checked = !!(k && k.mailReg);
    ov._mailTouched = false;
    ov._mailWasEmpty = !(k && k.email);
    if (!ov._regBound) {
      ov._regBound = true;
      /* Neue E-Mail-Adresse eingetragen → „per E-Mail anmelden“ vorschlagen (kann wieder abgehakt werden) */
      f("kvEmail").addEventListener("input", function () {
        if (ov._mailWasEmpty && !ov._mailTouched && !f("kvWa").checked) f("kvMail").checked = /@.+\./.test(f("kvEmail").value);
      });
      /* WhatsApp oder E-Mail – nur eins von beiden */
      f("kvWa").addEventListener("change", function () { ov._mailTouched = true; if (f("kvWa").checked) f("kvMail").checked = false; });
      f("kvMail").addEventListener("change", function () {
        ov._mailTouched = true;
        if (f("kvMail").checked) {
          f("kvWa").checked = false;
          if (!f("kvEmail").value.trim()) f("kvEmail").focus();
        }
      });
    }
    f("kvGroup").value = k ? k.group || "" : "";

    /* groupSel = die ANDEREN Häuser dieser Gruppe (ids); groupManual = per Hand gewählt (dann nicht mehr automatisch aus dem Namen gefüllt) */
    var me = k ? k.id : "",
      groupSel = [],
      groupSug = [],
      groupManual = false;

    f("kvGroupList").innerHTML = groupNames()
      .map(function (g) {
        return '<option value="' + E(g) + '"></option>';
      })
      .join("");

    function addrText(x) {
      return E(
        x.name + ", " + ([[x.street, x.house].filter(Boolean).join(" "), x.city].filter(Boolean).join(", ") || "ohne Adresse")
      );
    }

    function loadGroup() {
      groupSel = groupMembers(f("kvGroup").value.trim())
        .filter(function (x) {
          return x.id !== me;
        })
        .map(function (x) {
          return x.id;
        });
    }

    function byId(id) {
      return kunden.filter(function (x) {
        return x.id === id;
      })[0];
    }

    function groupInfo() {
      var g = f("kvGroup").value.trim(),
        nm = f("kvName").value.trim().toLowerCase(),
        html = "";

      if (g || groupSel.length) {
        html += groupSel.length
          ? "🏘 Häuser in dieser Gruppe (zusammen auf einem Zettel):<br>" +
            groupSel
              .map(function (id) {
                var x = byId(id);

                return x
                  ? '• <span class="kv-grpm">' +
                      addrText(x) +
                      ' <button type="button" class="btn btn-light" data-x="grpdel" data-id="' +
                      E(id) +
                      '" aria-label="Aus Gruppe entfernen">✕</button></span>'
                  : "";
              })
              .join("<br>")
          : "Noch kein weiteres Haus in dieser Gruppe.";
      }

      groupSug = nm
        ? kunden.filter(function (x) {
            return x.id !== me && x.name.trim().toLowerCase() === nm && groupSel.indexOf(x.id) < 0;
          })
        : [];

      if (groupSug.length) {
        html +=
          (html ? "<br>" : "") +
          "Gleicher Name gefunden: " +
          groupSug.map(addrText).join(" · ") +
          '<br><button type="button" class="btn btn-light" data-x="grpsug">🏘 Zur Gruppe hinzufügen</button>';
      }

      f("kvGroupInfo").innerHTML = html;
    }

    loadGroup();

    ov.addEventListener("input", function (e) {
      if (e.target.id === "kvGroup" && !groupManual) loadGroup();
      if (e.target.id === "kvGroup" || e.target.id === "kvName") groupInfo();
    });
    groupInfo();
    f("kvPost").value = (k && k.postReg) || "";
    /* Eigentümer wohnt woanders: eigene Felder mit Vorschau der Anschrift */
    var own = k ? ownerFields(k) : ownerFields({}), ownOn = !!(own.ownerName || own.ownerAddr), ownAuto = false;
    [["kvOwnName", "ownerName"], ["kvOwnAnr", "ownerAnrede"], ["kvOwnStreet", "ownerStreet"], ["kvOwnHouse", "ownerHouse"], ["kvOwnZip", "ownerZip"], ["kvOwnCity", "ownerCity"]].forEach(function (x) { f(x[0]).value = own[x[1]]; });
    function ownRec() {
      if (!ownOn) return ownerFields({});
      return ownerFields({ ownerName: f("kvOwnName").value, ownerAnrede: f("kvOwnAnr").value, ownerStreet: f("kvOwnStreet").value, ownerHouse: f("kvOwnHouse").value, ownerZip: f("kvOwnZip").value, ownerCity: f("kvOwnCity").value });
    }
    function ownPaint() {
      var via = f("kvPost").value, nm = f("kvName").value.trim(), on = f("kvOwnName").value.trim();
      ov.querySelectorAll("[data-own]").forEach(function (b) { var s = (b.getAttribute("data-own") === "1") === ownOn; b.classList.toggle("on", s); b.setAttribute("aria-pressed", s); });
      ov.querySelectorAll("[data-ownvia]").forEach(function (b) { var s = b.getAttribute("data-ownvia") === via; b.classList.toggle("on", s); b.setAttribute("aria-pressed", s); });
      f("kvOwnBox").hidden = !ownOn;
      f("kvNameL").textContent = ownOn ? "Name am Haus (Bewohner oder Eigentümer)" : "Name (Eigentümer)";
      f("kvOwnName").placeholder = nm ? "leer lassen, wenn es " + nm + " ist" : "Vor- und Nachname";
      f("kvOwnAnrW").hidden = !on;
      if (!ownOn) return;
      var rec = Object.assign({ name: nm, anrede: f("kvAnrede").value, nachname: f("kvNach").value, street: f("kvStreet").value, house: f("kvHouse").value, zip: f("kvZip").value, city: f("kvCity").value }, ownRec());
      var to = window.SPPost ? window.SPPost.recipient(rec, rec) : { lines: [], ok: true }, o = ownerOf(rec);
      f("kvOwnPrev").innerHTML = to.lines.map(E).join("<br>") || "…";
      f("kvOwnVia").textContent = via ? "" : "Der Zettel wird am Haus eingeworfen. Der Eigentümer bekommt ihn also nicht direkt.";
      f("kvOwnInfo").innerHTML = (to.ok ? "" : '<strong style="color:#b3261e">Es fehlt noch etwas: Straße, PLZ und Ort eintragen.</strong><br>') +
        "Im Brief steht als Termin-Adresse: <strong>" + E([streetLine(rec), cityLine(rec)].filter(Boolean).join(", ") || "Adresse oben") + "</strong>" + (o && !o.same && nm ? " (Bewohner: " + E(nm) + ")" : "");
    }
    ov.addEventListener("click", function (e) {
      var b = e.target.closest("[data-own],[data-ownvia]");
      if (!b) return;
      if (b.hasAttribute("data-ownvia")) { f("kvPost").value = b.getAttribute("data-ownvia"); ownAuto = false; ownPaint(); return; }
      ownOn = b.getAttribute("data-own") === "1";
      /* ein Zettel am Haus erreicht ihn nicht: Brief vorschlagen */
      if (ownOn && !f("kvPost").value && !f("kvWa").checked && !f("kvMail").checked) { f("kvPost").value = "brief"; ownAuto = true; }
      else if (!ownOn && ownAuto) { f("kvPost").value = ""; ownAuto = false; }
      ownPaint();
      if (ownOn && !f("kvOwnStreet").value) f("kvOwnName").focus();
    });
    ["input", "change"].forEach(function (t) { ov.addEventListener(t, function (e) { if (/^kv(Own\w+|Name|Anrede|Nach|Street|House|Zip|City|Post)$/.test(e.target.id || "")) { if (e.target.id === "kvPost") ownAuto = false; ownPaint(); } }); });
    ownPaint();
    f("kvNotes").value = k ? k.notes : "";
    f("kvPay").checked = !!(k && k.payDirect);
    f("kvPayAmt").value = k && k.payAmount ? String(k.payAmount.toFixed(2)).replace(".", ",") : "";
    f("kvPayWrap").hidden = !(k && k.payDirect);
    if (!ov._payBound) {
      ov._payBound = true;
      f("kvPay").addEventListener("change", function () {
        f("kvPayWrap").hidden = !f("kvPay").checked;
        if (f("kvPay").checked) f("kvPayAmt").focus();
      });
    }
    f("kvHint").value = k ? k.hint || "" : "";
    f("kvBoss").value = k ? k.bossNote || "" : "";
    fillCyc(ov, k);
    /* Wunschzeiten: im Editor "" statt 00:00 / 23:59 anzeigen (offen) */
    var wishes = cleanWishes(k && k.wishes).map(function (r) {
      return { days: r.days.slice(), from: r.from === "00:00" ? "" : r.from, to: r.to === "23:59" ? "" : r.to };
    });

    function renderWishes() {
      f("kvWishes").innerHTML = wishes
        .map(function (r, i) {
          return (
            '<div class="kv-wish" data-i="' + i + '"><div class="kv-wd">' +
            WD_ORDER.map(function (d) {
              return '<button type="button" class="kv-wdb' + (r.days.indexOf(d) >= 0 ? " on" : "") + '" data-wd="' + d + '">' + WD_NAME[d] + "</button>";
            }).join("") +
            '</div><div class="kv-wt"><label>ab <input type="time" class="kv-wf" value="' + E(r.from) + '"></label>' +
            '<label>bis <input type="time" class="kv-wto" value="' + E(r.to) + '"></label>' +
            '<button type="button" class="kv-wrm" data-wrm="1" aria-label="Wunschzeit entfernen">✕</button></div></div>'
          );
        })
        .join("");
    }

    renderWishes();

    f("kvWishes").addEventListener("click", function (e) {
      var row = e.target.closest(".kv-wish");

      if (!row) return;

      var r = wishes[+row.getAttribute("data-i")];
      var wd = e.target.closest("[data-wd]");

      if (wd) {
        var d = +wd.getAttribute("data-wd");
        var at = r.days.indexOf(d);

        if (at >= 0) r.days.splice(at, 1);
        else r.days.push(d);

        wd.classList.toggle("on", at < 0);
      } else if (e.target.closest("[data-wrm]")) {
        wishes.splice(+row.getAttribute("data-i"), 1);
        renderWishes();
      }
    });

    f("kvWishes").addEventListener("input", function (e) {
      var row = e.target.closest(".kv-wish");

      if (!row) return;

      var r = wishes[+row.getAttribute("data-i")];

      if (e.target.classList.contains("kv-wf")) r.from = e.target.value;
      if (e.target.classList.contains("kv-wto")) r.to = e.target.value;
    });

    f("kvLat").value = k && k.lat !== null && k.lat !== undefined ? k.lat : "";
    f("kvLon").value = k && k.lon !== null && k.lon !== undefined ? k.lon : "";
    f("kvTb").value = k && k.travelBefore ? k.travelBefore : "";
    f("kvTa").value = k && k.travelAfter ? k.travelAfter : "";

    function close() {
      document.removeEventListener("keydown", onKey, true);
      ov.remove();
    }

    function onKey(e) {
      var tops = document.querySelectorAll(".kv-overlay.top");

      if (tops.length && tops[tops.length - 1] !== ov) return;   // darüber liegt die Kundenauswahl: dort schließen

      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    }

    document.addEventListener("keydown", onKey, true);

    if (isNew && f("kvIns")) {
      f("kvIns").addEventListener("change", function () {
        var v = f("kvIns").value;
        var nr = v ? nextInsertNr(v) : nextMainNr();

        if (!nr) {
          alert(
            v
              ? "Für diese Kundennummer sind keine Zwischennummern mehr frei."
              : "Es ist keine freie Kundennummer mehr vorhanden."
          );
          return;
        }

        f("kvNr").value = nr;
      });
    }

    ov.addEventListener("click", function (e) {
      if (e.target.closest('[data-x="grpsug"]')) {
        if (!f("kvGroup").value.trim()) f("kvGroup").value = f("kvName").value.trim();
        groupManual = true;
        groupSel = groupSel.concat(
          groupSug.map(function (x) {
            return x.id;
          })
        );
        groupInfo();
        return;
      }

      var gdel = e.target.closest('[data-x="grpdel"]');

      if (gdel) {
        groupManual = true;
        groupSel = groupSel.filter(function (id) {
          return id !== gdel.getAttribute("data-id");
        });
        groupInfo();
        return;
      }

      if (e.target.closest('[data-x="grppick"]')) {
        if (!f("kvGroup").value.trim()) f("kvGroup").value = f("kvName").value.trim() || "Gruppe";
        pickMany(
          function (chosen) {
            groupManual = true;
            groupSel = chosen
              .map(function (x) {
                return x.id;
              })
              .filter(function (id) {
                return id !== me;
              });
            groupInfo();
          },
          groupSel,
          null,
          true
        );
        return;
      }

      var chip = e.target.closest("[data-chip]");

      if (chip) {
        var hf = f("kvHint"),
          add = chip.getAttribute("data-chip"),
          cur = hf.value.replace(/\s+$/, "");

        hf.value = cur ? cur + "\n" + add : add;
        hf.focus();
        hf.setSelectionRange(hf.value.length, hf.value.length);
        return;
      }

      var t = e.target.closest("[data-x]");

      if (!t) return;

      var a = t.getAttribute("data-x");

      if (a === "close") {
        close();
      } else if (a === "wish") {
        wishes.push({ days: [], from: "", to: "" });
        renderWishes();
      } else if (a === "gps") {
        var info = f("kvLocInfo");

        getGps().then(
          function (p) {
            f("kvLat").value = p.lat.toFixed(6);
            f("kvLon").value = p.lon.toFixed(6);
            info.textContent = "Standort übernommen (Genauigkeit ca. " + Math.round(p.acc) + " m). Mit „Speichern“ sichern.";
          },
          function (err) {
            info.textContent = "Standort nicht verfügbar: " + err;
          }
        );
      } else if (a === "geo") {
        var info2 = f("kvLocInfo");

        info2.textContent = "Suche läuft …";
        geocodeAddress({
          street: f("kvStreet").value.trim(),
          house: f("kvHouse").value.trim(),
          zip: f("kvZip").value.trim(),
          city: f("kvCity").value.trim()
        }).then(
          function (p) {
            if (!p) {
              info2.textContent = "Adresse nicht gefunden. Bitte Angaben prüfen oder den Standort per GPS übernehmen.";
              return;
            }

            f("kvLat").value = p.lat.toFixed(6);
            f("kvLon").value = p.lon.toFixed(6);
            info2.textContent = "Standort gefunden. Mit „Speichern“ sichern.";
          },
          function () {
            info2.textContent = "Suche nicht möglich (keine Internetverbindung?).";
          }
        );
      } else if (a === "fotos") {
        window.SPFotos.open(k.id, function () {
          var n = window.SPFotos.count(k.id);
          if (f("kvFotoN")) f("kvFotoN").textContent = n ? " (" + n + ")" : "";
        });
      } else if (a === "del") {
        if (
          !confirm(
            'Kunde "' +
              (k.name || k.nr) +
              '" (Kd-Nr ' +
              k.nr +
              ") wirklich löschen?\n\nBereits angelegte Termine und Rechner-Projekte bleiben unverändert erhalten." +
              (window.SPFotos && window.SPFotos.count(k.id) ? "\n\nDie " + window.SPFotos.count(k.id) + " Foto(s) dieses Kunden werden mit gelöscht." : "")
          )
        ) {
          return;
        }

        kunden = kunden.filter(function (x) {
          return x.id !== k.id;
        });

        if (window.SPFotos) window.SPFotos.removeFor(k.id);

        persist();
        refreshAll();
        close();
      } else if (a === "save") {
        var name = f("kvName").value.trim();

        if (!name) {
          alert("Bitte den Namen des Kunden eingeben.");
          f("kvName").focus();
          return;
        }

        var chk = checkNr(f("kvNr").value, k && k.id, formProg);

        if (chk.error) {
          alert(chk.error);
          f("kvNr").focus();
          return;
        }

        var rec = {
          id: k ? k.id : uid(),
          nr: chk.nr,
          name: name,
          street: f("kvStreet").value.trim(),
          house: f("kvHouse").value.trim(),
          zip: f("kvZip").value.trim(),
          city: f("kvCity").value.trim(),
          phone: f("kvPhone").value.trim(),
          anrede: f("kvAnrede").value,
          nachname: f("kvNach").value.replace(/\s+/g, " ").trim().slice(0, 60),
          waReg: f("kvWa").checked,
          email: f("kvEmail").value.trim(),
          mailReg: f("kvMail").checked && !f("kvWa").checked,
          postReg: f("kvPost").value,
          group: f("kvGroup").value.trim(),
          ownerAddr: "",
          notes: f("kvNotes").value.trim(),
          hint: f("kvHint").value.trim(),
          bossNote: f("kvBoss").value.trim(),
          payDirect: f("kvPay").checked,
          payAmount: f("kvPay").checked ? payAmt(f("kvPayAmt").value) : 0,
          wishes: cleanWishes(
            wishes.map(function (r) {
              return { days: r.days, from: r.from || "00:00", to: r.to || "23:59" };
            })
          ),
          lat: coord(f("kvLat").value, 90),
          lon: coord(f("kvLon").value, 180),
          travelBefore: Math.max(0, Math.min(240, Math.round(Number(f("kvTb").value) || 0))),
          travelAfter: Math.max(0, Math.min(240, Math.round(Number(f("kvTa").value) || 0))),
          cycle: readCyc(ov),
          last: cleanLast(
            CYC_WORKS.reduce(function (o, w) {
              o[w[0]] = ov.querySelector('[data-last="' + w[0] + '"]').value;
              return o;
            }, {})
          ),
          created: k ? k.created : new Date().toISOString(),
          updated: new Date().toISOString()
        };
        Object.assign(rec, ownRec());

        if (isNew) {
          var same = kunden.filter(function (x) {
            return (
              x.name.toLowerCase() === rec.name.toLowerCase() &&
              x.street.toLowerCase() === rec.street.toLowerCase() &&
              x.house.toLowerCase() === rec.house.toLowerCase() &&
              x.city.toLowerCase() === rec.city.toLowerCase()
            );
          })[0];

          if (
            same &&
            !confirm(
              "Ein Kunde mit gleichem Namen und gleicher Adresse existiert schon (Kd-Nr " +
                same.nr +
                "). Trotzdem neu anlegen?"
            )
          ) {
            return;
          }

          kunden.push(rec);
        } else {
          kunden = kunden.map(function (x) {
            return x.id === rec.id ? rec : x;
          });
        }

        if (rec.group) {
          var gl2 = rec.group.toLowerCase();

          kunden = kunden.map(function (x) {
            if (x.id === rec.id) return x;
            if (groupSel.indexOf(x.id) >= 0 && (x.group || "").trim().toLowerCase() !== gl2)
              return Object.assign({}, x, { group: rec.group, updated: new Date().toISOString() });
            if (groupSel.indexOf(x.id) < 0 && (x.group || "").trim().toLowerCase() === gl2)
              return Object.assign({}, x, { group: "", updated: new Date().toISOString() });   // aus der Gruppe entfernt
            return x;
          });
        }

        persist();
        refreshAll();
        close();

        if (opts && opts.onSaved) opts.onSaved(rec);
      }
    });

    setTimeout(function () {
      /* nur, wenn noch kein Feld angetippt wurde */
      if (!ov.contains(document.activeElement)) f(isNew ? "kvName" : "kvNr").focus();
    }, 50);
  }

  /* ============================================================
     AUSWAHL-DIALOG (für Terminplaner und Rechner)
     ============================================================ */

  function showApts(k) {
    if (!k) return;

    var list = aptsOf(k);
    var ov = document.createElement("div");

    ov.className = "kv-popbg";

    ov.innerHTML =
      '<div class="kv-pop" role="dialog" aria-modal="true">' +
      '<div class="kv-pop-head"><strong>' + E(k.name || "Kunde") + '</strong>' +
      '<button type="button" class="kv-pop-x" data-x="close" aria-label="Schließen">✕</button></div>' +
      (list.length
        ? list
            .map(function (a) {
              return (
                '<div class="kv-pop-it"><div class="kv-pop-when">' + E(a.dateText || a.date) + (a.time ? " · " + E(a.time) + " Uhr" : "") + "</div>" +
                '<div class="kv-pop-line">' + E(a.works && a.works.length ? a.works.join(" · ") : "–") + (a.label ? " · " + E(a.label) : "") + "</div>" +
                (a.notes ? '<div class="kv-pop-line m">' + E(a.notes) + "</div>" : "") +
                (a.hint ? '<div class="kv-pop-line m">' + E(a.hint) + "</div>" : "") +
                (a.status ? '<div class="kv-pop-line m">' + E(a.status) + "</div>" : "") +
                "</div>"
              );
            })
            .join("")
        : '<div class="kv-pop-line m">Kein offener Termin.</div>') +
      "</div>";

    document.body.appendChild(ov);

    function close() {
      document.removeEventListener("keydown", onKey);
      ov.remove();
    }

    function onKey(e) {
      if (e.key === "Escape") close();
    }

    document.addEventListener("keydown", onKey);

    ov.addEventListener("click", function (e) {
      if (e.target === ov || e.target.closest('[data-x="close"]')) close();
    });
  }

  /* Intervalle für alle Kunden eines Ortes setzen */
  function ortKey(k) {
    return [k.zip, k.city].filter(Boolean).join(" ").trim() || "(ohne Ort)";
  }

  /* Rückgängig für „Intervalle für Ort“: die letzten 10 Änderungen werden gemerkt */
  var CYC_UNDO_KEY = "schornstein-planer-kunden-intervall-undo-v1";

  function cycUndoList() {
    try {
      var o = JSON.parse(localStorage.getItem(CYC_UNDO_KEY) || "null");

      return o && Array.isArray(o.list) ? o.list : [];
    } catch (e) {
      return [];
    }
  }

  function cycUndoSave(list) {
    try {
      localStorage.setItem(CYC_UNDO_KEY, JSON.stringify({ version: 1, list: list.slice(-10) }));
    } catch (e) {}
  }

  function cycUndoText(e) {
    var d = new Date(e.date);
    var p = function (n) { return (n < 10 ? "0" : "") + n; };

    return e.ort + " · " + e.count + (e.count === 1 ? " Kunde" : " Kunden") + " · " + p(d.getDate()) + "." + p(d.getMonth() + 1) + "., " + p(d.getHours()) + ":" + p(d.getMinutes()) + " Uhr";
  }

  /* Macht die letzte Änderung rückgängig. Kunden, die danach einzeln geändert wurden, bleiben so. */
  function undoCycle() {
    var list = cycUndoList();
    var e = list.pop();

    if (!e) return null;

    var applied = JSON.stringify(cleanCycle(e.applied));
    var done = 0;
    var skipped = 0;

    Object.keys(e.prev || {}).forEach(function (id) {
      var k = kunden.filter(function (x) { return x.id === id; })[0];

      if (!k) return;

      if (JSON.stringify(cleanCycle(k.cycle)) !== applied) {
        skipped++;
        return;
      }

      k.cycle = cleanCycle(e.prev[id]);
      k.updated = new Date().toISOString();
      done++;
    });

    persist();
    cycUndoSave(list);
    refreshAll();

    return { ort: e.ort, done: done, skipped: skipped, left: list.length };
  }

  function cycToast(text, withUndo) {
    var old = document.getElementById("kvCycToast");

    if (old) old.remove();

    var t = document.createElement("div");

    t.id = "kvCycToast";
    t.className = "kv-toast";
    t.setAttribute("role", "status");
    t.innerHTML = "<span>" + E(text) + "</span>" + (withUndo ? '<button type="button">↶ Rückgängig</button>' : "");
    document.body.appendChild(t);

    var timer = setTimeout(function () { t.remove(); }, withUndo ? 9000 : 3500);

    if (withUndo) {
      t.querySelector("button").addEventListener("click", function () {
        clearTimeout(timer);
        t.remove();
        cycToast(undoMessage(undoCycle()), false);
      });
    }
  }

  function undoMessage(r) {
    if (!r) return "Nichts zum Rückgängigmachen.";

    return "Rückgängig gemacht: " + r.ort + " – " + r.done + (r.done === 1 ? " Kunde" : " Kunden") +
      (r.skipped ? " (" + r.skipped + " inzwischen einzeln geändert, bleiben so)" : "");
  }

  function openCycleForOrt() {
    var count = {};

    kunden.forEach(function (k) {
      count[ortKey(k)] = (count[ortKey(k)] || 0) + 1;
    });

    var keys = Object.keys(count).sort(function (a, b) { return a.localeCompare(b, "de"); });
    var ov = document.createElement("div");

    ov.className = "kv-overlay";

    if (!keys.length) {
      alert("Es gibt noch keine Kunden.");
      return;
    }

    ov.innerHTML =
      '<div class="kv-sheet" role="dialog" aria-modal="true" aria-label="Intervalle für einen Ort">' +
      '<div class="kv-sheet-head"><h3>🔁 Intervalle für einen Ort</h3>' +
      '<button type="button" class="btn btn-light" data-x="close">Abbrechen</button></div>' +
      '<div class="kv-sheet-body">' +
      '<div class="field"><label for="kvOrtSel">Ort</label><select id="kvOrtSel" class="kv-ortsel">' +
      keys.map(function (o) { return '<option value="' + E(o) + '">' + E(o) + " (" + count[o] + (count[o] === 1 ? " Kunde" : " Kunden") + ")</option>"; }).join("") +
      "</select></div>" +
      '<div class="kv-cyc" style="margin-top:10px">' + cycFormHtml(false) + "</div>" +
      '<label class="kv-hint" style="display:flex;gap:8px;align-items:center;margin-top:10px;cursor:pointer"><input type="checkbox" id="kvOrtSkip" checked> Kunden überspringen, die schon eigene Intervalle haben</label>' +
      '<p class="kv-hint" id="kvOrtInfo"></p>' +
      '<div class="kv-undo" id="kvOrtUndo"></div></div>' +
      '<div class="kv-sheet-foot"><span></span><button type="button" class="btn btn-primary" data-x="apply">Für den Ort übernehmen</button></div></div>';

    document.body.appendChild(ov);
    fillCyc(ov, null);

    function drawUndo() {
      var list = cycUndoList();
      var box = ov.querySelector("#kvOrtUndo");
      var e = list[list.length - 1];

      box.hidden = !e;
      box.innerHTML = e
        ? '<div><strong>Letzte Änderung</strong><span>' + E(cycUndoText(e)) + "</span>" +
          (list.length > 1 ? "<small>" + (list.length === 2 ? "danach kann noch 1 ältere Änderung" : "danach können noch " + (list.length - 1) + " ältere Änderungen") + " rückgängig gemacht werden</small>" : "") +
          '</div><button type="button" class="btn btn-light" data-x="undo">↶ Rückgängig</button>'
        : "";
    }

    drawUndo();

    function info() {
      var key = ov.querySelector("#kvOrtSel").value;
      var skip = ov.querySelector("#kvOrtSkip").checked;
      var all = kunden.filter(function (k) { return ortKey(k) === key; });
      var hit = all.filter(function (k) { return !(skip && Object.keys(k.cycle || {}).length); });

      ov.querySelector("#kvOrtInfo").textContent = hit.length + " von " + all.length + " Kunden werden geändert. „Zuletzt gemacht am“ bleibt bei jedem Kunden unverändert.";

      return hit;
    }

    info();
    ov.addEventListener("change", function (e) {
      if (e.target.id === "kvOrtSel" || e.target.id === "kvOrtSkip") info();
    });

    function close() {
      document.removeEventListener("keydown", onKey);
      ov.remove();
    }

    function onKey(e) {
      if (e.key === "Escape") close();
    }

    document.addEventListener("keydown", onKey);

    ov.addEventListener("click", function (e) {
      if (e.target === ov || e.target.closest('[data-x="close"]')) return close();

      if (e.target.closest('[data-x="undo"]')) {
        var last = cycUndoList().slice(-1)[0];

        if (!last || !confirm("Intervalle wieder zurücksetzen?\n\n" + cycUndoText(last))) return;

        var r = undoCycle();

        drawUndo();
        info();
        cycToast(undoMessage(r), false);
        return;
      }

      if (!e.target.closest('[data-x="apply"]')) return;

      var cyc = readCyc(ov);
      var hit = info();

      if (!hit.length) return alert("Keine Kunden zu ändern.");

      if (!Object.keys(cyc).length && !confirm("Es ist nichts ausgewählt – die Intervalle von " + hit.length + " Kunden werden gelöscht. Fortfahren?")) return;

      var prev = {};

      hit.forEach(function (k) {
        prev[k.id] = cleanCycle(k.cycle);
        k.cycle = JSON.parse(JSON.stringify(cyc));
        k.updated = new Date().toISOString();
      });
      persist();

      var list = cycUndoList();

      list.push({ date: new Date().toISOString(), ort: ov.querySelector("#kvOrtSel").value, count: hit.length, applied: cyc, prev: prev });
      cycUndoSave(list);
      refreshAll();
      close();
      cycToast("Intervalle für " + hit.length + (hit.length === 1 ? " Kunden" : " Kunden") + " gesetzt", true);
    });
  }

  function pick(cb) {
    var ov = document.createElement("div");

    ov.className = "kv-overlay";

    ov.innerHTML =
      '<div class="kv-sheet" role="dialog" aria-modal="true">' +
      '<div class="kv-sheet-head"><h3>Kunde auswählen</h3>' +
      '<button type="button" class="btn btn-light" data-x="close">Abbrechen</button></div>' +
      '<div class="kv-sheet-body"><div class="kv-pick-host"></div></div></div>';

    document.body.appendChild(ov);

    function close() {
      document.removeEventListener("keydown", onKey);
      ov.remove();
      refreshAll();
    }

    function onKey(e) {
      if (e.key === "Escape" && !document.querySelector(".kv-overlay.top")) close();
    }

    document.addEventListener("keydown", onKey);

    ov.addEventListener("click", function (e) {
      if (e.target.closest('[data-x="close"]')) close();
    });

    mountBrowser(ov.querySelector(".kv-pick-host"), "pick", function (k) {
      close();

      if (typeof cb === "function") cb(k);
    });
  }

  /* Mehrfachauswahl: cb(arrayVonKunden) – sortiert nach Ort, Straße, Hausnummer */
  function pickMany(cb, preselected, work, top) {
    var sel = new Set(preselected || []);
    var ov = document.createElement("div");

    ov.className = "kv-overlay" + (top ? " top" : "");

    ov.innerHTML =
      '<div class="kv-sheet" role="dialog" aria-modal="true">' +
      '<div class="kv-sheet-head"><h3>Kunden auswählen</h3>' +
      '<button type="button" class="btn btn-light" data-x="close">Abbrechen</button></div>' +
      '<div class="kv-sheet-body"><div class="kv-pick-host"></div></div>' +
      '<div class="kv-sheet-foot"><strong class="kv-selcount"></strong>' +
      '<button type="button" class="btn btn-primary" data-x="ok">Auswahl übernehmen</button></div></div>';

    document.body.appendChild(ov);

    var cnt = ov.querySelector(".kv-selcount");
    var okBtn = ov.querySelector('[data-x="ok"]');

    function count() {
      var txt = sel.size + (sel.size === 1 ? " Kunde" : " Kunden") + " ausgewählt";

      if (work) {
        var without = 0;

        sel.forEach(function (id) {
          var w = work.getWork(id);

          if (
            !work.types.some(function (t) {
              return w[t.k];
            })
          )
            without++;
        });

        if (without) txt += " · " + without + " ohne Tätigkeit";
      }

      cnt.textContent = txt;
      okBtn.disabled = !sel.size;
    }

    function close() {
      document.removeEventListener("keydown", onKey);
      ov.remove();
      refreshAll();
    }

    function onKey(e) {
      if (e.key === "Escape" && (top || !document.querySelector(".kv-overlay.top"))) close();
    }

    document.addEventListener("keydown", onKey);

    ov.addEventListener("click", function (e) {
      var t = e.target.closest("[data-x]");

      if (!t) return;

      if (t.getAttribute("data-x") === "close") {
        close();
      } else if (t.getAttribute("data-x") === "ok") {
        var chosen = kunden
          .slice()
          .sort(custCmp)
          .filter(function (k) {
            return sel.has(k.id);
          });

        close();

        if (typeof cb === "function") cb(chosen);
      }
    });

    mountBrowser(ov.querySelector(".kv-pick-host"), "multi", null, {
      sel: sel,
      onChange: count,
      work: work || null
    });

    count();
  }

  /* ============================================================
     STANDORT (GPS / OpenStreetMap)
     ============================================================ */

  function getGps() {
    return new Promise(function (resolve, reject) {
      if (!navigator.geolocation) return reject("Dieses Gerät unterstützt keine Standortbestimmung.");

      navigator.geolocation.getCurrentPosition(
        function (pos) {
          resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy || 0 });
        },
        function (err) {
          reject(err && err.code === 1 ? "Standortzugriff wurde nicht erlaubt." : "Standort konnte nicht bestimmt werden.");
        },
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
      );
    });
  }

  /* Adresse -> { lat, lon } über OpenStreetMap (Nominatim); null = nicht gefunden */
  async function nominatim(params) {
    params.set("format", "json");
    params.set("limit", "1");
    params.set("countrycodes", "de,at,ch,lu");

    var r = await fetch("https://nominatim.openstreetmap.org/search?" + params.toString(), {
      headers: { "Accept-Language": "de" }
    });

    if (!r.ok) throw new Error("HTTP " + r.status);

    var j = await r.json();

    return j && j[0] ? { lat: parseFloat(j[0].lat), lon: parseFloat(j[0].lon) } : null;
  }

  async function geocodeAddress(a) {
    var p = new URLSearchParams();

    if (a.street) p.set("street", [a.house, a.street].filter(Boolean).join(" "));
    if (a.zip) p.set("postalcode", a.zip);
    if (a.city) p.set("city", a.city);

    var hit = a.street || a.city || a.zip ? await nominatim(p) : null;

    if (hit) return hit;

    /* Fallback: Freitextsuche */
    var q = [streetLine(a), cityLine(a)].filter(Boolean).join(", ");

    return q ? nominatim(new URLSearchParams({ q: q })) : null;
  }

  async function geocodeText(q) {
    return q ? nominatim(new URLSearchParams({ q: q })) : null;
  }

  function setLocation(id, lat, lon) {
    var c = byId(id);

    if (!c) return;

    kunden = kunden.map(function (x) {
      return x.id === id ? Object.assign({}, x, { lat: lat, lon: lon, updated: new Date().toISOString() }) : x;
    });
    persist();
    refreshAll();
  }

  /* Gruppen: mehrere Häuser desselben Kunden (gleicher Gruppenname) */
  function groupMembers(name) {
    var g = String(name || "").trim().toLowerCase();

    if (!g) return [];

    return kunden.filter(function (x) {
      return (x.group || "").trim().toLowerCase() === g;
    });
  }

  function groupNames() {
    var seen = {},
      out = [];

    kunden.forEach(function (x) {
      var g = (x.group || "").trim();

      if (g && !seen[g.toLowerCase()]) {
        seen[g.toLowerCase()] = 1;
        out.push(g);
      }
    });
    return out.sort(function (a, b) {
      return a.localeCompare(b, "de");
    });
  }

  /* Telefonnummer eines Kunden ergänzen/ändern (z. B. aus der Terminansage) */
  function setPhone(id, phone) {
    var c = byId(id);

    if (!c) return false;

    kunden = kunden.map(function (x) {
      return x.id === id ? Object.assign({}, x, { phone: String(phone || "").trim(), updated: new Date().toISOString() }) : x;
    });
    persist();
    refreshAll();
    return true;
  }

  /* E-Mail-Adresse eines Kunden ergänzen/ändern (z. B. aus dem Mail-Pool) */
  function setEmail(id, email) {
    var c = byId(id);

    if (!c) return false;

    kunden = kunden.map(function (x) {
      return x.id === id ? Object.assign({}, x, { email: String(email || "").trim(), updated: new Date().toISOString() }) : x;
    });
    persist();
    refreshAll();
    return true;
  }

  /* Fehlende Standorte nacheinander suchen (höchstens eine Anfrage pro Sekunde, wie von OpenStreetMap verlangt) */
  async function geocodeMissing(list, onProgress) {
    var todo = list.filter(function (c) {
      return c.lat === null || c.lat === undefined || c.lon === null || c.lon === undefined;
    });
    var found = 0;
    var failed = 0;

    for (var i = 0; i < todo.length; i++) {
      if (onProgress) onProgress(i, todo.length);

      try {
        var p = await geocodeAddress(todo[i]);

        if (p) {
          setLocation(todo[i].id, p.lat, p.lon);
          found++;
        } else {
          failed++;
        }
      } catch (e) {
        failed++;
      }

      if (i < todo.length - 1) await new Promise(function (r) { setTimeout(r, 1100); });
    }

    if (onProgress) onProgress(todo.length, todo.length);

    return { total: todo.length, found: found, failed: failed };
  }

  /* ============================================================
     SICHERUNG DER KUNDENLISTE
     ============================================================ */

  function exportData() {
    return {
      schema: "schornstein-planer-kunden",
      version: 1,
      exportedAt: new Date().toISOString(),
      kunden: JSON.parse(JSON.stringify(kunden))
    };
  }

  /* Import ergänzt die Liste: Kunden, deren Kundennummer schon vorhanden ist, werden übersprungen
     (auch doppelte Nummern innerhalb der Datei). Vorhandene Kunden werden nie verändert oder ersetzt. */
  function importData(obj) {
    if (!obj || !Array.isArray(obj.kunden)) return false;

    var have = {};
    var res = { total: obj.kunden.length, added: 0, skipped: 0, invalid: 0 };
    var add = [];

    kunden.forEach(function (k) {
      have[k.nr] = true;
    });

    obj.kunden.forEach(function (raw) {
      var c = clean(raw);

      if (!c) {
        res.invalid++;
        return;
      }

      if (have[c.nr]) {
        res.skipped++;
        return;
      }

      have[c.nr] = true;

      /* neue ID, falls die ID der Datei schon vergeben ist */
      if (kunden.some(function (k) { return k.id === c.id; }) || add.some(function (k) { return k.id === c.id; })) c.id = uid();

      add.push(c);
      res.added++;
    });

    if (add.length) {
      kunden = kunden.concat(add);
      persist();
      refreshAll();
    }

    return res;
  }

  async function shareOrDownload(blob, name) {
    try {
      var file = new File([blob], name, { type: blob.type });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: name });
        return;
      }
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }

    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");

    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();

    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 60000);
  }

  /* ============================================================
     ANSICHT „KUNDENVERWALTUNG“ (Start-Hub)
     ============================================================ */

  var home = document.getElementById("homePage") || document.body;
  var view = document.getElementById("kundenView");

  if (!view) {
    view = document.createElement("section");
    view.id = "kundenView";
    home.appendChild(view);
  }

  view.innerHTML =
    '<div class="card kv-card">' +
    '<div class="kv-head"><div><h2>Kundenverwaltung</h2>' +
    "<p>Kunden anlegen und suchen – Auswahl nach Ort, Straße und Hausnummer. " +
    "Im Terminplaner und im Luftverbund-Rechner werden Name und Adresse direkt übernommen.</p></div>" +
    '<input id="kvImport" type="file" accept="application/json,.json" hidden>' +
    '<details class="kv-more"><summary class="btn btn-light">🧰 <span class="kv-more-l">Import &amp; </span>Werkzeuge</summary>' +
    '<div class="kv-tools">' +
    '<label class="btn btn-light" for="kvImport" style="cursor:pointer" title="Kunden aus einer Datei hinzufügen. Kunden mit bereits vorhandener Kundennummer werden übersprungen. (Die Gesamtsicherung findest du oben im Menü „Sicherung“)">📥 Kundenliste importieren</label>' +
    '<button type="button" class="btn btn-light" id="kvCycBtn" title="Kehr-, Mess- und Schau-Intervalle für alle Kunden eines Ortes auf einmal festlegen">🔁 Intervalle für Ort</button>' +
    "</div></details></div>" +
    '<div class="kv-prog" id="kvProg" role="group" aria-label="Programm"></div>' +
    '<div id="kvManage"></div></div>';

  function renderProg() {
    if (typeof view === "undefined" || !view) return;

    var box = view.querySelector("#kvProg");

    if (!box) return;

    var cur = getProg();
    box.innerHTML =
      '<span class="kv-prog-l">Programm</span>' +
      Object.keys(PROGS)
        .map(function (key) {
          return (
            '<button type="button" class="kv-progb' + (key === cur ? " on" : "") + '" data-prog="' + key + '" aria-pressed="' + (key === cur) + '">' +
            "<strong>" + E(PROGS[key].name) + "</strong></button>"
          );
        })
        .join("");
  }

  view.querySelector("#kvCycBtn").addEventListener("click", openCycleForOrt);

  /* „Import & Werkzeuge“: nach Auswahl oder Klick daneben wieder zuklappen */
  (function () {
    var more = view.querySelector(".kv-more");

    if (!more) return;

    more.addEventListener("click", function (e) {
      if (e.target.closest && e.target.closest(".kv-tools .btn")) {
        setTimeout(function () { more.open = false; }, 0);
      }
    });

    document.addEventListener("click", function (e) {
      if (more.open && !more.contains(e.target)) more.open = false;
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && more.open) more.open = false;
    });
  })();

  view.querySelector("#kvProg").addEventListener("click", function (e) {
    var b = e.target.closest("[data-prog]");

    if (!b) return;

    setProg(b.getAttribute("data-prog"));
    refreshAll();
  });

  mountBrowser(view.querySelector("#kvManage"), "manage", null);
  renderProg();

  try {
    new MutationObserver(flushApts).observe(view, { attributes: true, attributeFilter: ["style", "hidden", "class"] });
    new MutationObserver(flushApts).observe(home, { attributes: true, subtree: true, attributeFilter: ["style", "hidden", "class"] });
  } catch (e) {}

  view.querySelector("#kvImport").addEventListener("change", function (e) {
    var file = e.target.files && e.target.files[0];

    if (!file) return;

    var reader = new FileReader();

    reader.onload = function () {
      try {
        var obj = JSON.parse(reader.result);

        if (obj.schema !== "schornstein-planer-kunden" || !Array.isArray(obj.kunden)) {
          throw new Error("Ungültig");
        }

        var r = importData(obj);

        alert(
          r.added +
            (r.added === 1 ? " Kunde" : " Kunden") +
            " neu hinzugefügt." +
            (r.skipped ? "\n" + r.skipped + " übersprungen (Kundennummer ist schon vorhanden)." : "") +
            (r.invalid ? "\n" + r.invalid + " ohne gültige Kundennummer ignoriert." : "")
        );
      } catch (err) {
        alert("Die Kundendatei konnte nicht eingelesen werden.");
      } finally {
        e.target.value = "";
      }
    };

    reader.readAsText(file);
  });

  /* ============================================================
     SCHNITTSTELLE
     ============================================================ */

  window.SPKunden = {
    setAptProvider: function (fn) { aptFn = typeof fn === "function" ? fn : null; },
    aptsChanged: aptsChanged,
    pick: pick,
    pickMany: pickMany,
    list: function () {
      return kunden.slice().sort(custCmp);
    },
    get: byId,
    salutation: salutation,
    lastName: lastNameOf,
    splitName: splitName,
    owner: ownerOf,
    cycleWorks: CYC_WORKS,
    undoCycle: undoCycle,
    /* Kunden-Bearbeitung von außen öffnen (z. B. aus einem Termin); onSaved(rec) nach dem Speichern */
    edit: function (id, onSaved) {
      var c = byId(id);
      if (!c) return false;
      openEditor(c, { onSaved: onSaved });
      return true;
    },
    addressLine: addressLine,
    streetLine: streetLine,
    cityLine: cityLine,
    exportData: exportData,
    importData: importData,
    nextNumber: nextMainNr,
    nextDexNumber: nextDexNr,
    getProgram: getProg,
    setProgram: function (v) { setProg(v); refreshAll(); },
    nextInsertNumber: nextInsertNr,
    parseNr: parseNr,
    wishText: wishText,
    wishWindows: wishWindows,
    getGps: getGps,
    geocodeAddress: geocodeAddress,
    geocodeText: geocodeText,
    geocodeMissing: geocodeMissing,
    setLocation: setLocation,
    setPhone: setPhone,
    /* Jahresabschluss: letzte Erledigung je Arbeit in die Kunden übernehmen (map: { kundenId: { kehrung: "JJJJ-MM-TT", … } }) */
    mergeLast: function (map) {
      var n = 0;
      kunden = kunden.map(function (x) {
        var m = map && map[x.id];
        if (!m) return x;
        var l = Object.assign({}, x.last || {}), ch = false;
        Object.keys(m).forEach(function (w) { if (/^\d{4}-\d{2}-\d{2}$/.test(m[w]) && (!l[w] || m[w] > l[w])) { l[w] = m[w]; ch = true; } });
        if (!ch) return x;
        n++;
        return Object.assign({}, x, { last: cleanLast(l), updated: new Date().toISOString() });
      });
      if (n) { persist(); refreshAll(); }
      return n;
    },
    setEmail: setEmail,
    /* mehrere Kunden auf „per E-Mail anmelden“ stellen (aus dem Mail-Pool) */
    setMailReg: function (ids, on) {
      var set = {};

      (ids || []).forEach(function (id) { set[id] = true; });
      kunden = kunden.map(function (x) {
        return set[x.id] ? Object.assign({}, x, { mailReg: !!on, waReg: on ? false : x.waReg, updated: new Date().toISOString() }) : x;
      });
      persist();
      refreshAll();
    },
    hasEmail: function () {
      return kunden.some(function (k) {
        return !!k.email;
      });
    },
    hasMail: function () {
      return kunden.some(function (k) {
        return k.mailReg;
      });
    },
    groupMembers: groupMembers,
    groupNames: groupNames,
    hasWa: function () {
      return kunden.some(function (k) {
        return k.waReg;
      });
    }
  };
})();
