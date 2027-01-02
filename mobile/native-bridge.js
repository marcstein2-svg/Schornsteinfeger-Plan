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

  /* Kalender auswählen: Fenster mit allen Kalendern des Handys, der zuletzt gewählte ist vorausgewählt */
  var CAL_CHOICE_KEY = "sp_app_kalender_wahl_v1";
  function lastChoice() { try { return JSON.parse(localStorage.getItem(CAL_CHOICE_KEY) || "null"); } catch (e) { return null; } }
  function saveChoice(c) { try { localStorage.setItem(CAL_CHOICE_KEY, JSON.stringify(c)); } catch (e) {} }
  var READ_ONLY_NAMES = /geburtstag|feiertag|birthday|holiday|siri|gefundene|found in|wochennummer|week number/i;
  var openModal = null;   // zum Schließen per Zurück-Taste (Android)

  function esc(t) { return String(t == null ? "" : t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function pickCalendar(calendars, count) {
    return new Promise(function (resolve) {
      var last = lastChoice();
      var sel = calendars.filter(function (c) { return last && c.id === last.id; })[0] ||
                calendars.filter(function (c) { return last && (c.displayName || c.name) === last.name; })[0] ||
                calendars.filter(function (c) { return c.isPrimary; })[0] || calendars[0];
      var wrap = document.createElement("div");
      wrap.className = "sp-cal-wrap";
      wrap.innerHTML =
        '<div class="sp-cal-box" role="dialog" aria-modal="true" aria-labelledby="spCalT">' +
          '<div class="sp-cal-h" id="spCalT">In welchen Kalender?</div>' +
          '<div class="sp-cal-sub">' + (count === 1 ? "1 Termin" : count + " Termine") + ' eintragen in:</div>' +
          '<div class="sp-cal-list">' + calendars.map(function (c, i) {
            return '<label class="sp-cal-item"><input type="radio" name="spCal" value="' + i + '"' + (c === sel ? " checked" : "") + '>' +
                   '<span>' + esc(c.displayName || c.name) + (c.isPrimary ? ' <small>Standard</small>' : "") + '</span></label>';
          }).join("") + '</div>' +
          '<div class="sp-cal-btns"><button type="button" class="sp-cal-cancel">Abbrechen</button><button type="button" class="sp-cal-ok">Eintragen</button></div>' +
        '</div>';
      function close(result) {
        openModal = null;
        wrap.remove();
        resolve(result);
      }
      wrap.addEventListener("click", function (e) { if (e.target === wrap) close(null); });
      wrap.querySelector(".sp-cal-cancel").onclick = function () { close(null); };
      wrap.querySelector(".sp-cal-ok").onclick = function () {
        var r = wrap.querySelector('input[name="spCal"]:checked');
        close(r ? calendars[+r.value] : null);
      };
      openModal = function () { close(null); };
      document.body.appendChild(wrap);
      var checked = wrap.querySelector("input:checked");
      if (checked) checked.closest(".sp-cal-item").scrollIntoView({ block: "nearest" });
    });
  }

  async function chooseCalendar(count) {
    var list = null;
    try {
      var res = await call("Calendar", "listCalendars", {});
      list = (res && res.calendars) || [];
    } catch (err) {
      if (!isDenied(err)) console.warn("Kalender-Liste:", err);
      var ok = confirm("Ohne vollen Kalenderzugriff kann die App deine Kalender nicht anzeigen.\n\n" +
        "Die Termine in deinen Standardkalender eintragen?\n\n(Den Zugriff kannst du in den Einstellungen des Handys unter „Schornstein Planer“ → Kalender auf „Vollzugriff“ stellen.)");
      return ok ? { id: "", name: "Standardkalender" } : null;
    }
    var usable = list.filter(function (c) { return !READ_ONLY_NAMES.test(c.displayName || c.name || ""); });
    if (!usable.length) usable = list;
    if (!usable.length) return { id: "", name: "Standardkalender" };
    var c = await pickCalendar(usable, count);
    if (!c) return null;
    var choice = { id: c.id, name: c.displayName || c.name };
    saveChoice(choice);
    return choice;
  }

  async function addToCalendar(text, blob, name) {
    var events = parseIcs(text);
    if (!events.length) { alert("In der Datei wurden keine Termine gefunden."); return; }

    var cal = await chooseCalendar(events.length);
    if (!cal) return;                                    // abgebrochen

    var map = calMap(), added = 0, updated = 0, same = 0, leftOld = 0;
    function unchanged(known, ev) { return known && known.sig === calSig(ev) && (known.cal || "") === cal.id; }

    if (events.length === 1 && unchanged(map[events[0].uid], events[0])) {
      if (!confirm("Dieser Termin steht schon im Kalender „" + cal.name + "“.\n\nTrotzdem noch einmal eintragen?")) return;
      delete map[events[0].uid];
    }

    for (var i = 0; i < events.length; i++) {
      var ev = events[i], known = ev.uid && map[ev.uid];
      if (unchanged(known, ev)) { same += 1; continue; }
      if (known && known.id) {
        // Termin geändert (verschoben) oder anderer Kalender gewählt: alten Eintrag entfernen, neuen eintragen.
        try { await call("Calendar", "deleteEvent", { id: known.id }); }
        catch (err) { if (isDenied(err)) leftOld += 1; }
      }
      try {
        var opts = {
          title: ev.title, location: ev.location || undefined, notes: ev.notes || undefined,
          startDate: ev.startDate, endDate: ev.endDate, isAllDay: ev.isAllDay
        };
        if (cal.id) opts.calendarId = cal.id;
        var res = await call("Calendar", "createEvent", opts);
        if (ev.uid) map[ev.uid] = { id: (res && res.id) || "", sig: calSig(ev), cal: cal.id };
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
        if (added + updated === 0)
          alert("In den Kalender „" + cal.name + "“ kann die App keine Termine eintragen (vielleicht ist er schreibgeschützt).\n\nBitte noch einmal exportieren und einen anderen Kalender wählen.");
        else
          alert("Der Termin „" + ev.title + "“ konnte nicht eingetragen werden. Eingetragen: " + (added + updated) + " von " + events.length + " Terminen.");
        return;
      }
    }
    calSave(map);

    var parts = [];
    if (added) parts.push(added === 1 ? "1 Termin eingetragen" : added + " Termine eingetragen");
    if (updated) parts.push(updated === 1 ? "1 geänderter Termin ersetzt" : updated + " geänderte Termine ersetzt");
    if (same) parts.push(same === 1 ? "1 Termin stand schon drin" : same + " Termine standen schon drin");
    var msg = "✓ Kalender „" + cal.name + "“: " + (parts.join(", ") || "nichts zu tun") + ".";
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
    ".sp-native a,.sp-native button{-webkit-tap-highlight-color:transparent}" +
    /* Kein Zoomen per Doppeltippen (zusätzlich zum Viewport der App) */
    "html.sp-native,html.sp-native body{touch-action:manipulation}" +
    /* Kalender-Auswahl */
    ".sp-cal-wrap{position:fixed;inset:0;z-index:2147483000;background:rgba(15,18,22,.55);display:flex;align-items:flex-end;justify-content:center;padding:16px;padding-bottom:max(16px,env(safe-area-inset-bottom))}" +
    ".sp-cal-box{width:100%;max-width:440px;max-height:80vh;display:flex;flex-direction:column;background:#fff;color:#1d2126;border-radius:18px;padding:20px 18px 14px;box-shadow:0 20px 60px rgba(0,0,0,.35);font:16px/1.35 -apple-system,system-ui,sans-serif}" +
    ".sp-cal-h{font-size:20px;font-weight:700;margin-bottom:4px}" +
    ".sp-cal-sub{font-size:14px;color:#6c6250;margin-bottom:12px}" +
    ".sp-cal-list{overflow:auto;-webkit-overflow-scrolling:touch;border-top:1px solid #eee}" +
    ".sp-cal-item{display:flex;align-items:center;gap:12px;padding:13px 4px;border-bottom:1px solid #eee;font-size:17px}" +
    ".sp-cal-item input{width:22px;height:22px;accent-color:#C79A42;flex:0 0 auto;margin:0}" +
    ".sp-cal-item small{font-size:12px;font-weight:700;color:#fff;background:#C79A42;border-radius:999px;padding:2px 8px;margin-left:6px;vertical-align:2px}" +
    ".sp-cal-btns{display:flex;gap:10px;margin-top:14px}" +
    ".sp-cal-btns button{flex:1;border:0;border-radius:12px;padding:13px;font:600 17px -apple-system,system-ui,sans-serif}" +
    ".sp-cal-cancel{background:#eef0f2;color:#1d2126}.sp-cal-ok{background:#C79A42;color:#fff}";
  (document.head || document.documentElement).appendChild(css);

  /* ---------- 6) Wischen: zwischen den Funktionen wechseln (in beide Richtungen) ---------- */
  // Nach links wischen = nächste Funktion im Menü, nach rechts wischen = vorherige. Kein „Zurück“.
  var swipeCss = document.createElement("style");
  swipeCss.textContent =
    "@keyframes spSwipeFromR{from{opacity:.2;transform:translateX(56px)}to{opacity:1;transform:none}}" +
    "@keyframes spSwipeFromL{from{opacity:.2;transform:translateX(-56px)}to{opacity:1;transform:none}}" +
    "@keyframes spSwipeEdgeR{0%,100%{transform:none}40%{transform:translateX(-14px)}}" +
    "@keyframes spSwipeEdgeL{0%,100%{transform:none}40%{transform:translateX(14px)}}" +
    ".sp-swipe-r{animation:spSwipeFromR .24s cubic-bezier(.2,.8,.2,1)!important}" +
    ".sp-swipe-l{animation:spSwipeFromL .24s cubic-bezier(.2,.8,.2,1)!important}" +
    ".sp-swipe-edge-r{animation:spSwipeEdgeR .28s ease-out}" +
    ".sp-swipe-edge-l{animation:spSwipeEdgeL .28s ease-out}" +
    ".sp-swipe-hint{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom) + 28px);transform:translateX(-50%);z-index:10060;display:flex;flex-direction:column;align-items:center;gap:6px;" +
      "padding:9px 16px 8px;border-radius:14px;background:rgba(31,42,51,.94);color:#fff;font:700 15px/1.2 -apple-system,system-ui,sans-serif;box-shadow:0 10px 28px rgba(0,0,0,.28);pointer-events:none;opacity:0;transition:opacity .18s ease}" +
    ".sp-swipe-hint.on{opacity:1}" +
    ".sp-swipe-dots{display:flex;gap:5px}.sp-swipe-dots i{width:6px;height:6px;border-radius:50%;background:rgba(255,255,255,.35)}.sp-swipe-dots i.on{background:#C79A42}" +
    "@media (prefers-reduced-motion:reduce){.sp-swipe-r,.sp-swipe-l,.sp-swipe-edge-r,.sp-swipe-edge-l{animation:none!important}}";
  (document.head || document.documentElement).appendChild(swipeCss);

  function menuOrder() {
    var ids = [];
    document.querySelectorAll("#spMenu .sp-mi[data-hub]").forEach(function (a) {
      var id = a.getAttribute("data-hub");
      if (id && id !== "home" && ids.indexOf(id) < 0) ids.push(id);
    });
    return ids.length ? ids : ["termine", "aufgaben", "arbeitszeit", "kunden", "leistung", "luftverbund", "vdi", "angaben"];
  }
  function menuLabel(id) {
    var a = document.querySelector('#spMenu .sp-mi[data-hub="' + id + '"]');
    if (!a) return id;
    var ic = a.querySelector(".sp-mi-ic");
    var t = (a.textContent || "").replace(ic ? ic.textContent : "", "").trim().split("\n")[0].trim();
    var title = a.querySelector("strong") || a.querySelector("b");
    return (ic ? ic.textContent.trim() + " " : "") + (title ? title.textContent.trim() : t);
  }
  var hintEl = null, hintTimer = null;
  function showHint(id, order) {
    if (!hintEl) { hintEl = document.createElement("div"); hintEl.className = "sp-swipe-hint"; document.body.appendChild(hintEl); }
    var i = order.indexOf(id);
    hintEl.innerHTML = "<span></span><span class=\"sp-swipe-dots\">" + order.map(function (x, k) { return "<i" + (k === i ? " class=\"on\"" : "") + "></i>"; }).join("") + "</span>";
    hintEl.firstChild.textContent = menuLabel(id);
    hintEl.classList.add("on");
    clearTimeout(hintTimer);
    hintTimer = setTimeout(function () { hintEl.classList.remove("on"); }, 900);
  }

  function anyDialogOpen() {
    if (openModal) return true;
    var b = document.getElementById("spMenuBtn");
    if (b && b.getAttribute("aria-expanded") === "true") return true;
    var sel = ".sp-modal-backdrop:not([hidden]),.kv-overlay,.au-bg,.sp-cal-wrap,[role=dialog]:not([hidden]),[aria-modal=true]:not([hidden]),.legal-dropdown:not([hidden]),.sg-dropdown:not([hidden])";
    var list = document.querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) {
      var r = list[i].getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && getComputedStyle(list[i]).visibility !== "hidden") return true;
    }
    return false;
  }
  function blocksSwipe(el) {
    for (var n = el; n && n !== document.body && n.nodeType === 1; n = n.parentElement) {
      var tag = n.tagName;
      if (tag === "CANVAS" || tag === "VIDEO" || n.isContentEditable) return true;
      if (tag === "INPUT" && /^range$/i.test(n.type || "")) return true;            // Schieberegler
      if ((tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") && n === document.activeElement) return true;   // gerade am Tippen
      if (n.hasAttribute("data-no-swipe")) return true;
    }
    return false;
  }
  // Waagerecht scrollbare Bereiche (Tabellen usw.): Hat sich beim Wischen dort etwas bewegt, wird nicht gewechselt.
  function scrollers(el) {
    var list = [];
    for (var n = el; n && n !== document.body && n.nodeType === 1; n = n.parentElement) {
      if (n.scrollWidth > n.clientWidth + 4) {
        var ox = getComputedStyle(n).overflowX;
        if (ox === "auto" || ox === "scroll") list.push({ el: n, left: n.scrollLeft });
      }
    }
    return list;
  }

  var sw = null;
  document.addEventListener("touchstart", function (e) {
    sw = null;
    if (e.touches.length !== 1 || !window.SPMenu || typeof window.SPMenu.go !== "function") return;
    var t = e.touches[0];
    var edge = 24;                                                // Bildschirmränder dem System überlassen
    if (t.clientX < edge || t.clientX > window.innerWidth - edge) return;
    if (anyDialogOpen() || blocksSwipe(e.target)) return;
    sw = { x: t.clientX, y: t.clientY, t: Date.now(), sc: scrollers(e.target) };
  }, { passive: true });
  document.addEventListener("touchmove", function (e) {
    if (!sw || e.touches.length !== 1) { sw = null; return; }
    var t = e.touches[0];
    if (Math.abs(t.clientY - sw.y) > 60 && Math.abs(t.clientY - sw.y) > Math.abs(t.clientX - sw.x)) sw = null;   // senkrecht = scrollen
  }, { passive: true });
  document.addEventListener("touchend", function (e) {
    if (!sw) return;
    var t = e.changedTouches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y, dt = Date.now() - sw.t, sc = sw.sc;
    sw = null;
    if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.5 || dt > 700) return;
    for (var k = 0; k < sc.length; k++) {
      var s0 = sc[k], max = s0.el.scrollWidth - s0.el.clientWidth;
      if (Math.abs(s0.el.scrollLeft - s0.left) > 2) return;                       // Tabelle wurde gescrollt
      if (dx < 0 && s0.left < max - 2) return;                                    // dort geht es noch weiter nach rechts
      if (dx > 0 && s0.left > 2) return;                                          // dort geht es noch weiter nach links
    }
    var sel = window.getSelection && window.getSelection();
    if (sel && String(sel).length) return;
    var order = menuOrder();
    var cur = window.SPMenu.current ? window.SPMenu.current() : null;
    var i = order.indexOf(cur);
    var next = dx < 0 ? (i < 0 ? 0 : i + 1) : (i < 0 ? -1 : i - 1);
    var main = document.querySelector("main") || document.body;
    if (next < 0 || next >= order.length) {                      // am Anfang bzw. Ende: kurz „federn“
      var c = dx < 0 ? "sp-swipe-edge-r" : "sp-swipe-edge-l";
      main.classList.remove("sp-swipe-edge-r", "sp-swipe-edge-l"); void main.offsetWidth; main.classList.add(c);
      setTimeout(function () { main.classList.remove(c); }, 320);
      if (i >= 0) showHint(cur, order);
      return;
    }
    window.SPMenu.go(order[next]);
    var cls = dx < 0 ? "sp-swipe-r" : "sp-swipe-l";
    document.querySelectorAll(".hub-enter").forEach(function (el) {
      el.classList.remove("sp-swipe-r", "sp-swipe-l"); void el.offsetWidth; el.classList.add(cls);
      setTimeout(function () { el.classList.remove(cls, "hub-enter"); }, 300);
    });
    showHint(order[next], order);
  }, { passive: true });
  document.addEventListener("touchcancel", function () { sw = null; }, { passive: true });

  /* ---------- 6b) Android: Zurück-Taste / Zurück-Geste ---------- */
  // Erst ein offenes Fenster schließen, dann zur Startseite, dort nach zweimal Drücken in den Hintergrund.
  var lastBack = 0;
  function backHint() {
    var old = document.getElementById("spBackHint"); if (old) old.remove();
    var t = document.createElement("div");
    t.id = "spBackHint"; t.className = "sp-toast"; t.setAttribute("role", "status");
    t.textContent = "Zum Verlassen noch einmal drücken";
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 2500);
  }
  if (platform === "android") {
    try {
      var app = plugin("App");
      if (app && typeof app.addListener === "function") {
        app.addListener("backButton", function () {
          if (document.documentElement.classList.contains("sp-locked")) { call("App", "minimizeApp").catch(function () {}); return; }
          if (openModal) { openModal(); return; }
          if (anyDialogOpen()) {
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
            return;
          }
          var M = window.SPMenu;
          if (M && M.current && M.current() !== "home") { M.go("home"); return; }
          if (Date.now() - lastBack > 2500) { lastBack = Date.now(); backHint(); return; }
          lastBack = 0;
          var h = document.getElementById("spBackHint"); if (h) h.remove();
          call("App", "minimizeApp").catch(function () {});
        });
      }
    } catch (e) { console.warn("Zurück-Taste:", e); }
  }

  /* ---------- 7) Benachrichtigungen: Sicherung fällig, Anmeldungen noch offen ---------- */
  // Die App plant die Mitteilungen jedes Mal neu, wenn sie startet, in den Hintergrund geht oder zurückkommt.
  var NOTE_IDS = { sicherung: [7101, 7102, 7103], anmeldung: [7201, 7202] };
  var FIRST_KEY = "sp_app_erster_start";
  try { if (!localStorage.getItem(FIRST_KEY)) localStorage.setItem(FIRST_KEY, String(Date.now())); } catch (e) {}

  function atTime(t, h, m) { var d = new Date(t); d.setHours(h, m, 0, 0); return d; }
  function nextSlot(h, m) {                       // nächstes h:m, mindestens 30 Minuten in der Zukunft
    var d = atTime(Date.now(), h, m);
    if (d.getTime() - Date.now() < 30 * 60000) d.setDate(d.getDate() + 1);
    return d;
  }
  function hasData() {
    var S = window.SPSicherung;
    if (!S || typeof S.summary !== "function") return true;
    try { var x = S.summary(S.collect()); return (x.termine + x.kunden + x.projekte + x.zeit + x.maengel) > 0; } catch (e) { return true; }
  }

  function backupNotes() {
    if (!hasData()) return [];
    var lastIso = localStorage.getItem("sp-letzte-sicherung");
    var base = lastIso ? new Date(lastIso).getTime() : +localStorage.getItem(FIRST_KEY);
    if (!isFinite(base) || !base) base = Date.now();
    var due = atTime(base + 7 * 86400000, 18, 0);        // 7 Tage nach der letzten Sicherung, 18 Uhr
    if (due.getTime() < Date.now() + 30 * 60000) due = nextSlot(18, 0);
    return [0, 2, 4].map(function (plus, i) {             // bei Bedarf nach 2 und 4 Tagen noch einmal
      var at = new Date(due); at.setDate(at.getDate() + plus);
      var days = Math.floor((at.getTime() - base) / 86400000);
      return {
        id: NOTE_IDS.sicherung[i],
        title: "💾 Zeit für eine Sicherung",
        body: lastIso ? "Deine letzte Sicherung ist " + days + " Tage alt. Tippe hier, um jetzt zu sichern."
                      : "Du hast deine Daten noch nie gesichert. Tippe hier, um jetzt zu sichern.",
        schedule: { at: at },
        extra: { ziel: "sicherung" }
      };
    });
  }

  function poolNotes() {
    var f = window.SPOffeneAnmeldungen, c = typeof f === "function" ? f() : null;
    if (!c || !(c.druck + c.whatsapp)) return [];
    var parts = [];
    if (c.druck) parts.push(c.druck === 1 ? "1 Zettel liegt im Druckpool" : c.druck + " Zettel liegen im Druckpool");
    if (c.whatsapp) parts.push(c.whatsapp === 1 ? "1 Anmeldung per WhatsApp ist noch offen" : c.whatsapp + " Anmeldungen per WhatsApp sind noch offen");
    // morgens um 7:30 und zum Feierabend um 17 Uhr, je der nächste Termin – nicht am Wochenende
    function workday(d) { while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1); return d; }
    var slots = [workday(nextSlot(7, 30)), workday(nextSlot(17, 0))].sort(function (a, b) { return a - b; });
    return slots.map(function (at, i) {
      return {
        id: NOTE_IDS.anmeldung[i],
        title: "📋 Anmeldungen noch offen",
        body: parts.join(", ") + ".",
        schedule: { at: at },
        extra: { ziel: c.druck ? "druckpool" : "whatsapp" }
      };
    });
  }

  var notePerm = null, noteBusy = false, noteTimer = null;
  async function notePermission() {
    if (notePerm) return notePerm;
    try {
      var st = await call("LocalNotifications", "checkPermissions");
      notePerm = st && st.display;
      if (notePerm === "prompt" || notePerm === "prompt-with-rationale") {
        st = await call("LocalNotifications", "requestPermissions");
        notePerm = st && st.display;
      }
    } catch (e) { notePerm = "denied"; }
    return notePerm;
  }
  async function refreshNotes() {
    // Gesperrt (Kennwort noch nicht eingegeben): Daten sind nicht lesbar -> geplante Mitteilungen unverändert lassen
    if (noteBusy || document.documentElement.classList.contains("sp-locked")) return;
    noteBusy = true;
    try {
      var list = backupNotes().concat(poolNotes());
      var all = NOTE_IDS.sicherung.concat(NOTE_IDS.anmeldung).map(function (id) { return { id: id }; });
      await call("LocalNotifications", "cancel", { notifications: all }).catch(function () {});
      if (!list.length) return;
      if ((await notePermission()) !== "granted") return;
      await call("LocalNotifications", "schedule", { notifications: list });
    } catch (e) {
      console.warn("Benachrichtigungen:", e);
    } finally {
      noteBusy = false;
    }
  }
  function scheduleRefresh(ms) { clearTimeout(noteTimer); noteTimer = setTimeout(refreshNotes, ms == null ? 800 : ms); }

  setTimeout(refreshNotes, 4000);                              // nach dem Start (die Seite hat dann alles geladen)
  document.addEventListener("visibilitychange", function () { scheduleRefresh(document.hidden ? 0 : 1500); });
  document.addEventListener("pause", function () { scheduleRefresh(0); });
  document.addEventListener("resume", function () { scheduleRefresh(1500); });

  // Tippen auf eine Mitteilung: gleich an die richtige Stelle springen
  try {
    var ln = plugin("LocalNotifications");
    if (ln && typeof ln.addListener === "function") {
      ln.addListener("localNotificationActionPerformed", function (e) {
        var ziel = e && e.notification && e.notification.extra && e.notification.extra.ziel;
        setTimeout(function () {
          try {
            if (ziel === "sicherung" && window.SPSicherung && window.SPSicherung.open) { window.SPSicherung.open(); return; }
            if (ziel === "druckpool" || ziel === "whatsapp") {
              if (window.SPMenu && window.SPMenu.go) window.SPMenu.go("termine");
              setTimeout(function () {
                var b = document.getElementById(ziel === "druckpool" ? "spPoolOpen" : "spWaOpen");
                if (b && !b.hidden) b.click();
              }, 500);
            }
          } catch (err) { console.warn("Mitteilung öffnen:", err); }
        }, 600);
      });
    }
  } catch (e) { console.warn("Mitteilungen:", e); }
}
})();
