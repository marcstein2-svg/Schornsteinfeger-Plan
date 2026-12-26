/*! Schornstein Planer – © 2026 Marc-André Stein-Bakowski. Alle Rechte vorbehalten.
 *  Kopieren, Verändern, Weitergeben oder Verkaufen – auch in Teilen – nur mit
 *  vorheriger schriftlicher Zustimmung. Nutzungsbedingungen: https://www.schornstein-planer.de/#nutzung */
/* ============================================================
   RESTELISTEN EINLESEN
   Liest eine Resteliste (PDF oder Foto) ein, zieht Kundennummer (LNr) und
   Straße heraus und legt daraus Kunden ohne Namen an. Vorhandene
   Kundennummern werden übersprungen.

   - Textfähige PDFs: Text wird direkt gelesen.
   - Fotos / eingescannte PDFs: Texterkennung (Tesseract) im Browser.
     Die Bibliotheken werden beim ersten Mal aus dem Internet geladen
     (danach liegen sie im Browser-Zwischenspeicher). Das Bild verlässt
     das Gerät nicht.
   - Alternativ: Text einfügen (z. B. aus „Text im Foto“ am iPhone).
   ============================================================ */
(function () {
  "use strict";

  var K = window.SPKunden;
  if (!K) return;

  var CDN = {
    tess: "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js",
    pdf: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
    pdfWorker: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"
  };
  var LAST_KEY = "schornstein-planer-kunden-restort";

  /* ---------- Text → Zeilen (LNr + Straße) ---------- */

  function lev(a, b) {
    var m = a.length, n = b.length, i, j, prev = [], cur;
    if (!m) return n;
    if (!n) return m;
    for (j = 0; j <= n; j++) prev[j] = j;
    for (i = 1; i <= m; i++) {
      cur = [i];
      for (j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[n];
  }

  function cleanText(s) {
    return String(s || "")
      .replace(/[’'`´"“”„|_°•·]/g, " ")
      .replace(/[^0-9A-Za-zÄÖÜäöüß.\-\/ ]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  /* „Rest“ einer Zeile (alles nach der Kundennummer) → Straße + Hausnummer */
  function splitAddress(rest) {
    var toks = String(rest || "").replace(/^[\s|!\[\]'‘’_.:;]+/, "").split(/\s+/).filter(Boolean);
    var keep = [];
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i];
      /* Beginn der nächsten Spalte (Abrechnungsart wie QQ–/Q-Q/— oder ein Datum) */
      if (/\//.test(t) || /^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(t) || /^[QR\-–—.,:;~=]{2,}$/.test(t) || t.indexOf("|") >= 0) {
        if (t.indexOf("|") > 0 && !/\//.test(t)) keep.push(t.split("|")[0]);
        break;
      }
      keep.push(t);
    }
    var s = cleanText(keep.join(" "));
    var house = "";
    var t = s.split(" ").filter(Boolean), j = -1, k;
    for (k = t.length - 1; k >= 1; k--) {
      if (/^\d+[A-Za-z]?$/.test(t[k])) { j = k; break; }
    }
    if (j >= 1 && t.length - j <= 3 && t.slice(j + 1).every(function (x) { return x.length <= 3; })) {
      house = t[j];
      if (/^\d+$/.test(house) && /^[a-eA-E]$/.test(t[j + 1] || "")) house += t[j + 1];
      s = t.slice(0, j).join(" ");
    } else {
      var m2 = /^(.*[A-Za-zÄÖÜäöüß.])(\d+[A-Za-z]?)$/.exec(s);
      if (m2) { s = m2[1]; house = m2[2]; }
    }
    house = house.replace(/[A-Z]$/, function (c) { return c.toLowerCase(); });
    return { street: s.replace(/^[\s.\-\/]+|[\s.\-\/]+$/g, "").replace(/\s+/g, " "), house: house };
  }

  function normNr(a, b) {
    return String(parseInt(a, 10)) + "." + b;
  }

  /* Zeilen → Liste { nr, street, house, note } */
  function parseLines(lines) {
    var rows = [];
    (lines || []).forEach(function (line) {
      var l = String(line || "").replace(/^[^0-9]{0,4}/, "");
      var nr = null, rest = null, m;

      if ((m = /^(\d{2})\s*-\s*(\d{3})\s*-\s*(\d{4})\s+(.*)$/.exec(l))) {
        nr = m[1] + "-" + m[2] + "-" + m[3];
        rest = m[4];
      } else if ((m = /^(\d{3,4})\s*[,.]\s*(\d{3})(?!\d)\s*(.*)$/.exec(l))) {
        nr = normNr(m[1], m[2]);
        rest = m[3];
      }
      if (nr === null) return;

      var a = splitAddress(rest);
      if (!a.street && !a.house) return;
      rows.push({ nr: nr, street: a.street, house: a.house, note: "" });
    });

    unifyStreets(rows);
    flagOrder(rows);
    return rows;
  }

  /* Schreibfehler der Texterkennung in Straßennamen angleichen:
     häufige Schreibweisen (mind. 3×) ersetzen seltene, sehr ähnliche */
  function unifyStreets(rows) {
    var count = {};
    rows.forEach(function (r) { if (r.street) count[r.street] = (count[r.street] || 0) + 1; });
    var good = Object.keys(count).filter(function (s) { return count[s] >= 3; }).sort(function (a, b) { return count[b] - count[a]; });

    rows.forEach(function (r) {
      if (!r.street || count[r.street] >= 3 || !good.length) return;
      var own = r.street.toLowerCase(), best = null, bd = 99;
      good.forEach(function (g) {
        var d = lev(own, g.toLowerCase());
        if (d < bd) { bd = d; best = g; }
      });
      if (best && bd <= Math.max(2, Math.round(best.length * 0.2))) {
        r.street = best;
        r.note = "fix";
      }
    });
  }

  /* Wenn die Liste aufsteigend sortiert ist, fallen Lesefehler in der Nummer auf */
  function flagOrder(rows) {
    var val = rows.map(function (r) {
      var m = /^(\d+)\.(\d{3})$/.exec(r.nr);
      return m ? parseInt(m[1], 10) * 1000 + parseInt(m[2], 10) : null;
    });
    var pairs = 0, asc = 0, i;
    for (i = 1; i < val.length; i++) {
      if (val[i] === null || val[i - 1] === null) continue;
      pairs++;
      if (val[i] >= val[i - 1]) asc++;
    }
    if (pairs < 5 || asc / pairs < 0.8) return;
    for (i = 0; i < val.length; i++) {
      if (val[i] === null) continue;
      var prev = i > 0 ? val[i - 1] : null, next = i < val.length - 1 ? val[i + 1] : null;
      if ((prev !== null && val[i] < prev) || (next !== null && val[i] > next && (prev === null || val[i] >= prev))) {
        if (!rows[i].note || rows[i].note === "fix") rows[i].note = "order";
      }
    }
  }

  /* ---------- Bild vorbereiten (Gitterlinien weg, nur LNr + Straße) ---------- */

  function groups(idx, gap) {
    var g = [];
    idx.forEach(function (c) {
      if (g.length && c - g[g.length - 1][g[g.length - 1].length - 1] <= gap) g[g.length - 1].push(c);
      else g.push([c]);
    });
    return g;
  }

  function prepCanvas(src) {
    var w = src.width, h = src.height, x, y, i;
    var d = src.getContext("2d").getImageData(0, 0, w, h).data;
    var g = new Float32Array(w * h), sum = 0;

    for (i = 0; i < w * h; i++) {
      var v = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2];
      g[i] = v;
      sum += v;
    }

    var thr = sum / (w * h) - 35;
    var cf = new Float32Array(w), cmax = 0;
    for (y = 0; y < h; y++) {
      var row = y * w;
      for (x = 0; x < w; x++) if (g[row + x] < thr) cf[x]++;
    }
    for (x = 0; x < w; x++) { cf[x] /= h; if (cf[x] > cmax) cmax = cf[x]; }

    var lim = Math.max(0.15, cmax * 0.6), cand = [];
    for (x = 0; x < w; x++) if (cf[x] >= lim) cand.push(x);
    var xs = groups(cand, 30).map(function (gr) {
      return Math.round(gr.reduce(function (a, b) { return a + b; }, 0) / gr.length);
    });

    var x0, x1, gridMode = xs.length >= 3 && cmax > 0.3;
    if (gridMode) { x0 = xs[0] + 2; x1 = xs[2] - 2; }
    else { x0 = 0; x1 = w; }
    if (x1 - x0 < 60) { x0 = 0; x1 = w; gridMode = false; }

    var cw = x1 - x0, bin = new Uint8Array(cw * h), cs = 0;
    for (y = 0; y < h; y++) for (x = 0; x < cw; x++) cs += g[y * w + x0 + x];
    var thr2 = cs / (cw * h) - 35;
    for (y = 0; y < h; y++) for (x = 0; x < cw; x++) bin[y * cw + x] = g[y * w + x0 + x] < thr2 ? 1 : 0;

    if (gridMode) {
      var rf = new Float32Array(h), cf2 = new Float32Array(cw);
      for (y = 0; y < h; y++) for (x = 0; x < cw; x++) if (bin[y * cw + x]) { rf[y]++; cf2[x]++; }
      var kill = new Uint8Array(cw * h);
      for (y = 0; y < h; y++) if (rf[y] / cw > 0.6) for (x = 0; x < cw; x++) { var a1 = Math.max(0, y - 1), a2 = Math.min(h - 1, y + 1); for (var yy = a1; yy <= a2; yy++) kill[yy * cw + x] = 1; }
      for (x = 0; x < cw; x++) if (cf2[x] / h > 0.5) for (y = 0; y < h; y++) kill[y * cw + x] = 1;   /* senkrechte Linien ohne Rand, sonst verschwindet der erste Buchstabe (H, L …) */
      for (i = 0; i < kill.length; i++) if (kill[i]) bin[i] = 0;
    }

    var c1 = document.createElement("canvas");
    c1.width = cw; c1.height = h;
    var ctx1 = c1.getContext("2d"), img = ctx1.createImageData(cw, h);
    for (i = 0; i < bin.length; i++) {
      var o = bin[i] ? 0 : 255;
      img.data[4 * i] = o; img.data[4 * i + 1] = o; img.data[4 * i + 2] = o; img.data[4 * i + 3] = 255;
    }
    ctx1.putImageData(img, 0, 0);

    var sc = gridMode && cw * h * 4 <= 12e6 ? 2 : 1;
    if (sc === 1) return c1;
    var c2 = document.createElement("canvas");
    c2.width = cw * sc; c2.height = h * sc;
    var ctx2 = c2.getContext("2d");
    ctx2.imageSmoothingEnabled = true; ctx2.imageSmoothingQuality = "high";
    ctx2.fillStyle = "#fff"; ctx2.fillRect(0, 0, c2.width, c2.height);
    ctx2.drawImage(c1, 0, 0, c2.width, c2.height);
    return c2;
  }

  /* ---------- Bibliotheken / Einlesen ---------- */

  function loadScript(src, test) {
    return new Promise(function (resolve, reject) {
      if (test && test()) return resolve();
      var s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("load")); };
      document.head.appendChild(s);
    });
  }

  var worker = null;

  function getWorker(progress) {
    if (worker) return Promise.resolve(worker);
    progress("Texterkennung wird geladen (nur beim ersten Mal, ca. 10 MB) …");
    return loadScript(CDN.tess, function () { return window.Tesseract; }).then(function () {
      return window.Tesseract.createWorker("deu", 1, {
        logger: function (m) {
          if (m && m.status === "recognizing text") progress("Erkenne Text … " + Math.round((m.progress || 0) * 100) + " %");
        }
      });
    }).then(function (w) {
      worker = w;
      return Promise.resolve(w.setParameters ? w.setParameters({ tessedit_pageseg_mode: "6", preserve_interword_spaces: "1" }) : null).then(function () { return w; });
    });
  }

  function ocr(canvas, progress) {
    var pre = prepCanvas(canvas);
    return getWorker(progress).then(function (w) {
      progress("Erkenne Text …");
      return w.recognize(pre);
    }).then(function (res) {
      var t = res && res.data && res.data.text ? res.data.text : "";
      return t.split(/\r?\n/);
    });
  }

  function fileToCanvas(file) {
    function draw(srcImg, sw, sh) {
      var scale = 1, longest = Math.max(sw, sh);
      if (longest > 3600) scale = 3600 / longest;
      else if (sw < 1600) scale = 1800 / sw;
      var c = document.createElement("canvas");
      c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
      var ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(srcImg, 0, 0, c.width, c.height);
      return c;
    }
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: "from-image" }).then(function (bm) { return draw(bm, bm.width, bm.height); }, function () { return viaImg(); });
    }
    return viaImg();
    function viaImg() {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(file), im = new Image();
        im.onload = function () { var c = draw(im, im.naturalWidth, im.naturalHeight); URL.revokeObjectURL(url); resolve(c); };
        im.onerror = function () { URL.revokeObjectURL(url); reject(new Error("img")); };
        im.src = url;
      });
    }
  }

  function itemsToLines(items) {
    var map = {};
    items.forEach(function (it) {
      if (!it.str || !it.str.trim()) return;
      var y = Math.round(it.transform[5] / 3);
      (map[y] = map[y] || []).push(it);
    });
    return Object.keys(map).map(Number).sort(function (a, b) { return b - a; }).map(function (y) {
      return map[y].sort(function (a, b) { return a.transform[4] - b.transform[4]; }).map(function (i) { return i.str.trim(); }).join(" ");
    });
  }

  function readPdf(file, progress) {
    progress("PDF wird geöffnet …");
    return loadScript(CDN.pdf, function () { return window.pdfjsLib; }).then(function () {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = CDN.pdfWorker;
      return file.arrayBuffer();
    }).then(function (buf) {
      return window.pdfjsLib.getDocument({ data: buf, isEvalSupported: false }).promise;
    }).then(function (doc) {
      var all = [], p = Promise.resolve();
      for (var n = 1; n <= doc.numPages; n++) {
        (function (pn) {
          p = p.then(function () {
            progress("Lese Seite " + pn + " von " + doc.numPages + " …");
            return doc.getPage(pn).then(function (page) {
              return page.getTextContent().then(function (tc) {
                var lines = itemsToLines(tc.items);
                if (parseLines(lines).length >= 3) { all = all.concat(lines); return; }
                var v0 = page.getViewport({ scale: 1 });
                var scale = Math.min(3600 / Math.max(v0.width, v0.height), 2400 / v0.width);
                var vp = page.getViewport({ scale: Math.max(scale, 1) });
                var c = document.createElement("canvas");
                c.width = Math.round(vp.width); c.height = Math.round(vp.height);
                var ctx = c.getContext("2d", { willReadFrequently: true });
                ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
                return page.render({ canvasContext: ctx, viewport: vp }).promise.then(function () {
                  return ocr(c, progress);
                }).then(function (l) { all = all.concat(l); });
              });
            });
          });
        })(n);
      }
      return p.then(function () { return all; });
    });
  }

  function readFile(file, progress) {
    var isPdf = /pdf$/i.test(file.type) || /\.pdf$/i.test(file.name);
    if (isPdf) return readPdf(file, progress);
    progress("Bild wird vorbereitet …");
    return fileToCanvas(file).then(function (c) { return ocr(c, progress); });
  }

  /* ---------- Oberfläche ---------- */

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  var css = document.createElement("style");
  css.textContent =
    ".rl-top{display:grid;grid-template-columns:96px 1fr;gap:8px;margin-bottom:10px}" +
    ".rl-top label,.rl-lab{display:block;font-size:.78rem;font-weight:700;color:#5b646b;margin-bottom:3px}" +
    ".rl-in{width:100%;min-width:0;box-sizing:border-box;padding:10px;border:1px solid #d5dbe0;border-radius:10px;font:inherit;font-size:16px;background:#fff;color:inherit}" +
    ".rl-in.bad{border-color:#c0392b}" +
    ".rl-pick{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:6px}" +
    ".rl-msg{min-height:1.2em;font-size:.85rem;color:#5b646b;margin:6px 0}" +
    ".rl-msg.err{color:#b03a2e}" +
    ".rl-paste summary{cursor:pointer;font-size:.85rem;color:#5b646b;margin:6px 0}" +
    ".rl-paste textarea{width:100%;box-sizing:border-box;min-height:90px;padding:10px;border:1px solid #d5dbe0;border-radius:10px;font:inherit;font-size:16px}" +
    ".rl-row{display:grid;grid-template-columns:94px 1fr 56px 30px;gap:6px;align-items:center;margin-bottom:2px}" +
    ".rl-row .rl-in{padding:7px 8px;font-size:15px}" +
    ".rl-x{border:0;background:transparent;font-size:1.1rem;color:#8a9298;cursor:pointer;min-height:32px}" +
    ".rl-st{font-size:.74rem;color:#8a9298;margin:0 0 6px 2px;min-height:0}" +
    ".rl-st.warn{color:#b9770e}.rl-st.bad{color:#b03a2e}" +
    ".rl-row.skip .rl-in{opacity:.5}" +
    ".rl-st.have{color:#2e6f45}" +
    ".rl-repl{display:block;font-size:.76rem;font-weight:600;color:#8a4b00;margin-top:2px}" +
    ".rl-head{display:grid;grid-template-columns:94px 1fr 56px 30px;gap:6px;font-size:.72rem;font-weight:700;color:#8a9298;margin:6px 0 2px}" +
    "@media (max-width:600px){.rl-row{grid-template-columns:92px 1fr 50px 26px}.rl-head{grid-template-columns:92px 1fr 50px 26px}}";
  document.head.appendChild(css);

  /* Die eingelesene Liste merken (für „Aufgaben → Restelisten“: Fortschritt, offene Häuser) */
  var RL_KEY = "schornstein-planer-restelisten-v1";

  function cityKey(s) { return String(s || "").trim().toLowerCase().replace(/ß/g, "ss").replace(/\s+/g, " "); }
  function listCity(l) { return l.city || String(l.name || "").split(" · ")[0]; }
  function readLists() {
    try { var o = JSON.parse(localStorage.getItem(RL_KEY) || "null") || {}; return Array.isArray(o.lists) ? o.lists : []; } catch (e) { return []; }
  }
  /* Bisherige Listen für denselben Ort (gleicher Ortsname; PLZ muss passen, wenn beide eine haben) */
  function sameCity(cityName, zipCode) {
    var ck = cityKey(cityName);
    if (!ck) return [];
    return readLists().filter(function (l) { return cityKey(listCity(l)) === ck && (!l.zip || !zipCode || l.zip === zipCode); });
  }

  /* Liste speichern – eine ältere Liste für denselben Ort wird dabei ersetzt */
  function saveList(rows, cityName, zipCode) {
    try {
      var nrs = [];
      rows.forEach(function (r) {
        var p = K.parseNr(r.nr);
        if (!p) return;
        var nr = p.dex ? r.nr : p.haus + "." + String(p.zus).padStart(3, "0");
        if (nrs.indexOf(nr) < 0) nrs.push(nr);
      });
      if (!nrs.length) return null;
      var city = (cityName || "").trim(), zip = (zipCode || "").trim();
      var now = new Date(), d = now.getFullYear() + "-" + ("0" + (now.getMonth() + 1)).slice(-2) + "-" + ("0" + now.getDate()).slice(-2);
      var old = sameCity(city, zip), oldIds = old.map(function (l) { return l.id; });
      if (old.length && listCity(old[0])) city = listCity(old[0]);   // Schreibweise der bisherigen Liste behalten („wahlrod“ → „Wahlrod“)
      var o = JSON.parse(localStorage.getItem(RL_KEY) || "null") || { lists: [] };
      if (!Array.isArray(o.lists)) o.lists = [];
      o.lists = o.lists.filter(function (l) { return oldIds.indexOf(l.id) < 0; });
      var item = {
        id: "rl" + now.getTime().toString(36),
        name: (city || "Resteliste") + " · " + now.getDate() + "." + (now.getMonth() + 1) + ".",
        city: city,
        zip: zip,
        date: d,
        created: now.toISOString(),
        nrs: nrs
      };
      o.lists.push(item);
      localStorage.setItem(RL_KEY, JSON.stringify(o));
      try { window.dispatchEvent(new CustomEvent("sp-restelisten-geaendert", { detail: { id: item.id, replaced: oldIds } })); } catch (e2) {}
      return { list: item, replaced: old };
    } catch (e) { return null; }
  }
  function fmtD(s) { var p = String(s || "").split("-"); return p.length === 3 ? p[2] + "." + p[1] + "." + p[0] : ""; }

  function open() {
    var last = {};
    try { last = JSON.parse(localStorage.getItem(LAST_KEY) || "{}") || {}; } catch (e) {}

    var rows = [];
    var busy = false;

    var ov = document.createElement("div");
    ov.className = "kv-overlay top";
    ov.innerHTML =
      '<div class="kv-sheet" role="dialog" aria-modal="true" aria-label="Restelisten einlesen">' +
      '<div class="kv-sheet-head"><h3>Resteliste einlesen</h3><button type="button" class="btn btn-light" data-r="close">Schließen</button></div>' +
      '<div class="kv-sheet-body">' +
      '<div class="rl-top"><div><label for="rlZip">PLZ</label><input id="rlZip" class="rl-in" inputmode="numeric" maxlength="5" autocomplete="off" value="' + esc(last.zip || "") + '"></div>' +
      '<div><label for="rlCity">Ort</label><input id="rlCity" class="rl-in" autocomplete="off" value="' + esc(last.city || "") + '"></div></div>' +
      '<div class="rl-pick"><button type="button" class="btn btn-gold" data-r="pick">📄 PDF oder Foto wählen</button>' +
      '<input id="rlFile" type="file" accept="application/pdf,image/*" multiple hidden></div>' +
      '<details class="rl-paste"><summary>Oder Text einfügen</summary><textarea id="rlText" placeholder="1793,000 Beilstein 3&#10;1794,000 Beilstein 5"></textarea>' +
      '<button type="button" class="btn btn-light" data-r="parse" style="margin-top:6px">Text auswerten</button></details>' +
      '<div class="rl-msg" id="rlMsg">Gelesen werden die Spalten „LNr“ und „Straße“, alles andere wird ignoriert. Kunden, die schon in der Kundenverwaltung sind, kommen trotzdem als offene Häuser in die Liste. Eine neue Liste für denselben Ort ersetzt die alte.</div>' +
      '<div id="rlList"></div></div>' +
      '<div class="kv-sheet-foot"><strong id="rlCount"></strong><button type="button" class="btn btn-primary" data-r="add" disabled>Übernehmen</button></div></div>';
    document.body.appendChild(ov);

    var $ = function (id) { return ov.querySelector("#" + id); };
    var zip = $("rlZip"), city = $("rlCity"), msg = $("rlMsg");

    function say(t, err) { msg.textContent = t; msg.classList.toggle("err", !!err); }
    function close() { if (busy && !confirm("Das Einlesen läuft noch. Wirklich schließen?")) return; document.removeEventListener("keydown", onKey); ov.remove(); }
    function onKey(e) { if (e.key === "Escape" && !document.querySelector(".kv-overlay.top:not(:last-child)")) close(); }
    document.addEventListener("keydown", onKey);

    function okTop() {
      var okZ = /^\d{5}$/.test(zip.value.trim()), okC = city.value.trim().length >= 2;
      zip.classList.toggle("bad", !okZ); city.classList.toggle("bad", !okC);
      if (!okZ) { say("Bitte zuerst die fünfstellige PLZ eingeben.", true); zip.focus(); return false; }
      if (!okC) { say("Bitte zuerst den Ort eingeben.", true); city.focus(); return false; }
      try { localStorage.setItem(LAST_KEY, JSON.stringify({ zip: zip.value.trim(), city: city.value.trim() })); } catch (e) {}
      return true;
    }

    function stateOf(r, i, existing, seen) {
      var p = K.parseNr(r.nr);
      if (!p) return { c: "bad", t: "Kundennummer ungültig – bitte korrigieren", skip: true };
      var nr = r.nr = (p.dex ? r.nr : p.haus + "." + String(p.zus).padStart(3, "0"));
      if (seen[nr]) return { c: "bad", t: "Nummer kommt in der Liste doppelt vor", skip: true };
      seen[nr] = true;
      if (existing[nr]) return { c: "have", t: "✓ schon in der Kundenverwaltung – kommt in die Liste", have: true };
      if (!r.street.trim()) return { c: "bad", t: "Straße fehlt", skip: true };
      if (r.note === "order") return { c: "warn", t: "⚠ Nummer prüfen (passt nicht in die Reihenfolge)" };
      if (!r.house.trim()) return { c: "warn", t: "⚠ keine Hausnummer erkannt" };
      if (r.note === "fix") return { c: "", t: "Straße an gleiche Schreibweise angeglichen" };
      return { c: "", t: "" };
    }

    var cnt = { all: 0, neu: 0, vorh: 0, warn: 0 };
    function foot() {
      var old = cnt.all ? sameCity(city.value, zip.value.trim()) : [];
      $("rlCount").innerHTML = cnt.all
        ? esc(cnt.all + (cnt.all === 1 ? " Haus" : " Häuser") + (cnt.neu ? " · " + cnt.neu + " neu" : "") + (cnt.vorh ? " · " + cnt.vorh + " vorhanden" : "") + (cnt.warn ? " · " + cnt.warn + " prüfen" : "")) +
          (old.length ? '<small class="rl-repl">ersetzt die bisherige Liste ' + esc(listCity(old[0])) + " vom " + esc(fmtD(old[0].date)) + "</small>" : "")
        : "";
      var add = ov.querySelector('[data-r="add"]');
      add.disabled = !cnt.all;
      add.textContent = cnt.all === 1 ? "1 Haus übernehmen" : cnt.all ? cnt.all + " Häuser übernehmen" : "Übernehmen";
    }
    function render() {
      var existing = {};
      K.list().forEach(function (k) { existing[k.nr] = true; });
      var seen = {}, neu = 0, vorh = 0, warn = 0, html = "";
      if (rows.length) html += '<div class="rl-head"><span>LNr</span><span>Straße</span><span>Nr.</span><span></span></div>';
      rows.forEach(function (r, i) {
        var s = stateOf(r, i, existing, seen);
        if (s.have) vorh++; else if (!s.skip) { neu++; if (s.c === "warn") warn++; }
        html += '<div class="rl-row' + (s.skip ? " skip" : "") + '" data-i="' + i + '">' +
          '<input class="rl-in" data-f="nr" value="' + esc(r.nr) + '" aria-label="Kundennummer">' +
          '<input class="rl-in" data-f="street" value="' + esc(r.street) + '" aria-label="Straße">' +
          '<input class="rl-in" data-f="house" value="' + esc(r.house) + '" aria-label="Hausnummer">' +
          '<button type="button" class="rl-x" data-r="del" aria-label="Zeile entfernen">✕</button></div>' +
          '<div class="rl-st ' + s.c + '">' + esc(s.t) + "</div>";
      });
      $("rlList").innerHTML = html;
      cnt = { all: neu + vorh, neu: neu, vorh: vorh, warn: warn };
      foot();
    }

    function setRows(list, from) {
      rows = list;
      if (!rows.length) { say("Keine Kundennummern gefunden. Ist es die richtige Liste (Spalten LNr und Straße)?", true); render(); return; }
      var w = rows.filter(function (r) { return r.note === "order" || !r.house; }).length;
      say(rows.length + " Zeilen gelesen" + (w ? " – " + w + " mit ⚠ bitte kurz prüfen" : "") + ". Fehler kannst du hier direkt korrigieren.", false);
      render();
    }

    ov.addEventListener("input", function (e) {
      if (e.target === city || e.target === zip) { foot(); return; }
      var f = e.target.getAttribute && e.target.getAttribute("data-f");
      if (!f) return;
      var row = e.target.closest(".rl-row"), r = rows[Number(row.getAttribute("data-i"))];
      r[f] = e.target.value;
      r.note = r.note === "order" && f !== "nr" ? "order" : "";
      clearTimeout(open._t);
      open._t = setTimeout(function () {
        var act = document.activeElement, idx = act && act.closest ? act.closest(".rl-row") : null;
        var keep = idx ? [idx.getAttribute("data-i"), act.getAttribute("data-f"), act.selectionStart] : null;
        render();
        if (keep) { var n = ov.querySelector('.rl-row[data-i="' + keep[0] + '"] [data-f="' + keep[1] + '"]'); if (n) { n.focus(); try { n.setSelectionRange(keep[2], keep[2]); } catch (e2) {} } }
      }, 500);
    });

    ov.addEventListener("click", function (e) {
      var b = e.target.closest("[data-r]");
      if (!b) return;
      var a = b.getAttribute("data-r");
      if (a === "close") return close();
      if (a === "pick") { if (okTop()) $("rlFile").click(); return; }
      if (a === "del") { rows.splice(Number(b.closest(".rl-row").getAttribute("data-i")), 1); render(); return; }
      if (a === "parse") { if (!okTop()) return; setRows(parseLines($("rlText").value.split(/\r?\n/))); return; }
      if (a === "add") {
        if (!okTop()) return;
        var existing = {}, seen = {};
        K.list().forEach(function (k) { existing[k.nr] = true; });
        var out = [], keep = [], have = 0;
        rows.forEach(function (r, i) {
          var s = stateOf(r, i, existing, seen);
          if (s.skip) return;
          keep.push(r);
          if (s.have) have++;
          else out.push({ nr: r.nr, name: "", street: r.street.trim(), house: r.house.trim(), zip: zip.value.trim(), city: city.value.trim() });
        });
        var res = out.length ? K.importData({ kunden: out }) : { added: 0, skipped: 0 };
        var sv = saveList(keep, city.value.trim(), zip.value.trim());
        var av = document.getElementById("aufgabenView");
        alert(
          "✓ Resteliste „" + city.value.trim() + "“ übernommen: " + keep.length + (keep.length === 1 ? " Haus" : " Häuser") + ".\n" +
          (res.added ? res.added + (res.added === 1 ? " Kunde" : " Kunden") + " neu hinzugefügt" + (have ? ", " + have + " schon in der Kundenverwaltung" : "") + "."
            : "Alle Kunden waren schon in der Kundenverwaltung – sie stehen jetzt als offene Häuser in der Liste.") +
          (sv && sv.replaced.length ? "\nDie bisherige Liste vom " + fmtD(sv.replaced[0].date) + " wurde ersetzt." : "") +
          (!av || av.classList.contains("hub-hide") ? "\n\nZu finden unter „Aufgaben & Auswertung“ → Restelisten." : "")
        );
        busy = false;
        close();
      }
    });

    $("rlFile").addEventListener("change", function (e) {
      var files = Array.prototype.slice.call(e.target.files || []);
      e.target.value = "";
      if (!files.length || !okTop()) return;
      busy = true;
      ov.querySelector('[data-r="pick"]').disabled = true;
      var all = [], p = Promise.resolve();
      files.forEach(function (f) {
        p = p.then(function () { return readFile(f, function (t) { say(t, false); }); }).then(function (lines) { all = all.concat(lines); });
      });
      p.then(function () {
        setRows(parseLines(all));
      }).catch(function (err) {
        var net = err && err.message === "load";
        say(net
          ? "Die Texterkennung konnte nicht geladen werden (Internet nötig). Alternativ: Text aus dem Foto kopieren und unter „Oder Text einfügen“ einfügen."
          : "Die Datei konnte nicht gelesen werden. Bitte ein anderes Foto oder PDF versuchen – oder den Text einfügen.", true);
        ov.querySelector(".rl-paste").open = true;
      }).then(function () {
        busy = false;
        var pk = ov.querySelector('[data-r="pick"]'); if (pk) pk.disabled = false;
      });
    });

    setTimeout(function () { (zip.value ? city : zip).focus(); }, 60);
  }

  /* ---------- Knopf in der Kundenverwaltung ---------- */

  function addButton() {
    var tools = document.querySelector("#kundenView .kv-tools");
    if (!tools || document.getElementById("kvResteBtn")) return !!tools;
    var b = document.createElement("button");
    b.type = "button";
    b.id = "kvResteBtn";
    b.className = "btn btn-light";
    b.title = "Resteliste (PDF oder Foto) einlesen: neue Kunden anlegen, offene Häuser unter „Aufgaben & Auswertung“ → Restelisten";
    b.textContent = "📄 Resteliste einlesen";
    b.addEventListener("click", open);
    tools.appendChild(b);
    return true;
  }

  if (!addButton()) document.addEventListener("DOMContentLoaded", addButton);

  window.SPRestelisten = { parseLines: parseLines, prepCanvas: prepCanvas, open: open, saveList: saveList, sameCity: sameCity };
})();
