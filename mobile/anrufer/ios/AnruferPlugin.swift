import CallKit
import Capacitor
import Foundation

/// Hauptfenster der App; meldet das eigene Plugin „Anrufer“ an.
class SPBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(AnruferPlugin())
    }
}

/// Anrufer-Erkennung: legt Rufnummern und Namen im gemeinsamen Bereich ab, das iPhone liest sie über die Erweiterung „AnruferListe“ ein.
@objc(AnruferPlugin)
public class AnruferPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AnruferPlugin"
    public let jsName = "Anrufer"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setEntries", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "enable", returnType: CAPPluginReturnPromise)
    ]

    private static let group = "group.de.schornsteinfeger.planer"
    private static let ext = "de.schornsteinfeger.planer.AnruferListe"

    private var file: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: AnruferPlugin.group)?.appendingPathComponent("anrufer.json")
    }

    @objc func setEntries(_ call: CAPPluginCall) {
        guard let file = file else {
            call.reject("Gemeinsamer Speicher nicht verfügbar")
            return
        }
        var map: [String: String] = [:]
        for case let entry as JSObject in call.getArray("entries") ?? [] {
            if let number = entry["n"] as? String, let label = entry["l"] as? String { map[number] = label }
        }
        do {
            let data = try JSONSerialization.data(withJSONObject: map)
            try data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        } catch {
            call.reject("Rufnummern konnten nicht gespeichert werden")
            return
        }
        // Schlägt fehl, solange die Erweiterung in den Einstellungen aus ist – dann liest das iPhone die Liste beim Einschalten ein.
        CXCallDirectoryManager.sharedInstance.reloadExtension(withIdentifier: AnruferPlugin.ext) { _ in call.resolve() }
    }

    @objc func status(_ call: CAPPluginCall) {
        var count = 0
        if let file = file, let data = try? Data(contentsOf: file), let map = try? JSONSerialization.jsonObject(with: data) as? [String: String] {
            count = map.count
        }
        CXCallDirectoryManager.sharedInstance.getEnabledStatusForExtension(withIdentifier: AnruferPlugin.ext) { status, _ in
            call.resolve([
                "enabled": status == .enabled,
                "count": count,
                "hint": "Bitte einmal in den iPhone-Einstellungen unter Telefon → „Anrufe blockieren & identifizieren“ den Schornstein Planer einschalten.",
                "button": "Einstellungen öffnen"
            ])
        }
    }

    @objc func enable(_ call: CAPPluginCall) {
        CXCallDirectoryManager.sharedInstance.openSettings { _ in call.resolve() }
    }
}
