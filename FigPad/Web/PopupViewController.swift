import UIKit
import WebKit

/// A window the page opened with script (Google sign-in), shown as a sheet until the page closes it.
final class PopupViewController: UIViewController, WKUIDelegate {
    let webView: WKWebView
    var onClose: (() -> Void)?
    private var titleObservation: NSKeyValueObservation?

    /// `configuration` must be the one WebKit passed to `createWebViewWith`.
    init(configuration: WKWebViewConfiguration, userAgent: String) {
        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.customUserAgent = userAgent
        webView.isInspectable = true
        super.init(nibName: nil, bundle: nil)
        webView.uiDelegate = self
        title = "Sign in"
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    override func loadView() {
        view = webView
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        navigationItem.rightBarButtonItem = UIBarButtonItem(systemItem: .close, primaryAction: UIAction { [weak self] _ in
            self?.close()
        })
        titleObservation = webView.observe(\.title, options: [.new]) { [weak self] web, _ in
            MainActor.assumeIsolated {
                if let title = web.title, !title.isEmpty { self?.title = title }
            }
        }
    }

    func webViewDidClose(_ webView: WKWebView) {
        close()
    }

    private func close() {
        onClose?()
        onClose = nil
        dismiss(animated: true)
    }
}
