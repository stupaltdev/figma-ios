import SwiftUI

/// The whole window: Figma edge to edge, with FigPad's own controls floating on top.
struct EditorView: View {
    @Bindable var model: EditorModel

    var body: some View {
        WebViewContainer(model: model)
            .ignoresSafeArea()
            .overlay(alignment: model.settings.panelPosition.alignment) {
                DiagnosticsPanel(model: model)
                    .padding(.top, 8)
                    .padding(.horizontal, 12)
            }
            .statusBarHidden(true)
            .persistentSystemOverlays(.hidden)
            // Edge swipes reach Figma first; a second swipe still opens Control Center or goes home.
            .defersSystemGestures(on: .all)
            .onChange(of: model.settings) { old, new in
                model.settingsChanged(from: old, to: new)
            }
            .onChange(of: model.modifiers) { _, new in
                model.web?.setModifiers(new)
            }
    }
}
