/*
 * Passt die von Capacitor erzeugten Projekte für iPhone/iPad und Android an.
 * Aufruf (in Codemagic):  node scripts/patch-native.cjs android [--release]
 *                         node scripts/patch-native.cjs ios
 * Versionsnummer: aus package.json ("version"), Build-Nummer: Umgebungsvariable BUILD_NUMBER (Codemagic).
 */
const fs = require("fs");
const path = require("path");

const MOBILE = path.resolve(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(MOBILE, "package.json"), "utf8"));
const VERSION = pkg.version || "1.0.0";
const BUILD = String(parseInt(process.env.BUILD_NUMBER || "1", 10) || 1);
const LOCATION_TEXT = "Wenn du beim Kunden vor dem Haus stehst, kannst du den Standort übernehmen. Er wird nur auf deinem Gerät gespeichert und für die Routenplanung genutzt.";

const target = process.argv[2];
const release = process.argv.includes("--release");

function edit(file, fn) {
  const before = fs.readFileSync(file, "utf8");
  const after = fn(before);
  if (after !== before) fs.writeFileSync(file, after);
  return after !== before;
}

if (target === "android") {
  const gradle = path.join(MOBILE, "android", "app", "build.gradle");
  edit(gradle, s => {
    s = s.replace(/versionCode(\s*=?\s*)\d+/, (m, sep) => "versionCode" + sep + BUILD);
    s = s.replace(/versionName(\s*=?\s*)"[^"]*"/, (m, sep) => "versionName" + sep + '"' + VERSION + '"');
    if (release && !s.includes("CM_KEYSTORE_PATH")) {
      // Signieren mit dem Upload-Schlüssel aus Codemagic (Umgebungsvariablen CM_KEYSTORE_*)
      s = s.replace(/android\s*\{/, m => m + `
    signingConfigs {
        release {
            if (System.getenv("CM_KEYSTORE_PATH")) {
                storeFile file(System.getenv("CM_KEYSTORE_PATH"))
                storePassword System.getenv("CM_KEYSTORE_PASSWORD")
                keyAlias System.getenv("CM_KEY_ALIAS")
                keyPassword System.getenv("CM_KEY_PASSWORD")
            }
        }
    }`);
      const bt = s.indexOf("buildTypes");
      if (bt < 0) throw new Error("build.gradle: buildTypes nicht gefunden");
      const rel = s.indexOf("release", bt);
      const brace = s.indexOf("{", rel);
      s = s.slice(0, brace + 1) + "\n            signingConfig signingConfigs.release" + s.slice(brace + 1);
    }
    return s;
  });

  const manifest = path.join(MOBILE, "android", "app", "src", "main", "AndroidManifest.xml");
  edit(manifest, s => {
    for (const perm of ["android.permission.ACCESS_COARSE_LOCATION", "android.permission.ACCESS_FINE_LOCATION"]) {
      if (!s.includes(perm)) s = s.replace(/<\/manifest>\s*$/, `    <uses-permission android:name="${perm}" />\n</manifest>\n`);
    }
    // Team-Abgleich: Die Sammelstelle im WLAN des Betriebs hat kein HTTPS-Zertifikat. Der Inhalt ist schon verschlüsselt (AES-256-GCM).
    if (!s.includes("usesCleartextTraffic")) s = s.replace(/<application\b/, '<application\n        android:usesCleartextTraffic="true"');
    return s;
  });

  // Anrufer-Erkennung: eigenes Plugin und Dienst (Android 10+), Quelltexte in mobile/anrufer/android
  const javaDir = path.join(MOBILE, "android", "app", "src", "main", "java", "de", "schornsteinfeger", "planer");
  const callerSrc = path.join(MOBILE, "anrufer", "android");
  for (const f of fs.readdirSync(callerSrc)) fs.copyFileSync(path.join(callerSrc, f), path.join(javaDir, f));
  edit(manifest, s => s.includes("AnruferDienst") ? s : s.replace(/(\n\s*<\/application>)/, `
        <service
            android:name=".AnruferDienst"
            android:exported="true"
            android:permission="android.permission.BIND_SCREENING_SERVICE">
            <intent-filter>
                <action android:name="android.telecom.CallScreeningService" />
            </intent-filter>
        </service>$1`));
  if (!fs.readFileSync(manifest, "utf8").includes("AnruferDienst")) throw new Error("AndroidManifest.xml: </application> nicht gefunden");

  // Kleines, einfarbiges Symbol für Benachrichtigungen (Haus mit Schornstein)
  const drawable = path.join(MOBILE, "android", "app", "src", "main", "res", "drawable");
  fs.mkdirSync(drawable, { recursive: true });
  fs.writeFileSync(path.join(drawable, "ic_stat_sp.xml"),
    '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n' +
    '    android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">\n' +
    '  <path android:fillColor="#FFFFFFFF"\n' +
    '      android:pathData="M15,3h3v4.6l4,3.6-1.4,1.5-1.6,-1.4V21h-5v-6h-4v6H5V11.3L3.4,12.7 2,11.2 12,2.2l3,2.7z"/>\n' +
    '</vector>\n');
  console.log(`Android angepasst: Version ${VERSION} (${BUILD})${release ? ", Release-Signatur" : ""}, Standort-Berechtigung, Mitteilungs-Symbol`);
} else if (target === "ios") {
  const plist = path.join(MOBILE, "ios", "App", "App", "Info.plist");
  const CAL_WRITE = "Damit die App deine Termine direkt in deinen Kalender eintragen kann.";
  const CAL_FULL = "Damit du auswählen kannst, in welchen Kalender die Termine kommen, und verschobene Termine dort ersetzt werden.";
  const keys = [
    ["NSLocationWhenInUseUsageDescription", "<string>" + LOCATION_TEXT + "</string>"],
    // Ohne diese Angaben beendet iOS die App beim Antippen von „Foto aufnehmen“ bzw. „Bild sichern“
    ["NSCameraUsageDescription", "<string>Damit du Feuerstätte, Typenschild oder Mängel beim Kunden fotografieren kannst. Die Fotos bleiben auf deinem Gerät.</string>"],
    ["NSPhotoLibraryAddUsageDescription", "<string>Damit du ein Foto aus der App in deiner Fotomediathek sichern kannst.</string>"],
    ["NSCalendarsWriteOnlyAccessUsageDescription", "<string>" + CAL_WRITE + "</string>"],
    ["NSCalendarsFullAccessUsageDescription", "<string>" + CAL_FULL + "</string>"],
    ["NSCalendarsUsageDescription", "<string>" + CAL_FULL + "</string>"],
    // Team-Abgleich mit der Sammelstelle im WLAN des Betriebs (nur lokale Adressen dürfen ohne HTTPS angesprochen werden)
    ["NSLocalNetworkUsageDescription", "<string>Damit sich die Geräte eures Betriebs im eigenen WLAN abgleichen können. Die Daten sind verschlüsselt und gehen nicht ins Internet.</string>"],
    ["NSAppTransportSecurity", "<dict>\n\t\t<key>NSAllowsLocalNetworking</key>\n\t\t<true/>\n\t</dict>"],
    // Nur übliche HTTPS-Verschlüsselung → Apple fragt beim Hochladen nicht jedes Mal nach dem Export.
    ["ITSAppUsesNonExemptEncryption", "<false/>"],
  ];
  edit(plist, s => {
    // App-Sprache Deutsch: Teilen-Menü, Drucken, Abfragen und Tastatur-Leisten erscheinen auf Deutsch
    s = s.replace(/(<key>CFBundleDevelopmentRegion<\/key>\s*<string>)[^<]*(<\/string>)/, "$1de$2");
    let add = "";
    if (!s.includes("<key>CFBundleLocalizations</key>"))
      add += "\t<key>CFBundleLocalizations</key>\n\t<array>\n\t\t<string>de</string>\n\t</array>\n";
    for (const [k, v] of keys) if (!s.includes("<key>" + k + "</key>")) add += "\t<key>" + k + "</key>\n\t" + v + "\n";
    if (!add) return s;
    const i = s.lastIndexOf("</dict>");
    if (i < 0) throw new Error("Info.plist: </dict> nicht gefunden");
    return s.slice(0, i) + add + s.slice(i);
  });

  // Anrufer-Erkennung (Erweiterung „AnruferListe“): nur mit ANRUFER_IOS=1, weil sie bei Apple eine eigene App-ID,
  // eine App-Gruppe und ein eigenes Profil braucht. Ohne die Variable baut die App wie bisher.
  if (process.env.ANRUFER_IOS === "1") require("./ios-anrufer.cjs")(MOBILE);

  const pbx = path.join(MOBILE, "ios", "App", "App.xcodeproj", "project.pbxproj");
  edit(pbx, s => s
    .replace(/developmentRegion = [^;]+;/, "developmentRegion = de;")
    .replace(/knownRegions = \(\s*([^)]*)\);/, (m, inner) => /\bde\b/.test(inner) ? m : m.replace("(", "(\n\t\t\t\tde,"))
    .replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, "CURRENT_PROJECT_VERSION = " + BUILD + ";")
    .replace(/MARKETING_VERSION = [^;]+;/g, "MARKETING_VERSION = " + VERSION + ";"));
  console.log(`iOS angepasst: Version ${VERSION} (${BUILD}), Standort-, Kamera- und Kalender-Hinweis, Export-Angabe, Sprache Deutsch${process.env.ANRUFER_IOS === "1" ? ", Anrufer-Erkennung" : ""}`);
} else {
  console.error("Bitte 'android' oder 'ios' angeben.");
  process.exit(1);
}
