/*! Schornstein Planer – © 2026 Marc-André Stein-Bakowski. Alle Rechte vorbehalten.
 *  Kopieren, Verändern, Weitergeben oder Verkaufen – auch in Teilen – nur mit
 *  vorheriger schriftlicher Zustimmung. Nutzungsbedingungen: https://www.schornstein-planer.de/#nutzung */
/* Schornstein Planer – Gesamtsicherung
 *
 * Sichert ALLE Daten der App in einer einzigen Datei und liest sie wieder ein:
 * Termine und Einstellungen, Leistung/Übersicht, Kundenverwaltung,
 * Luftverbund-Projekte, Zeiten je Tätigkeit, Ersteller/Betrieb usw.
 *
 * Gesichert wird alles, was die App im Speicher des Geräts ablegt
 * (Einträge, die mit „schornstein“ beginnen) – auch spätere neue Funktionen.
 */
(function () {
  "use strict";

  if (window.SPSicherung) return;

  var SCHEMA = "schornstein-planer-gesamtsicherung";
  var PREFIX = "schornstein";
  var LAST_KEY = "sp-letzte-sicherung";      // Zeitpunkt der letzten Sicherung (nicht Teil der Sicherung)
  var UNDO_KEY = "sp-vor-wiederherstellung"; // Stand vor dem letzten Einlesen (nicht Teil der Sicherung)

  function E(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function fmt(iso) {
    var d = new Date(iso);

    if (isNaN(d)) return "";

    return (
      pad(d.getDate()) + "." + pad(d.getMonth() + 1) + "." + d.getFullYear() +
      ", " + pad(d.getHours()) + ":" + pad(d.getMinutes()) + " Uhr"
    );
  }

  /* ---------- Daten sammeln / schreiben ---------- */

  function collect() {
    var data = {};

    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);

      if (k && k.indexOf(PREFIX) === 0) data[k] = localStorage.getItem(k);
    }

    return data;
  }

  function parse(raw) {
    try {
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  /* Überblick: was ist enthalten? */
  function summary(data) {
    var plan = parse(data["schornstein-planer-v8"]) || {};
    var kd = parse(data["schornstein-planer-kunden-v1"]) || {};
    var lv = parse(data["schornsteinplaner_luftverbund_v2"]) || {};
    var vd = parse(data["schornsteinplaner_vdi3781_v1"]) || {};
    var projects = Array.isArray(lv) ? lv : Array.isArray(lv.projects) ? lv.projects : [];

    var az = parse(data["schornstein-planer-arbeitszeit-v1"]) || {};
    var mg = parse(data["schornstein-planer-maengel-v1"]) || {};
    var rl = parse(data["schornstein-planer-restelisten-v1"]) || {};

    return {
      zeit: az.days && typeof az.days === "object" ? Object.keys(az.days).length : 0,
      maengel: Array.isArray(mg.items) ? mg.items.length : 0,
      listen: Array.isArray(rl.lists) ? rl.lists.length : 0,
      termine: Array.isArray(plan.appointments) ? plan.appointments.length : 0,
      kunden: Array.isArray(kd.kunden) ? kd.kunden.length : 0,
      projekte: projects.length,
      vdi: Array.isArray(vd.list) ? vd.list.filter(function (x) { return x && x.D && x.D.g && (x.D.g.b || x.D.g.nn || x.D.g.ht); }).length : 0,
      eintraege: Object.keys(data).length
    };
  }

  function writeAll(data) {
    var del = [];

    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);

      if (k && k.indexOf(PREFIX) === 0) del.push(k);
    }

    del.forEach(function (k) {
      localStorage.removeItem(k);
    });

    Object.keys(data).forEach(function (k) {
      if (k.indexOf(PREFIX) === 0 && typeof data[k] === "string") localStorage.setItem(k, data[k]);
    });
  }

  /* ---------- Datei teilen / speichern ---------- */

  function askTap(blob, name) {
    return new Promise(function (resolve) {
      var bg = document.createElement("div");

      bg.className = "ex-bg";
      bg.innerHTML =
        '<div class="ex-box" role="dialog" aria-modal="true" aria-label="Sicherung" style="max-width:420px"><strong>Die Sicherung ist fertig</strong>' +
        '<p class="ex-sub">Jetzt noch einmal tippen und „In Dateien sichern“ wählen.</p>' +
        '<div class="ex-acts"><button type="button" class="btn btn-light" data-x="close">Abbrechen</button><button type="button" class="btn btn-primary" data-x="go">\u{1F4BE} Sichern</button></div></div>';
      bg.addEventListener("click", function (e) {
        var b = e.target.closest("[data-x]");

        if (!b) return;

        bg.remove();

        if (b.getAttribute("data-x") !== "go") return resolve(false);

        navigator.share({ files: [new File([blob], name, { type: blob.type })], title: name }).then(
          function () { resolve(true); },
          function () { resolve(false); }
        );
      });
      document.body.appendChild(bg);
    });
  }

  async function shareOrDownload(blob, name) {
    var isIOS =
      /iP(hone|ad|od)/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

    if (isIOS || navigator.standalone === true) {
      try {
        var file = new File([blob], name, { type: blob.type });

        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: name });
          return true;
        }
      } catch (err) {
        if (err && err.name === "AbortError") return false;
        /* Vorbereiten dauerte zu lange (viele Fotos): iPhone verlangt dann einen neuen Fingertipp */
        if (err && err.name === "NotAllowedError" && (await askTap(blob, name))) return true;
      }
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

    return true;
  }

  /* ---------- Sichern ---------- */

  var NOPHOTO_KEY = "sp-sicherung-ohne-fotos";

  function withPhotos() {
    return !!window.SPFotos && localStorage.getItem(NOPHOTO_KEY) !== "1";
  }

  async function backupAll(nameHint) {
    if (typeof nameHint !== "string") nameHint = "";

    var data = collect();
    var d = new Date();
    var stamp = d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
    var now = d.toISOString();

    var payload = {
      schema: SCHEMA,
      version: 1,
      app: "Schornstein Planer",
      exportedAt: now,
      summary: summary(data),
      data: data
    };

    /* Fotos einzeln anhängen (ein einziger riesiger Text würde auf dem Handy zu viel Speicher brauchen) */
    var parts = [JSON.stringify(payload)];

    if (withPhotos() && window.SPFotos.stats().n) {
      var fotos = [];

      try {
        fotos = await window.SPFotos.all();
      } catch (e) {
        if (!confirm("Die Fotos konnten nicht gelesen werden. Ohne Fotos sichern?")) return false;
      }

      parts[0] = parts[0].slice(0, -1) + ',"fotos":[';
      fotos.forEach(function (f, i) {
        parts.push((i ? "," : "") + JSON.stringify(f));
      });
      parts.push("]}");
    }

    var ok = await shareOrDownload(
      new Blob(parts, { type: "application/json" }),
      "Schornstein-Planer-Sicherung-" + (nameHint ? nameHint + "-" : "") + stamp + ".json"
    );

    if (ok) {
      try {
        localStorage.setItem(LAST_KEY, now);
      } catch (e) {}

      render();
    }
    return ok;
  }

  /* ---------- Einlesen ---------- */

  async function restore(payload, label) {
    var sum = summary(payload.data);

    var msg =
      "Alle aktuellen Daten dieser App werden durch " + label + " ersetzt:\n\n" +
      "• " + sum.termine + " Termine\n" +
      "• " + sum.kunden + " Kunden\n" +
      "• " + sum.projekte + " Luftverbund-Projekte\n" +
      "• " + sum.vdi + " Schornsteinhöhen-Berechnungen (VDI 3781)\n" +
      "• " + sum.zeit + " Tage Arbeitszeit\n" +
      "• " + sum.maengel + " Auffälligkeiten\n" +
      "• " + sum.listen + " Restelisten\n" +
      (payload.fotos && payload.fotos.length ? "• " + payload.fotos.length + " Fotos (werden ergänzt, vorhandene bleiben)\n" : "") + "\n" +
      "Der bisherige Stand wird vorher automatisch zwischengespeichert (Rückgängig möglich). Fortfahren?";

    if (!confirm(msg)) return;

    try {
      localStorage.setItem(
        UNDO_KEY,
        JSON.stringify({ savedAt: new Date().toISOString(), data: collect() })
      );
    } catch (e) {
      if (!confirm("Der bisherige Stand konnte nicht zwischengespeichert werden. Trotzdem ersetzen?")) return;
    }

    writeAll(payload.data);

    if (payload.fotos && payload.fotos.length && window.SPFotos) {
      try {
        await window.SPFotos.add(payload.fotos);
      } catch (e) {
        alert("Die Daten sind eingelesen, aber die Fotos konnten nicht gespeichert werden (zu wenig Speicherplatz).");
      }
    }

    /* Stand entspricht jetzt der eingelesenen Sicherung */
    try {
      if (payload.exportedAt) localStorage.setItem(LAST_KEY, payload.exportedAt);
    } catch (e) {}

    location.reload();
  }

  function readFile(file) {
    var reader = new FileReader();

    reader.onload = function () {
      var obj = parse(reader.result);

      if (!obj || obj.schema !== SCHEMA || !obj.data || typeof obj.data !== "object") {
        alert(
          "Das ist keine Gesamtsicherung des Schornstein Planers.\n\n" +
          "Bitte eine Datei „Schornstein-Planer-Sicherung-….json“ wählen."
        );
        return;
      }

      restore(obj, "die Sicherung vom " + (fmt(obj.exportedAt) || "unbekanntem Datum"));
    };

    reader.readAsText(file);
  }

  function undoRestore() {
    var u = parse(localStorage.getItem(UNDO_KEY));

    if (!u || !u.data) return;

    if (!confirm("Den Stand von " + fmt(u.savedAt) + " (vor dem letzten Einlesen) wiederherstellen?")) return;

    writeAll(u.data);
    localStorage.removeItem(UNDO_KEY);
    location.reload();
  }

  /* ---------- Menü oben (neben „Rechtliches“) ---------- */

  var css = document.createElement("style");

  css.textContent =
    ".sg-menu{position:relative;margin-left:auto;z-index:99999}" +
    ".sg-menu + .legal-menu{margin-left:0}" +
    ".sg-menu .nav-ic{margin-right:0}" +
    ".sg-dot{display:none;width:8px;height:8px;border-radius:50%;background:#f0a63a;margin-left:2px}" +
    ".sg-menu.warn .sg-dot{display:inline-block}" +
    ".sg-dropdown{position:absolute;top:calc(100% + 4px);right:0;width:320px;padding:12px;background:#fff;border:1px solid var(--border);border-radius:12px;box-shadow:0 15px 35px rgba(0,0,0,.22);z-index:999999;color:var(--text)}" +
    ".sg-dropdown[hidden]{display:none!important}" +
    ".sg-status{margin:0 0 10px;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:#fbfbfc;font-size:.84rem;line-height:1.45}" +
    ".sg-status.warn{border-color:#e9c78d;background:#fff4e0;color:#7a4600}" +
    ".sg-status strong{display:block}" +
    ".sg-dropdown .sg-act{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:46px;margin:0 0 8px;border-radius:10px;font-size:.92rem;font-weight:700;cursor:pointer;text-align:center}" +
    ".sg-dropdown .sg-act.sg-undo{min-height:0;padding:8px 10px;font-size:.78rem;font-weight:600}" +
    ".sg-note{margin:2px 0 0;color:var(--muted);font-size:.76rem;line-height:1.45}" +
    "@media (max-width:760px){.sg-menu{position:static;margin-left:0}.sg-dropdown{left:12px;right:12px;width:auto;top:100%;margin-top:5px}}";

  document.head.appendChild(css);

  var menu = document.createElement("div");

  menu.className = "sg-menu";
  menu.id = "sgMenu";

  menu.innerHTML =
    '<button class="legal-button" id="sgButton" type="button" aria-expanded="false" aria-haspopup="true">' +
    '<span class="nav-ic" aria-hidden="true">\u{1F4BE}</span>Sicherung' +
    '<span class="sg-dot" aria-hidden="true"></span>' +
    '<span class="legal-arrow" aria-hidden="true">\u25BC</span>' +
    "</button>" +
    '<div class="sg-dropdown" id="sgDropdown" hidden></div>';

  var button = menu.querySelector("#sgButton");
  var panel = menu.querySelector("#sgDropdown");

  function setOpen(open) {
    panel.hidden = !open;
    button.setAttribute("aria-expanded", open ? "true" : "false");

    if (open) {
      var lm = document.getElementById("legalDropdown");
      var lb = document.getElementById("legalButton");

      if (lm) lm.hidden = true;
      if (lb) lb.setAttribute("aria-expanded", "false");

      render();
    }
  }

  function render() {
    var sum = summary(collect());
    var last = localStorage.getItem(LAST_KEY);
    var age = last ? (Date.now() - new Date(last).getTime()) / 86400000 : Infinity;
    var hasData = sum.termine + sum.kunden + sum.projekte + sum.zeit + sum.maengel > 0;
    var warn = hasData && age > 7;
    var undo = parse(localStorage.getItem(UNDO_KEY));

    var ph = window.SPFotos ? window.SPFotos.stats() : { n: 0 };

    menu.classList.toggle("warn", warn);

    panel.innerHTML =
      '<div class="sg-status' + (warn ? " warn" : "") + '"><strong>' +
      (last ? "Letzte Sicherung: " + E(fmt(last)) : "Noch nie gesichert") +
      "</strong>" +
      (warn ? (last ? "Älter als 7 Tage – bitte jetzt sichern.<br>" : "Bitte jetzt einmal sichern.<br>") : "") +
      "Gespeichert: " + sum.termine + " Termine, " + sum.kunden + " Kunden, " + sum.zeit + " Tage Arbeitszeit, " + sum.maengel + " Auffälligkeiten, " + sum.listen + " Restelisten, " +
      sum.projekte + " Luftverbund-Projekte, " + sum.vdi + " Schornsteinhöhen-Berechnungen.</div>" +
      (ph.n
        ? '<label style="display:flex;gap:9px;align-items:center;margin:0 2px 10px;font-size:.86rem;font-weight:700"><input type="checkbox" id="sgPhotos" style="width:20px;height:20px;margin:0"' + (withPhotos() ? " checked" : "") + "> \u{1F4F7} " + ph.n + (ph.n === 1 ? " Foto" : " Fotos") + " mitsichern (ca. " + Math.max(0.1, (ph.bytes * 1.05) / 1048576).toFixed(1).replace(".", ",") + " MB)</label>"
        : "") +
      '<button type="button" class="btn btn-primary sg-act" id="sgBackup">\u{1F4BE} Alles sichern</button>' +
      '<label class="btn btn-gold sg-act" for="sgImport">\u{1F4C2} Alles einlesen</label>' +
      '<input id="sgImport" type="file" accept="application/json,.json" hidden>' +
      (undo && undo.data
        ? '<button type="button" class="btn btn-light sg-act sg-undo" id="sgUndo">\u21A9 Stand vor dem letzten Einlesen wiederherstellen (' + E(fmt(undo.savedAt)) + ")</button>"
        : "") +
      '<p class="sg-note">Sichert alles in einer Datei: Termine, Kunden (mit E-Mail, Intervallen, Bezahlung vor Ort), Arbeitszeit, Auffälligkeiten, Fotos am Kunden, Unterschriften, Restelisten, ' +
      "Mail- und WhatsApp-Vorlagen, Luftverbund-Projekte, Schornsteinhöhen-Berechnungen, Einstellungen und Quittungsnummern. " +
      "Beim Einlesen werden die aktuellen Daten ersetzt (vorher wird automatisch der alte Stand zwischengespeichert). " +
      "Auf dem iPhone öffnet „Alles sichern“ das Teilen-Menü (In Dateien sichern).</p>";

    panel.querySelector("#sgBackup").addEventListener("click", function () { backupAll(); });
    if (panel.querySelector("#sgPhotos"))
      panel.querySelector("#sgPhotos").addEventListener("change", function (e) {
        if (e.target.checked) localStorage.removeItem(NOPHOTO_KEY);
        else localStorage.setItem(NOPHOTO_KEY, "1");
      });
    panel.querySelector("#sgImport").addEventListener("change", function (e) {
      var file = e.target.files && e.target.files[0];

      e.target.value = "";

      if (file) {
        setOpen(false);
        readFile(file);
      }
    });

    var u = panel.querySelector("#sgUndo");

    if (u) u.addEventListener("click", undoRestore);
  }

  button.addEventListener("click", function (e) {
    e.stopPropagation();
    setOpen(panel.hidden);
  });

  document.addEventListener("click", function (e) {
    if (!panel.hidden && !menu.contains(e.target)) setOpen(false);
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !panel.hidden) setOpen(false);
  });

  /* Wenn „Rechtliches“ geöffnet wird, schließt sich dieses Menü */
  document.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest("#legalButton")) setOpen(false);
  });

  /* Menü einsetzen: nach dem Start-Hub (der die Navigation neu aufbaut), links neben „Rechtliches“ */
  function mount() {
    var legal = document.getElementById("legalMenu");
    var nav = document.querySelector(".main-nav");

    if (!nav || menu.parentNode) return;

    if (legal && legal.parentNode === nav) nav.insertBefore(menu, legal);
    else nav.appendChild(menu);

    menu.classList.toggle("warn", (function () {
      var sum = summary(collect());
      var last = localStorage.getItem(LAST_KEY);
      var age = last ? (Date.now() - new Date(last).getTime()) / 86400000 : Infinity;

      return sum.termine + sum.kunden + sum.projekte + sum.zeit + sum.maengel > 0 && age > 7;
    })());
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();

  /* Dezenter Hinweis, wenn die letzte Sicherung älter als 7 Tage ist (oder nie gemacht wurde) */
  var SNOOZE_KEY = "sp-sicherung-snooze";

  function ymd(d) {
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }

  function showBar() {
    try {
      if (document.getElementById("spBackupBar")) return;

      var sum = summary(collect());
      var last = localStorage.getItem(LAST_KEY);
      var age = last ? (Date.now() - new Date(last).getTime()) / 86400000 : Infinity;

      if (!(sum.termine + sum.kunden + sum.projekte + sum.zeit + sum.maengel > 0 && age > 7)) return;

      var snooze = localStorage.getItem(SNOOZE_KEY);

      if (snooze && snooze > ymd(new Date())) return;

      var nav = document.querySelector(".main-nav");

      if (!nav || !nav.parentNode) return;

      var st = document.createElement("style");

      st.textContent =
        "@keyframes sgBarIn{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}" +
        "#spBackupBar{display:flex;align-items:center;gap:8px;flex-wrap:nowrap;margin:2px 0 10px;padding:6px 6px 6px 12px;border-radius:12px;background:#fff7ea;border:1px solid #ecd9a8;color:#6b4a12;font-size:.84rem;animation:sgBarIn .3s ease-out}" +
        "#spBackupBar .bb-t{flex:1 1 auto;min-width:0}" +
        "@media (max-width:600px){#spBackupBar{font-size:.8rem;margin:0 0 8px}#spBackupBar .bb-l{display:none}}" +
        "#spBackupBar button{border:0;border-radius:8px;padding:6px 12px;font:inherit;font-weight:700;cursor:pointer}" +
        "#spBackupBar .go{background:#1f2a33;color:#fff}" +
        "#spBackupBar .no{background:transparent;color:#6b4a12;font-size:1rem;padding:6px 8px}";
      document.head.appendChild(st);

      var bar = document.createElement("div");

      bar.id = "spBackupBar";
      bar.setAttribute("role", "status");
      bar.innerHTML =
        '<span class="bb-t">\u{1F4BE} ' +
        (last ? "Letzte Sicherung vor " + Math.floor(age) + " Tagen." : "Noch nie gesichert.") +
        '<span class="bb-l"> Deine Daten liegen nur auf diesem Gerät.</span></span>' +
        '<button type="button" class="go">Sichern</button>' +
        '<button type="button" class="no" aria-label="Später erinnern" title="Später erinnern">\u2715</button>';

      bar.querySelector(".go").addEventListener("click", function () {
        bar.remove();
        setOpen(true);
      });

      bar.querySelector(".no").addEventListener("click", function () {
        var d = new Date();

        d.setDate(d.getDate() + 2);

        try {
          localStorage.setItem(SNOOZE_KEY, ymd(d));
        } catch (e) {}

        bar.remove();
      });

      nav.parentNode.insertBefore(bar, nav.nextSibling);
    } catch (e) {}
  }

  setTimeout(showBar, 900);

  window.SPSicherung = { backup: backupAll, collect: collect, summary: summary, open: function () { setOpen(true); } };
})();
