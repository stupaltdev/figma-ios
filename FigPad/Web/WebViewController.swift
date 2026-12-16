import UIKit
import WebKit

enum BridgeCommand: String {
    case undo, redo, zoomToFit, toggleUI
}

enum EditAction: CaseIterable {
    case cut, copy, paste, selectAll

    var title: String {
        switch self {
        case .cut: "Cut"
        case .copy: "Copy"
        case .paste: "Paste"
        case .selectAll: "Select All"
        }
    }

    var selector: Selector {
        switch self {
        case .cut: #selector(UIResponderStandardEditActions.cut(_:))
        case .copy: #selector(UIResponderStandardEditActions.copy(_:))
        case .paste: #selector(UIResponderStandardEditActions.paste(_:))
        case .selectAll: #selector(UIResponderStandardEditActions.selectAll(_:))
        }
    }
}

/// Hosts Figma in a web view and connects it to the input bridge, haptics, the hold ring and diagnostics.
final class WebViewController: UIViewController {
    static let figmaHome = URL(string: "https://www.figma.com/files/")!
    /// Desktop Safari, so Figma serves its full editor rather than mobile pages.
    static let userAgent =
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15"
    private static let lastURLKey = "FigPad.lastURL"
    private static let reopenablePaths = ["/design/", "/file/", "/board/", "/slides/", "/make/", "/buzz/", "/site/", "/files/"]

    let model: EditorModel
    private var webView: WKWebView!
    private let contentController = WKUserContentController()
    private let bridgeSource: String?
    private let holdRing = HoldRingView()
    private var penFeedback: UICanvasFeedbackGenerator?
    private var fingerFeedback: UIImpactFeedbackGenerator?
    private lazy var editMenu = UIEditMenuInteraction(delegate: self)
    private var urlObservation: NSKeyValueObservation?

