import Foundation
import UIKit

/// A plain-text report of what FigPad knows, to share when something doesn't work.
/// It has the page's address (no query string), the settings, device, timings and the log.
@MainActor
enum DiagnosticsReport {
    static func text(for model: EditorModel) -> String {
        let bundle = Bundle.main
        let version = bundle.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "?"
        let build = bundle.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "?"
        let device = UIDevice.current
        let time = ISO8601DateFormatter()

        var lines = [
            "FigPad \(version) (\(build))",
            "\(machineName()), \(device.systemName) \(device.systemVersion)",
            "Written \(time.string(from: .now))",
            "",
            "Page: \(pageAddress(model.pageURL))",
            "Editor input: \(model.pageActive ? "on" : "off"), bridge \(model.bridgeVersion.map { "v\($0)" } ?? "not loaded")",
            "Page width: \(model.pageWidth.map { "\(Int($0)) px" } ?? "?")",
            "Keyboard: \(model.keyboardVisible ? "up" : "down"), text input focused: \(model.keyboardTarget ? "yes" : "no")",
        ]
        if let average = model.latency.average, let worst = model.latency.worst {
            lines.append(String(format: "Touch to page: average %.1f ms, worst %.1f ms over %ld presses", average, worst, model.latency.samples.count))
        }
        lines.append(String(format: "Last input: %.0f samples/s, %.1f samples per move, handler max %.1f ms",
                            model.stats.samplesPerSecond, model.stats.samplesPerMove, model.stats.maxHandlerMs))
        lines += ["", "Settings:", settingsJSON(model.settings), "", "Log (oldest first):"]
        let clock = DateFormatter()
        clock.locale = Locale(identifier: "en_US_POSIX")
        clock.dateFormat = "HH:mm:ss.SSS"
        for line in model.log {
            let level = switch line.level {
            case .info: ""
            case .warning: "[warning] "
            case .error: "[error] "
            }
            lines.append("\(clock.string(from: line.time)) \(level)\(line.text)")
        }
        return lines.joined(separator: "\n") + "\n"
    }

    /// Scheme, host and path: query strings can carry tokens.
    private static func pageAddress(_ address: String) -> String {
        guard var parts = URLComponents(string: address) else { return address }
        parts.query = nil
        parts.fragment = nil
        return parts.string ?? address
    }

    private static func settingsJSON(_ settings: AppSettings) -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        guard let data = try? encoder.encode(settings) else { return "?" }
        return String(decoding: data, as: UTF8.self)
    }

    /// The hardware model, such as iPad16,1.
    private static func machineName() -> String {
        var info = utsname()
        uname(&info)
        let bytes = Mirror(reflecting: info.machine).children.compactMap { $0.value as? CChar }
        let name = String(decoding: bytes.prefix { $0 != 0 }.map { UInt8(bitPattern: $0) }, as: UTF8.self)
        return name.isEmpty ? UIDevice.current.model : name
    }
}
