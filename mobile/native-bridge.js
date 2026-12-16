/*
 * Schornstein Planer – Brücke für die App (iPhone/iPad und Android).
 * Wird NUR in der App geladen (siehe mobile/scripts/build-www.cjs), nie auf der Website.
 *
 * In einer App-WebView funktionieren einige Browser-Dinge nicht wie im Browser:
 *   - window.print()            -> die App nutzt den PDF-Weg (wie die Home-Bildschirm-App auf dem iPhone)
 *   - navigator.share(Dateien)  -> natives Teilen-Menü (Drucken, In Dateien sichern, Mail, WhatsApp …)
 *   - Downloads (<a download>)  -> Datei über das Teilen-Menü sichern (z. B. die Datensicherung)
 *   - window.open / externe Links -> öffnen in der passenden App (Karten, WhatsApp, Browser, Mail)
 */
(function () {
  "use strict";
  var done = false;
  function ready() {
    var c = window.Capacitor;
    return !!(c && typeof c.isNativePlatform === "function" && c.isNativePlatform());
  }
  function start() {
    if (done || !ready()) return;
    done = true;
    init(window.Capacitor);
  }
  start();
  if (!done) {
    document.addEventListener("DOMContentLoaded", start);
    window.addEventListener("load", start);
  }

function init(C) {

  var platform = (C.getPlatform && C.getPlatform()) || "native";
  document.documentElement.classList.add("sp-native", "sp-native-" + platform);

  /* ---------- Plugins aufrufen (ohne Bundler) ---------- */
  var cache = {};
  function plugin(name) {
    if (cache[name]) return cache[name];
    if (C.Plugins && C.Plugins[name]) return (cache[name] = C.Plugins[name]);
    if (typeof C.registerPlugin === "function") return (cache[name] = C.registerPlugin(name));
    return null;
  }
  function call(name, method, options) {
    var p = plugin(name);
    if (p && typeof p[method] === "function") return p[method](options || {});
    if (typeof C.nativePromise === "function") return C.nativePromise(name, method, options || {});
    return Promise.reject(new Error("Plugin " + name + " nicht verfügbar"));
  }

  /* ---------- 1) Wie die Home-Bildschirm-App verhalten: PDF statt window.print() ---------- */
  try {
    Object.defineProperty(navigator, "standalone", { get: function () { return true; }, configurable: true });
  } catch (e) {}

  /* ---------- 2) Teilen mit Dateien ---------- */
  function safeName(name) {
    return String(name || "Datei").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 120) || "Datei";
  }
  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { var s = String(r.result || ""); resolve(s.slice(s.indexOf(",") + 1)); };
      r.onerror = function () { reject(r.error || new Error("Datei konnte nicht gelesen werden")); };
      r.readAsDataURL(blob);
    });
  }
  var seq = 0;
  function writeTemp(blob, name) {
    return blobToBase64(blob).then(function (data) {
      seq += 1;
      return call("Filesystem", "writeFile", {
        path: "teilen/" + Date.now() + "_" + seq + "/" + safeName(name),
        data: data,
        directory: "CACHE",
        recursive: true
      });
    }).then(function (res) { return res && res.uri; });
  }
  function isCancel(err) {
    var m = String((err && (err.message || err.errorMessage)) || err || "");
    return /cancel|abgebrochen|dismiss/i.test(m);
  }
  function abortError() {
    try { return new DOMException("Teilen abgebrochen", "AbortError"); }
    catch (e) { var x = new Error("Teilen abgebrochen"); x.name = "AbortError"; return x; }
  }

  async function nativeShare(data) {
    data = data || {};
    var uris = [];
    var files = data.files ? Array.prototype.slice.call(data.files) : [];
    for (var i = 0; i < files.length; i++) {
      var uri = await writeTemp(files[i], files[i].name || ("Datei_" + (i + 1)));
      if (uri) uris.push(uri);
    }
    var opts = {};
    if (data.title) { opts.title = String(data.title); opts.dialogTitle = String(data.title); }
    if (data.text) opts.text = String(data.text);
    if (data.url) opts.url = String(data.url);
    if (uris.length) opts.files = uris;
    try {
      await call("Share", "share", opts);
    } catch (err) {
      if (isCancel(err)) throw abortError();
      throw err;
    }
  }
  try {
    navigator.share = nativeShare;
    navigator.canShare = function () { return true; };
  } catch (e) {}

  /* ---------- 3a) Kalender: Termine direkt in den Gerätekalender eintragen ---------- */
  // Die Website erzeugt eine .ics-Datei. Der iPhone-Kalender kann sie aus dem Teilen-Menü nicht
  // öffnen, deshalb liest die App die Datei selbst und trägt die Termine über @capacitor/calendar ein.
  function icsUnescape(s) {
    return String(s || "").replace(/\\([\\;,nN])/g, function (m, c) { return c === "n" || c === "N" ? "\n" : c; });
  }
  function icsTime(v) {
    var m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(v || "").trim());
    if (!m) return null;
    var y = +m[1], mo = +m[2] - 1, d = +m[3];
    if (m[4] === undefined) return { ms: new Date(y, mo, d).getTime(), allDay: true };
    var h = +m[4], mi = +m[5], s = +(m[6] || 0);
    return { ms: m[7] ? Date.UTC(y, mo, d, h, mi, s) : new Date(y, mo, d, h, mi, s).getTime(), allDay: false };
  }
  function parseIcs(text) {
    var lines = String(text || "").replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n");
    var events = [], cur = null;
    lines.forEach(function (line) {
      if (line === "BEGIN:VEVENT") { cur = {}; return; }
      if (line === "END:VEVENT") { if (cur) events.push(cur); cur = null; return; }
      if (!cur) return;
      var i = line.indexOf(":");
      if (i < 0) return;
      var key = line.slice(0, i).split(";")[0].toUpperCase();
      cur[key] = line.slice(i + 1);
    });
    return events.map(function (e) {
      var st = icsTime(e.DTSTART), en = icsTime(e.DTEND);
      if (!st) return null;
      var end = en ? en.ms : st.ms + (st.allDay ? 86400000 : 15 * 60000);
      return {
        uid: e.UID || "",
        title: icsUnescape(e.SUMMARY) || "Termin",
        location: icsUnescape(e.LOCATION),
        notes: icsUnescape(e.DESCRIPTION),
        startDate: st.ms,
        endDate: end > st.ms ? end : st.ms + 15 * 60000,
        isAllDay: st.allDay
      };
    }).filter(Boolean);
  }

  // Merkt sich, welche Termine schon eingetragen sind (Termin-UID -> Kalender-ID und Inhalt),
  // damit ein erneuter Export keine doppelten Einträge erzeugt.
  var CAL_KEY = "sp_app_kalender_v1";
  function calMap() { try { return JSON.parse(localStorage.getItem(CAL_KEY) || "{}") || {}; } catch (e) { return {}; } }
  function calSave(m) { try { localStorage.setItem(CAL_KEY, JSON.stringify(m)); } catch (e) {} }
  function calSig(ev) { return [ev.startDate, ev.endDate, ev.title, ev.location, ev.notes].join("|"); }
  function errCode(err) { return String((err && (err.code || err.errorCode)) || ""); }
  function isDenied(err) {
    return errCode(err) === "OS-PLUG-CLDR-0020" || /denied|verweigert|permission/i.test(String((err && err.message) || err || ""));
  }

  async function addToCalendar(text, blob, name) {
    var events = parseIcs(text);
    if (!events.length) { alert("In der Datei wurden keine Termine gefunden."); return; }
    var map = calMap(), added = 0, updated = 0, same = 0, leftOld = 0;

    if (events.length === 1 && map[events[0].uid] && map[events[0].uid].sig === calSig(events[0])) {
      if (!confirm("Dieser Termin steht schon in deinem Kalender.\n\nTrotzdem noch einmal eintragen?")) return;
      delete map[events[0].uid];
    }

    for (var i = 0; i < events.length; i++) {
      var ev = events[i], known = ev.uid && map[ev.uid];
      if (known && known.sig === calSig(ev)) { same += 1; continue; }
      if (known && known.id) {
        // Termin wurde geändert (z. B. verschoben): alten Eintrag entfernen, neuen eintragen.
        try { await call("Calendar", "deleteEvent", { id: known.id }); }
        catch (err) { if (isDenied(err)) leftOld += 1; }
      }
      try {
        var res = await call("Calendar", "createEvent", {
          title: ev.title, location: ev.location || undefined, notes: ev.notes || undefined,
          startDate: ev.startDate, endDate: ev.endDate, isAllDay: ev.isAllDay
        });
        if (ev.uid) map[ev.uid] = { id: (res && res.id) || "", sig: calSig(ev) };
        if (known) updated += 1; else added += 1;
      } catch (err) {
        calSave(map);
        if (isDenied(err)) {
          if (added + updated === 0) {
            alert("Die App darf noch nicht in deinen Kalender schreiben.\n\nDu kannst das in den Einstellungen des Handys unter „Schornstein Planer“ → Kalender erlauben. Jetzt öffnet sich stattdessen die Kalenderdatei zum Teilen.");
            return shareFile(blob, name);
          }
          alert("Der Kalenderzugriff wurde unterwegs verweigert. Eingetragen: " + (added + updated) + " von " + events.length + " Terminen.");
          return;
        }
        console.warn("Kalender:", err);
        alert("Der Termin „" + ev.title + "“ konnte nicht eingetragen werden.");
        return;
      }
    }
    calSave(map);

    var parts = [];
    if (added) parts.push(added === 1 ? "1 Termin eingetragen" : added + " Termine eingetragen");
    if (updated) parts.push(updated === 1 ? "1 geänderter Termin aktualisiert" : updated + " geänderte Termine aktualisiert");
    if (same) parts.push(same === 1 ? "1 Termin stand schon im Kalender" : same + " Termine standen schon im Kalender");
    var msg = "✓ Kalender: " + (parts.join(", ") || "nichts zu tun") + ".";
    if (leftOld) msg += "\n\nBei " + leftOld + (leftOld === 1 ? " geändertem Termin" : " geänderten Terminen") + " steht der alte Eintrag noch im Kalender. Bitte dort von Hand löschen.";
    alert(msg);
  }

  /* ---------- 3) Downloads: über das Teilen-Menü sichern ---------- */
  function shareFile(blob, name) {
    var file = new File([blob], safeName(name), { type: blob.type || "application/octet-stream" });
    return nativeShare({ files: [file], title: safeName(name) });
  }
  function saveUrl(url, name) {
    return fetch(url)
      .then(function (r) { return r.blob(); })
      .then(function (blob) {
        var isIcs = /\.ics$/i.test(String(name || "")) || /text\/calendar/i.test(blob.type || "");
        if (isIcs) return blob.text().then(function (text) { return addToCalendar(text, blob, name); });
        return shareFile(blob, name);
      })
      .catch(function (err) {
        if (err && err.name === "AbortError") return;
        console.warn("Speichern fehlgeschlagen:", err);
        alert("Die Datei konnte nicht gespeichert werden.");
      });
  }
  function downloadName(a) {
    var n = a.getAttribute("download");
    if (n) return n;
    try { return decodeURIComponent(new URL(a.href).pathname.split("/").pop()) || "Datei"; } catch (e) { return "Datei"; }
  }
  var origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.hasAttribute("download") && /^(blob:|data:)/i.test(this.href)) { saveUrl(this.href, downloadName(this)); return; }
    return origClick.apply(this, arguments);
  };

  /* ---------- 4) Externe Ziele in der passenden App öffnen ---------- */
  function isExternal(u) {
    if (/^(mailto:|tel:|sms:|whatsapp:|geo:|maps:|comgooglemaps:)/i.test(u)) return true;
    if (!/^https?:/i.test(u)) return false;
    try { return new URL(u, location.href).origin !== location.origin; } catch (e) { return false; }
  }
  function openExternal(u) {
    return call("AppLauncher", "openUrl", { url: u }).then(function (res) {
      if (res && res.completed === false) throw new Error("nicht geöffnet");
    }).catch(function () {
      try { location.href = u; } catch (e) {}
    });
  }
  var dummyWin = { closed: false, close: function () {}, focus: function () {}, blur: function () {}, document: null, location: {} };
  window.open = function (url) {
    var u = String(url || "");
    if (!u || /^(blob:|data:)/i.test(u)) return null;        // Seite fällt auf Download zurück -> Teilen-Menü
    if (isExternal(u)) { openExternal(u); return dummyWin; }
    return null;                                              // interne Seiten: Seite öffnet sie im selben Fenster
  };

  document.addEventListener("click", function (ev) {
    var t = ev.target;
    var a = t && t.closest ? t.closest("a[href]") : null;
    if (!a || ev.defaultPrevented) return;
    var href = a.href || "";
    if (a.hasAttribute("download") && /^(blob:|data:)/i.test(href)) {
      ev.preventDefault(); saveUrl(href, downloadName(a)); return;
    }
    // mailto:/tel:/sms:-Links nicht abfangen (die App öffnet sie selbst richtig) – nur fremde Webseiten
    if (/^https?:/i.test(href) && isExternal(href)) { ev.preventDefault(); openExternal(href); }
  }, true);

  /* ---------- 5) Kleine Anpassungen nur für die App ---------- */
  var css = document.createElement("style");
  css.textContent =
    /* Spenden-Link nicht in der App (Store-Regeln zu Zahlungen außerhalb des Stores) */
    ".sp-native .donation-button{display:none!important}" +
    /* Text auf dem Handy nicht automatisch vergrößern, kein grauer Tipp-Blitz */
    "html.sp-native{-webkit-text-size-adjust:100%}" +
    ".sp-native a,.sp-native button{-webkit-tap-highlight-color:transparent}";
  (document.head || document.documentElement).appendChild(css);
}
})();