    init(model: EditorModel) {
        self.model = model
        bridgeSource = Bundle.main.url(forResource: "figpad-bridge", withExtension: "js", subdirectory: "WebContent")
            .flatMap { try? String(contentsOf: $0, encoding: .utf8) }
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    // MARK: Setup

    override func loadView() {
        let root = UIView()
        root.backgroundColor = .systemBackground

        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        configuration.defaultWebpagePreferences.preferredContentMode = .desktop
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = true
        configuration.allowsInlineMediaPlayback = true
        contentController.add(ScriptMessageProxy(self), contentWorld: .page, name: "figpad")
        configuration.userContentController = contentController

        let web = WKWebView(frame: .zero, configuration: configuration)
        web.customUserAgent = Self.userAgent
        web.isInspectable = true
        web.allowsLinkPreview = false
        web.allowsBackForwardNavigationGestures = false
        web.pageZoom = model.settings.interfaceScale
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.navigationDelegate = self
        web.uiDelegate = self
        web.translatesAutoresizingMaskIntoConstraints = false
        root.addSubview(web)
        NSLayoutConstraint.activate([
            web.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            web.topAnchor.constraint(equalTo: root.topAnchor),
            web.bottomAnchor.constraint(equalTo: root.bottomAnchor),
        ])
        root.addSubview(holdRing)

        // Sees every touch on its way to the web view without taking part, to time the trip to the page.
        let probe = TouchProbe(target: nil, action: nil)
        probe.onBegan = { [weak self] touch in self?.noteNativeTouch(touch) }
        root.addGestureRecognizer(probe)

        let pencil = UIPencilInteraction()
        pencil.delegate = self
        root.addInteraction(pencil)
        root.addInteraction(editMenu)

        view = root
        webView = web
        installUserScripts()
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        model.web = self
        penFeedback = UICanvasFeedbackGenerator(view: view)
        fingerFeedback = UIImpactFeedbackGenerator(style: .medium, view: view)
        urlObservation = webView.observe(\.url, options: [.new]) { [weak self] web, _ in
            MainActor.assumeIsolated { self?.urlChanged(web.url) }
        }
        if bridgeSource == nil {
            model.append("The input bridge is missing from the app (WebContent/figpad-bridge.js).", level: .error)
        }
        loadStartPage()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        // Hardware keyboard shortcuts only reach the page while the web view is first responder.
        webView.becomeFirstResponder()
    }

    private func installUserScripts() {
        contentController.removeAllUserScripts()
        let config = "window.__figpadConfig = \(model.settings.bridge.json);"
        contentController.addUserScript(WKUserScript(source: config, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page))
        if let bridgeSource {
            contentController.addUserScript(WKUserScript(source: bridgeSource, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page))
        }
    }

    // MARK: Pages

    func loadStartPage() {
        switch model.settings.startPage {
        case .figma:
            let saved = UserDefaults.standard.url(forKey: Self.lastURLKey).flatMap { Self.isReopenable($0) ? $0 : nil }
            webView.load(URLRequest(url: saved ?? Self.figmaHome))
        case .testPage:
            guard let url = Bundle.main.url(forResource: "harness", withExtension: "html", subdirectory: "WebContent") else {
                model.append("The test page is missing from the app (WebContent/harness.html).", level: .error)
                return
            }
            webView.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        }
    }

    func goHome() {
        if model.settings.startPage == .figma {
            webView.load(URLRequest(url: Self.figmaHome))
        } else {
            loadStartPage()
        }
    }

    func reload() {
        webView.reload()
    }

    static func isFigma(_ url: URL) -> Bool {
        guard url.scheme == "https", let host = url.host() else { return false }
        return host == "figma.com" || host.hasSuffix(".figma.com")
    }

    private static func isReopenable(_ url: URL) -> Bool {
        isFigma(url) && reopenablePaths.contains { url.path().hasPrefix($0) }
    }

    private func urlChanged(_ url: URL?) {
        model.pageURL = url?.absoluteString ?? ""
        if let url, Self.isReopenable(url) {
            UserDefaults.standard.set(url, forKey: Self.lastURLKey)
        }
    }

    // MARK: Talking to the bridge

    func apply(_ settings: AppSettings, previous: AppSettings) {
        if settings.bridge != previous.bridge {
            installUserScripts()
            evaluate("window.__figpad && window.__figpad.setConfig(\(settings.bridge.json))")
            // Touch support is hidden at document start, so it needs a fresh page.
            if settings.bridge.hideTouchSupport != previous.bridge.hideTouchSupport { webView.reload() }
        }
        if settings.interfaceScale != previous.interfaceScale {
            webView.pageZoom = settings.interfaceScale
        }
        if settings.startPage != previous.startPage {
            loadStartPage()
        }
    }

    func setModifiers(_ modifiers: HeldModifiers) {
        evaluate("window.__figpad && window.__figpad.setModifiers(\(modifiers.json))")
    }

    func run(_ command: BridgeCommand) {
        evaluate("window.__figpad && window.__figpad.command(\"\(command.rawValue)\")")
    }

    func startTrace() {
        evaluate("window.__figpad && window.__figpad.startTrace()")
        model.isTracing = true
        model.append("Recording input trace")
    }

    func stopTrace() {
        evaluate("window.__figpad && window.__figpad.stopTrace()")
        model.isTracing = false
    }

    /// Cut, copy and paste go through WebKit's own editing commands, so the page gets real clipboard events.
    func sendEdit(_ action: EditAction) {
        webView.becomeFirstResponder()
        let handled = UIApplication.shared.sendAction(action.selector, to: webView, from: self, for: nil)
        model.append("\(action.title) sent to the page" + (handled ? "" : " (not handled)"))
    }

    private func evaluate(_ script: String) {
        webView.evaluateJavaScript(script + ";void 0") { [weak self] _, error in
            if let error {
                self?.model.append("Script error: \(error.localizedDescription)", level: .error)
            }
        }
    }

    private func handle(_ type: String, _ message: [String: Any]) {
        switch type {
        case "ready":
            model.bridgeVersion = message["version"] as? String
            model.pageWidth = message["vw"] as? Double
            setPageActive(message["active"] as? Bool ?? false)
            if model.modifiers != HeldModifiers() { setModifiers(model.modifiers) }
        case "active":
            let active = message["active"] as? Bool ?? false
            model.pageWidth = message["vw"] as? Double
            setPageActive(active)
            model.append(active ? "Editor input on (\(message["path"] as? String ?? ""))" : "Editor input off")
        case "feedback":
            feedback(message)
        case "command":
            if message["name"] as? String == "editMenu" { showEditMenu(at: viewPoint(message)) }
        case "log":
            let level: LogLine.Level = message["level"] as? String == "error" ? .error : .info
            model.append(message["message"] as? String ?? "", level: level)
        case "stats":
            model.updateStats(message)
        case "down":
            model.recordPageDown(
                kind: message["kind"] as? String ?? "",
                epochMs: message["epoch"] as? Double ?? 0,
                pageSize: message["width"] as? Double ?? 0
            )
        case "trace":
            saveTrace(message["json"] as? String ?? "")
        default:
            break
        }
    }

    private func setPageActive(_ active: Bool) {
        model.pageActive = active
        // Editor pages never scroll as a whole; elsewhere (file browser, sign-in) normal scrolling applies.
        webView.scrollView.isScrollEnabled = !active
        webView.scrollView.bounces = !active
    }

    /// A page point (CSS px) in this view's coordinates.
    private func viewPoint(_ message: [String: Any]) -> CGPoint {
        let x = message["x"] as? Double ?? 0
        let y = message["y"] as? Double ?? 0
        let pageWidth = message["vw"] as? Double ?? 0
        let scale = pageWidth > 0 ? webView.bounds.width / pageWidth : webView.pageZoom
        return webView.convert(CGPoint(x: x * scale, y: y * scale), to: view)
    }

    // MARK: Hold ring and haptics

    private func feedback(_ message: [String: Any]) {
        let point = viewPoint(message)
        let fromPencil = message["source"] as? String == "pen"
        switch message["kind"] as? String {
        case "holdStart":
            holdRing.start(at: point, duration: (message["duration"] as? Double ?? 300) / 1000)
            if fromPencil { penFeedback?.prepare() } else { fingerFeedback?.prepare() }
        case "holdCancel":
            holdRing.cancel()
        case "holdFire":
            holdRing.fire(at: point)
            // With a view-based generator, Apple Pencil Pro plays this in the Pencil itself.
            if fromPencil {
                penFeedback?.pathCompleted(at: point)
            } else {
                fingerFeedback?.impactOccurred(at: point)
            }
        default:
            break
        }
    }

    // MARK: Diagnostics

    private func noteNativeTouch(_ touch: UITouch) {
        // UITouch timestamps count from boot; the page uses wall-clock time.
        let age = ProcessInfo.processInfo.systemUptime - touch.timestamp
        let epochMs = (Date().timeIntervalSince1970 - age) * 1000
        model.recordNativeTouch(kind: touch.type == .pencil ? "pen" : "touch", epochMs: epochMs, size: Double(touch.majorRadius * 2))
    }

    private func saveTrace(_ json: String) {
        do {
            let folder = FileManager.default.temporaryDirectory.appending(path: "traces", directoryHint: .isDirectory)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let formatter = DateFormatter()
            formatter.locale = Locale(identifier: "en_US_POSIX")
            formatter.dateFormat = "yyyyMMdd-HHmmss"
            let url = folder.appending(path: "figpad-trace-\(formatter.string(from: .now)).json")
            try Data(json.utf8).write(to: url)
            model.traceURL = url
            model.append("Saved \(url.lastPathComponent)")
        } catch {
            model.append("Couldn't save the trace: \(error.localizedDescription)", level: .error)
        }
    }

    private func showEditMenu(at point: CGPoint) {
        webView.becomeFirstResponder()
        editMenu.presentEditMenu(with: UIEditMenuConfiguration(identifier: nil, sourcePoint: point))
    }

    private var topPresenter: UIViewController {
        var top: UIViewController = self
        while let presented = top.presentedViewController { top = presented }
        return top
    }
}

// MARK: - Messages from the page

extension WebViewController: WKScriptMessageHandler {
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        // Sign-in pop-ups share the content controller; only this window's main frame counts.
        guard message.webView === webView, message.frameInfo.isMainFrame,
              let body = message.body as? [String: Any], let type = body["type"] as? String
        else { return }
        handle(type, body)
    }
}

