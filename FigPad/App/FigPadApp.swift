import SwiftUI

@main
struct FigPadApp: App {
    var body: some Scene {
        WindowGroup {
            EditorRoot()
        }
    }
}

/// Each window gets its own editor, so two files can sit side by side.
private struct EditorRoot: View {
    @State private var model = EditorModel()

    var body: some View {
        EditorView(model: model)
    }
}
