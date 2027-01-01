/*! Schornstein Planer – © 2026 Marc-André Stein-Bakowski. Alle Rechte vorbehalten.
 *  Kopieren, Verändern, Weitergeben oder Verkaufen – auch in Teilen – nur mit
 *  vorheriger schriftlicher Zustimmung. Nutzungsbedingungen: https://www.schornstein-planer.de/#nutzung */
/* Schornstein Planer – Team (mehrere Mitarbeiter, ohne Cloud)
 *
 * Grundsatz: Der Kalender auf dem Gerät bleibt der eigene. Termine, Kasse, Arbeitszeit, Quittungen und
 * Unterschriften gehören nur dem, der das Gerät benutzt. Gemeinsam sind Kunden und Restelisten. Von den
 * Kollegen kommen die Termine nur zum Ansehen dazu (wann, bei welchem Kunden, was, erledigt oder nicht) –
 * ohne Beträge, Bemerkungen und Unterschriften.
 *
 * Abgleich: eine mit dem Team-Code verschlüsselte Datei (AES-256-GCM). Sie enthält alles, was das Gerät
 * über das ganze Team weiß. Es genügt also, wenn die Stände irgendwie die Runde machen.
 *
 *   Kunden        feldweise zusammengeführt, die neuere Änderung gilt; „zuletzt gemacht“: das spätere Datum
 *   Restelisten   je Liste bzw. Haus, die neuere Änderung gilt; je Ort bleibt die neueste Liste
 *   Termine       jeder ist für seine eigenen zuständig, daher keine Widersprüche
 *   Übergaben     Termin wandert vom einen Kalender in den anderen
 *
 * Im WLAN geht das von selbst: Ein PC mit der Windows-App ist die Sammelstelle (windows/team-hub.cjs). Jedes Gerät
 * legt dort seinen verschlüsselten Stand ab und holt die der anderen. Browser dürfen das nicht, dort bleibt die Datei.
 */