// MARK: - Navigation

extension WebViewController: WKNavigationDelegate {
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        // mailto:, tel: and App Store links belong to the system.
        if let url = navigationAction.request.url, let scheme = url.scheme?.lowercased(),
           !["https", "http", "about", "blob", "data", "file"].contains(scheme) {
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        model.isLoading = true
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        model.isLoading = false
        webView.becomeFirstResponder()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        loadFailed(error)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        loadFailed(error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        model.append("The page's process stopped; reloading.", level: .warning)
        webView.reload()
    }

    private func loadFailed(_ error: Error) {
        model.isLoading = false
        let error = error as NSError
        // Cancelled loads and interrupted frame loads are routine (redirects, new navigations).
        if error.domain == NSURLErrorDomain && error.code == NSURLErrorCancelled { return }
        if error.domain == "WebKitErrorDomain" && error.code == 102 { return }
        model.append("Page didn't load: \(error.localizedDescription)", level: .error)
    }
}

// MARK: - Windows and dialogs

extension WebViewController: WKUIDelegate {
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        // Links that ask for a new tab: Figma pages open here, anything else in Safari.
        if navigationAction.navigationType == .linkActivated, let url = navigationAction.request.url {
            if Self.isFigma(url) {
                webView.load(navigationAction.request)
            } else {
                UIApplication.shared.open(url)
            }
            return nil
        }
        // Windows opened by script (Google sign-in) need a real web view the opener can talk to.
        let popup = PopupViewController(configuration: configuration, userAgent: Self.userAgent)
        popup.onClose = { [weak self] in self?.model.append("Sign-in window closed") }
        let navigation = UINavigationController(rootViewController: popup)
        navigation.modalPresentationStyle = .formSheet
        topPresenter.present(navigation, animated: true)
        return popup.webView
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        topPresenter.present(alert, animated: true)
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        topPresenter.present(alert, animated: true)
    }
}

