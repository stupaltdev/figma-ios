import SwiftUI

/// FigPad's settings and diagnostics, opened from the bar: page and bridge status, latency,
/// gestures, the keyboard, display, test actions and the log.
struct DiagnosticsPanel: View {
    @Bindable var model: EditorModel

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            header
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    pageSection
                    keyboardSection
                    inputSection
                    gestureSection
                    eventSection
                    displaySection
                    actionSection
                    logSection
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 16)
            }
            .scrollIndicators(.hidden)
        }
        .frame(width: 360)
        .frame(maxHeight: 640)
        .glassEffect(.regular, in: .rect(cornerRadius: 24))
        .controlSize(.small)
        .buttonStyle(.glass)
    }

    private var header: some View {
        HStack(spacing: 10) {
            Label("FigPad", systemImage: "pencil.and.scribble")
                .font(.headline)
            Spacer()
            if model.isLoading {
                ProgressView()
            }
            Button {
                model.panelExpanded = false
            } label: {
                Image(systemName: "xmark")
            }
            .accessibilityLabel("Close FigPad settings")
        }
        .padding(16)
    }

    private var pageSection: some View {
        PanelSection("Page") {
            Picker("Page", selection: $model.settings.startPage) {
                ForEach(StartPage.allCases) { Text($0.title).tag($0) }
            }
            .pickerStyle(.segmented)
            InfoRow("Editor input", model.pageActive ? "On" : "Off")
            InfoRow("Bridge", model.bridgeVersion.map { "v\($0)" } ?? "Not loaded")
            InfoRow("Page width", model.pageWidth.map { "\(Int($0)) px" } ?? "–")
            if !model.pageURL.isEmpty {
                Text(model.pageURL)
                    .font(.caption2.monospaced())
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
                    .truncationMode(.middle)
            }
            LabeledPicker(title: "Pencil and finger gestures on", selection: $model.settings.bridge.pages)
        }
    }

    private var keyboardSection: some View {
        PanelSection("Keyboard") {
            LabeledPicker(title: "On-screen keyboard for text on the canvas", selection: $model.settings.bridge.keyboard)
            Text(keyboardHint)
                .font(.caption)
                .foregroundStyle(.secondary)
            Toggle("Shrink the editor above the keyboard", isOn: $model.settings.resizeForKeyboard)
            InfoRow("Text input focused", model.keyboardTarget ? "Yes" : "No")
        }
    }

    private var inputSection: some View {
        PanelSection("Input") {
            InfoRow("Touch → page", latencyText)
            InfoRow("Bridge handler (max)", model.stats.maxHandlerMs > 0 ? Format.ms(model.stats.maxHandlerMs) : "–")
            InfoRow("Samples per second", Format.count(model.stats.samplesPerSecond))
            InfoRow("Pencil hover per second", Format.count(model.stats.hoverPerSecond))
            InfoRow("Samples per move", model.stats.samplesPerMove > 0 ? String(format: "%.1f", model.stats.samplesPerMove) : "–")
            InfoRow("Finger size", fingerSizeText)
            InfoRow("Pressure", model.stats.lastPressure > 0 ? String(format: "%.2f", model.stats.lastPressure) : "–")
            if let pencil = model.lastPencilEvent {
                Text(pencil)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Button("Reset numbers") { model.resetDiagnostics() }
        }
    }

    private var gestureSection: some View {
        PanelSection("Gestures") {
            Toggle("Translate touch and Pencil", isOn: $model.settings.bridge.enabled)
            Toggle("One finger edits (no Pencil)", isOn: $model.settings.bridge.engine.touchEdits)
            Toggle("Resting finger holds Shift", isOn: $model.settings.bridge.engine.restingFingerShift)
            Toggle("Pan momentum", isOn: $model.settings.bridge.engine.momentum)
            Toggle("Quick pinch in zooms to fit", isOn: $model.settings.bridge.engine.quickPinch)
            SliderRow(title: "Finger hold", value: $model.settings.bridge.engine.holdDelay, range: 250...1000, step: 50, format: Format.ms)
            SliderRow(title: "Pencil hold", value: $model.settings.bridge.engine.penHoldDelay, range: 0...1000, step: 50) {
                $0 == 0 ? "Off" : Format.ms($0)
            }
            SliderRow(title: "Palm size", value: $model.settings.bridge.engine.palmSize, range: 40...200, step: 5, format: Format.px)
        }
    }

    private var eventSection: some View {
        PanelSection("Events sent to the page") {
            LabeledPicker(title: "Pointer type", selection: $model.settings.bridge.dispatch.pointerType)
            LabeledPicker(title: "Pinch zoom as", selection: $model.settings.bridge.dispatch.zoomMode)
            SliderRow(title: "Zoom speed", value: $model.settings.bridge.dispatch.wheelZoomFactor, range: 25...400, step: 25) {
                String(format: "%.0f", $0)
            }
            SliderRow(title: "Pan speed", value: $model.settings.bridge.dispatch.panScale, range: 0.5...2, step: 0.1) {
                String(format: "×%.1f", $0)
            }
            Toggle("Scroll plain panels", isOn: $model.settings.bridge.dispatch.scrollFallback)
            Toggle("Text fields use the keyboard", isOn: $model.settings.bridge.passthroughTextEntry)
            Toggle("Look like a Mac to Figma (reloads)", isOn: $model.settings.bridge.hideTouchSupport)
            Toggle("Diagnostics from the page", isOn: $model.settings.bridge.diagnostics)
        }
    }

    private var displaySection: some View {
        PanelSection("Display") {
            SliderRow(title: "Interface scale", value: $model.settings.interfaceScale, range: 0.7...1.0, step: 0.05) {
                String(format: "%.0f%%", $0 * 100)
            }
            HStack {
                Text("Bar position")
                Spacer()
                Picker("Bar position", selection: $model.settings.panelPosition) {
                    ForEach(PanelPosition.allCases) { Text($0.title).tag($0) }
                }
                .pickerStyle(.menu)
            }
        }
    }

    private var actionSection: some View {
        PanelSection("Try it") {
            HStack {
                Button("Undo") { model.web?.run(.undo) }
                Button("Redo") { model.web?.run(.redo) }
                Button("Fit") { model.web?.run(.zoomToFit) }
                Button("Hide UI") { model.web?.run(.toggleUI) }
            }
            HStack {
                ForEach(EditAction.allCases, id: \.self) { action in
                    Button(action.title) { model.web?.sendEdit(action) }
                }
            }
            Text("Hold keys")
                .font(.caption)
                .foregroundStyle(.secondary)
            HStack {
                ModifierButton(title: "⇧ Shift", isOn: $model.modifiers.shift)
                ModifierButton(title: "⌥ Option", isOn: $model.modifiers.alt)
                ModifierButton(title: "⌘ Command", isOn: $model.modifiers.meta)
            }
            HStack {
                if model.isTracing {
                    Button("Stop recording") { model.web?.stopTrace() }
                        .buttonStyle(.glassProminent)
                } else {
                    Button("Record input trace") { model.web?.startTrace() }
                }
                if let url = model.traceURL {
                    ShareLink(item: url) {
                        Label("Share", systemImage: "square.and.arrow.up")
                    }
                }
            }
        }
    }

    private var logSection: some View {
        PanelSection("Log") {
            if model.log.isEmpty {
                Text("Nothing yet")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            } else {
                ForEach(Array(model.log.suffix(40).reversed())) { line in
                    Text(line.text)
                        .font(.caption2.monospaced())
                        .foregroundStyle(line.level == .error ? Color.red : line.level == .warning ? Color.orange : Color.primary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                HStack {
                    Button("Share report") { model.web?.shareReport() }
                    Button("Clear log") { model.log.removeAll() }
                }
            }
        }
    }

    // MARK: Text

    private var keyboardHint: String {
        switch model.settings.bridge.keyboard {
        case .auto: "Stays down when you tap the canvas, comes up when you double-tap text. The keyboard button works any time."
        case .manual: "Stays down until you use the keyboard button."
        case .system: "Comes up whenever Figma focuses its text input, including taps on the canvas."
        }
    }

    private var latencyText: String {
        guard let last = model.latency.last, let average = model.latency.average, let worst = model.latency.worst else {
            return "Touch the page"
        }
        return String(format: "%.0f · avg %.0f · worst %.0f ms", last, average, worst)
    }

    private var fingerSizeText: String {
        guard let native = model.nativeTouchSize else { return "–" }
        let page = model.pageTouchSize.map { String(format: " · page %.0f px", $0) } ?? ""
        return String(format: "%.0f pt", native) + page
    }
}

// MARK: - Pieces

private enum Format {
    static func ms(_ value: Double) -> String {
        String(format: value < 10 ? "%.1f ms" : "%.0f ms", value)
    }

    static func px(_ value: Double) -> String {
        String(format: "%.0f px", value)
    }

    static func count(_ value: Double) -> String {
        value > 0 ? String(format: "%.0f", value) : "–"
    }
}

private struct PanelSection<Content: View>: View {
    let title: String
    let content: Content

    init(_ title: String, @ViewBuilder content: () -> Content) {
        self.title = title
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
                .textCase(.uppercase)
            content
                .font(.footnote)
        }
    }
}

private struct InfoRow: View {
    let label: String
    let value: String

    init(_ label: String, _ value: String) {
        self.label = label
        self.value = value
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label)
                .foregroundStyle(.secondary)
            Spacer(minLength: 12)
            Text(value)
                .monospacedDigit()
                .multilineTextAlignment(.trailing)
        }
    }
}

