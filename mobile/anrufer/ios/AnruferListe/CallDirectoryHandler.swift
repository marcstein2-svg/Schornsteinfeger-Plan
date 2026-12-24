import CallKit
import Foundation

/// Übergibt dem iPhone die Rufnummern der Kunden. Die App selbst erfährt dabei nicht, wer anruft.
class CallDirectoryHandler: CXCallDirectoryProvider {
    override func beginRequest(with context: CXCallDirectoryExtensionContext) {
        if context.isIncremental { context.removeAllIdentificationEntries() }
        // Das iPhone verlangt aufsteigend sortierte Nummern ohne Doppelte
        for (number, label) in entries() {
            context.addIdentificationEntry(withNextSequentialPhoneNumber: number, label: label)
        }
        context.completeRequest()
    }

    private func entries() -> [(CXCallDirectoryPhoneNumber, String)] {
        guard let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.de.schornsteinfeger.planer"),
              let data = try? Data(contentsOf: dir.appendingPathComponent("anrufer.json")),
              let map = try? JSONSerialization.jsonObject(with: data) as? [String: String] else { return [] }
        return map.compactMap { key, label -> (CXCallDirectoryPhoneNumber, String)? in
            guard let number = CXCallDirectoryPhoneNumber(key), number > 0 else { return nil }
            return (number, label)
        }.sorted { $0.0 < $1.0 }
    }
}
