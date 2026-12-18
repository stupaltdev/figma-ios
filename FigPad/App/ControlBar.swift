import SwiftUI

/// FigPad's floating glass bar: back, the file browser, reload, the keyboard and FigPad's panel,
/// with short notices underneath. Where it floats is a setting.
struct ControlBar: View {
    @Bindable var model: EditorModel

    private var position: PanelPosition { model.settings.panelPosition }

    var body: some View {
        GlassEffectContainer(spacing: 10) {
            VStack(alignment: position.horizontal, spacing: 10) {
                if position.isBottom {
                    panel
                    notice
                    bar
                } else {
                    bar
                    notice
                    panel
                }
            }
        }
        .animation(.smooth(duration: 0.25), value: model.panelExpanded)
        .animation(.smooth(duration: 0.25), value: model.notice)
        .animation(.smooth(duration: 0.2), value: model.canGoBack)
        .animation(.smooth(duration: 0.2), value: showsKeyboardButton)
    }

    private var showsKeyboardButton: Bool {
        model.pageActive || model.keyboardTarget || model.keyboardVisible
    }

    // MARK: Pieces

    private var bar: some View {
        HStack(spacing: 0) {
            if model.canGoBack {
                BarButton("Back", systemImage: "chevron.backward") { model.web?.goBack() }
            }
            BarButton("Files", systemImage: "square.grid.2x2") { model.web?.goHome() }
            if model.isLoading {
                ProgressView()
                    .frame(width: 40, height: 36)
            } else {
                BarButton("Reload", systemImage: "arrow.clockwise") { model.web?.reload() }
            }
            if showsKeyboardButton {
                BarButton(
                    model.keyboardVisible ? "Hide keyboard" : "Show keyboard",
                    systemImage: model.keyboardVisible ? "keyboard.chevron.compact.down" : "keyboard"
                ) {
                    model.web?.toggleKeyboard()
                }
            }
            Divider()
                .frame(height: 20)
                .padding(.horizontal, 4)
            Button {
                model.panelExpanded.toggle()
            } label: {
                HStack(spacing: 6) {
                    Circle()
                        .fill(model.pageActive ? Color.green : Color.secondary)
                        .frame(width: 8, height: 8)
                    Text("FigPad")
                        .font(.footnote.weight(.semibold))
                    Image(systemName: chevron)
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(.secondary)
                }
                .padding(.horizontal, 10)
                .frame(height: 36)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(model.panelExpanded ? "Hide FigPad settings" : "Show FigPad settings")
        }
        .padding(.horizontal, 4)
        .padding(.vertical, 2)
        .glassEffect(.regular.interactive(), in: .capsule)
    }

    private var chevron: String {
        model.panelExpanded != position.isBottom ? "chevron.up" : "chevron.down"
    }

    @ViewBuilder private var notice: some View {
        if let notice = model.notice {
            Text(notice)
                .font(.footnote.weight(.medium))
                .multilineTextAlignment(.center)
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .glassEffect(.regular, in: .capsule)
                .onTapGesture { model.notice = nil }
                .transition(.opacity)
        }
    }

    @ViewBuilder private var panel: some View {
        if model.panelExpanded {
            DiagnosticsPanel(model: model)
                .transition(.opacity.combined(with: .scale(scale: 0.96, anchor: position.isBottom ? .bottom : .top)))
        }
    }
}

/// An icon button inside the bar.
private struct BarButton: View {
    let title: String
    let systemImage: String
    let action: () -> Void

    init(_ title: String, systemImage: String, action: @escaping () -> Void) {
        self.title = title
        self.systemImage = systemImage
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.body.weight(.medium))
                .frame(width: 40, height: 36)
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
        .help(title)
    }
}