(function () {
  "use strict";
  if (window.SPTeam) return;

  var KEY = "schornstein-planer-team-v1", V8 = "schornstein-planer-v8", KD = "schornstein-planer-kunden-v1", RL = "schornstein-planer-restelisten-v1";
  var MSG = "sp-team-meldung", SCHEMA = "schornstein-planer-team", EXT = ".spteam";
  var DAYS_BACK = 400;
  var WORKS = ["kehrung", "messung", "feststoff", "schau", "other"], WL = { kehrung: "K", messung: "M", feststoff: "FSM", schau: "FSS", other: "S" };
  var COL = ["#2f6f9f", "#7a5ea8", "#2e8b57", "#b5533c", "#8a6a26", "#3d7f86", "#a0527a", "#5b6b2f"];
  var ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  function $(id) { return document.getElementById(id); }
  function E(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function pad(n) { return String(n).padStart(2, "0"); }
  function iso(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function read(k, def) { try { var v = JSON.parse(localStorage.getItem(k) || "null"); return v && typeof v === "object" ? v : def; } catch (e) { return def; } }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function hash(s) { var h = 5381, i = s.length; while (i) h = (h * 33) ^ s.charCodeAt(--i); return (h >>> 0).toString(36); }
  function plural(n, a, b) { return n + " " + (n === 1 ? a : b); }
  function locked() { return document.documentElement.classList.contains("sp-locked"); }
  function whenText(ts) {
    if (!ts) return "noch kein Stand";
    var d = new Date(ts), t = pad(d.getHours()) + ":" + pad(d.getMinutes()), a = iso(d), n = new Date(), y = new Date(); y.setDate(y.getDate() - 1);
    return a === iso(n) ? "heute " + t : a === iso(y) ? "gestern " + t : pad(d.getDate()) + "." + pad(d.getMonth() + 1) + ". " + t;
  }

  /* ============================================================
     SPEICHER
     ============================================================ */
  var T = null;
  function load() {
    var o = read(KEY, null);
    T = o && o.id && o.code && o.me ? o : null;
    if (T) { ["members", "al", "l2g", "kd", "kdel", "rl", "rldel"].forEach(function (k) { if (!T[k] || typeof T[k] !== "object") T[k] = {}; }); ["gives", "got"].forEach(function (k) { if (!Array.isArray(T[k])) T[k] = []; }); }
    cache = null;
    return T;
  }
  function save() { cache = null; try { rawSet(KEY, JSON.stringify(T)); return true; } catch (e) { alert("Der Team-Stand konnte nicht gespeichert werden (Speicher voll)."); return false; } }
  var protoSet = Storage.prototype.setItem;
  function rawSet(k, v) { protoSet.call(localStorage, k, v); }
  function active() { return !!T; }

  /* ============================================================
     ÄNDERUNGEN MERKEN (wann wurde welches Feld geändert)
     ============================================================ */
  var SKIP = { id: 1, created: 1, updated: 1, last: 1 };
  var shadow = null;                                  // letzter bekannter Stand der Kunden: id -> { feld: JSON }
  function customers() { var o = read(KD, {}); return Array.isArray(o.kunden) ? o.kunden : []; }
  function fieldsOf(k) { var r = {}; Object.keys(k).forEach(function (f) { if (!SKIP[f]) r[f] = JSON.stringify(k[f]); }); return r; }
  function empty(j) { return j === undefined || j === '""' || j === "null" || j === "false" || j === "0" || j === "[]" || j === "{}"; }
  function hashOf(fl) { return hash(Object.keys(fl).sort().map(function (f) { return empty(fl[f]) ? "" : f + fl[f]; }).join("|")); }
  function maxTs(t) { var m = 0; Object.keys(t || {}).forEach(function (f) { if (t[f] > m) m = t[f]; }); return m; }
  function rlFlat(o) {
    var r = {};
    (Array.isArray(o.lists) ? o.lists : []).forEach(function (l) { if (l && l.id) r["l:" + l.id] = l; });
    [["unklar", "u:"], ["extern", "e:"], ["arbeit", "w:"]].forEach(function (x) { var m = o[x[0]] && typeof o[x[0]] === "object" ? o[x[0]] : {}; Object.keys(m).forEach(function (nr) { r[x[1] + nr] = m[nr]; }); });
    return r;
  }
  /* „Es gibt Neues weiterzugeben“ – immer später als die letzte Weitergabe */
  function given() { return Math.max(T.lastOut || 0, T.lastUp || 0); }
  function touch() { T.chg = Math.max(Date.now(), given() + 1); soon(); }
  function scan(base) {
    if (!T) return;
    var now = Date.now(), ch = false, list = customers(), seen = {}, next = {};
    list.forEach(function (k) {
      if (!k || !k.id) return;
      seen[k.id] = 1;
      var fl = fieldsOf(k), h = hashOf(fl), st = T.kd[k.id], old = shadow && shadow[k.id];
      next[k.id] = fl;
      if (st && st.h === h) return;
      var t = st ? st.t || {} : {};
      if (base) t = {};
      else if (!st) Object.keys(fl).forEach(function (f) { if (!empty(fl[f])) t[f] = now; });
      else if (old) Object.keys(Object.assign({}, old, fl)).forEach(function (f) { if (old[f] !== fl[f] && !(empty(old[f]) && empty(fl[f]))) t[f] = Math.max(now, (t[f] || 0) + 1); });
      else { var u = Date.parse(k.updated) || now; Object.keys(fl).forEach(function (f) { if (u > (t[f] || 0)) t[f] = u; }); }
      T.kd[k.id] = { h: h, t: t }; ch = true;
    });
    Object.keys(T.kd).forEach(function (id) { if (!seen[id]) { T.kdel[canon(T.l2g[id] || id)] = now; delete T.kd[id]; delete T.l2g[id]; ch = true; } });
    shadow = next;
    var flat = rlFlat(read(RL, {}));
    Object.keys(flat).forEach(function (k) { var h = hash(JSON.stringify(flat[k])); if (!T.rl[k] || T.rl[k][0] !== h) { T.rl[k] = [h, base ? (k.slice(0, 2) === "l:" ? Date.parse(flat[k].created) || 0 : 1) : now]; delete T.rldel[k]; ch = true; } });
    Object.keys(T.rl).forEach(function (k) { if (!flat[k]) { T.rldel[k] = now; delete T.rl[k]; ch = true; } });
    if (ch) { if (!base) touch(); save(); badge(); }
  }
  var timer = 0;
  function later() { if (!timer) timer = setTimeout(function () { timer = 0; scan(); }, 500); }
  function flush() { if (timer) { clearTimeout(timer); timer = 0; scan(); } }
  function hook() {
    var prev = Storage.prototype.setItem;
    protoSet = prev;
    Storage.prototype.setItem = function (k, v) {
      prev.call(this, k, v);
      if (T && this === window.localStorage && (k === KD || k === RL)) later();
      else if (T && this === window.localStorage && k === V8) { cache = null; if (!stale() || Date.now() - T.chg > 60000) { touch(); rawSet(KEY, JSON.stringify(T)); badge(); } }
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", function () { if (document.hidden) flush(); });
  }

  /* Gleicher Kunde, verschiedene Geräte: gemeinsame Kennung (kleinere gewinnt, damit alle zum selben Ergebnis kommen) */
  function canon(g, al) { al = al || T.al; var n = 0; while (al[g] && n++ < 50) g = al[g]; return g; }
  var newAl = false;
  function unite(a, b) { a = canon(a); b = canon(b); if (a !== b) { newAl = true; if (a < b) T.al[b] = a; else T.al[a] = b; } }
  function gidOf(localId) { return canon(T.l2g[localId] || localId); }

  /* ============================================================
     DATEI SCHREIBEN
     ============================================================ */
  function myAppointments() { var a = read(V8, {}).appointments; return Array.isArray(a) ? a : []; }
  function compact(a, have) {
    var r = { i: a.id, d: a.date, h: a.time, l: Number(a.duration) || 15, w: (Array.isArray(a.works) ? a.works : []).map(function (w) { return WORKS.indexOf(w); }).filter(function (n) { return n >= 0; }).join("") };
    if (a.done) r.s = 1; else if (a.missed) r.s = 2;
    if (a.kid && have[a.kid]) r.k = gidOf(a.kid);
    else { r.n = a.customer || ""; r.a = [a.street || "", a.house || "", a.zip || "", a.city || ""]; if (a.knr) r.nr = a.knr; }
    return r;
  }
  /* Name und Nummer für den Anmeldezettel, wenn ein Kollege Termine für mich ausmacht und druckt */
  function clean1(v) { v = String(v || "").replace(/\s+/g, " ").trim(); return /^\[.*\]$/.test(v) ? "" : v.slice(0, 80); }
  function snapshot() {
    scan();
    var now = Date.now(), from = new Date(); from.setDate(from.getDate() - DAYS_BACK); from = iso(from);
    var list = customers(), have = {}, kd = {}, last = {}, members = {}, flat = rlFlat(read(RL, {})), rl = {};
    list.forEach(function (k) { have[k.id] = 1; });
    var mine = myAppointments();
    mine.forEach(function (a) { if (a.done && a.kid && have[a.kid]) { var g = gidOf(a.kid), m = last[g] || (last[g] = {}); (a.works || []).forEach(function (w) { if (w !== "other" && (!m[w] || a.date > m[w])) m[w] = a.date; }); } });
    list.forEach(function (k) {
      var g = gidOf(k.id), t = (T.kd[k.id] || {}).t || {}, f = {};
      Object.keys(k).forEach(function (n) { if (!SKIP[n] && (t[n] || !empty(JSON.stringify(k[n])))) f[n] = k[n]; });
      var l = Object.assign({}, k.last || {}); Object.keys(last[g] || {}).forEach(function (w) { if (!l[w] || last[g][w] > l[w]) l[w] = last[g][w]; });
      kd[g] = { f: f, t: t, l: l, c: k.created };
    });
    Object.keys(flat).forEach(function (k) { rl[k] = [(T.rl[k] || [0, 0])[1], flat[k]]; });
    Object.keys(T.members).forEach(function (id) { members[id] = T.members[id]; });
    var st = read(V8, {}).appointmentSettings || {};
    members[T.me.id] = { name: T.me.name, ts: now, got: T.got, card: { n: clean1(st.employeeName), p: clean1(st.phone) }, apts: mine.filter(function (a) { return a.date >= from; }).map(function (a) { return compact(a, have); }) };
    return { v: 1, from: T.me.id, name: T.me.name, at: now, members: members, kd: kd, kdel: T.kdel, al: T.al, rl: rl, rldel: T.rldel, gives: T.gives, hub: T.hub && T.hub.at ? { hosts: T.hub.hosts, name: T.hub.name, port: T.hub.port, at: T.hub.at } : undefined };
  }

  function u8(s) { return new TextEncoder().encode(s); }
  function digest(s) { return crypto.subtle.digest("SHA-256", u8(s)).then(function (b) { return new Uint8Array(b); }); }
  function cleanCode(c) { return String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/0/g, "O").replace(/1/g, "I").split("").filter(function (x) { return ABC.indexOf(x) >= 0; }).join(""); }
  function showCode(c) { return c.replace(/(.{4})(?=.)/g, "$1-"); }
  function newCode() { var u = new Uint8Array(20), s = ""; crypto.getRandomValues(u); u.forEach(function (b) { s += ABC[b & 31]; }); return s; }
  function teamId(code) { return digest("schornstein-team-id|" + code).then(function (u) { return Array.prototype.slice.call(u, 0, 8).map(function (b) { return b.toString(16).padStart(2, "0"); }).join(""); }); }
  function aesKey(code) { return digest("schornstein-team-key|" + code).then(function (u) { return crypto.subtle.importKey("raw", u, "AES-GCM", false, ["encrypt", "decrypt"]); }); }
  function pipe(bytes, S) { return new Response(new Blob([bytes]).stream().pipeThrough(S)).arrayBuffer().then(function (b) { return new Uint8Array(b); }); }

  /* Aufbau: Kopfzeile (lesbar: Schema und Team-Kennung), Zeilenumbruch, 12 Byte Zufall, verschlüsselter Inhalt */
  function pack(obj) {
    var raw = u8(JSON.stringify(obj)), z = typeof CompressionStream === "function";
    return (z ? pipe(raw, new CompressionStream("gzip")) : Promise.resolve(raw)).then(function (body) {
      return aesKey(T.code).then(function (k) {
        var iv = crypto.getRandomValues(new Uint8Array(12)), head = JSON.stringify({ schema: SCHEMA, v: 1, team: T.id, z: z ? 1 : 0 });
        return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv, additionalData: u8(head) }, k, body).then(function (ct) { return new Blob([head, "\n", iv, ct], { type: "application/octet-stream" }); });
      });
    });
  }
  function unpack(buf) {
    var u = new Uint8Array(buf), n = u.subarray(0, 400).indexOf(10), head = null;
    try { head = JSON.parse(new TextDecoder().decode(u.subarray(0, n))); } catch (e) {}
    if (n < 0 || !head || head.schema !== SCHEMA) return Promise.reject(new Error("Das ist keine Team-Datei des Schornstein Planers."));
    if (head.v > 1) return Promise.reject(new Error("Die Datei stammt aus einer neueren Version. Bitte zuerst die App aktualisieren."));
    if (head.team !== T.id) return Promise.reject(new Error("Die Datei gehört zu einem anderen Team oder zu einem alten Team-Code."));
    return aesKey(T.code).then(function (k) {
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: u.subarray(n + 1, n + 13), additionalData: u.subarray(0, n) }, k, u.subarray(n + 13));
    }).catch(function () { throw new Error("Die Datei ist beschädigt und wurde nicht eingelesen."); }).then(function (b) {
      if (!head.z) return new Uint8Array(b);
      if (typeof DecompressionStream !== "function") throw new Error("Dieses Gerät ist zu alt für die Datei. Bitte das System aktualisieren.");
      return pipe(new Uint8Array(b), new DecompressionStream("gzip"));
    }).then(function (b) { return JSON.parse(new TextDecoder().decode(b)); });
  }

  /* ============================================================
     DATEI EINLESEN UND ZUSAMMENFÜHREN
     ============================================================ */
  function mins(t) { var p = String(t || "0:0").split(":"); return p[0] * 60 + +p[1]; }
  function norm(s) { return String(s || "").toLowerCase().replace(/ß/g, "ss").replace(/strasse/g, "str").replace(/[^a-z0-9äöü]/g, ""); }
  function addrKey(k) { return k.street ? norm(k.street) + "|" + norm(k.house) + "|" + (String(k.zip || "").trim() || norm(k.city)) : ""; }

  /* decide(name, anzahl): "del" löschen, "keep" behalten (kommt dann im ganzen Team zurück), "hold" später entscheiden */
  function merge(B, decide) {
    scan();
    var res = { neu: 0, geaendert: 0, weg: 0, listen: 0, bekommen: 0, uebernommen: 0, held: 0, von: [], doppelt: [], eng: [], raus: [], zurueck: 0 };
    var list = customers(), byG = {}, byNr = {}, byAddr = {}, touched = false;
    Object.keys(B.al || {}).forEach(function (g) { unite(g, B.al[g]); });
    function index(k) {
      byG[gidOf(k.id)] = k;
      if (k.nr) (byNr[k.nr] = byNr[k.nr] || []).push(k);
      var a = addrKey(k); if (a) (byAddr[a] = byAddr[a] || []).push(k);
    }
    list.forEach(index);
    var remote = {}; Object.keys(B.kd || {}).forEach(function (g) { remote[canon(g)] = 1; });
    var taken = {};
    function match(r) {
      function free(k) { return !remote[gidOf(k.id)] && !taken[k.id]; }
      var a = addrKey(r), c = (a && byAddr[a] || []).filter(free);
      var both = c.filter(function (k) { return k.nr === r.nr; });
      if (both.length) return both[0];
      c = c.filter(function (k) { return norm(k.name) === norm(r.name); });
      if (c.length) return c[0];
      c = (byNr[r.nr] || []).filter(function (k) { return free(k) && norm(k.name) === norm(r.name) && norm(k.street) === norm(r.street); });
      return c[0] || null;
    }
    Object.keys(B.kd || {}).forEach(function (g0) {
      var R = B.kd[g0], g = canon(g0), k = byG[g];
      if (!R || !R.f) return;
      if (!k) {
        k = match(R.f);
        if (k) { taken[k.id] = 1; unite(gidOf(k.id), g); g = canon(g); byG[g] = k; }
      }
      var rt = R.t || {};
      if (!k) {
        if (T.kdel[g] && T.kdel[g] >= maxTs(rt)) return;                     // hier (oder im Team) gelöscht
        k = Object.assign({}, R.f, { id: list.some(function (x) { return x.id === g; }) ? uid() : g, created: R.c || new Date().toISOString(), updated: new Date().toISOString(), last: R.l || {} });
        if (k.id !== g) T.l2g[k.id] = g;
        delete T.kdel[g];
        list.push(k); index(k);
        T.kd[k.id] = { h: hashOf(fieldsOf(k)), t: Object.assign({}, rt) };
        res.neu++; touched = true;
        return;
      }
      var st = T.kd[k.id] || (T.kd[k.id] = { h: "", t: {} }), ch = false, all = {};
      Object.keys(k).concat(Object.keys(R.f), Object.keys(rt)).forEach(function (f) { if (!SKIP[f]) all[f] = 1; });
      Object.keys(all).forEach(function (f) {
        var a = JSON.stringify(k[f]), b = JSON.stringify(R.f[f]), ta = st.t[f] || 0, tb = rt[f] || 0;
        var same = a === b || (empty(a) && empty(b)), take = false;
        if (!same) take = tb !== ta ? tb > ta : empty(a) ? true : empty(b) ? false : b > a;
        if (take) { if (R.f[f] === undefined) delete k[f]; else k[f] = R.f[f]; ch = true; }
        if (tb > ta) st.t[f] = tb;
      });
      var l = Object.assign({}, k.last || {}), lc = false;
      Object.keys(R.l || {}).forEach(function (w) { if (!l[w] || R.l[w] > l[w]) { l[w] = R.l[w]; lc = true; } });
      if (lc) k.last = l;
      if (ch) { k.updated = new Date().toISOString(); res.geaendert++; }
      if (ch || lc) touched = true;
      st.h = hashOf(fieldsOf(k));
    });
    var hit = {}, n0 = 0, how = "del";
    Object.keys(B.kdel || {}).forEach(function (g0) { var k = byG[canon(g0)]; if (k && T.kd[k.id] && maxTs(T.kd[k.id].t) <= B.kdel[g0] && !hit[k.id]) { hit[k.id] = 1; n0++; } });
    if (n0 > 10) how = decide(B.name, n0);
    if (how === "hold") res.held = n0;
    Object.keys(B.kdel || {}).forEach(function (g0) {
      var g = canon(g0), ts = B.kdel[g0], k = byG[g], h = k && hit[k.id];
      if (h && how === "hold") return;
      if (h && how === "keep") { T.kd[k.id].t.name = Math.max(Date.now(), ts + 1); delete T.kdel[g]; newAl = true; return; }
      if (!(T.kdel[g] >= ts)) T.kdel[g] = ts;
      if (h) { list = list.filter(function (x) { return x !== k; }); delete T.kd[k.id]; delete T.l2g[k.id]; delete byG[g]; res.weg++; touched = true; }
      else if (k) delete T.kdel[g];
    });
    var cnt = {}; list.forEach(function (k) { if (k.nr) cnt[k.nr] = (cnt[k.nr] || 0) + 1; });
    res.doppelt = Object.keys(cnt).filter(function (n) { return cnt[n] > 1; });

    /* Restelisten */
    var o = read(RL, { lists: [] }), flat = rlFlat(o), rch = false;
    Object.keys(B.rl || {}).forEach(function (k) {
      var ts = B.rl[k][0], v = B.rl[k][1], own = T.rl[k] ? T.rl[k][1] : -1;
      if (T.rldel[k] >= ts && !flat[k]) return;
      if (flat[k] && (ts < own || (ts === own && JSON.stringify(v) <= JSON.stringify(flat[k])))) return;
      if (JSON.stringify(flat[k]) !== JSON.stringify(v)) { rch = true; if (k.slice(0, 2) === "l:") res.listen++; }
      flat[k] = v; T.rl[k] = [hash(JSON.stringify(v)), ts]; delete T.rldel[k];
    });
    Object.keys(B.rldel || {}).forEach(function (k) { var ts = B.rldel[k]; if (!(T.rldel[k] >= ts) && (!T.rl[k] || T.rl[k][1] < ts)) T.rldel[k] = ts; if (flat[k] && T.rl[k][1] < ts) { delete flat[k]; delete T.rl[k]; T.rldel[k] = ts; rch = true; } });
    var best = {};
    Object.keys(flat).forEach(function (k) {
      if (k.slice(0, 2) !== "l:") return;
      var l = flat[k], c = norm(l.city || String(l.name || "").split(" · ")[0]) + "|" + (l.zip || ""), b = best[c];
      if (!b) { best[c] = k; return; }
      var win = String(l.created || "") + k > String(flat[b].created || "") + b ? k : b, lose = win === k ? b : k;
      best[c] = win; delete flat[lose]; delete T.rl[lose]; T.rldel[lose] = Date.now(); rch = true;
    });

    /* Termine der Kollegen */
    Object.keys(B.members || {}).forEach(function (id) {
      if (id === T.me.id) return;
      var m = B.members[id], old = T.members[id];
      if (!m || (old && old.ts >= m.ts)) return;
      T.members[id] = { name: String(m.name || "Kollege").slice(0, 40), ts: m.ts, got: Array.isArray(m.got) ? m.got : [], apts: Array.isArray(m.apts) ? m.apts : [], card: m.card ? { n: clean1(m.card.n), p: clean1(m.card.p) } : null, left: !!m.left };
      if (!m.left) res.von.push(T.members[id].name); else if (old && !old.left) res.raus.push(old.name);
    });

    /* Übergaben */
    var gv = {}; T.gives.concat(B.gives || []).forEach(function (g) { if (g && g.id && (!gv[g.id] || g.t > gv[g.id].t)) gv[g.id] = g; });
    var plan = read(V8, {}), apts = Array.isArray(plan.appointments) ? plan.appointments : [], pool = Array.isArray(plan.printPool) ? plan.printPool : [], pch = false;
    T.gives = [];
    Object.keys(gv).forEach(function (id) {
      var g = gv[id], rec = T.members[g.to];
      if (g.to === T.me.id) {
        if (T.got.indexOf(id) >= 0) return;
        if (g.x) return;
        var a = Object.assign({}, g.apt), kl = g.k ? byG[canon(g.k)] : null;
        a.id = id; delete a.kid; if (kl) { a.kid = kl.id; a.knr = kl.nr; }
        a.von = g.fromName;
        var s0 = mins(a.time), e0 = s0 + (Number(a.duration) || 15), cl = apts.filter(function (x) { return x.date === a.date && !x.done && !x.missed && s0 < mins(x.time) + (Number(x.duration) || 15) && e0 > mins(x.time); })[0];
        if (cl) res.eng.push(dt(a) + ": " + (a.customer || "Termin") + " und " + (cl.customer || "Termin"));
        apts.push(a); T.got.push(id); res.bekommen++; pch = true;
        if (g.pool && !(a.via ? a.via === "wa" || a.via === "mail" : kl && (kl.waReg || kl.mailReg)) && pool.indexOf(id) < 0) pool.push(id);
        return;
      }
      if (rec && rec.got.indexOf(id) >= 0) {
        if (g.from === T.me.id) { var n = apts.length; apts = apts.filter(function (x) { return x.id !== id; }); if (apts.length !== n) pch = true; else res.uebernommen++; }
        return;                                                              // angekommen
      }
      if (rec && rec.left && g.from === T.me.id && !g.x) {                     // Kollege ist raus, bevor der Termin ankam: zurück zu mir
        var kb = g.k ? byG[canon(g.k)] : null;
        apts = apts.filter(function (x) { return x.id !== id; }); apts.push(Object.assign({}, g.apt, { id: id }, kb ? { kid: kb.id, knr: kb.nr } : {}));
        g.x = 1; g.t = Date.now(); res.zurueck++; pch = true;
      }
      if (g.x && Date.now() - g.t > 60 * 864e5) return;
      T.gives.push(g);
    });
    if (pch || newAl) touch();
    newAl = false;
    if (B.hub && B.hub.at && (!T.hub || !(T.hub.at >= B.hub.at))) T.hub = Object.assign({}, T.hub || {}, B.hub);
    if (T.got.length > 3000) T.got = T.got.slice(-3000);

    return {
      res: res,
      write: function () {
        if (touched) rawSet(KD, JSON.stringify({ version: 1, kunden: list }));
        if (rch) {
          var n = Object.assign({}, o, { lists: [], unklar: {}, extern: {}, arbeit: {} });
          Object.keys(flat).forEach(function (k) { var p = k.slice(0, 2), r = k.slice(2); if (p === "l:") n.lists.push(flat[k]); else n[{ "u:": "unklar", "e:": "extern", "w:": "arbeit" }[p]][r] = flat[k]; });
          rawSet(RL, JSON.stringify(n));
        }
        if (pch) rawSet(V8, JSON.stringify(Object.assign({}, plan, { appointments: apts, printPool: pool })));
        res.any = touched || rch || pch;
        T.lastIn = Date.now();
        shadow = null; save();
      }
    };
  }

  /* Vorher den ganzen Stand merken – „Rückgängig“ steht danach im Menü „Sicherung“ */
  function keepUndo() {
    var d = {}, i, k;
    for (i = 0; i < localStorage.length; i++) { k = localStorage.key(i); if (k && k.indexOf("schornstein") === 0) d[k] = localStorage.getItem(k); }
    try { rawSet("sp-vor-wiederherstellung", JSON.stringify({ savedAt: new Date().toISOString(), data: d })); return true; } catch (e) { return false; }
  }

  function resultText(r) {
    var p = [];
    if (r.von.length) p.push("Neuer Stand von " + r.von.join(", "));
    if (r.raus && r.raus.length) p.push(r.raus.join(", ") + (r.raus.length === 1 ? " hat" : " haben") + " das Team verlassen");
    if (r.zurueck) p.push(plural(r.zurueck, "Termin steht", "Termine stehen") + " wieder in deinem Kalender");
    if (r.neu) p.push(plural(r.neu, "neuer Kunde", "neue Kunden"));
    if (r.geaendert) p.push(plural(r.geaendert, "Kunde aktualisiert", "Kunden aktualisiert"));
    if (r.weg) p.push(plural(r.weg, "Kunde im Team gelöscht", "Kunden im Team gelöscht"));
    if (r.listen) p.push(plural(r.listen, "Resteliste aktualisiert", "Restelisten aktualisiert"));
    if (r.bekommen) p.push(plural(r.bekommen, "Termin für dich übernommen", "Termine für dich übernommen"));
    if (r.eng && r.eng.length) p.push("⚠ Überschneidung: " + r.eng.slice(0, 3).join("; "));
    if (r.uebernommen) p.push(plural(r.uebernommen, "übergebener Termin ist angekommen", "übergebene Termine sind angekommen"));
    return p;
  }

  /* ============================================================
     TERMINE DER KOLLEGEN (nur ansehen)
     ============================================================ */
  var cache = null;
  function color(id) { var ids = Object.keys(T.members).concat(T.me.id).sort(); return COL[Math.max(0, ids.indexOf(id)) % COL.length]; }
  function build() {
    if (cache) return cache;
    var K = window.SPKunden, byG = {}, all = [], byDay = {}, byKid = {}, byM = {};
    (K ? K.list() : customers()).forEach(function (k) { byG[gidOf(k.id)] = k; });
    function push(mid, name, c, wait, mine) {
      var k = c.k ? byG[canon(c.k)] : null, a = {
        id: "team:" + mid + ":" + c.i, mate: name, mateId: mid, wait: !!wait, mine: !!mine, date: c.d, time: c.h, duration: c.l, works: String(c.w || "").split("").map(function (n) { return WORKS[n]; }).filter(Boolean),
        done: c.s === 1, missed: c.s === 2, kid: k ? k.id : "", knr: k ? k.nr : c.nr || "",
        customer: k ? k.name : c.n || "Kunde", street: k ? k.street : (c.a || [])[0] || "", house: k ? k.house : (c.a || [])[1] || "", zip: k ? k.zip : (c.a || [])[2] || "", city: k ? k.city : (c.a || [])[3] || ""
      };
      all.push(a); (byDay[a.date] = byDay[a.date] || []).push(a); (byM[mid] = byM[mid] || []).push(a);
      if (a.kid) (byKid[a.kid] = byKid[a.kid] || []).push(a);
    }
    if (T) {
      var out = {}; T.gives.forEach(function (g) { if (!g.x) out[g.id] = 1; });
      Object.keys(T.members).forEach(function (id) { var m = T.members[id]; if (!m.left) m.apts.forEach(function (c) { if (!out[c.i]) push(id, m.name, c); }); });
      T.gives.forEach(function (g) { var m = T.members[g.to]; if (!g.x && m && g.to !== T.me.id) push(g.to, m.name, Object.assign(compact(g.apt, {}), { i: g.id, k: g.k }), true, g.from === T.me.id); });
      Object.keys(byDay).forEach(function (d) { byDay[d].sort(function (a, b) { return a.time < b.time ? -1 : 1; }); });
    }
    cache = { all: all, byDay: byDay, byKid: byKid, byM: byM };
    return cache;
  }
  function apts() { return T ? build().all : []; }
  function openFor(kid) { var t = iso(new Date()); return T && kid ? (build().byKid[kid] || []).filter(function (a) { return !a.done && !a.missed && a.date >= t; }).sort(function (a, b) { return (a.date + a.time) < (b.date + b.time) ? -1 : 1; })[0] || null : null; }
  function mates() { return T ? Object.keys(T.members).filter(function (id) { return !T.members[id].left; }).map(function (id) { var c = T.members[id].card || {}; return { id: id, name: T.members[id].name, fullName: c.n || T.members[id].name, phone: c.p || "", ts: T.members[id].ts, when: whenText(T.members[id].ts), color: color(id) }; }).sort(function (a, b) { return a.name.localeCompare(b.name); }) : []; }
  function dt(a) { var p = a.date.split("-"), d = new Date(p[0], p[1] - 1, p[2]); return ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"][d.getDay()] + " " + p[2] + "." + p[1] + "., " + a.time + " Uhr"; }

  /* Zeile über dem eigenen Tag: „👥 Lisa 6 · Tom 4“, aufklappbar */
  function dayHtml(day, open) {
    if (!T) return "";
    var l = build().byDay[day] || [], all = mates(); if (!all.length) return "";
    var n = {}; l.forEach(function (a) { (n[a.mateId] = n[a.mateId] || []).push(a); });
    var ms = all;
    return '<details class="tm-day"' + (open ? " open" : "") + '><summary>' + ms.map(function (m) { return '<span><i style="background:' + m.color + '"></i>' + E(m.name) + " " + (n[m.id] || []).length + "</span>"; }).join("") + "</summary>" +
      ms.map(function (m) {
        return '<div class="tm-dl"><b style="color:' + m.color + '">' + E(m.name) + "</b>" + (n[m.id] || []).map(function (a) {
          return '<div class="tm-a' + (a.done ? " ok" : "") + '"><time>' + E(a.time) + "</time><span>" + E(a.customer) + "<small>" + E([a.street, a.house].filter(Boolean).join(" ") + (a.city ? ", " + a.city : "")) + "</small></span><em>" +
            (a.wait && a.mine ? '<button type="button" class="btn btn-light" data-tm-back="' + E(a.id.split(":")[2]) + '">↩ Zurückholen</button>' : a.done ? "✓" : a.missed ? "🚪" : E(a.works.map(function (w) { return WL[w]; }).join(" "))) + "</em></div>";
        }).join("") + '<button type="button" class="tm-new" data-tm-new="' + E(m.id) + '">+ Termin für ' + E(m.name) + "</button></div>";
      }).join("") + "</details>";
  }

  /* Wochenansicht: eine Zeile je Tag, Tippen öffnet den Tag */
  function weekHtml(day) {
    if (!T) return "";
    var n = {}; (build().byDay[day] || []).forEach(function (a) { n[a.mateId] = (n[a.mateId] || 0) + 1; });
    var ms = mates().filter(function (m) { return n[m.id]; }); if (!ms.length) return "";
    return '<button type="button" class="tm-wk" data-tm-day="' + day + '">' + ms.map(function (m) { return '<span><i style="background:' + m.color + '"></i>' + E(m.name) + " " + n[m.id] + "</span>"; }).join("") + "</button>";
  }

  /* ============================================================
     TERMIN ÜBERGEBEN
     ============================================================ */
  var KEEP = ["date", "time", "duration", "customer", "street", "house", "zip", "city", "works", "workOther", "notes", "hint", "bossNote", "travelBefore", "travelAfter", "wishFrom", "wishTo", "noFuel", "payDirect", "payAmount", "attempt", "via", "slip", "created"];
  function give(list, to, opt) {
    var m = T && T.members[to]; if (!m || !list.length) return 0;
    var have = {}, now = Date.now(); customers().forEach(function (k) { have[k.id] = 1; });
    list.forEach(function (a) {
      var x = {}; KEEP.forEach(function (f) { if (a[f] !== undefined && a[f] !== "") x[f] = a[f]; });
      T.gives = T.gives.filter(function (g) { return g.id !== a.id; });
      T.gives.push({ id: a.id, to: to, from: T.me.id, fromName: T.me.name, t: now, k: a.kid && have[a.kid] ? gidOf(a.kid) : "", pool: !(opt && opt.pool === false), apt: x });
    });
    touch(); save(); badge();
    return list.length;
  }
  function takeBack(id) {
    var g = T && T.gives.filter(function (x) { return x.id === id && x.from === T.me.id && !x.x; })[0]; if (!g) return null;
    g.x = 1; g.t = Date.now();
    var k = null; if (g.k) customers().some(function (c) { if (gidOf(c.id) === canon(g.k)) { k = c; return true; } return false; });
    touch(); save(); badge();
    return Object.assign({}, g.apt, { id: id }, k ? { kid: k.id, knr: k.nr } : {});
  }
  function choose(title, text, cb) {
    var ms = mates();
    if (!ms.length) { alert("Es ist noch kein Kollege im Team. Lies zuerst einen Stand von einem Kollegen ein."); return; }
    var bg = window.SPExtras.sheet('<div class="ex-head"><div><strong>' + E(title) + '</strong><div class="ex-sub">' + E(text) + '</div></div><button type="button" class="btn btn-light" data-x="close">Abbrechen</button></div><div class="tm-pick">' +
      ms.map(function (m) { return '<button type="button" class="btn btn-light" data-m="' + E(m.id) + '"><i style="background:' + m.color + '">' + E(m.name.charAt(0).toUpperCase()) + "</i>" + E(m.name) + "</button>"; }).join("") + "</div>", title);
    bg.addEventListener("click", function (e) {
      var b = e.target.closest("[data-m]");
      if (b) { bg.remove(); cb(b.getAttribute("data-m"), T.members[b.getAttribute("data-m")].name); return; }
      if (e.target === bg || e.target.closest('[data-x="close"]')) bg.remove();
    });
  }

  /* ============================================================
     WLAN: AUTOMATISCHER ABGLEICH ÜBER DIE SAMMELSTELLE
     ============================================================ */
  var PORT = 4180, net = { state: "", at: 0, text: "" }, hubInfo = null, running = null, clockOff = 0, tries = 0, nextT = 0, soonT = 0, lastTap = 0;
  function pcApp() { return window.SPHub && typeof window.SPHub.http === "function" ? window.SPHub : null; }
  function phoneApp() {
    var C = window.Capacitor; if (!C || !(C.isNativePlatform && C.isNativePlatform())) return null;
    return (C.Plugins && C.Plugins.CapacitorHttp) || (C.registerPlugin ? C.registerPlugin("CapacitorHttp") : null);
  }
  function canNet() { return !!(pcApp() || phoneApp()); }
  function isHub() { return !!(hubInfo && hubInfo.running && T && hubInfo.team === T.id); }
  function hex(u) { return Array.prototype.map.call(new Uint8Array(u), function (b) { return b.toString(16).padStart(2, "0"); }).join(""); }
  function b64(u) { var s = "", i; for (i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); }
  function unb64(t) { var b = atob(t), u = new Uint8Array(b.length), i; for (i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function wlanKey() { return digest("schornstein-team-wlan|" + T.code); }
  function hostOk(h) { return /^(10|127)(\.\d{1,3}){3}$|^192\.168(\.\d{1,3}){2}$|^172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}$|^[a-z0-9-]+(\.local)?$/i.test(h) && !/^\d+$/.test(h); }

  function raw(host, method, path, data, headers, timeout) {
    if (!hostOk(host)) return Promise.reject(new Error("Adresse"));
    var url = "http://" + host + ":" + PORT + path, p = pcApp(), h = Object.assign({ "Content-Type": "text/plain" }, headers || {}), q;
    if (p) q = p.http({ method: method, url: url, headers: h, data: data || "", timeout: timeout });
    else {
      var o = { method: method, url: url, headers: h, connectTimeout: timeout, readTimeout: Math.max(timeout, method === "PUT" ? 30000 : timeout), responseType: "text", disableRedirects: true };
      if (method === "PUT") { o.data = data; o.connectTimeout = 30000; }
      q = phoneApp().request(o);
    }
    var limit = new Promise(function (_, no) { setTimeout(function () { no(new Error("Zeit abgelaufen")); }, (method === "PUT" ? 30000 : timeout) + 1500); });
    return Promise.race([q, limit]).then(function (r) { return { status: Number(r.status), data: typeof r.data === "string" ? r.data : r.data == null ? "" : JSON.stringify(r.data) }; });
  }
  function signedCall(host, method, path, data, again, key) {
    var t = String(Date.now() + clockOff), n = uid() + Math.random().toString(36).slice(2, 10);
    return Promise.all([(key ? Promise.resolve(unhex(key)) : wlanKey()).then(function (k) { return crypto.subtle.importKey("raw", k, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); }), digest(data || "")]).then(function (x) {
      return crypto.subtle.sign("HMAC", x[0], u8([method, path, t, n, hex(x[1])].join("\n")));
    }).then(function (sig) { return raw(host, method, path, data, { "X-SP-T": t, "X-SP-N": n, "X-SP-S": hex(sig) }, method === "GET" && /liste$/.test(path) ? 4000 : 20000); }).then(function (r) {
      if (r.status === 401 && !again) { var o = {}; try { o = JSON.parse(r.data); } catch (e) {} if (o.now) { clockOff = o.now - Date.now(); return signedCall(host, method, path, data, true, key); } }
      return r;
    });
  }
  function hubCall(host, method, rest, data) {
    var path = "/sp/" + T.id + "/" + rest;
    return (isHub() ? pcApp().local(method, path, data || "") : signedCall(host, method, path, data)).then(function (r) { if (r.status !== 200) throw new Error("Antwort " + r.status); return r.data; });
  }
  function unhex(h) { var u = new Uint8Array(h.length / 2), i; for (i = 0; i < u.length; i++) u[i] = parseInt(h.substr(i * 2, 2), 16); return u; }
  function there(host, timeout, team) { return raw(host, "GET", "/sp/" + (team || T.id) + "/da", "", {}, timeout).then(function (r) { if (r.status === 200 && r.data === "schornstein-planer") return host; throw new Error("nein"); }); }
  function anyOf(ps) { return new Promise(function (ok, no) { var n = ps.length; if (!n) no(new Error("leer")); ps.forEach(function (p) { p.then(ok, function () { if (!--n) no(new Error("keiner")); }); }); }); }
  function known() {
    var h = T.hub || {}, l = [h.last].concat(h.hosts || []), n = String(h.name || "").replace(/[^A-Za-z0-9-]/g, "");
    if (n && /[a-z]/i.test(n)) l.push(n + ".local", n);
    return l.filter(function (x, i) { return x && hostOk(x) && l.indexOf(x) === i; });
  }
  /* Gleiches Heimnetz absuchen: zuerst rund um bekannte Adressen, dann die üblichen Router-Bereiche */
  function search(step) {
    var nets = known().map(function (h) { var m = /^(\d+\.\d+\.\d+)\.\d+$/.exec(h); return m && m[1]; }).concat(["192.168.178", "192.168.2", "192.168.0", "192.168.1", "172.20.10", "192.168.43", "10.0.0"]).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    var all = [], done = 0; nets.forEach(function (n) { for (var i = 1; i < 255; i++) all.push(n + "." + i); });
    return new Promise(function (ok, no) {
      var over = false;
      function next() {
        if (over) return;
        var h = all.shift(); if (!h) return;
        there(h, 1200).then(function () { if (!over) { over = true; ok(h); } }, function () { done++; if (step && done % 20 === 0) step(Math.round(done / (nets.length * 254) * 100)); if (done >= nets.length * 254 && !over) { over = true; no(new Error("Keine Sammelstelle gefunden.")); } else next(); });
      }
      for (var i = 0; i < 40; i++) next();
    });
  }

  /* Darf die Anzeige gerade neu gezeichnet werden? Nicht mitten im Tippen, in einem offenen Fenster oder beim Antippen */
  function busy() {
    var a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !/^(checkbox|radio|button|file)$/.test(a.type || "") && !(a.closest && a.closest(".tm-sync"))) return true;
    if (Date.now() - lastTap < 1500) return true;
    if (document.querySelector("details.sp-more[open], .sp-appt-actions details[open], #spToolMore[open]")) return true;
    var e = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    while (e && e !== document.body) { if (e.classList.contains("tm-sync")) return false; if (getComputedStyle(e).position === "fixed") return true; e = e.parentElement; }
    return false;
  }
  function refresh() {
    cache = null; shadow = null;
    [KD, RL].forEach(function (k) { window.dispatchEvent(new StorageEvent("storage", { key: k })); });
    window.dispatchEvent(new CustomEvent("sp-kunden-changed"));
    var y = scrollY, P = window.SchornsteinPlanerTermine; if (P && P.render) P.render();
    if (scrollY !== y) scrollTo(0, y);
    fill();
  }
  function toast(t, ms) {
    var e = document.createElement("div"); e.className = "tm-toast"; e.setAttribute("role", "status"); e.textContent = t; document.body.appendChild(e);
    setTimeout(function () { e.remove(); }, ms || 5000);
  }
  function setNet(st, text) { net.state = st; net.text = text || ""; if (st === "ok") net.at = Date.now(); badge(); paint(); }

  /* Ein Durchgang: Liste holen, Neues einarbeiten, eigenen Stand ablegen */
  function sync(manual, force) {
    if (!T || !canNet() || (!isHub() && !known().length)) return Promise.resolve(false);
    if (running) return running;
    var host = "", later2 = false, sum = null;
    running = (isHub() ? Promise.resolve("") : anyOf(known().map(function (h) { return there(h, 2500); }))).then(function (h) {
      host = h; if (manual) setNet("run");
      return hubCall(host, "GET", "liste");
    }).then(function (d) {
      var L = JSON.parse(d); T.seen = T.seen || {};
      if (host) { var hs = (L.hosts || []).filter(hostOk); if (!T.hub || T.hub.last !== host || JSON.stringify(T.hub.hosts) !== JSON.stringify(hs) || T.hub.name !== L.name) { T.hub = { hosts: hs, name: L.name, port: PORT, last: host, at: Date.now() }; save(); } }
      var fresh = (L.items || []).filter(function (i) { return i.id !== T.me.id && (T.seen[i.id] !== i.rev || (manual && (T.held || {})[i.id])); });
      var mine = (L.items || []).some(function (i) { return i.id === T.me.id; });
      return fresh.reduce(function (p, i) {                                      // nacheinander, damit das Handy nicht überlastet wird
        return p.then(function (l) { return hubCall(host, "GET", "stand/" + i.id).then(function (x) {
          return Promise.resolve().then(function () { return unpack(unb64(x).buffer); }).then(function (B) { l.push({ i: i, B: B }); return l; }, function () { T.seen[i.id] = i.rev; return l; });   // unlesbar: überspringen, bis ein neuer Stand kommt
        }); });
      }, Promise.resolve([])).then(function (l) {
        if (l.length && !force && busy()) { later2 = true; return mine; }
        flush();
        l.sort(function (a, b) { return a.B.at - b.B.at; }).forEach(function (x) {
          var r = applyBundles([x.B], manual ? askDel : function () { return "hold"; });
          T.seen = T.seen || {}; T.held = T.held || {}; T.seen[x.i.id] = x.i.rev;
          if (r.held) T.held[x.i.id] = x.B.name; else delete T.held[x.i.id];
          save();
          if (!sum) sum = r; else { ["neu", "geaendert", "weg", "listen", "bekommen", "uebernommen", "zurueck"].forEach(function (k) { sum[k] += r[k]; }); sum.von = sum.von.concat(r.von); sum.eng = sum.eng.concat(r.eng); sum.raus = sum.raus.concat(r.raus); sum.any = sum.any || r.any; }
        });
        if (sum && (sum.any || sum.von.length || sum.raus.length)) refresh();
        return mine;
      });
    }).then(function (mine) {
      if (later2 || (mine && !stale())) return;
      flush();
      var snap = snapshot(), at = Math.max(Date.now(), T.chg || 0), c = JSON.stringify(Object.assign({}, snap, { at: 0, hub: 0, members: Object.keys(snap.members).map(function (k) { return k === T.me.id ? Object.assign({}, snap.members[k], { ts: 0 }) : [k, !!snap.members[k].left]; }) })), h = hash(c) + c.length;
      if (mine && T.upHash === h) { T.lastUp = at; save(); return; }
      return pack(snap).then(function (b) { return new Response(b).arrayBuffer(); }).then(function (b) { return hubCall(host, "PUT", "stand/" + T.me.id, b64(new Uint8Array(b))); }).then(function () { T.lastUp = at; T.upHash = h; save(); });
    }).then(function () {
      tries = 0;
      var held = Object.keys(T.held || {}).map(function (k) { return T.held[k]; });
      if (held.length) { net.at = Date.now(); setNet("ask", held.join(", ")); } else setNet("ok");
      if (sum && sum.raus.length && !manual) toast("👥 " + sum.raus.join(", ") + (sum.raus.length === 1 ? " hat" : " haben") + " das Team verlassen" + (sum.zurueck ? ". " + plural(sum.zurueck, "Termin steht", "Termine stehen") + " wieder in deinem Kalender" : ""), 9000);
      if (sum && sum.bekommen && !manual) toast("👥 " + plural(sum.bekommen, "Termin für dich übernommen", "Termine für dich übernommen") + (sum.eng.length ? " – ⚠ überschneidet sich: " + sum.eng[0] : ""), sum.eng.length ? 12000 : 0);
      plan(later2 ? 3000 : isHub() ? 12000 : 30000);
      return sum || true;
    }, function (e) {
      tries++; setNet("off"); plan(Math.min(300000, 20000 * Math.pow(2, tries - 1)));
      return false;
    }).then(function (r) { running = null; if (T && stale() && net.state !== "off") soon(); return r; });
    return running;
  }
  /* Vor dem Ausmachen eines Termins: neuesten Stand holen (auch bei offenem Fenster, die Eingaben bleiben stehen) */
  function fetchNow() {
    if (!T || !canNet() || (!isHub() && !known().length)) return Promise.resolve(false);
    return (running || Promise.resolve()).then(function () { return sync(false, true); }).then(function (r) { return !!r; });
  }
  /* Sofort weitergeben */
  function pushNow() { if (T) { flush(); clearTimeout(soonT); } return fetchNow(); }
  function plan(ms) { clearTimeout(nextT); if (T && canNet()) nextT = setTimeout(function () { if (document.hidden && !isHub()) return; sync(); }, ms); }
  /* Kurz nach einer eigenen Änderung weitergeben */
  function soon() { if (!canNet() || net.state === "off") return; clearTimeout(soonT); soonT = setTimeout(function () { sync(); }, 4000); }
  function startNet() {
    if (!canNet()) return;
    ["pointerdown", "touchstart", "keydown"].forEach(function (n) { document.addEventListener(n, function () { lastTap = Date.now(); }, { capture: true, passive: true }); });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) { sendByes(); if (T) { tries = 0; plan(400); } } });
    window.addEventListener("online", function () { tries = 0; plan(1500); sendByes(); });
    sendByes();
    hubState().then(function () { plan(800); });
  }
  function hubState() { var p = pcApp(); return p ? p.info().then(function (i) { hubInfo = i; noteHub(); }, function () { hubInfo = null; }) : Promise.resolve(); }
  function noteHub() { if (isHub() && (!T.hub || T.hub.name !== hubInfo.name || JSON.stringify(T.hub.hosts) !== JSON.stringify(hubInfo.hosts))) { T.hub = { hosts: hubInfo.hosts, name: hubInfo.name, port: PORT, last: "", at: Date.now() }; save(); } }
  function setHub(on) { return (on ? wlanKey().then(function (k) { return pcApp().configure({ on: true, team: T.id, key: hex(k) }); }) : pcApp().configure({ on: false })).then(function (i) { hubInfo = i; noteHub(); paint(); if (isHub()) sync(true); return i; }); }

  /* ============================================================
     FENSTER „ABGLEICH“
     ============================================================ */
  function stale() { return T && (T.chg || 0) > given(); }
  function badge() {
    var b = $("spTeamOpen"); if (!b) return;
    b.hidden = !T;
    var d = $("spTeamDot"); if (d) d.hidden = !stale();
  }
  var syncBox = null;
  function netHtml() {
    if (!canNet()) return '<div class="tm-net"><b>Automatisch im WLAN</b><small>Das geht in der App für iPhone, Android und Windows. Im Browser gleichst du mit einer Datei ab.</small></div>';
    var p = pcApp(), h = isHub(), k = known().length, x = "";
    if (net.state === "ask") x = '<div class="tm-note">Im Stand von ' + E(net.text) + ' wurden viele Kunden gelöscht. Tippe auf „Jetzt abgleichen“, um das zu prüfen.</div>';
    var on = h || net.state === "ok" || net.state === "ask", l = h || k
      ? '<div class="tm-net' + (on ? " on" : "") + '"><b><i></i>' + (net.state === "run" ? "Gleicht ab …" : on ? "Automatisch im WLAN" : net.state === "off" ? "Sammelstelle nicht erreichbar" : "Verbinde …") + "</b><small>" +
        (net.state === "off" ? "Unterwegs ist das normal. Sobald du im WLAN des Betriebs bist, geht es von selbst weiter." + (T.lastNet ? " Zuletzt: " + whenText(T.lastNet) + "." : "") : (net.at ? "Zuletzt abgeglichen: " + whenText(net.at) : "Einen Moment bitte.")) + "</small>" +
        '<button type="button" class="btn btn-light" data-a="now">🔄 Jetzt abgleichen</button>' + (!h && net.state === "off" ? '<button type="button" class="btn btn-light" data-a="find">🔍 Neu suchen</button>' : "") + "</div>"
      : '<div class="tm-net"><b>Automatisch im WLAN</b><small>' + (p ? "Ein PC im Betrieb wird zur Sammelstelle, alle anderen Geräte finden ihn im WLAN." : "Dafür läuft auf einem PC im Betrieb die Windows-App als Sammelstelle. Verbinde das Handy mit demselben WLAN und suche danach. Fragt das iPhone nach dem lokalen Netzwerk, bitte erlauben.") + '</small><button type="button" class="btn btn-primary" data-a="find">🔍 Sammelstelle suchen</button></div>';
    if (p) l += '<div class="tm-hub"><label><input type="checkbox" data-a="hub"' + (h || (hubInfo && hubInfo.on) ? " checked" : "") + '><span>Dieser PC ist die Sammelstelle<small>' + (h ? "Adresse: " + E((hubInfo.hosts || []).join(" oder ") || "kein Netzwerk") + ". Der PC muss an sein. Nach dem Schließen läuft die App neben der Uhr weiter." : "Nur auf einem PC einschalten." + (hubInfo && hubInfo.store ? "" : " Windows fragt einmal, ob die App etwas ändern darf: Das ist die Freigabe in der Firewall, bitte mit „Ja“ bestätigen.")) + "</small></span></label>" +
      (h && hubInfo.store ? '<div class="tm-note">Damit die Sammelstelle nach dem Einschalten sofort da ist, kannst du die App mit Windows starten lassen: In den Windows-Einstellungen unter „Autostart“ den Schalter bei „Schornstein Planer“ einschalten.<br><button type="button" class="btn btn-light" data-a="autowin" style="margin-top:8px">⚙️ Autostart einstellen</button></div>' : h ? '<label><input type="checkbox" data-a="auto"' + (hubInfo.autostart ? " checked" : "") + "><span>Mit Windows starten<small>Dann ist die Sammelstelle nach dem Einschalten sofort da.</small></span></label>" : "") + (h && hubInfo.firewall === false ? '<div class="tm-note">In der Windows-Firewall fehlt noch die feste Freigabe. Ohne sie finden die Handys diesen PC oft nicht.<br><button type="button" class="btn btn-light" data-a="fw" style="margin-top:8px">🛡 Firewall freigeben</button></div>' : "") + (hubInfo && hubInfo.on && !hubInfo.running && hubInfo.error ? '<div class="tm-note">' + E(hubInfo.error) + "</div>" : "") + "</div>";
    return l + x;
  }
  function paint() {
    if (net.state === "ok" && T && net.at) T.lastNet = net.at;
    if (!syncBox || !document.body.contains(syncBox) || !T) return;
    var ms = mates(), wait = T.gives.filter(function (g) { return g.from === T.me.id && !g.x; }).length, me = Math.max(T.lastOut || 0, T.lastUp || 0);
    syncBox.querySelector("[data-net]").innerHTML = netHtml();
    syncBox.querySelector(".tm-list").innerHTML = '<div><i style="background:' + color(T.me.id) + '">' + E((T.me.name || "I").charAt(0).toUpperCase()) + "</i><span>" + E(T.me.name) + " (du)<small>" + (!me ? "noch nie weitergegeben" : stale() ? "Neues seit " + whenText(me) : "alles weitergegeben, " + whenText(me)) + "</small></span></div>" +
      ms.map(function (m) { return '<div><i style="background:' + m.color + '">' + E(m.name.charAt(0).toUpperCase()) + "</i><span>" + E(m.name) + "<small>Stand: " + whenText(m.ts) + '</small></span><button type="button" class="tm-x" data-rm="' + E(m.id) + '" aria-label="' + E(m.name) + ' aus dem Team nehmen">Entfernen</button></div>'; }).join("") +
      (ms.length ? "" : '<p class="ex-sub">Noch keine Kollegen. Lade sie ein, nach dem ersten Abgleich erscheinen sie hier.</p>') + '<button type="button" class="btn btn-light" data-a="invite" style="margin-top:12px">📱 Kollegen einladen (QR-Code)</button>';
    var w = syncBox.querySelector("[data-wait]"); w.hidden = !wait; w.textContent = plural(wait, "übergebener Termin wartet", "übergebene Termine warten") + " noch auf den Abgleich beim Kollegen.";
  }
  function openSync() {
    if (!T) return;
    scan();
    var bg = syncBox = window.SPExtras.sheet('<div class="ex-head"><div><strong>👥 Team-Abgleich</strong><div class="ex-sub">Kunden und Restelisten sind gemeinsam, von den Kollegen siehst du die Termine. Kasse und Arbeitszeit bleiben bei jedem selbst.</div></div><button type="button" class="btn btn-light" data-x="close">Schließen</button></div>' +
      '<div data-net></div><div class="tm-list"></div><div class="tm-note" data-wait hidden></div>' +
      '<details class="tm-file"' + (canNet() ? "" : " open") + '><summary>Abgleich mit Datei' + (canNet() ? " (ohne WLAN)" : "") + '</summary><div class="tm-go"><button type="button" class="btn btn-gold" data-a="out"><b>📤 Meinen Stand weitergeben</b><small>Verschlüsselte Datei, z. B. per AirDrop, Quick Share oder USB</small></button>' +
      '<label class="btn btn-primary" tabindex="0"><b>📥 Stand einlesen</b><small>Eine oder mehrere Dateien der Kollegen</small><input type="file" multiple data-a="in"></label></div></details><div class="ex-err" data-e hidden></div>', "Team-Abgleich");
    bg.classList.add("tm-sync");
    var err = bg.querySelector("[data-e]");
    function fail(x) { err.hidden = false; err.textContent = x.message; }
    paint(); if (pcApp()) hubState().then(paint);
    bg.addEventListener("click", function (e) {
      if (e.target === bg || e.target.closest('[data-x="close"]')) { bg.remove(); syncBox = null; return; }
      var r = e.target.closest("[data-rm]"); if (r) { removeMate(r.getAttribute("data-rm")); return; }
      var b = e.target.closest("[data-a]"); if (!b || b.tagName !== "BUTTON") return;
      var a = b.getAttribute("data-a"); err.hidden = true;
      if (a === "out") {
        b.disabled = true;
        exportFile().then(function (f) { window.SPExtras.deliver(f.blob, f.name); T.lastOut = Date.now(); save(); badge(); bg.remove(); syncBox = null; }, function (x) { b.disabled = false; fail(x); });
      }
      if (a === "now") { b.disabled = true; lastTap = 0; (running || Promise.resolve()).then(function () { lastTap = 0; return sync(true); }).then(function (r2) { paint(); if (r2 && r2.von) { var p = resultText(r2); if (p.length) toast("✓ " + p.join(" · ")); } }, fail); }
      if (a === "find") findHub(b, fail);
      if (a === "invite") invite();
      if (a === "autowin") pcApp().autostart(true).catch(fail);
      if (a === "fw") { b.disabled = true; pcApp().firewall().then(function (i) { hubInfo = i; paint(); if (i.firewall === false) fail(new Error("Die Freigabe wurde nicht eingetragen. Bitte die Windows-Abfrage mit „Ja“ bestätigen.")); }, function (x) { paint(); fail(x); }); }
    });
    bg.addEventListener("change", function (e) {
      var a = e.target.getAttribute("data-a");
      if (a === "in") { var fs = Array.prototype.slice.call(e.target.files || []); e.target.value = ""; if (fs.length) importFiles(fs).catch(fail); }
      if (a === "hub") { e.target.disabled = true; setHub(e.target.checked).then(function (i) { paint(); if (i.on && !i.running) fail(new Error(i.error || "Die Sammelstelle konnte nicht gestartet werden.")); }, fail); }
      if (a === "auto") pcApp().autostart(e.target.checked).then(function (i) { hubInfo = i; paint(); }, fail);
    });
  }
  function useHost(h) { T.hub = Object.assign({}, T.hub || {}, { last: h, at: Date.now(), hosts: (T.hub && T.hub.hosts) || [h] }); save(); tries = 0; lastTap = 0; return sync(true).then(function () { lastTap = 0; paint(); }); }
  function findHub(b, fail) {
    b.disabled = true; b.textContent = "Suche läuft …";
    anyOf(known().map(function (h) { return there(h, 2500); })).catch(function () { return search(function (n) { b.textContent = "Suche läuft … " + n + " %"; }); }).then(useHost).catch(function () {
      b.disabled = false; b.textContent = "🔍 Noch einmal suchen";
      var a = prompt("Es wurde keine Sammelstelle gefunden. Ist das Handy im selben WLAN und der PC an?\n\nDu kannst auch die Adresse eintragen, die am PC im Fenster „Team-Abgleich“ steht:", "");
      a = String(a || "").trim(); if (!a) return;
      if (!hostOk(a)) { fail(new Error("Das ist keine gültige Adresse. Sie sieht zum Beispiel so aus: 192.168.178.20")); return; }
      there(a, 4000).then(useHost, function () { fail(new Error("Unter dieser Adresse antwortet keine Sammelstelle für euer Team.")); });
    });
  }
  /* Kollege ausgeschieden oder altes Handy: seine Termine verschwinden überall. Meldet er sich wieder, ist er zurück. */
  function removeMate(id) {
    var m = T.members[id]; if (!m || !confirm(m.name + " aus der Anzeige nehmen?\n\nSeine Termine verschwinden bei allen im Team. Benutzt er die App weiter, erscheint er beim nächsten Abgleich wieder. Damit er nichts mehr einlesen kann, erzeuge zusätzlich einen neuen Team-Code.")) return;
    var back = T.gives.filter(function (g) { return g.to === id && g.from === T.me.id && !g.x; }).map(function (g) { return takeBack(g.id); }).filter(Boolean);
    if (back.length) { var v = read(V8, {}); v.appointments = (v.appointments || []).concat(back); localStorage.setItem(V8, JSON.stringify(v)); }
    m.left = true; m.apts = []; m.ts = Math.max(Date.now(), m.ts + 1); touch(); save(); refresh(); paint();
    if (back.length) toast("↩ " + plural(back.length, "übergebener Termin steht", "übergebene Termine stehen") + " wieder in deinem Kalender.");
  }
  function exportFile() {
    var n = norm(T.me.name).replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue") || "team", d = new Date();
    return pack(snapshot()).then(function (b) { return { blob: b, name: "Abgleich_" + n.charAt(0).toUpperCase() + n.slice(1) + "_" + iso(d) + "_" + pad(d.getHours()) + pad(d.getMinutes()) + EXT }; });
  }
  function buf(f) { return f.arrayBuffer ? f.arrayBuffer() : new Response(f).arrayBuffer(); }
  /* Mehrere Stände nacheinander einarbeiten; geht etwas schief, bleibt alles wie vorher */
  function applyBundles(bundles, decide) {
    var before = {}, msg = [];
    [KD, RL, V8, KEY].forEach(function (k) { before[k] = localStorage.getItem(k); });
    try {
      bundles.sort(function (a, b) { return a.at - b.at; }).forEach(function (B) {
        var m = merge(B, decide);
        m.write(); load(); msg.push(m.res);
      });
    } catch (e) {
      Object.keys(before).forEach(function (k) { if (before[k] == null) localStorage.removeItem(k); else rawSet(k, before[k]); });
      shadow = null; load();
      throw new Error("Beim Zusammenführen ist etwas schiefgegangen. Dein bisheriger Stand ist unverändert.");
    }
    return msg.reduce(function (s, r) {
      Object.keys(r).forEach(function (k) { if (k === "doppelt") s.doppelt = r.doppelt; else if (Array.isArray(r[k])) r[k].forEach(function (x) { if (s[k].indexOf(x) < 0) s[k].push(x); }); else if (k === "any") s.any = s.any || r.any; else s[k] += r[k]; });
      return s;
    }, { neu: 0, geaendert: 0, weg: 0, listen: 0, bekommen: 0, uebernommen: 0, held: 0, von: [], doppelt: [], eng: [], raus: [], zurueck: 0, any: false });
  }
  function askDel(name, n) { return confirm("Im Stand von " + name + " wurden " + n + " Kunden gelöscht.\n\nOK: auch hier löschen.\nAbbrechen: behalten – die Kunden kommen dann auch bei den Kollegen zurück.") ? "del" : "keep"; }
  function importFiles(files) {
    return Promise.all(files.map(function (f) { return buf(f).then(unpack); })).then(function (bundles) {
      keepUndo();
      var sum = applyBundles(bundles, askDel);
      if (sum.any || sum.von.length || sum.raus.length) { touch(); save(); }                      // an die Sammelstelle weitergeben
      try { sessionStorage.setItem(MSG, JSON.stringify(sum)); } catch (e) {}
      if (window.__spFlush) window.__spFlush();
      if (!importFiles.noReload) location.reload();
      return sum;
    });
  }

  function showResult() {
    var r = null; try { r = JSON.parse(sessionStorage.getItem(MSG) || "null"); sessionStorage.removeItem(MSG); } catch (e) {}
    if (!r || !window.SPExtras) return;
    var p = resultText(r);
    var bg = window.SPExtras.sheet('<div class="ex-head"><strong>' + (p.length ? "✓ Abgleich fertig" : "✓ Alles war schon aktuell") + '</strong></div><ul class="tm-res">' + p.map(function (x) { return "<li>" + E(x) + "</li>"; }).join("") + "</ul>" +
      (r.doppelt.length ? '<div class="tm-note">' + plural(r.doppelt.length, "Kundennummer ist", "Kundennummern sind") + " doppelt vergeben: " + E(r.doppelt.slice(0, 6).join(", ")) + (r.doppelt.length > 6 ? " …" : "") + ". Bitte in der Kundenverwaltung ändern.</div>" : "") +
      '<div class="ex-acts"><button type="button" class="btn btn-primary" data-x="close">OK</button></div>', "Abgleich fertig");
    bg.addEventListener("click", function (e) { if (e.target === bg || e.target.closest('[data-x="close"]')) bg.remove(); });
  }

  /* ============================================================
     TEAM GRÜNDEN, BEITRETEN, VERLASSEN (👤 Meine Angaben)
     ============================================================ */
  function start(code, name, q) {
    return teamId(code).then(function (id) {
      T = { v: 1, id: id, code: code, me: { id: "m" + uid(), name: name }, members: {}, al: {}, l2g: {}, kd: {}, kdel: {}, rl: {}, rldel: {}, gives: [], got: [], chg: Date.now() };
      if (q && q.hosts.length) T.hub = { hosts: q.hosts, name: q.name, port: PORT, last: q.hosts[0], at: 1 };
      shadow = null; scan(true); save(); after(); if (canNet()) hubState().then(function () { plan(500); });
    });
  }
  function after() { fill(); badge(); var P = window.SchornsteinPlanerTermine; if (P && P.render) P.render(); }
  function changeCode(code) { var h = isHub(); return teamId(code).then(function (id) { T.id = id; T.code = code; T.seen = {}; T.held = {}; T.upHash = ""; touch(); save(); after(); if (h) return setHub(true); }); }
  /* Verlassen: die Abmeldung wird fertig verschlüsselt gemerkt und so lange versucht, bis sie bei der Sammelstelle
     angekommen ist – auch wenn das Gerät gerade nicht im WLAN ist oder die App geschlossen wird. */
  var BYE = "schornstein-planer-team-abmeldung", byeT = 0, byeRun = null;
  function byes() { var l = read(BYE, []); return Array.isArray(l) ? l.filter(function (b) { return b && b.team && Date.now() - b.at < 90 * 864e5; }) : []; }
  function putByes(l) { if (l.length) rawSet(BYE, JSON.stringify(l)); else localStorage.removeItem(BYE); }
  function sendByes() {
    clearTimeout(byeT);
    if (byeRun) return byeRun;
    var l = byes(); if (!l.length || !canNet()) return Promise.resolve(!l.length);
    byeRun = l.reduce(function (p, b) {
      return p.then(function () {
        return anyOf(b.hosts.map(function (h) { return there(h, 2500, b.team); })).then(function (h) { return signedCall(h, "PUT", "/sp/" + b.team + "/stand/" + b.id, b.data, false, b.key); }).then(function (r) { if (r.status === 200) putByes(byes().filter(function (x) { return x.id !== b.id; })); }, function () {});
      });
    }, Promise.resolve()).then(function () { byeRun = null; var rest = byes().length; if (rest) byeT = setTimeout(function () { if (!document.hidden) sendByes(); }, 45000); return !rest; });
    return byeRun;
  }
  function leave() {
    var hub = isHub(), hosts = known(), me = T.me.id, team = T.id;
    clearTimeout(nextT); clearTimeout(soonT);
    return Promise.race([running || Promise.resolve(), new Promise(function (r) { setTimeout(r, 8000); })]).then(function () {      // ein laufender Abgleich darf die Abmeldung nicht überschreiben
      clearTimeout(nextT); clearTimeout(soonT);
      var s = snapshot(); s.members[me] = { name: T.me.name, ts: Date.now() + 1, got: T.got, apts: [], left: true }; s.at = Date.now() + 1;
      return Promise.all([pack(s).then(function (b) { return new Response(b).arrayBuffer(); }), wlanKey()]);
    }).then(function (x) {
      var d = b64(new Uint8Array(x[0]));
      if (hub) return Promise.resolve(pcApp().local("PUT", "/sp/" + team + "/stand/" + me, d)).then(function () { return setHub(false); });
      if (canNet() && hosts.length) putByes(byes().concat([{ team: team, id: me, key: hex(x[1]), hosts: hosts, data: d, at: Date.now() }]));
    }).catch(function () {}).then(function () { drop(); return sendByes(); }).then(function (ok) {
      if (!hub && hosts.length && canNet()) toast(ok ? "Du hast das Team verlassen. Die Kollegen sehen dich nicht mehr." : "Du hast das Team verlassen. Die Kollegen erfahren es, sobald dieses Gerät wieder im WLAN des Betriebs ist.", 7000);
    });
  }
  function drop() { clearTimeout(nextT); clearTimeout(soonT); net = { state: "", at: 0, text: "" }; try { localStorage.removeItem(KEY); } catch (e) {} T = null; cache = null; shadow = null; after(); }

  function askName() { var s = read(V8, {}).appointmentSettings || {}; return String(s.employeeName || "").replace(/^\[.*\]$/, "").trim(); }
  function dlg(join) {
    var bg = window.SPExtras.sheet('<div class="ex-head"><div><strong>' + (join ? "Team beitreten" : "Team gründen") + '</strong><div class="ex-sub">' + (join ? "Den Team-Code bekommst du von deinem Kollegen oder Chef." : "Einer gründet das Team und gibt den Team-Code an die anderen weiter.") + '</div></div><button type="button" class="btn btn-light" data-x="close">Abbrechen</button></div>' +
      '<div class="field"><label for="tmName">Dein Name im Team</label><input id="tmName" type="text" maxlength="40" autocomplete="off" value="' + E(askName()) + '" placeholder="z. B. Lisa"></div>' +
      (join ? '<button type="button" class="btn btn-gold tm-scan" data-scan>📷 QR-Code scannen</button><div class="field"><label for="tmCode">oder Team-Code eintippen</label><input id="tmCode" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"></div>' : "") +
      '<div class="ex-err" data-e hidden></div><div class="ex-acts"><button type="button" class="btn btn-primary" data-ok>' + (join ? "Beitreten" : "Gründen") + "</button></div>", join ? "Team beitreten" : "Team gründen");
    bg.querySelector("#tmName").focus();
    bg.addEventListener("click", function (e) {
      if (e.target === bg || e.target.closest('[data-x="close"]')) { bg.remove(); return; }
      if (e.target.closest("[data-scan]")) {
        var nm = bg.querySelector("#tmName"), e1 = bg.querySelector("[data-e]");
        if (!nm.value.trim()) { e1.hidden = false; e1.textContent = "Bitte zuerst deinen Namen eintragen."; nm.focus(); return; }
        e1.hidden = true;
        scan2(function (q) { start(q.code, nm.value.trim(), q).then(function () { bg.remove(); openSync(); if (canNet() && known().length) sync(true, true).then(paint); }); });
        return;
      }
      if (!e.target.closest("[data-ok]")) return;
      var n = bg.querySelector("#tmName").value.trim(), c = join ? cleanCode(bg.querySelector("#tmCode").value) : newCode(), er = bg.querySelector("[data-e]");
      er.hidden = false;
      if (!n) { er.textContent = "Bitte deinen Namen eintragen."; return; }
      if (c.length !== 20) { er.textContent = "Der Team-Code hat 20 Zeichen. Bitte noch einmal prüfen."; return; }
      er.hidden = true;
      start(c, n).then(function () { bg.remove(); if (join) openSync(); });
    });
  }
  function inviteText() { return "Team-Code für den Schornstein Planer: " + showCode(T.code) + (known().length && (isHub() || T.hub.at) ? "\nIm WLAN des Betriebs findet die App die Sammelstelle über „👥 Abgleich“ → „Sammelstelle suchen“" + ((T.hub.hosts || [])[0] ? " (Adresse " + T.hub.hosts[0] + ")" : "") + "." : "") + "\n\nIn der App: Meine Angaben → Zusatzfunktionen → Im Team arbeiten → Team beitreten."; }
  function qrPayload() { var h = T.hub || {}; return ["SPTEAM1", T.code, (h.hosts || []).slice(0, 3).join(","), String(h.name || "").replace(/[|]/g, "")].join("|"); }
  function parseQr(t) { var p = String(t || "").split("|"); if (p[0] !== "SPTEAM1" || cleanCode(p[1]).length !== 20) return null; return { code: cleanCode(p[1]), hosts: String(p[2] || "").split(",").filter(function (h) { return h && hostOk(h); }), name: p[3] || "" }; }
  /* Einladen: der Kollege scannt den Code vom Bildschirm ab */
  function invite() {
    var svg = window.SPQr && window.SPQr.plain ? window.SPQr.plain(qrPayload()) : "";
    var bg = window.SPExtras.sheet('<div class="ex-head"><div><strong>Kollegen einladen</strong><div class="ex-sub">Am Handy des Kollegen: Meine Angaben → Zusatzfunktionen → Im Team arbeiten → <b>Team beitreten</b> → QR-Code scannen.</div></div><button type="button" class="btn btn-light" data-x="close">Schließen</button></div>' +
      '<div class="tm-qr">' + svg + "</div>" + '<div class="tm-code" style="text-align:center">' + E(showCode(T.code)) + "</div>" +
      (known().length ? "" : '<div class="tm-note">Es ist noch keine Sammelstelle eingerichtet. Der Kollege kann trotzdem beitreten und später danach suchen.</div>') +
      '<div class="tm-note">Wer diesen Code hat, kann eure Daten lesen. Bitte nur an Kollegen im Betrieb weitergeben und nicht abfotografieren lassen.</div>' +
      '<div class="ex-acts"><button type="button" class="btn btn-light" data-send>✉️ Als Text senden</button></div>', "Kollegen einladen");
    bg.addEventListener("click", function (e) {
      if (e.target === bg || e.target.closest('[data-x="close"]')) { bg.remove(); return; }
      if (!e.target.closest("[data-send]")) return;
      if (navigator.share) navigator.share({ text: inviteText() }).catch(function () {});
      else if (navigator.clipboard) navigator.clipboard.writeText(inviteText()).then(function () { alert("Der Einladungstext ist kopiert."); }, function () {});
    });
  }

  /* ---------- QR-Code scannen: live mit der Kamera, sonst über ein Foto ---------- */
  function needJsQr() {
    if (window.jsQR) return Promise.resolve();
    return new Promise(function (ok, no) { var s = document.createElement("script"); s.src = "jsqr.js"; s.onload = ok; s.onerror = function () { no(new Error("Der Scanner konnte nicht geladen werden. Bitte den Code eintippen.")); }; document.head.appendChild(s); });
  }
  function readQr(src, w, h, max) {
    var f = Math.min(1, max / Math.max(w, h)), c = document.createElement("canvas"); c.width = Math.round(w * f); c.height = Math.round(h * f);
    var x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(src, 0, 0, c.width, c.height);
    var d = x.getImageData(0, 0, c.width, c.height), r = window.jsQR(d.data, c.width, c.height); return r ? r.data : "";
  }
  function scan2(cb) {
    var stream = null, over = false;
    var bg = window.SPExtras.sheet('<div class="ex-head"><div><strong>QR-Code scannen</strong><div class="ex-sub">Am anderen Gerät: „👥 Abgleich“ → „Kollegen einladen“.</div></div><button type="button" class="btn btn-light" data-x="close">Abbrechen</button></div>' +
      '<div class="tm-cam" hidden><video playsinline muted></video></div><label class="btn btn-primary tm-shot" tabindex="0">📷 QR-Code fotografieren<input type="file" accept="image/*" capture="environment"></label><div class="ex-err" data-e hidden></div>', "QR-Code scannen");
    var err = bg.querySelector("[data-e]"), v = bg.querySelector("video");
    function msg(t) { err.hidden = !t; err.textContent = t || ""; }
    function stop() { over = true; if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); bg.remove(); }
    function hit(t) { var q = parseQr(t); if (!q) return false; stop(); cb(q); return true; }
    new MutationObserver(function (m, o) { if (!document.body.contains(bg)) { o.disconnect(); if (!over) stop(); } }).observe(document.body, { childList: true });
    bg.addEventListener("click", function (e) { if (e.target === bg || e.target.closest('[data-x="close"]')) stop(); });
    needJsQr().then(function () {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
      return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "environment", width: { ideal: 1280 } } }).then(function (st) {
        if (over) { st.getTracks().forEach(function (t) { t.stop(); }); return; }
        stream = st; v.srcObject = st; bg.querySelector(".tm-cam").hidden = false; bg.querySelector(".tm-shot").classList.replace("btn-primary", "btn-light");
        return v.play().then(function loop() { if (over) return; try { if (v.videoWidth) { var t = readQr(v, v.videoWidth, v.videoHeight, 720); if (t && !hit(t)) msg("Das ist kein Team-Code."); } } catch (e) {} if (!over) setTimeout(loop, 160); });
      });
    }).catch(function (e) { if (e && /Scanner/.test(e.message)) msg(e.message); });              // keine Kamera erlaubt: Foto-Knopf bleibt
    bg.querySelector("input").addEventListener("change", function (e) {
      var f = e.target.files && e.target.files[0]; e.target.value = ""; if (!f) return; msg("");
      var u = URL.createObjectURL(f), im = new Image();
      im.onload = function () {
        URL.revokeObjectURL(u);
        needJsQr().then(function () { var t = ""; [900, 1500, 600].some(function (m) { return (t = readQr(im, im.naturalWidth, im.naturalHeight, m)); }); if (!t || !hit(t)) msg(t ? "Das ist kein Team-Code." : "Auf dem Foto ist kein QR-Code zu erkennen. Bitte näher heran und gerade halten."); }).catch(function (x) { msg(x.message); });
      };
      im.onerror = function () { URL.revokeObjectURL(u); msg("Das Foto konnte nicht gelesen werden."); };
      im.src = u;
    });
  }
  function fill() {
    var box = $("spTeamBox"); if (!box) return;
    box.innerHTML = T
      ? '<div class="ex-opt"><label style="cursor:default"><span>👥 Im Team arbeiten<small>Du bist als „' + E(T.me.name) + "“ im Team" + (mates().length ? " mit " + E(mates().map(function (m) { return m.name; }).join(", ")) : "") + '. Zum Abgleichen gibt es im Terminkalender den Knopf „👥 Abgleich“.</small></span></label>' +
        '<div class="ex-in" style="margin-top:12px"><div class="ex-sub">Team-Code (nur an Kollegen im Betrieb weitergeben)</div><div class="tm-code">' + E(showCode(T.code)) + '</div><div class="tm-btns"><button type="button" class="btn btn-light" data-t="invite">📱 Kollegen einladen</button><button type="button" class="btn btn-light" data-t="code">🔑 Neuen Code erzeugen</button><button type="button" class="btn btn-light" data-t="leave">Team verlassen</button></div></div></div>'
      : '<div class="ex-opt"><label style="cursor:default"><span>👥 Im Team arbeiten<small>Mehrere Mitarbeiter teilen sich Kunden und Restelisten und sehen die Termine der anderen. Ohne Cloud: Abgeglichen wird direkt im WLAN des Betriebs oder mit einer verschlüsselten Datei. Wer allein arbeitet, braucht das nicht.</small></span></label><div class="tm-btns"><button type="button" class="btn btn-light" data-t="found">Team gründen</button><button type="button" class="btn btn-light" data-t="join">Team beitreten</button></div></div>';
  }
  function onBox(e) {
    var b = e.target.closest("[data-t]"); if (!b) return;
    var t = b.getAttribute("data-t");
    if (t === "found" || t === "join") dlg(t === "join");
    if (t === "invite") invite();
    if (t === "code" && confirm("Einen neuen Team-Code erzeugen?\n\nSinnvoll, wenn jemand den Betrieb verlässt oder ein Handy verloren geht. Alle anderen müssen den neuen Code eintragen, alte Dateien lassen sich danach nicht mehr einlesen.")) changeCode(newCode()).then(invite);
    if (t === "leave" && confirm("Das Team auf diesem Gerät verlassen?\n\nDeine Termine, Kunden und Restelisten bleiben hier. Die Termine der Kollegen verschwinden, und sie sehen deine nicht mehr. Offene Termine kannst du vorher übergeben." + (isHub() ? "\n\nAchtung: Dieser PC ist die Sammelstelle. Danach können sich die Kollegen nicht mehr abgleichen." : ""))) leave();
  }

  var css = document.createElement("style");
  css.textContent =
    ".tm-btns{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.tm-code{font:700 1.02rem/1.4 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.04em;background:#f7f8f9;border:1px dashed #cfd4d9;border-radius:10px;padding:10px 12px;margin-top:6px;overflow-wrap:anywhere;user-select:all}" +
    ".tm-list>div{display:flex;gap:12px;align-items:center;padding:8px 0;border-bottom:1px solid #eceff1}.tm-list i,.tm-pick i{flex:0 0 34px;width:34px;height:34px;border-radius:50%;color:#fff;font-style:normal;font-weight:800;display:inline-flex;align-items:center;justify-content:center}.tm-list span{font-weight:700}.tm-list small{display:block;font-weight:500;color:#6c757d;font-size:.82rem}" +
    ".tm-go{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:16px}.tm-go>*{display:flex;flex-direction:column;gap:3px;align-items:flex-start;justify-content:center;text-align:left;min-height:74px;padding:12px 15px;cursor:pointer;position:relative;margin:0}.tm-go small{font-weight:500;font-size:.8rem;opacity:.85;line-height:1.35}.tm-go input{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}.tm-go label:focus-within{outline:3px solid #e9c77f;outline-offset:2px}" +
    ".tm-net{display:grid;gap:6px;justify-items:start;padding:14px 15px;border-radius:14px;background:#f3f5f7;margin-bottom:10px}.tm-net b{display:flex;align-items:center;gap:8px;font-size:1rem}.tm-net b i{width:10px;height:10px;border-radius:50%;background:#aab1b8}.tm-net.on{background:#eaf6ef}.tm-net.on b i{background:#2e8b57}.tm-net small{color:#495057;font-size:.86rem;line-height:1.45}.tm-net .btn{margin-top:4px}" +
    ".tm-hub{display:grid;gap:10px;padding:4px 2px 10px}.tm-hub label{display:flex;gap:11px;align-items:flex-start;font-weight:700;cursor:pointer}.tm-hub input{width:20px;height:20px;flex:0 0 20px;margin:1px 0 0;accent-color:#c79a42}.tm-hub small{display:block;font-weight:500;color:#6c757d;font-size:.83rem;line-height:1.45}" +
    ".tm-x{margin-left:auto;border:1px solid #d5dbe0;border-radius:10px;background:#fff;color:#a02f2f;font:inherit;font-size:.82rem;font-weight:700;min-height:40px;padding:0 12px;cursor:pointer}.tm-file{margin-top:14px}.tm-file summary{cursor:pointer;font-weight:700;font-size:.9rem;color:#495057;padding:6px 0}.tm-file .tm-go{margin-top:8px}" +
    ".tm-toast{position:fixed;left:50%;bottom:calc(22px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:100000;max-width:min(560px,92vw);padding:12px 18px;border-radius:14px;background:#22272d;color:#fff;font-weight:700;font-size:.92rem;line-height:1.4;box-shadow:0 10px 30px rgba(0,0,0,.3)}" +
    ".tm-qr svg{display:block;width:min(300px,72vw);height:auto;margin:4px auto 6px;border:1px solid #e3e7ea;border-radius:14px}.tm-scan{display:flex;width:100%;justify-content:center;min-height:52px;margin:14px 0 12px}.tm-cam video{display:block;width:100%;max-height:52vh;object-fit:cover;border-radius:14px;background:#22272d}.tm-shot{display:flex;justify-content:center;position:relative;margin-top:12px;cursor:pointer}.tm-shot input{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}" +
    ".tm-new{margin-top:6px;border:1px dashed #c5ccd2;background:none;border-radius:10px;padding:9px 12px;width:100%;font:inherit;font-size:.86rem;font-weight:700;color:#495057;cursor:pointer}" +
    ".tm-for{margin:0 0 12px}.tm-for[hidden]{display:none}.tm-for-b{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.tm-for-b>span{font-weight:700;font-size:.86rem;margin-right:4px}.tm-for-b button{border:1px solid #d5dbe0;background:#fff;border-radius:999px;padding:8px 14px;font:inherit;font-weight:700;font-size:.9rem;color:inherit;cursor:pointer}.tm-for-b button.on{background:#22272d;border-color:#22272d;color:#fff}.tm-for-b i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:7px}" +
    ".tm-for-i{margin-top:9px;padding:11px 13px;border-radius:12px;background:#f3f5f7;font-size:.86rem}.tm-for-i small{display:block;color:#6c757d;font-weight:600;margin-bottom:5px}.tm-for-i>div{display:flex;flex-wrap:wrap;gap:4px 14px}.tm-for-i b{font-variant-numeric:tabular-nums}.tm-for-i .tm-card{margin:8px 0 0;color:#495057}.tm-for-i .bad{color:#a02f2f}.tm-for-i em{font-style:normal;color:#495057}.tm-for-i p{margin:7px 0 0;font-weight:700;color:#a02f2f}.tm-for-i .btn{margin-top:9px;padding:9px 13px;font-size:.86rem}" +
    ".tm-note{margin-top:12px;padding:10px 12px;border-radius:10px;background:#fff4e0;color:#7a4600;font-size:.88rem;line-height:1.45}.tm-res{margin:0;padding-left:20px;line-height:1.7}" +
    ".tm-pick{display:grid;gap:8px}.tm-pick .btn{display:flex;align-items:center;justify-content:flex-start;gap:12px;min-height:54px;font-size:1rem}" +
    ".tm-day{margin:0 0 8px;border:1px solid var(--border,#dfe3e6);border-radius:10px;background:#fff}.tm-day summary{display:flex;flex-wrap:wrap;gap:4px 16px;align-items:center;padding:9px 12px;cursor:pointer;font-size:.88rem;font-weight:700;list-style:none}.tm-day summary::-webkit-details-marker{display:none}.tm-day summary::after{content:'▾';margin-left:auto;color:#8a9097}.tm-day[open] summary::after{content:'▴'}.tm-day summary i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px}" +
    ".tm-wk{display:flex;flex-wrap:wrap;gap:2px 10px;width:100%;margin:4px 0;padding:6px 8px;border:0;border-radius:8px;background:#f7f8f9;font:inherit;font-size:.76rem;font-weight:700;color:#495057;cursor:pointer;text-align:left}.tm-wk i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px}" +
    ".tm-dl{padding:4px 12px 10px;border-top:1px solid #eceff1}.tm-dl>b{display:block;font-size:.84rem;margin:6px 0 2px}.tm-a{display:grid;grid-template-columns:52px 1fr auto;gap:8px;align-items:center;padding:5px 0;font-size:.88rem;color:#3a4148}.tm-a time{font-weight:700;font-variant-numeric:tabular-nums}.tm-a small{display:block;color:#6c757d;font-size:.8rem}.tm-a em{font-style:normal;font-weight:700;font-size:.8rem;color:#6c757d}.tm-a.ok{color:#6c757d}.tm-a.ok em{color:#2e8b57}.tm-a .btn{min-height:0;padding:7px 10px;font-size:.78rem}" +
    ".tm-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#f0a63a;margin-left:6px}.tm-dot[hidden]{display:none}.tm-hint{margin:8px 0 10px;padding:9px 12px;border-radius:10px;background:#eef4fa;color:#1d4f80;font-size:.86rem;font-weight:700;line-height:1.4}.tm-hint[hidden]{display:none}" +
    "@media (max-width:760px){.sp-toolbar .sp-actions-row:has(#spTeamOpen:not([hidden]))>.sp-minor{flex:1 1 calc(50% - 4px)!important;margin:0}.sp-toolbar .sp-actions-row:has(#spTeamOpen:not([hidden]))>details.sp-minor{padding:0}.sp-toolbar .sp-actions-row:has(#spTeamOpen:not([hidden]))>details>summary{width:100%;height:100%}}" +
    "@media (max-width:600px){.tm-go{grid-template-columns:1fr}}";
  document.head.appendChild(css);

  window.SPTeam = {
    active: active, mates: mates, fetch: fetchNow, push: pushNow, apts: apts, openFor: openFor, ofMember: function (id) { return T ? build().byM[id] || [] : []; }, dayHtml: dayHtml, weekHtml: weekHtml, when: dt,
    give: give, takeBack: takeBack, choose: choose, open: openSync,
    _test: { sync: sync, byes: byes, sendByes: sendByes, qr: qrPayload, parseQr: parseQr, net: function () { return net; }, busy: busy, setHub: setHub, useHost: useHost, search: search, leave: leave, removeMate: removeMate, start: start, snapshot: snapshot, pack: pack, unpack: unpack, importFiles: importFiles, exportFile: exportFile, scan: scan, state: function () { return T; }, load: load }
  };

  function init() {
    if (locked()) return;
    load(); hook();
    if (T) { scan(); window.addEventListener("sp-kunden-changed", function () { cache = null; }); }
    var box = $("spTeamBox"); if (box) box.addEventListener("click", onBox);
    var b = $("spTeamOpen"); if (b) b.addEventListener("click", openSync);
    fill(); badge(); showResult(); startNet();
    if (T) { var P = window.SchornsteinPlanerTermine; if (P && P.render) P.render(); }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
