/*
 * Baut den Ordner mobile/www für die App (Capacitor).
 * Quelle ist die Website im Hauptordner des Projekts – die Website selbst wird dabei NICHT verändert.
 * Unterschiede in der App:
 *   - kein Service Worker (die App bringt alle Dateien selbst mit)
 *   - native-bridge.js wird ganz am Anfang geladen (Drucken/Teilen/Sichern/Links auf dem Handy)
 */
const fs = require("fs");
const path = require("path");

const MOBILE = path.resolve(__dirname, "..");
const ROOT = path.resolve(MOBILE, "..");
const OUT = path.join(MOBILE, "www");

// Dateien der Website, die NICHT in die App gehören
const SKIP = new Set(["sw.js", "CNAME", "LICENSE.txt", "README.md", "package.json", "package-lock.json", "main.cjs", "preload.cjs", "codemagic.yaml"]);

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

let count = 0;
for (const name of fs.readdirSync(ROOT)) {
  const src = path.join(ROOT, name);
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    if (name === "icons") { fs.cpSync(src, path.join(OUT, name), { recursive: true }); count++; }
    continue;
  }
  if (SKIP.has(name) || /^google[0-9a-f]+\.html$/i.test(name)) continue;
  if (/\.(html|js|webmanifest|png|jpg|svg|ico|css|json)$/i.test(name)) {
    fs.copyFileSync(src, path.join(OUT, name));
    count++;
  }
}

// Capacitor-Laufzeit (für Plugins ohne Bundler) und unsere Brücke
const core = path.join(MOBILE, "node_modules", "@capacitor", "core", "dist", "capacitor.js");
const hasCore = fs.existsSync(core);
if (hasCore) fs.copyFileSync(core, path.join(OUT, "capacitor.js"));
fs.copyFileSync(path.join(MOBILE, "native-bridge.js"), path.join(OUT, "native-bridge.js"));

const indexFile = path.join(OUT, "index.html");
let html = fs.readFileSync(indexFile, "utf8");
const tags = (hasCore ? '<script src="capacitor.js"></script>' : "") + '<script src="native-bridge.js"></script>';
// direkt hinter <meta charset> (sonst hinter <head>), also vor allen Skripten der Seite
if (/<meta[^>]+charset[^>]*>/i.test(html)) html = html.replace(/<meta[^>]+charset[^>]*>/i, m => m + "\n  " + tags);
else if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, m => m + "\n  " + tags);
else throw new Error("index.html: <head> nicht gefunden");
// In der App kein Zoomen (Doppeltippen, Hineinzoomen beim Tippen in ein Eingabefeld)
const VIEWPORT = '<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">';
if (/<meta[^>]+name=["']viewport["'][^>]*>/i.test(html)) html = html.replace(/<meta[^>]+name=["']viewport["'][^>]*>/i, VIEWPORT);
else html = html.replace(tags, tags + "\n  " + VIEWPORT);
fs.writeFileSync(indexFile, html);

console.log(`www gebaut: ${count} Dateien kopiert, Capacitor-Laufzeit ${hasCore ? "eingebunden" : "FEHLT (npm install ausgeführt?)"}`);
