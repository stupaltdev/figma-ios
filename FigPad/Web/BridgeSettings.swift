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

/// When the on-screen keyboard comes up for inputs the page focuses itself. Matches `KeyboardPolicy` in input-engine/src/keyboard.ts.
enum KeyboardPolicy: String, Codable, CaseIterable, Identifiable {
    /// Down after taps on the canvas, up after a double tap into text or from the keyboard button.
    case auto
    /// Only from the keyboard button.
    case manual
    /// Whatever WebKit does.
    case system
    var id: Self { self }
    var title: String {
        switch self {
        case .auto: "Auto"
        case .manual: "Button only"
        case .system: "System"
        }
    }
}

/// Which Figma pages get mouse-style input.
enum TranslatedPages: String, Codable, CaseIterable, Identifiable {
    case editors, editorsAndFiles
    var id: Self { self }
    var title: String {
        switch self {
        case .editors: "Editor"
        case .editorsAndFiles: "Editor and files"
        }
    }
    /// `BridgeConfig.editorPathPattern`.
    var pathPattern: String {
        switch self {
        case .editors: "^/(design|file|board|slides|make|buzz|site)/"
        case .editorsAndFiles: "^/(design|file|board|slides|make|buzz|site|files)/"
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
    /// Figma sees a Mac with a mouse, not a touch screen.
    var hideTouchSupport = true
    var passthroughTextEntry = true
    var keyboard = KeyboardPolicy.auto
    var pages = TranslatedPages.editors
    var engine = EngineSettings()
    var dispatch = DispatchSettings()

    /// A JSON object literal for the page.
    var json: String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        guard var object = (try? encoder.encode(self)).flatMap({ try? JSONSerialization.jsonObject(with: $0) }) as? [String: Any] else {
            return "{}"
        }
        object["pages"] = nil
        object["editorPathPattern"] = pages.pathPattern
        guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys, .withoutEscapingSlashes]),
              let text = String(data: data, encoding: .utf8)
        else { return "{}" }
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

/// Where FigPad's bar floats.
enum PanelPosition: String, Codable, CaseIterable, Identifiable {
    case topLeading, top, topTrailing, bottomLeading, bottomTrailing
    var id: Self { self }
    var title: String {
        switch self {
        case .topLeading: "Top left"
        case .top: "Top"
        case .topTrailing: "Top right"
        case .bottomLeading: "Bottom left"
        case .bottomTrailing: "Bottom right"
        }
    }
    var alignment: Alignment {
        switch self {
        case .topLeading: .topLeading
        case .top: .top
        case .topTrailing: .topTrailing
        case .bottomLeading: .bottomLeading
        case .bottomTrailing: .bottomTrailing
        }
    }
    var isBottom: Bool { self == .bottomLeading || self == .bottomTrailing }
    var horizontal: HorizontalAlignment {
        switch self {
        case .topLeading, .bottomLeading: .leading
        case .top: .center
        case .topTrailing, .bottomTrailing: .trailing
        }
    }
}

struct AppSettings: Codable, Equatable {
    var bridge = BridgeSettings()
    /// The web view's page zoom. Below 1 fits more of Figma's desktop layout on the mini.
    var interfaceScale: Double = 0.85
    var startPage: StartPage = .figma
    var panelPosition: PanelPosition = .top
    /// Shrink the editor to the space above the on-screen keyboard while it's up.
    var resizeForKeyboard = true

    /// v2: Mac mode on by default and new bar positions, so v1 settings aren't carried over.
    private static let key = "FigPad.settings.v2"
    private static let oldKeys = ["FigPad.settings.v1"]

    static func load(from defaults: UserDefaults = .standard) -> AppSettings {
        for old in oldKeys { defaults.removeObject(forKey: old) }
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
