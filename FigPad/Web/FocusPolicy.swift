import Foundation
import WebKit

/// Lets a text input the page focused from script start typing (and bring up the keyboard) for a
/// moment after FigPad asks for the keyboard. On its own, WebKit only does that for inputs focused
/// while you're touching the page, and Figma focuses its hidden input when the file loads.
///
/// Uses WebKit's private input delegate. FigPad isn't distributed, so a private interface is fine;
/// if a WebKit update removes it, `isInstalled` is false and only the bridge's approach is left.
@MainActor
final class FocusPolicy: NSObject {
    private(set) var isInstalled = false
    private var allowUntil = Date.distantPast

    func install(on webView: WKWebView) {
        let setter = NSSelectorFromString("_setInputDelegate:")
        guard webView.responds(to: setter) else { return }
        // WebKit keeps the delegate weakly; the controller owns this object.
        _ = webView.perform(setter, with: self)
        isInstalled = true
    }

    func allow(for seconds: TimeInterval) {
        allowUntil = Date().addingTimeInterval(seconds)
    }

    /// `_WKFocusStartsInputSessionPolicy`: 0 lets WebKit decide as usual, 1 allows.
    @objc(_webView:decidePolicyForFocusedElement:)
    func decidePolicy(_ webView: WKWebView, focusedElement: AnyObject) -> Int {
        Date() < allowUntil ? 1 : 0
    }
}
