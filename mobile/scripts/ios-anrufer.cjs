/*
 * Fügt dem iPhone-Projekt die Anrufer-Erkennung hinzu:
 *   - AnruferPlugin.swift in der App (nimmt die Rufnummern aus der App entgegen)
 *   - Erweiterung „AnruferListe“ (Call Directory), die das iPhone selbst abfragt
 *   - gemeinsame App-Gruppe group.de.schornsteinfeger.planer für beide
 */
const fs = require("fs");
const path = require("path");
const xcode = require("xcode");

const EXT = "AnruferListe";
const APP_ID = "de.schornsteinfeger.planer";

module.exports = function (MOBILE) {
  const src = path.join(MOBILE, "anrufer", "ios"), ios = path.join(MOBILE, "ios", "App");
  const file = path.join(ios, "App.xcodeproj", "project.pbxproj");
  const proj = xcode.project(file).parseSync();
  if (fs.readFileSync(file, "utf8").includes(EXT)) return;

  fs.copyFileSync(path.join(src, "AnruferPlugin.swift"), path.join(ios, "App", "AnruferPlugin.swift"));
  fs.copyFileSync(path.join(src, "Gruppe.entitlements"), path.join(ios, "App", "App.entitlements"));
  fs.cpSync(path.join(src, EXT), path.join(ios, EXT), { recursive: true });
  fs.copyFileSync(path.join(src, "Gruppe.entitlements"), path.join(ios, EXT, EXT + ".entitlements"));

  // Die App soll das eigene Hauptfenster verwenden (meldet das Plugin an)
  const scene = path.join(ios, "App", "SceneDelegate.swift"), sb = path.join(ios, "App", "Base.lproj", "Main.storyboard");
  let hit = 0;
  if (fs.existsSync(scene)) {
    const t = fs.readFileSync(scene, "utf8"), n = t.replace(/= CAPBridgeViewController\(\)/, "= SPBridgeViewController()");
    if (n !== t) { fs.writeFileSync(scene, n); hit++; }
  }
  const t = fs.readFileSync(sb, "utf8"), n = t.replace('customClass="CAPBridgeViewController" customModule="Capacitor"', 'customClass="SPBridgeViewController" customModule="App" customModuleProvider="target"');
  if (n !== t) { fs.writeFileSync(sb, n); hit++; }
  if (!hit) throw new Error("iPhone-Projekt: Hauptfenster nicht gefunden");

  const app = proj.getFirstTarget();
  const appGroup = proj.findPBXGroupKey({ path: "App" });
  proj.addSourceFile("AnruferPlugin.swift", { target: app.uuid }, appGroup);

  // Ohne diese Abschnitte trägt „xcode“ die Abhängigkeit App → Erweiterung nicht ein
  const objects = proj.hash.project.objects;
  for (const k of ["PBXTargetDependency", "PBXContainerItemProxy"]) if (!objects[k]) objects[k] = {};
  const ext = proj.addTarget(EXT, "app_extension", EXT, APP_ID + "." + EXT);
  proj.addBuildPhase([], "PBXSourcesBuildPhase", "Sources", ext.uuid);
  proj.addBuildPhase([], "PBXFrameworksBuildPhase", "Frameworks", ext.uuid);
  proj.addBuildPhase([], "PBXResourcesBuildPhase", "Resources", ext.uuid);
  const group = proj.addPbxGroup([], EXT, EXT);
  proj.addToPbxGroup(group.uuid, proj.getFirstProject().firstProject.mainGroup);
  proj.addSourceFile("CallDirectoryHandler.swift", { target: ext.uuid }, group.uuid);

  const configs = proj.pbxXCBuildConfigurationSection();
  for (const key of Object.keys(configs)) {
    const c = configs[key], b = c && c.buildSettings;
    if (!b || !b.PRODUCT_BUNDLE_IDENTIFIER) continue;
    if (String(b.PRODUCT_BUNDLE_IDENTIFIER).includes(EXT)) {
      Object.assign(b, {
        INFOPLIST_FILE: EXT + "/Info.plist",
        CODE_SIGN_ENTITLEMENTS: EXT + "/" + EXT + ".entitlements",
        CODE_SIGN_STYLE: "Automatic",
        IPHONEOS_DEPLOYMENT_TARGET: "15.0",
        SWIFT_VERSION: "5.0",
        TARGETED_DEVICE_FAMILY: '"1,2"',
        CURRENT_PROJECT_VERSION: "1",
        MARKETING_VERSION: "1.0",
        APPLICATION_EXTENSION_API_ONLY: "YES",
        GENERATE_INFOPLIST_FILE: "NO"
      });
    } else b.CODE_SIGN_ENTITLEMENTS = "App/App.entitlements";
  }
  // leere Angaben („= undefined;“) würden Xcode den Dateityp verfälschen
  const out = proj.writeSync().replace(/ (fileEncoding|lastKnownFileType|explicitFileType) = undefined;/g, "");
  if (/undefined/.test(out) || !/PBXTargetDependency; target = |isa = PBXTargetDependency/.test(out)) throw new Error("iPhone-Projekt: Erweiterung unvollständig eingetragen");
  fs.writeFileSync(file, out);
};
