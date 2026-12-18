import UIKit
import WebKit

/// A window the page opened with script (Google sign-in), shown as a sheet until the page closes it.
final class PopupViewController: UIViewController {
    let webView: WKWebView
    var onClose: (() -> Void)?
    /// The window went to a Figma file or the file browser instead of closing: the main window takes over.
    var onFigmaPage: ((URL) -> Void)?
    private var titleObservation: NSKeyValueObservation?
    /// The page closed the window before the sheet finished appearing.
    private var closeWhenShown = false

    /// `configuration` must be the one WebKit passed to `createWebViewWith`.
    init(configuration: WKWebViewConfiguration, userAgent: String) {
        // Sign-in pages get no input bridge and no message handler: they're touch pages, and a
        // message handler is one of the ways a sign-in page can tell it's in an app.
        configuration.userContentController = WKUserContentController()
        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.customUserAgent = userAgent
        webView.isInspectable = true
        webView.allowsLinkPreview = false
        super.init(nibName: nil, bundle: nil)
        webView.uiDelegate = self
        webView.navigationDelegate = self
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

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if closeWhenShown { dismiss(animated: true) }
    }

    private func close() {
        onClose?()
        onClose = nil
        onFigmaPage = nil
        // UIKit ignores a dismissal while the sheet is still animating in.
        if (navigationController ?? self).isBeingPresented {
            closeWhenShown = true
        } else {
            dismiss(animated: true)
        }
    }
}

extension PopupViewController: WKUIDelegate {
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        // One sheet at a time: a window this one opens loads here instead.
        webView.load(navigationAction.request)
        return nil
    }

    func webViewDidClose(_ webView: WKWebView) {
        close()
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }
}

extension PopupViewController: WKNavigationDelegate {
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.allow)
            return
        }
        let isMainFrame = navigationAction.targetFrame?.isMainFrame ?? true
        if isMainFrame, WebViewController.isReopenable(url), let onFigmaPage {
            decisionHandler(.cancel)
            onFigmaPage(url)
            close()
            return
        }
        let scheme = url.scheme?.lowercased() ?? ""
        if !WebViewController.webSchemes.contains(scheme) {
            if WebViewController.systemSchemes.contains(scheme) { UIApplication.shared.open(url) }
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }
}
