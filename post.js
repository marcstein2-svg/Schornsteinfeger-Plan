/*! Schornstein Planer – © 2026–2027 Marc-André Stein-Bakowski. Alle Rechte vorbehalten.
 *  Kopieren, Verändern, Weitergeben oder Verkaufen – auch in Teilen – nur mit
 *  vorheriger schriftlicher Zustimmung. Nutzungsbedingungen: https://www.schornstein-planer.de/#nutzung */
/* Anmeldungen per Post: Postkarte (A6) und Brief (A4 für Fensterumschlag DIN lang).
 *   SPPost.recipient(kunde, termin)  Anschrift des Empfängers
 *   SPPost.open(art, auftraege, opt) Vorschau, Einstellungen und Druck
 * Jede Seite wird einmal in Millimetern gezeichnet und daraus PDF (iPhone, Android) und SVG (Vorschau, PC-Druck) erzeugt. */
(function () {
  "use strict";
  if (window.SPPost) return;

  var PT = 72 / 25.4, KEY = "schornstein-planer-post-v1";
  var DARK = "#22272d", GOLD = "#c79a42", GTXT = "#8f6a1c", MUTE = "#5f6870", RED = "#b3261e", PALE = "#fbf5e7";
  var E = function (s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); };
  var NAME = { karte: ["Postkarte", "Postkarten", "📮"], brief: ["Brief", "Briefe", "✉️"] };

  function read() {
    var o = {};
    try { o = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) {}
    return { seiten: /^(auto|hand|eins)$/.test(o.seiten) ? o.seiten : "auto", papier: o.papier === "a6" ? "a6" : "a4" };
  }
  function write(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} }

  /* ---------- Zeichenfläche in Millimetern ---------- */
  var cv = document.createElement("canvas").getContext("2d");
  function wid(s, b, z) { cv.font = (b ? "bold " : "") + "100px Helvetica, Arial, sans-serif"; return cv.measureText(s).width * z / 100 / PT; }
  function Face(w, h) { this.w = w; this.h = h; this.ops = []; }
  Face.prototype = {
    t: function (x, y, s, z, o) {
      o = o || {};
      if (o.fit) while (z > (o.min || 6) && wid(s, o.b, z) > o.fit) z -= 0.25;
      if (o.al === "c") x -= wid(s, o.b, z) / 2;
      if (o.al === "r") x -= wid(s, o.b, z);
      this.ops.push({ k: "t", x: x, y: y, s: String(s), z: z, b: !!o.b, c: o.c || DARK }); return z;
    },
    r: function (x, y, w, h, o) { this.ops.push({ k: "r", x: x, y: y, w: w, h: h, f: o.f, s: o.s, lw: o.lw || 0.3 }); },
    l: function (x1, y1, x2, y2, c, lw, dash) { this.ops.push({ k: "l", p: [[x1, y1], [x2, y2]], s: c, lw: lw || 0.3, dash: dash }); },
    p: function (pts, o) { this.ops.push({ k: "l", p: pts, s: o.s, f: o.f, lw: o.lw || 0.3, z: !!o.z }); },
    logo: function (x, y, w, h) { this.ops.push({ k: "i", x: x, y: y, w: w, h: h }); },
    qr: function (d, x, y, s) { if (window.SPQr && window.SPQr.on() && window.SPQr.svg(d, "1mm")) { this.ops.push({ k: "q", x: x, y: y, w: s, d: d }); return true; } return false; }
  };
  function wrap(str, z, b, maxW) {
    var out = [];
    String(str).split(/\r?\n/).forEach(function (par) {
      var line = "";
      par.split(/\s+/).filter(Boolean).forEach(function (w) {
        var t = line ? line + " " + w : w;
        if (!line || wid(t, b, z) <= maxW) line = t; else { out.push(line); line = w; }
      });
      if (line) out.push(line);
    });
    return out;
  }
  /* höchstens n Zeilen; die Schrift wird zuerst kleiner, erst dann wird gekürzt */
  function wrapMax(str, z, b, maxW, n, min) {
    var l = wrap(str, z, b, maxW);
    while (l.length > n && z > (min || 7)) { z -= 0.25; l = wrap(str, z, b, maxW); }
    if (l.length > n) { l = l.slice(0, n); l[n - 1] = l[n - 1].replace(/.{1,2}$/, "") + "…"; }
    return { l: l, z: z };
  }
  function check(F, x, y, s, on) {
    F.r(x, y - s, s, s, { s: DARK, lw: 0.3 });
    if (on) F.p([[x + s * 0.2, y - s * 0.45], [x + s * 0.42, y - s * 0.2], [x + s * 0.84, y - s * 0.8]], { s: DARK, lw: 0.5 });
  }
  /* Fließtext mit fetten Wörtern und Kästchen; liefert die Grundlinie nach der letzten Zeile */
  function flow(F, toks, x, y, maxW, z, lead) {
    var sp = wid(" ", false, z) || 1, cx = x;
    toks.forEach(function (k) {
      var bw = z * 0.8 / PT, w = (k.box ? bw + 1.3 : 0) + wid(k.t, k.b, z);
      if (k.box && cx > x) cx += sp * 1.6;
      if (cx > x && cx + w > x + maxW) { cx = x; y += lead; }
      if (k.box) check(F, cx, y + 0.1, bw, k.on);
      F.t(cx + (k.box ? bw + 1.3 : 0), y, k.t, z, { b: k.b }); cx += w + sp;
    });
    return y + lead;
  }
  function words(s, b) { return String(s).split(/\s+/).filter(Boolean).map(function (w) { return { t: w, b: !!b }; }); }

  /* ---------- Ausgabe: PDF und SVG ---------- */
  var CP = { "€": 0x80, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "Š": 0x8a, "š": 0x9a, "Ž": 0x8e, "ž": 0x9e };
  function enc(s) {
    var o = "";
    Array.from(String(s)).forEach(function (ch) {
      var c = ch.charCodeAt(0);
      if (c < 32) o += " "; else if (c < 128 || (c >= 160 && c <= 255)) o += ch; else if (CP[ch]) o += String.fromCharCode(CP[ch]);
      else { var n = ch.normalize ? ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "") : ""; o += n && n.charCodeAt(0) < 128 ? n : "?"; }
    });
    return o.replace(/([\\()])/g, "\\$1");
  }
  function col(h) { var n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) { return (v / 255).toFixed(3); }).join(" "); }
  function f2(v) { return (Math.round(v * 1000) / 1000).toFixed(3); }

  function facePdf(F) {
    var H = F.h * PT;
    return F.ops.map(function (o) {
      if (o.k === "t") return "BT /" + (o.b ? "F2" : "F1") + " " + f2(o.z) + " Tf " + col(o.c) + " rg " + f2(o.x * PT) + " " + f2(H - o.y * PT) + " Td (" + enc(o.s) + ") Tj ET";
      if (o.k === "r") return (o.f ? col(o.f) + " rg " : "") + (o.s ? col(o.s) + " RG " + f2(o.lw * PT) + " w " : "") + f2(o.x * PT) + " " + f2(H - (o.y + o.h) * PT) + " " + f2(o.w * PT) + " " + f2(o.h * PT) + " re " + (o.f && o.s ? "B" : o.f ? "f" : "S");
      if (o.k === "l") return "q " + (o.f ? col(o.f) + " rg " : "") + (o.s ? col(o.s) + " RG " : "") + f2(o.lw * PT) + " w 1 j " + (o.dash ? "[3 3] 0 d " : "") + o.p.map(function (q, i) { return f2(q[0] * PT) + " " + f2(H - q[1] * PT) + (i ? " l" : " m"); }).join(" ") + (o.z ? " h" : "") + (o.f && o.s ? " B" : o.f ? " f" : " S") + " Q";
      if (o.k === "i") return "q " + f2(o.w * PT) + " 0 0 " + f2(o.h * PT) + " " + f2(o.x * PT) + " " + f2(H - (o.y + o.h) * PT) + " cm /SPLogo Do Q";
      if (o.k === "q") return window.SPQr.pdf(o.d, o.x * PT, o.y * PT, o.w * PT, H);
      return "";
    }).join("\n");
  }
  function faceSvg(F) {
    return F.ops.map(function (o) {
      if (o.k === "t") return '<text x="' + f2(o.x) + '" y="' + f2(o.y) + '" font-size="' + f2(o.z / PT) + '"' + (o.b ? ' font-weight="700"' : "") + ' fill="' + o.c + '">' + E(o.s) + "</text>";
      if (o.k === "r") return '<rect x="' + f2(o.x) + '" y="' + f2(o.y) + '" width="' + f2(o.w) + '" height="' + f2(o.h) + '" fill="' + (o.f || "none") + '"' + (o.s ? ' stroke="' + o.s + '" stroke-width="' + o.lw + '"' : "") + "/>";
      if (o.k === "l") return '<path d="M' + o.p.map(function (q) { return f2(q[0]) + " " + f2(q[1]); }).join("L") + (o.z ? "z" : "") + '" fill="' + (o.f || "none") + '"' + (o.s ? ' stroke="' + o.s + '" stroke-width="' + o.lw + '" stroke-linejoin="round"' : "") + (o.dash ? ' stroke-dasharray="1 1"' : "") + "/>";
      if (o.k === "i") { var L = window.SPLogo.get(); return L ? '<image href="' + L.src + '" x="' + f2(o.x) + '" y="' + f2(o.y) + '" width="' + f2(o.w) + '" height="' + f2(o.h) + '"/>' : ""; }
      if (o.k === "q") return window.SPQr.svg(o.d, "1mm").replace(/style="[^"]*"/, 'x="' + f2(o.x) + '" y="' + f2(o.y) + '" width="' + f2(o.w) + '" height="' + f2(o.w) + '"');
      return "";
    }).join("");
  }
  /* Seite = { w, h, items: [{ F, x, y, rot }] }; rot „l“: oben zeigt nach links, „r“: oben zeigt nach rechts */
  function pageSvg(P) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + P.w + " " + P.h + '" font-family="Helvetica, Arial, sans-serif">' + P.items.map(function (i) {
      var t = i.rot === "l" ? "translate(" + i.x + " " + (i.y + i.F.w) + ") rotate(-90)" : i.rot === "r" ? "translate(" + (i.x + i.F.h) + " " + i.y + ") rotate(90)" : "translate(" + i.x + " " + i.y + ")";
      return '<g transform="' + t + '">' + faceSvg(i.F) + "</g>";
    }).join("") + "</svg>";
  }
  function pdf(pages) {
    var objs = ["<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [" + pages.map(function (_, i) { return 5 + 2 * i + " 0 R"; }).join(" ") + "] /Count " + pages.length + " >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"];
    pages.forEach(function (P, n) {
      var st = P.items.map(function (i) {
        var m = i.rot === "l" ? "0 1 -1 0 " + f2((i.x + i.F.h) * PT) + " " + f2((P.h - i.y - i.F.w) * PT)
          : i.rot === "r" ? "0 -1 1 0 " + f2(i.x * PT) + " " + f2((P.h - i.y) * PT)
          : "1 0 0 1 " + f2(i.x * PT) + " " + f2((P.h - i.y - i.F.h) * PT);
        return "q " + m + " cm\n" + facePdf(i.F) + "\nQ";
      }).join("\n");
      objs.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + f2(P.w * PT) + " " + f2(P.h * PT) + "] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " + (6 + 2 * n) + " 0 R >>");
      objs.push("<< /Length " + st.length + " >>\nstream\n" + st + "\nendstream");
    });
    if (window.SPLogo) window.SPLogo.pdfAttach(objs);
    var out = "%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n", offs = [];
    objs.forEach(function (o, i) { offs.push(out.length); out += i + 1 + " 0 obj\n" + o + "\nendobj\n"; });
    var xr = out.length;
    out += "xref\n0 " + (objs.length + 1) + "\n0000000000 65535 f \n" + offs.map(function (o) { return String(o).padStart(10, "0") + " 00000 n \n"; }).join("") + "trailer\n<< /Size " + (objs.length + 1) + " /Root 1 0 R >>\nstartxref\n" + xr + "\n%%EOF";
    var b = new Uint8Array(out.length);
    for (var i = 0; i < out.length; i++) b[i] = out.charCodeAt(i) & 255;
    return new Blob([b], { type: "application/pdf" });
  }

  /* ---------- Anschrift ---------- */
  function person(raw, anrede, nachname) {
    var K = window.SPKunden, full = String(raw || "").replace(/\s+/g, " ").trim();
    if (!full || !K || !K.splitName) return full ? [full] : [];
    var s = K.splitName(full), key = anrede || s.key, last = s.last || String(nachname || "").trim(), first = s.first || "";
    var ti = last.match(/^(?:(?:Prof|Dr|Dipl|Ing|med|jur|rer|nat|phil)\b[.\-]*\s*)+(?=\S)/i);   // „Dr. Sommer“ + „Eva“ -> „Dr. Eva Sommer“
    if (ti && first) { first = ti[0].trim() + " " + first; last = last.slice(ti[0].length); }
    var n = (first + " " + last).trim();
    if (key === "herr" || key === "frau") return [(key === "herr" ? "Herrn " : "Frau ") + n];
    if (key === "familie") return ["Familie " + n];
    if (key === "eheleute") return ["Frau und Herrn " + n];
    return [key === "firma" ? full : n];
  }
  /* k = Kunde (oder null), a = Termin. ok = vollständig genug für die Post */
  function recipient(k, a) {
    /* Wohnt der Eigentümer woanders, steht nur er in der Anschrift, nicht der Name vom Haus */
    var own = k && window.SPKunden && window.SPKunden.owner ? window.SPKunden.owner(k) : null, adr;
    var who = own ? person(own.name, own.anrede, own.nachname) : person(k ? k.name : a.customer, k && k.anrede, k && k.nachname);
    if (own) adr = [own.street, own.town].filter(Boolean);
    else {
      var q = k && (k.street || k.city) ? k : a;
      adr = [[q.street, q.house].filter(Boolean).join(" "), [q.zip, q.city].filter(Boolean).join(" ")].filter(Boolean);
    }
    var t = adr.join("\n");
    return { lines: who.concat(adr), ok: !!who.length && adr.length >= 2 && /(^|\n)(D-?\s?)?\d{5}\s+\S/.test(t) && /[A-Za-zÄÖÜäöüß]/.test(adr[0]), own: !!own };
  }

  /* ---------- Gestaltung ---------- */
  function bizLines(d) { return String(d.bizAddr || "").split(/\r?\n|,\s*/).map(function (s) { return s.trim(); }).filter(Boolean); }
  function onWorks(d) { return d.works.map(function (w) { return { box: true, on: w.on, t: w.t, b: true }; }); }
  function shortHints(j) {
    var d = j.d, o = [];
    if (d.last) o.push({ t: "Nach § 1 Abs. 1 SchfHwG sind Eigentümer verpflichtet, die im Feuerstättenbescheid festgelegten Arbeiten durchführen zu lassen.", c: RED, b: true });
    if (d.hint) o.push({ t: d.hint });
    if (d.noFuel) o.push({ t: j.noFuel || d.noFuel });
    return o;
  }
  /* Briefkopf; liefert die Höhe der goldenen Linie */
  function head(F, d, x, y, w, maxH, big) {
    var L = window.SPLogo && window.SPLogo.get(), s = L && window.SPLogo.fit(w * 0.38, maxH), pos = L ? L.pos : "";
    var tx = x, tw = w, z = big ? 14 : 11.5, sm = big ? 8.5 : 7.5, al = "", ty = y + (big ? 5 : 4), ln = [["Schornsteinfegerbetrieb", MUTE]], b = bizLines(d);
    if (b.length) ln.push([b.join(" · "), "#444444"]);
    if (s && pos === "center" && big) { F.logo(x + (w - s.w) / 2, y, s.w, s.h); ty = y + s.h + 6; al = "c"; tx = x + w / 2; }
    else if (s) { F.logo(pos === "right" ? x + w - s.w : x, y, s.w, s.h); if (pos !== "right") tx = x + s.w + 4; tw = w - s.w - 4; }
    F.t(tx, ty, d.business, z, { b: true, fit: tw, min: 7, al: al });
    ln.forEach(function (l) { ty += big ? 4.3 : 3.7; F.t(tx, ty, l[0], sm, { c: l[1], fit: tw, min: 5.5, al: al }); });
    var yy = Math.max(ty + 2.4, s && !(pos === "center" && big) ? y + s.h + 1.8 : 0);
    F.l(x, yy, x + w, yy, GOLD, 0.5);
    return yy;
  }

  /* Textseite der Postkarte, 148 × 105 mm. Bei viel Text wird sie stufenweise enger (2: ohne QR-Code) */
  function cardText(j) {
    for (var v = 0, r; v < 5; v++) { r = cardTextAt(j, v); if (r.end <= 99.5) break; }
    return r.F;
  }
  function cardTextAt(j, v) {
    var d = j.d, F = new Face(148, 105), X = 9, W = 130, y = head(F, d, X, v ? 6.5 : 8, W, v ? 10.5 : 12.5), hints = shortHints(j);
    var hz = [7.5, 7.5, 7, 6.5, 6][v], hl = hz * 0.43, B = v ? 0 : 5.4;
    y += v ? 4.6 : 5.6; F.t(X, y, "Terminvorschlag" + (d.attempt > 1 ? " · " + d.attemptText : ""), d.last ? 9.5 : 8, { b: true, c: d.last ? RED : GTXT });
    y += v ? 5.8 : 6.6; F.t(X, y, "Ihr Schornsteinfeger kommt …", v ? 14 : 16, { b: true });
    var hasQr = v < 2 && !!(window.SPQr && window.SPQr.on() && window.SPQr.svg(d, "1mm")), top = y + (v ? 2.4 : 3.2), xR = X + 84;
    if (B) { F.r(X, top, W, B, { f: DARK }); F.t(X + 3, top + 3.9, "Ihr Terminvorschlag", 8.5, { b: true, c: "#ffffff" }); }
    y = top + B + 3.8; F.t(X + 3, y, "Datum", 7, { c: MUTE }); F.t(xR, y, "Uhrzeit", 7, { c: MUTE });
    y += 5; F.t(X + 3, y, d.dateStr, 13, { b: true, fit: 79 }); F.t(xR, y, d.time + " Uhr", 13, { b: true, fit: W - 87 });
    y += v ? 2.2 : 2.8; F.l(X + 3, y, X + W - 3, y, "#d5d9dd", 0.2);
    y += v ? 3.4 : 3.9; F.t(X + 3, y, d.multi ? "Adressen" : "Adresse", 7, { c: MUTE }); F.t(xR, y, "Arbeiten", 7, { c: MUTE });
    var o = wrapMax((d.multi ? j.places : [d.addrLines.join(", ")]).join(" · "), 9, true, 78, d.multi ? 3 : 2, 6.5), y1 = y, y2, wl = v > 1 ? 3.8 : 4.2;
    o.l.forEach(function (l) { y1 += 4; F.t(X + 3, y1, l, o.z, { b: true }); });
    y2 = flow(F, onWorks(d), xR, y + 4, W - 86, v > 1 ? 8 : 9, wl) - wl;
    y = Math.max(y1, y2) + (v ? 2 : 2.6); F.r(X, top, W, y - top, { s: DARK, lw: 0.35 });
    var box = y, wT = hasQr ? W - 26 : W;
    hints.forEach(function (h) { var q = wrapMax(h.t, hz, h.b, wT, 3, 6); y += v ? 0.6 : 1; q.l.forEach(function (l) { y += hl; F.t(X, y, l, q.z, { b: h.b, c: h.c }); }); });
    var ph = v > 1 ? 8 : 9.5, foot = Math.max(y + (v > 1 ? 3.6 : 4.4), 97 - ph - 3.5); y = foot;
    F.t(X, y, j.own ? "Bitte sagen Sie auch den Bewohnern Bescheid. Passt der Termin nicht? Rufen Sie mich bitte an." : "Passt der Termin nicht? Rufen Sie mich bitte an, wir finden gerne einen anderen.", 8, { fit: wT });
    var py = y + 2; F.r(X, py, 58, ph, { f: PALE, s: GOLD, lw: 0.3 });
    F.t(X + 3, py + ph * 0.62, "Telefon", 7, { c: MUTE }); F.t(X + 35, py + ph * 0.68, d.phone, 13, { b: true, al: "c", fit: 42 });
    F.t(X + 63, py + ph * 0.36, "Mit freundlichen Grüßen", 7.5); F.t(X + 63, py + ph * 0.84, d.employee, 9.5, { b: true, fit: wT - 63 });
    var end = py + ph;
    if (hasQr) { var qy = Math.max(box + 2, 73); F.qr(d, X + W - 21, qy, 21); F.t(X + W - 10.5, qy + 23.6, window.SPQr.caption(), 5.6, { al: "c", c: MUTE }); end = Math.max(end, qy + 24); }
    if (j.nr) F.t(X + 63 + 40, py + ph * 0.36, "Karte " + j.nr, 5, { al: "r", c: "#8a9097" });
    return { F: F, end: end };
  }
  function address(F, j, x, y, w, z, lead) {
    var l = j.to.lines;
    l.forEach(function (s) { wrapMax(s, z, false, w, 2, z - 2).l.forEach(function (t, i) { F.t(x, y, t, z, { fit: w }); y += lead; }); });
  }
  function stamp(F) { F.r(116, 8, 23, 27, { s: "#c4c9ce", lw: 0.2 }); F.t(127.5, 22.3, "Briefmarke", 6, { al: "c", c: "#9aa1a8" }); }
  /* kleines Dach mit Schornstein als Erkennungszeichen */
  function house(F, x, y, k) {
    var q = function (a) { return a.map(function (p) { return [x + p[0] * k, y + p[1] * k]; }); };
    F.p(q([[3, 30], [3, 17], [20, 2.5], [37, 17], [37, 30]]), { s: GOLD, lw: 0.7 });
    F.p(q([[-1, 20.3], [20, 2], [41, 20.3]]), { s: GOLD, lw: 0.9 });
    F.p(q([[27.5, 8.5], [27.5, -2], [33, -2], [33, 13.3]]), { s: GOLD, lw: 0.7 });
    F.p(q([[15.5, 30], [15.5, 20], [24.5, 20], [24.5, 30]]), { s: GOLD, lw: 0.6 });
  }
  /* Adressseite der zweiseitigen Karte */
  function cardAddress(j) {
    var d = j.d, F = new Face(148, 105), y = 11;
    F.t(9, y, d.business, 8, { b: true, fit: 62 });
    bizLines(d).forEach(function (l) { y += 3.5; F.t(9, y, l, 7.5, { c: "#444444", fit: 62 }); });
    if (j.nr) { y += 4; F.t(9, y, "Karte " + j.nr, 5, { c: "#8a9097" }); }
    stamp(F); house(F, 10, 50, 0.95);
    address(F, j, 72, 53, 61, 11.5, 6);
    return F;
  }
  /* Einseitig: links der Termin, rechts Anschrift und Marke. Die unteren 15 mm braucht die Post für ihren Strichcode */
  function cardOne(j) {
    for (var k = 1, r; k > 0.6; k -= 0.05) { r = cardOneAt(j, k); if (r.end <= 89.5) break; }
    return r.F;
  }
  function cardOneAt(j, k) {
    var d = j.d, F = new Face(148, 105), X = 8, W = 53, y = 11.5, g = function (v) { return v * k; };
    F.t(X, y, d.business, g(9.5), { b: true, fit: W });
    F.t(X, y += g(3.4), "Schornsteinfegerbetrieb", g(6.5), { c: MUTE });
    if (bizLines(d).length) F.t(X, y += g(3), bizLines(d).join(" · "), g(6.5), { c: "#444444", fit: W, min: 5 });
    F.l(X, y += g(2), X + W, y, GOLD, 0.5);
    y += g(5); F.t(X, y, "Terminvorschlag" + (d.attempt > 1 ? " · " + d.attemptText : ""), 8, { b: true, c: d.last ? RED : GTXT, fit: W });
    y += g(5); F.t(X, y, "Ihr Schornsteinfeger kommt", 11, { b: true, fit: W });
    y += g(2.4); F.r(X, y, W, 16.5, { f: PALE, s: GOLD, lw: 0.3 });
    var p = d.dateStr.split(", ");
    F.t(X + 3, y + 4.4, p[0] + (p[1] ? "," : ""), 8); F.t(X + 3, y + 9.4, p.slice(1).join(", ") || p[0], 12, { b: true, fit: W - 6 }); F.t(X + 3, y + 14.4, d.time + " Uhr", 11, { b: true, fit: W - 6 });
    y = flow(F, onWorks(d), X, y + 16.5 + g(4.8), W, g(8), g(3.8)) - g(3.8);
    var pl = wrapMax((d.multi ? j.places : [d.addrLines.join(", ")]).join(" · "), g(7.5), false, W, 2, 5.5);
    pl.l.forEach(function (l) { y += g(3.5); F.t(X, y, l, pl.z, { c: "#444444" }); });
    shortHints(j).forEach(function (h) { var q = wrapMax(h.t, 6.5 * k, h.b, W, 4, 5); y += g(0.8); q.l.forEach(function (l) { y += g(2.7); F.t(X, y, l, q.z, { b: h.b, c: h.c }); }); });
    var qr = y < 70 && F.qr(d, X + W - 16, 72.5, 16), w = qr ? W - 18 : W;
    y = Math.max(y + g(4.6), 77); F.t(X, y, qr ? "Passt es nicht?" : "Passt es nicht? Rufen Sie mich bitte an:", 7.5, { fit: w });
    F.t(X, y += 4.8, d.phone, 12.5, { b: true, fit: w }); F.t(X, y += 3.8, d.employee, 8, { fit: w });
    stamp(F); address(F, j, 75, 53, 58, 11.5, 6);
    return { F: F, end: y };
  }

  /* Brief, A4: Anschrift im Fenster (DIN 5008, Form B) */
  function letter(j) {
    for (var k = 1, r; k > 0.55; k -= 0.03) { r = letterAt(j, k); if (r.end <= 287) break; }
    return r.F;
  }
  function letterAt(j, k) {
    var d = j.d, F = new Face(210, 297), X = 25, W = 165, g = function (v) { return v * k; }, z = 10.5 * k, ld = 5.1 * k;
    head(F, d, X, 11, W, window.SPLogo && window.SPLogo.pos() === "center" ? 11 : 20, true);
    var ret = [d.business].concat(bizLines(d)).filter(function (t) { return !/^\[/.test(t); }).join(" · ");
    F.t(X, 59, ret, 6.5, { c: "#444444", fit: 80, min: 4.5 }); F.l(X, 60.3, X + 80, 60.3, "#9aa1a8", 0.15);
    address(F, j, X, 67, 80, 11, 5.1);
    var iy = 50, inf = function (a, b) { if (!b) return; F.t(132, iy, a, 7.5, { c: MUTE }); F.t(132, iy += 4.4, b, 9.5, { fit: 58 }); iy += 6; };
    inf("Datum", j.today); inf("Ihr Ansprechpartner", d.employee); inf("Telefon", d.phone); inf("Kundennummer", j.knr);
    [105, 210].forEach(function (m) { F.l(4.5, m, 8.5, m, "#9aa1a8", 0.2); });

    var y = 102; F.t(X, y, "Terminvorschlag" + (d.attempt > 1 ? " · " + d.attemptText : ""), d.last ? 12 : 9.5, { b: true, c: d.last ? RED : GTXT });
    y += 8; F.t(X, y, "Ihr Schornsteinfeger kommt …", 18, { b: true });
    y += g(9); F.t(X, y, j.hello, z); y += g(6.8);
    var biz = words(d.business, true); if (biz.length) biz[biz.length - 1].t += ",";
    y = flow(F, words("als Schornsteinfegergeselle im Auftrag von").concat(biz, words("Schornsteinfegermeister, möchte ich Sie darüber informieren, dass " + (j.own ? (d.multi ? "in Ihren Häusern (siehe Terminadressen)" : "in Ihrem Haus (siehe Terminadresse)") : "bei Ihnen") + " die nächste"), onWorks(d), words("ansteht.")), X, y, W, z, ld) + g(1.2);
    F.t(X, y, "Hiermit schlage ich Ihnen folgenden Termin vor:", z);
    var top = y + g(4.5), xR = X + 103; F.r(X, top, W, 7, { f: DARK }); F.t(X + 5, top + 4.9, "Ihr Terminvorschlag", 10.5, { b: true, c: "#ffffff" });
    y = top + 7 + g(5.5); F.t(X + 5, y, "Datum", 8, { c: MUTE }); F.t(xR, y, "Uhrzeit", 8, { c: MUTE });
    y += 1 + g(5.4); F.t(X + 5, y, d.dateStr, Math.max(13, 15 * k), { b: true, fit: 94 }); F.t(xR, y, d.time + " Uhr", Math.max(13, 15 * k), { b: true, fit: W - 108 });
    y += g(4); F.l(X + 5, y, X + W - 5, y, "#d5d9dd", 0.2);
    y += g(5); F.t(X + 5, y, d.multi ? "Terminadressen" : "Terminadresse", 8, { c: MUTE });
    [d.customer].concat(d.addrLines).filter(Boolean).forEach(function (l) { wrap(l, 11 * k, true, W - 10).forEach(function (t) { y += g(5.1); F.t(X + 5, y, t, 11 * k, { b: true }); }); });
    if (j.bewohner) { y += g(4.8); F.t(X + 5, y, "Bewohner: " + j.bewohner, 9.5 * k, { fit: W - 10 }); }
    if (d.notes) { y = flow(F, [{ t: "Hinweis:", b: true }].concat(words(d.notes)), X + 5, y + g(6), W - 10, 9.5 * k, 4.5 * k) - 4.5 * k; }
    y += g(4.5); F.r(X, top, W, y - top, { s: DARK, lw: 0.35 });
    var box = function (title, text, f, c, str) {
      var T = new Face(1, 1), zz = 9.5 * k, l2 = 4.5 * k, tk = [{ t: title, b: true }].concat(words(text, str)), h = flow(T, tk, X + 5, 0, W - 10, zz, l2) + g(4.6);
      y += g(4); F.r(X, y, W, h, { f: f, s: c, lw: 0.3 }); flow(F, tk, X + 5, y + g(5.6), W - 10, zz, l2); y += h;
    };
    if (d.last) box("3. und letzte Anmeldung!", "Nach dem Schornsteinfeger-Handwerksgesetz (SchfHwG, § 1 Abs. 1) sind Sie als Eigentümer verpflichtet, die im Feuerstättenbescheid festgelegten Arbeiten durchführen zu lassen.", "#fdecec", RED, true);
    if (d.noFuel) box(d.noFuelTitle + ":", d.noFuel, PALE, GOLD);
    if (d.hint) box("Hinweis zur Feststoffmessung:", d.hint, PALE, GOLD);
    if (d.payText) box("Bezahlung vor Ort:", d.payText, "#edf6ee", "#3d8b4f");
    y += g(8.5);
    wrap(j.own ? "Bitte sorgen Sie dafür, dass wir an diesem Termin ins Haus kommen, und sagen Sie auch den Bewohnern Bescheid. Passt der Termin nicht, rufen Sie mich bitte an. Sie erreichen mich unter:" : "Sollten Sie an diesem Termin verhindert sein, rufen Sie mich bitte an – wir vereinbaren gerne einen alternativen Termin. Sie erreichen mich unter:", z, false, W).forEach(function (l, i) { if (i) y += ld; F.t(X, y, l, z); });
    y += g(4); F.r(X, y, W, 11, { f: PALE, s: GOLD, lw: 0.3 }); F.t(X + 5, y + 7, "Telefon", 9, { c: MUTE }); F.t(X + W / 2, y + 7.6, d.phone, 16, { b: true, al: "c", fit: 100 });
    y += 11 + g(11); F.t(X, y, "Mit freundlichen Grüßen", z); F.t(X, y + g(13), d.employee, z, { b: true });
    var end = y + g(13) + 2;
    if (F.qr(d, X + W - 26, y - 4, 26)) { F.t(X + W - 13, y + 25.3, window.SPQr.caption(), 6.6, { al: "c", c: MUTE }); end = Math.max(end, y + 27); }
    return { F: F, end: end };
  }

  /* ---------- Seiten zusammenstellen ---------- */
  /* Karten liegen gedreht auf A4 hochkant (2 × 2). Die Rückseite ist spiegelbildlich angeordnet: wenden über die lange Kante */
  function cardPages(jobs, o) {
    var one = o.seiten === "eins", out = { all: [], text: [], adr: [] }, per = o.papier === "a6" ? 1 : 4;
    for (var i = 0; i < jobs.length; i += per) {
      var A = per === 1 ? { w: 105, h: 148, items: [] } : { w: 210, h: 297, items: [] }, B = { w: A.w, h: A.h, items: [] };
      jobs.slice(i, i + per).forEach(function (j, n) {
        var c = n % 2, r = n >> 1, y = per === 1 ? 0 : r * 148.5 + 0.25;
        A.items.push({ F: one ? cardOne(j) : cardText(j), x: c * 105, y: y, rot: "l" });
        if (!one) B.items.push({ F: cardAddress(j), x: per === 1 ? 0 : (1 - c) * 105, y: y, rot: "r" });
      });
      if (per === 4) { var M = new Face(210, 297); M.l(105, 6, 105, 291, "#b9bec3", 0.15, true); M.l(6, 148.5, 204, 148.5, "#b9bec3", 0.15, true); A.items.push({ F: M, x: 0, y: 0 }); }
      out.text.push(A); out.all.push(A); if (!one) { out.adr.push(B); out.all.push(B); }
    }
    return out;
  }
  function letterPages(jobs) { return jobs.map(function (j) { return { w: 210, h: 297, items: [{ F: letter(j), x: 0, y: 0 }] }; }); }

  /* ---------- Drucken ---------- */
  function byShare() { return window.navigator.standalone === true || /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); }
  function clean() {
    ["pkPrint", "pkPrintStyle"].forEach(function (i) { var e = document.getElementById(i); if (e) e.remove(); });
    document.body.classList.remove("pk-printing");
  }
  function output(pages, name) {
    clean();
    if (byShare()) { window.SPExtras.deliver(pdf(pages), name + ".pdf"); return; }
    var P = pages[0], st = document.createElement("style"), r = document.createElement("div");
    st.id = "pkPrintStyle"; r.id = "pkPrint"; r.setAttribute("aria-hidden", "true");
    st.textContent = "@page{size:" + P.w + "mm " + P.h + "mm;margin:0}#pkPrint{display:none}@media print{html,body{margin:0!important;padding:0!important;background:#fff!important;height:auto!important;overflow:visible!important}body.pk-printing>*:not(#pkPrint){display:none!important}body.pk-printing>#pkPrint{display:block!important}" +
      "#pkPrint .pk-p{width:" + P.w + "mm;height:" + (P.h - 0.1) + "mm;overflow:hidden;break-after:page;page-break-after:always}#pkPrint .pk-p:last-child{break-after:auto;page-break-after:auto}#pkPrint svg{display:block;width:100%;height:100%}#pkPrint *{-webkit-print-color-adjust:exact;print-color-adjust:exact}}";
    r.innerHTML = pages.map(function (p) { return '<div class="pk-p">' + pageSvg(p) + "</div>"; }).join("");
    document.head.appendChild(st); document.body.appendChild(r); document.body.classList.add("pk-printing");
    /* wie beim Zettel: erst aufräumen, wenn die Seite wieder bedient wird */
    setTimeout(function () {
      var g = function () { document.removeEventListener("pointerdown", g, true); document.removeEventListener("keydown", g, true); if (document.getElementById("pkPrint") === r) clean(); };
      document.addEventListener("pointerdown", g, true); document.addEventListener("keydown", g, true);
    }, 1500);
    setTimeout(function () { window.print(); }, 150);
  }

  /* ---------- Fenster ---------- */
  var css = document.createElement("style");
  css.textContent = ".pk-prev{background:#e9ecef;border-radius:14px;padding:12px;display:flex;flex-wrap:wrap;gap:10px;justify-content:center}.pk-prev figure{margin:0;flex:1 1 250px;max-width:400px}.pk-prev.brief figure{max-width:300px}" +
    ".pk-prev svg{display:block;width:100%;height:auto;background:#fff;box-shadow:0 4px 14px rgba(20,24,28,.18)}.pk-prev figcaption{font-size:.76rem;font-weight:700;color:#5f6870;margin:0 0 5px}" +
    ".pk-fix{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.pk-seg{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 10px}.pk-seg button{border:1.5px solid #d5dadf;background:#fff;border-radius:12px;padding:10px 12px;text-align:left;font:inherit;color:inherit;cursor:pointer}.pk-seg button.on{border-color:#c79a42;background:#fbf5e7;box-shadow:inset 0 0 0 1px #c79a42}.pk-seg b{display:block;font-size:.95rem}.pk-seg span{display:block;font-size:.78rem;line-height:1.35;color:#5f6870}" +
    ".pk-nav{display:flex;align-items:center;justify-content:center;gap:12px;margin:9px 0 0;font-weight:700;font-size:.88rem}.pk-nav button{min-width:44px}" +
    ".pk-opt{margin:12px 0 0;display:grid;gap:10px}.pk-note{margin:10px 0 0;padding:10px 13px;border-radius:12px;background:#fff3dc;color:#7a4600;font-size:.86rem;line-height:1.45;font-weight:600}.pk-note b{display:block}.pk-help{margin:10px 0 0;font-size:.84rem;line-height:1.5;color:#5f6870}";
  document.head.appendChild(css);

  function names(l) { return l.slice(0, 6).map(function (j) { return E(j.name || "ohne Namen"); }).join(", ") + (l.length > 6 ? " und " + (l.length - 6) + " weitere" : ""); }
  function dayText(iso) { return String(iso).split("-").reverse().join("."); }

  /* jobs: [{ d, to, name, places, hello, today, knr, privat }]; opt.printed(jobs) nach dem Drucken */
  function open(art, jobs, opt) {
    opt = opt || {};
    var N = NAME[art], bad = jobs.filter(function (j) { return !j.to.ok; }), good = jobs.filter(function (j) { return j.to.ok; }), at = 0, done = false, half = false;
    var soon = good.filter(function (j) { var t = Date.parse(j.d.iso + "T12:00:00"); return t - Date.now() < 5 * 864e5; }), priv = art === "karte" ? good.filter(function (j) { return j.privat; }) : [];
    good.forEach(function (j, i) { j.nr = good.length > 1 ? i + 1 + "/" + good.length : ""; });
    var html = '<div class="ex-head"><strong>' + N[2] + " " + (good.length === 1 ? N[0] : good.length + " " + N[1]) + ' drucken</strong><button type="button" class="btn btn-light" data-x="close">Schließen</button></div>';
    if (good.length && art === "karte") html += '<div class="pk-seg" role="group" aria-label="Postkarte"><button type="button" data-x="zwei"><b>Zweiseitig</b><span>Termin vorne, Anschrift hinten</span></button><button type="button" data-x="eins"><b>Einseitig</b><span>Termin und Anschrift auf einer Seite</span></button></div>';
    if (good.length) html += '<div class="pk-prev ' + art + '"></div>' + (good.length > 1 ? '<div class="pk-nav"><button type="button" class="btn btn-light" data-x="prev" aria-label="Vorherige">‹</button><span></span><button type="button" class="btn btn-light" data-x="next" aria-label="Nächste">›</button></div>' : "") + (opt.edit ? '<div class="pk-nav"><button type="button" class="btn btn-light" data-x="edit">✏️ Empfänger ändern</button></div>' : "");
    if (bad.length) html += '<div class="pk-note"><b>Anschrift unvollständig: ' + names(bad) + "</b>Straße, PLZ und Ort ergänzen. " + (bad.length === 1 ? "Der Termin bleibt" : "Die Termine bleiben") + " so lange im Druckpool." + (opt.edit ? '<span class="pk-fix">' + bad.map(function (j, i) { return j.kid && i < 6 ? '<button type="button" class="btn btn-light" data-x="fix" data-i="' + i + '">✏️ ' + E(j.name || "Kunde") + "</button>" : ""; }).join("") + "</span>" : "") + "</div>";
    if (soon.length) html += '<div class="pk-note"><b>Termin schon bald: ' + soon.slice(0, 5).map(function (j) { return E(j.name || "ohne Namen") + " (" + dayText(j.d.iso) + ")"; }).join(", ") + (soon.length > 5 ? " …" : "") + "</b>Die Post braucht oft bis zu drei Werktage. Vielleicht besser einwerfen oder anrufen.</div>";
    if (art === "karte" && good.some(function (j) { return j.d.last; })) html += '<div class="pk-note"><b>3. und letzte Anmeldung: ' + names(good.filter(function (j) { return j.d.last; })) + "</b>Besser als Brief schicken, denn eine Postkarte kann jeder lesen.</div>";
    if (priv.length) html += '<div class="pk-note"><b>Steht nicht auf der Karte: ' + names(priv) + "</b>Hinweise für den Kunden und Beträge lässt die App weg, weil eine Postkarte jeder lesen kann. Sollen sie mit, nimm den Brief.</div>";
    if (jobs.length && (!String(jobs[0].d.bizAddr || "").trim() || /^\[/.test(jobs[0].d.business))) html += '<div class="pk-note"><b>Dein Absender fehlt</b>Trage unter „Meine Angaben“ den Betrieb und seine Anschrift ein. Nur so kommt eine unzustellbare Anmeldung zurück.</div>';
    if (good.length && art === "karte") html += '<div class="pk-opt"><div class="field"><label for="pkPapier">Papier</label><select id="pkPapier"><option value="a4">A4-Karton, 4 Karten je Blatt, danach schneiden</option><option value="a6">Fertige Karten in A6 (105 × 148 mm)</option></select></div>' +
      '<div class="field" id="pkWenden"><label for="pkSeiten">Rückseite drucken</label><select id="pkSeiten"><option value="auto">Der Drucker wendet selbst</option><option value="hand">Ich wende das Papier selbst</option></select></div></div>';
    if (good.length) html += '<p class="pk-help"></p><div class="ex-acts">' + (opt.other ? '<button type="button" class="btn btn-light" data-x="other">' + (art === "karte" ? "✉️ Als Brief" : "📮 Als Postkarte") + "</button>" : "") + '<button type="button" class="btn btn-primary" data-x="go"></button></div>';
    var bg = window.SPExtras.sheet(html, N[1] + " drucken"), q = function (s) { return bg.querySelector(s); }, o = read();
    if (good.length && art === "karte") { q("#pkPapier").value = o.papier; q("#pkSeiten").value = o.seiten === "eins" ? "auto" : o.seiten; }

    function paint() {
      if (!good.length) return;
      var j = good[at], fig = function (F, t) { return "<figure><figcaption>" + t + "</figcaption>" + pageSvg({ w: F.w, h: F.h, items: [{ F: F, x: 0, y: 0 }] }) + "</figure>"; };
      q(".pk-prev").innerHTML = art === "brief" ? fig(letter(j), "Brief, A4") : o.seiten === "eins" ? fig(cardOne(j), "Karte, eine Seite") : fig(cardText(j), "Textseite") + fig(cardAddress(j), "Adressseite");
      if (art === "karte") {
        q("#pkWenden").hidden = o.seiten === "eins";
        ["zwei", "eins"].forEach(function (v) { var b = q('[data-x="' + v + '"]'), on = (v === "eins") === (o.seiten === "eins"); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
      }
      if (q('[data-x="edit"]')) q('[data-x="edit"]').hidden = !j.kid;
      if (q(".pk-nav span")) { q(".pk-nav span").textContent = at + 1 + " von " + good.length; }
      q(".pk-help").innerHTML = art === "brief"
        ? "Zweimal falten, oberes Drittel nach außen: Die Anschrift sitzt dann im Fenster eines Umschlags <strong>DIN lang mit Fenster</strong>. Beim Drucken <strong>100 %</strong> (Tatsächliche Größe) wählen."
        : "Die Post verlangt für Postkarten festes Papier ab <strong>150 g/m²</strong>. Beim Drucken <strong>100 %</strong> (Tatsächliche Größe)" + (o.seiten === "auto" ? " und <strong>beidseitig, über die lange Kante</strong> wählen." : " wählen.") + (o.seiten === "hand" ? " Erst die Textseiten drucken, den Stapel wenden, dann die Adressseiten." + (good.length > 1 ? " Die kleine Nummer muss auf beiden Seiten gleich sein." : "") + " Am besten vorher mit normalem Papier probieren." : "");
      q('[data-x="go"]').textContent = art === "karte" && o.seiten === "hand" ? (half ? "🖨 2. Adressseiten drucken" : "🖨 1. Textseiten drucken") : "🖨 " + (good.length === 1 ? N[0] : good.length + " " + N[1]) + " drucken";
    }
    /* Adressen ohne Druck bleiben offen */
    function finish() { if (!done) { done = true; if (opt.printed) opt.printed(good); } }
    bg.addEventListener("change", function (e) {
      if (e.target.id !== "pkPapier" && e.target.id !== "pkSeiten") return;
      choose(o.seiten === "eins");
    });
    function choose(eins) { o = { papier: q("#pkPapier").value, seiten: eins ? "eins" : q("#pkSeiten").value }; half = false; write(o); paint(); }
    bg.addEventListener("click", function (e) {
      var b = e.target.closest("[data-x]"); if (!b) return;
      var x = b.getAttribute("data-x");
      if (x === "close") { bg.remove(); return; }
      if (x === "prev" || x === "next") { at = (at + (x === "next" ? 1 : good.length - 1)) % good.length; paint(); return; }
      if (x === "zwei" || x === "eins") { choose(x === "eins"); return; }
      if (x === "edit" || x === "fix") { var je = x === "edit" ? good[at] : bad[+b.getAttribute("data-i")]; bg.remove(); opt.edit(je); return; }
      if (x === "other") { bg.remove(); opt.other(art === "karte" ? "brief" : "karte"); return; }
      if (x !== "go") return;
      var name = (good.length === 1 ? N[0] : N[1]) + "_" + good[0].d.iso;
      if (art === "brief") { output(letterPages(good), name); finish(); bg.remove(); return; }
      var P = cardPages(good, o);
      if (o.seiten !== "hand") { output(P.all, name); finish(); bg.remove(); return; }
      if (!half) { output(P.text, name + "_1_Text"); half = true; paint(); return; }
      output(P.adr, name + "_2_Adresse"); finish(); bg.remove();
    });
    paint();
    return bg;
  }

  window.SPPost = { KEY: KEY, NAME: NAME, recipient: recipient, open: open, _test: { cardPages: cardPages, letterPages: letterPages, pdf: pdf, pageSvg: pageSvg, cardText: cardText, cardAddress: cardAddress, cardOne: cardOne, letter: letter } };
})();
