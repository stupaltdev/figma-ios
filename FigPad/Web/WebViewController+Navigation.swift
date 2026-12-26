import SafariServices
import UIKit
import WebKit

// Links, new windows, sign-in pop-ups and downloads.
//
// FigPad has one page per window. Figma pages that ask for a new tab (opening a file from the
// file browser) open in place; the Back button returns. Other sites open in a Safari sheet.
// Windows opened by script, such as Google sign-in, become a sheet with a real web view, because
// the page that opened them waits to hear back from them.

extension WebViewController {
    /// Schemes the web view loads itself.
    static let webSchemes: Set<String> = ["https", "http", "about", "blob", "data", "file", "javascript"]
    /// Schemes handed to the system. Anything else, such as figma:// (which would switch to the
    /// Figma app), is blocked so a page can't send you out of FigPad.
    static let systemSchemes: Set<String> = ["mailto", "tel", "sms", "facetime", "facetime-audio", "itms-apps", "maps"]

    /// Opens a link that isn't part of Figma's app: web pages in a Safari sheet, mail and phone links in their apps.
    func openOutside(_ url: URL) {
        let scheme = url.scheme?.lowercased() ?? ""
        if scheme == "https" || scheme == "http" {
            let safari = SFSafariViewController(url: url)
            safari.dismissButtonStyle = .close
            topPresenter.present(safari, animated: true)
        } else if Self.systemSchemes.contains(scheme) {
            UIApplication.shared.open(url)
        } else {
            model.append("Blocked a link to \(scheme): \(url.absoluteString.prefix(80))", level: .warning)
        }
    }

    private func presentPopup(configuration: WKWebViewConfiguration) -> WKWebView {
        let popup = PopupViewController(configuration: configuration, userAgent: Self.userAgent)
        popup.onClose = { [weak self] in
            self?.model.append("Pop-up window closed")
        }
        popup.onFigmaPage = { [weak self] url in
            // It signed in or opened a file on its own instead of reporting back: carry on here.
            self?.model.append("Pop-up window opened a Figma page; showing it here")
            self?.webView.load(URLRequest(url: url))
        }
        let navigation = UINavigationController(rootViewController: popup)
        navigation.modalPresentationStyle = .formSheet
        topPresenter.present(navigation, animated: true)
        model.append("Opened a pop-up window")
        return popup.webView
    }

    private func loadFailed(_ error: Error) {
        model.isLoading = false
        let error = error as NSError
        // Cancelled loads and interrupted frame loads are routine (redirects, new navigations, downloads).
        if error.domain == NSURLErrorDomain && error.code == NSURLErrorCancelled { return }
        if error.domain == "WebKitErrorDomain" && error.code == 102 { return }
        model.append("Page didn't load: \(error.localizedDescription)", level: .error)
        if error.domain == NSURLErrorDomain && error.code == NSURLErrorNotConnectedToInternet {
            model.show(notice: "You're offline. Reload when you're back online.")
        }
    }

    private static func safeFilename(_ name: String) -> String {
        let cleaned = name
            .replacingOccurrences(of: "/", with: "-")
            .replacingOccurrences(of: ":", with: "-")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return cleaned.isEmpty ? "Download" : cleaned
    }
}

// MARK: - Navigation

extension WebViewController: WKNavigationDelegate {
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        // <a download> and exports the page saves as a file.
        if navigationAction.shouldPerformDownload {
            decisionHandler(.download)
            return
        }
        if let url = navigationAction.request.url, let scheme = url.scheme?.lowercased(), !Self.webSchemes.contains(scheme) {
            openOutside(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationResponse: WKNavigationResponse,
        decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
    ) {
        let disposition = (navigationResponse.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition") ?? ""
        if !navigationResponse.canShowMIMEType || disposition.lowercased().hasPrefix("attachment") {
            decisionHandler(.download)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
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
        model.append("The page's process stopped (often from running out of memory); reloading.", level: .warning)
        model.show(notice: "Figma stopped and is reloading. Unsaved changes sync when it's back.")
        webView.reload()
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
        let url = navigationAction.request.url
        let isLink = navigationAction.navigationType == .linkActivated
        // Sign-in windows ask for a size; new tabs don't.
        let sized = windowFeatures.width != nil || windowFeatures.height != nil
        // A new tab for a Figma page, such as a file opened from the file browser: open it here.
        if let url, Self.isFigmaApp(url), isLink || !sized {
            webView.load(navigationAction.request)
            return nil
        }
        // Links to other sites open in a Safari sheet.
        if let url, isLink, Self.webSchemes.contains(url.scheme?.lowercased() ?? ""), url.scheme != "about" {
            openOutside(url)
            return nil
        }
        // A window opened by script needs a real web view the opener can talk to.
        return presentPopup(configuration: configuration)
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

    func webView(
        _ webView: WKWebView,
        runJavaScriptTextInputPanelWithPrompt prompt: String,
        defaultText: String?,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (String?) -> Void
    ) {
        let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak alert] _ in
            completionHandler(alert?.textFields?.first?.text ?? "")
        })
        topPresenter.present(alert, animated: true)
    }
}

// MARK: - Downloads

extension WebViewController: WKDownloadDelegate {
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String) async -> URL? {
        let name = Self.safeFilename(suggestedFilename)
        // A folder per download, so files with the same name don't collide.
        let folder = FileManager.default.temporaryDirectory
            .appending(path: "Downloads", directoryHint: .isDirectory)
            .appending(path: UUID().uuidString, directoryHint: .isDirectory)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        } catch {
            model.append("Couldn't save \(name): \(error.localizedDescription)", level: .error)
            return nil
        }
        let url = folder.appending(path: name)
        downloads[ObjectIdentifier(download)] = url
        model.append("Downloading \(name)")
        return url
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let url = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        model.append("Downloaded \(url.lastPathComponent)")
        share([url])
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        downloads.removeValue(forKey: ObjectIdentifier(download))
        model.append("Download failed: \(error.localizedDescription)", level: .error)
    }
}
