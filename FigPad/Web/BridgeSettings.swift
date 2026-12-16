import Foundation
import SwiftUI

/// Gesture timing and behaviour for the page's gesture engine.
/// Keys match `EngineConfig` in input-engine/src/types.ts; keys left out keep the engine's defaults.
struct EngineSettings: Codable, Equatable {
    var touchEdits = false
    var holdDelay: Double = 500
    var penHoldDelay: Double = 500
    var restingFingerShift = true
    var momentum = true
    var palmSize: Double = 80
    var quickPinch = true
}

enum SyntheticPointerType: String, Codable, CaseIterable, Identifiable {
    case mouse, pen
    var id: Self { self }
    var title: String {
        switch self {
        case .mouse: "Mouse"
        case .pen: "Pen"
        }
    }
}

enum ZoomMode: String, Codable, CaseIterable, Identifiable {
    case ctrlWheel, gesture
    var id: Self { self }
    var title: String {
        switch self {
        case .ctrlWheel: "Ctrl + wheel"
        case .gesture: "Gesture events"
        }
    }
}

/// How engine actions become DOM events. Keys match `DispatchConfig` in input-engine/src/dispatcher.ts.
struct DispatchSettings: Codable, Equatable {
    var pointerType: SyntheticPointerType = .mouse
    var zoomMode: ZoomMode = .ctrlWheel
    var wheelZoomFactor: Double = 100
    var panScale: Double = 1
    var scrollFallback = true
}

/// The page-side bridge's configuration. Keys match `BridgeConfig` in input-engine/src/runtime.ts.
struct BridgeSettings: Codable, Equatable {
    var enabled = true
    var diagnostics = true
    var hideTouchSupport = false
    var passthroughTextEntry = true
    var engine = EngineSettings()
    var dispatch = DispatchSettings()

    /// A JSON object literal for the page.
    var json: String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        guard let data = try? encoder.encode(self), let text = String(data: data, encoding: .utf8) else { return "{}" }
        return text
    }
}

enum StartPage: String, Codable, CaseIterable, Identifiable {
    case figma, testPage
    var id: Self { self }
    var title: String {
        switch self {
        case .figma: "Figma"
        case .testPage: "Test page"
        }
    }
}

enum PanelPosition: String, Codable, CaseIterable, Identifiable {
    case leading, center, trailing
    var id: Self { self }
    var title: String {
        switch self {
        case .leading: "Left"
        case .center: "Middle"
        case .trailing: "Right"
        }
    }
    var alignment: Alignment {
        switch self {
        case .leading: .topLeading
        case .center: .top
        case .trailing: .topTrailing
        }
    }
}

struct AppSettings: Codable, Equatable {
    var bridge = BridgeSettings()
    /// The web view's page zoom. Below 1 fits more of Figma's desktop layout on the mini.
    var interfaceScale: Double = 0.85
    var startPage: StartPage = .figma
    var panelPosition: PanelPosition = .center

    private static let key = "FigPad.settings.v1"

    static func load(from defaults: UserDefaults = .standard) -> AppSettings {
        guard let data = defaults.data(forKey: key) else { return AppSettings() }
        // Lay the stored values over today's defaults, so settings added later start at their default.
        do {
            let base = try JSONSerialization.jsonObject(with: JSONEncoder().encode(AppSettings()))
            let stored = try JSONSerialization.jsonObject(with: data)
            let merged = try JSONSerialization.data(withJSONObject: merge(base, stored))
            return try JSONDecoder().decode(AppSettings.self, from: merged)
        } catch {
            return AppSettings()
        }
    }

    func save(to defaults: UserDefaults = .standard) {
        guard let data = try? JSONEncoder().encode(self) else { return }
        defaults.set(data, forKey: Self.key)
    }

    private static func merge(_ base: Any, _ stored: Any) -> Any {
        guard let base = base as? [String: Any], let stored = stored as? [String: Any] else { return stored }
        var out = base
        for (key, value) in stored {
            out[key] = base[key].map { merge($0, value) } ?? value
        }
        return out
    }
}
