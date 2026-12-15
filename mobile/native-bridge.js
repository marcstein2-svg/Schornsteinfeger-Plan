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

  /* ---------- 3) Downloads: über das Teilen-Menü sichern ---------- */
  function saveUrl(url, name) {
    return fetch(url)
      .then(function (r) { return r.blob(); })
      .then(function (blob) {
        var file = new File([blob], safeName(name), { type: blob.type || "application/octet-stream" });
        return nativeShare({ files: [file], title: safeName(name) });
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
