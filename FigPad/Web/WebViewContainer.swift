import SwiftUI

struct WebViewContainer: UIViewControllerRepresentable {
    let model: EditorModel

    func makeUIViewController(context: Context) -> WebViewController {
        WebViewController(model: model)
    }

    func updateUIViewController(_ controller: WebViewController, context: Context) {}
}
