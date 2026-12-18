import Foundation
import Observation

/// What one editor window knows: settings, the page's state and diagnostics.
@MainActor
@Observable
final class EditorModel {
    var settings: AppSettings

    // MARK: Page

    /// Whether the bridge is translating input (an editor page is open).
    var pageActive = false
    var bridgeVersion: String?
    var pageURL = ""
    /// The page's width in CSS px, to compare with the window's width in points.
    var pageWidth: Double?
    var isLoading = false
    var canGoBack = false

    // MARK: Keyboard

    /// The on-screen keyboard is up (not just the shortcuts bar of a hardware keyboard).
    var keyboardVisible = false
    /// The page has a text input focused that the keyboard could type into.
    var keyboardTarget = false

    /// A short message under the bar, gone after a few seconds.
    var notice: String?

    // MARK: Diagnostics

    var stats = BridgeStats()
    var latency = LatencyStats()
    /// Last finger's contact size as UIKit reports it (2 × major radius, points).
    var nativeTouchSize: Double?
    /// The same finger as the page saw it (PointerEvent.width, CSS px).
    var pageTouchSize: Double?
    var lastPencilEvent: String?
    var log: [LogLine] = []
    var modifiers = HeldModifiers()
    var isTracing = false
    var traceURL: URL?
    var panelExpanded = false

    @ObservationIgnored weak var web: WebViewController?
    @ObservationIgnored private var nativeTouches: [NativeTouch] = []
    @ObservationIgnored private var nextLogID = 0
    @ObservationIgnored private var noticeTask: Task<Void, Never>?

    init() {
        settings = AppSettings.load()
    }

    func settingsChanged(from old: AppSettings, to new: AppSettings) {
        new.save()
        web?.apply(new, previous: old)
    }

    func append(_ text: String, level: LogLine.Level = .info) {
        nextLogID += 1
        log.append(LogLine(id: nextLogID, time: .now, level: level, text: text))
        if log.count > 200 { log.removeFirst(log.count - 200) }
    }

    func show(notice text: String) {
        noticeTask?.cancel()
        notice = text
        noticeTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(3.5))
            guard !Task.isCancelled else { return }
            self?.notice = nil
        }
    }

    func resetDiagnostics() {
        latency = LatencyStats()
        stats = BridgeStats()
        nativeTouchSize = nil
        pageTouchSize = nil
    }

    // MARK: Latency

    /// A touch as UIKit saw it, waiting for the page to report the same touch.
    func recordNativeTouch(kind: String, epochMs: Double, size: Double) {
        if kind == "touch" { nativeTouchSize = size }
        nativeTouches.append(NativeTouch(kind: kind, epochMs: epochMs))
        nativeTouches.removeAll { epochMs - $0.epochMs > 1000 }
    }

    /// The page's handler saw a touch or Pencil press; pair it with UIKit's to time the trip.
    func recordPageDown(kind: String, epochMs: Double, pageSize: Double) {
        if kind == "touch" { pageTouchSize = pageSize }
        guard let index = nativeTouches.lastIndex(where: {
            $0.kind == kind && epochMs - $0.epochMs > -5 && epochMs - $0.epochMs < 250
        }) else { return }
        let touch = nativeTouches.remove(at: index)
        latency.add(max(0, epochMs - touch.epochMs))
    }

    func updateStats(_ message: [String: Any]) {
        func number(_ key: String) -> Double { message[key] as? Double ?? 0 }
        let seconds = max(number("intervalMs"), 1) / 1000
        stats.samplesPerSecond = number("samples") / seconds
        stats.hoverPerSecond = number("hover") / seconds
        let moves = number("moves")
        stats.samplesPerMove = moves > 0 ? number("coalesced") / moves : 0
        stats.maxHandlerMs = number("maxHandlerMs")
        stats.lastPressure = number("lastPressure")
        stats.lastKind = message["lastKind"] as? String ?? ""
    }
}

struct LogLine: Identifiable {
    enum Level { case info, warning, error }
    let id: Int
    let time: Date
    let level: Level
    let text: String
}

/// Modifier keys held from FigPad's own buttons, sent to the page with every event.
struct HeldModifiers: Equatable {
    var shift = false
    var alt = false
    var meta = false

    var json: String { #"{"shift":\#(shift),"alt":\#(alt),"meta":\#(meta)}"# }
}

/// The bridge's counters for the last half second it saw input.
struct BridgeStats: Equatable {
    var samplesPerSecond: Double = 0
    var hoverPerSecond: Double = 0
    /// Coalesced samples per pointermove: above 1 means the Pencil's full rate reaches the page.
    var samplesPerMove: Double = 0
    var maxHandlerMs: Double = 0
    var lastPressure: Double = 0
    var lastKind = ""
}

/// Time from UIKit seeing a touch to the page's handler running, over the last 40 presses.
struct LatencyStats: Equatable {
    private(set) var samples: [Double] = []

    var last: Double? { samples.last }
    var average: Double? { samples.isEmpty ? nil : samples.reduce(0, +) / Double(samples.count) }
    var worst: Double? { samples.max() }

    mutating func add(_ ms: Double) {
        samples.append(ms)
        if samples.count > 40 { samples.removeFirst(samples.count - 40) }
    }
}

private struct NativeTouch {
    let kind: String
    let epochMs: Double
}