private struct SliderRow: View {
    let title: String
    @Binding var value: Double
    let range: ClosedRange<Double>
    let step: Double
    let format: (Double) -> String

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack {
                Text(title)
                Spacer()
                Text(format(value))
                    .monospacedDigit()
                    .foregroundStyle(.secondary)
            }
            Slider(value: $value, in: range, step: step)
        }
    }
}

private struct LabeledPicker<Option: CaseIterable & Identifiable & Hashable>: View
where Option.AllCases: RandomAccessCollection, Option: TitledOption {
    let title: String
    @Binding var selection: Option

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
            Picker(title, selection: $selection) {
                ForEach(Option.allCases) { option in
                    Text(option.title).tag(option)
                }
            }
            .pickerStyle(.segmented)
        }
    }
}

private protocol TitledOption {
    var title: String { get }
}

extension SyntheticPointerType: TitledOption {}
extension ZoomMode: TitledOption {}
extension KeyboardPolicy: TitledOption {}
extension TranslatedPages: TitledOption {}

/// A key that stays down until tapped again.
private struct ModifierButton: View {
    let title: String
    @Binding var isOn: Bool

    var body: some View {
        if isOn {
            Button(title) { isOn = false }
                .buttonStyle(.glassProminent)
        } else {
            Button(title) { isOn = true }
                .buttonStyle(.glass)
        }
    }
}