// MARK: - Apple Pencil tap and squeeze

extension WebViewController: UIPencilInteractionDelegate {
    func pencilInteraction(_ interaction: UIPencilInteraction, didReceiveTap tap: UIPencilInteraction.Tap) {
        let event = "Tap" + Self.describe(tap.hoverPose) + " · system action: " + Self.describe(UIPencilInteraction.preferredTapAction)
        model.lastPencilEvent = event
        model.append("Pencil \(event)")
    }

    func pencilInteraction(_ interaction: UIPencilInteraction, didReceiveSqueeze squeeze: UIPencilInteraction.Squeeze) {
        let phase: String
        switch squeeze.phase {
        case .began: phase = "began"
        case .changed: return
        case .ended: phase = "ended"
        case .cancelled: phase = "cancelled"
        @unknown default: phase = "?"
        }
        let event = "Squeeze \(phase)" + Self.describe(squeeze.hoverPose)
            + " · system action: " + Self.describe(UIPencilInteraction.preferredSqueezeAction)
        model.lastPencilEvent = event
        model.append("Pencil \(event)")
    }

    private static func describe(_ pose: UIPencilHoverPose?) -> String {
        guard let pose else { return "" }
        return " at \(Int(pose.location.x)),\(Int(pose.location.y))"
    }

    private static func describe(_ action: UIPencilPreferredAction) -> String {
        switch action {
        case .ignore: "none"
        case .switchEraser: "switch eraser"
        case .switchPrevious: "switch previous"
        case .showColorPalette: "colour palette"
        case .showInkAttributes: "ink attributes"
        case .showContextualPalette: "contextual palette"
        case .runSystemShortcut: "shortcut"
        @unknown default: "other"
        }
    }
}

// MARK: - Edit menu (three-finger swipe down)

extension WebViewController: UIEditMenuInteractionDelegate {
    func editMenuInteraction(
        _ interaction: UIEditMenuInteraction,
        menuFor configuration: UIEditMenuConfiguration,
        suggestedActions: [UIMenuElement]
    ) -> UIMenu? {
        var items: [UIMenuElement] = [
            UIAction(title: "Undo", image: UIImage(systemName: "arrow.uturn.backward")) { [weak self] _ in self?.run(.undo) },
            UIAction(title: "Redo", image: UIImage(systemName: "arrow.uturn.forward")) { [weak self] _ in self?.run(.redo) },
        ]
        if suggestedActions.isEmpty {
            items += EditAction.allCases.map { action -> UIMenuElement in
                UIAction(title: action.title) { [weak self] _ in self?.sendEdit(action) }
            }
        } else {
            // The system's own Paste item doesn't trigger the paste permission prompt.
            items += suggestedActions
        }
        return UIMenu(children: items)
    }
}
