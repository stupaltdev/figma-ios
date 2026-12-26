import GameController
import UIKit
import WebKit

// The on-screen keyboard.
//
// Figma keeps a hidden text input focused for shortcuts and typing into text layers. The bridge
// keeps the keyboard down when a tap on the canvas focuses it, and lets it up after a double tap
// into text (see input-engine/src/keyboard.ts). The keyboard button does the same on request.
// While the keyboard is up, editor pages shrink to the space above it.

extension WebViewController {
    func observeKeyboard() {
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(keyboardWillChangeFrame(_:)), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        center.addObserver(self, selector: #selector(keyboardWillHide(_:)), name: UIResponder.keyboardWillHideNotification, object: nil)
    }

    func toggleKeyboard() {
        if model.keyboardVisible {
            hideKeyboard()
        } else {
            showKeyboard()
        }
    }

    /// Brings the keyboard up for the text input the page has focused.
    func showKeyboard(quiet: Bool = false) {
        // If the page focused the input from script, WebKit hasn't started typing into it; this lets it.
        focusPolicy.allow(for: 1.5)
        webView.becomeFirstResponder()
        webView.evaluateJavaScript("window.__figpad ? window.__figpad.showKeyboard() : false") { [weak self] result, _ in
            guard let self else { return }
            guard result as? Bool == true else {
                if !quiet { self.model.show(notice: "Nothing to type into. Double-tap some text or tap a text field first.") }
                return
            }
            self.checkKeyboardCameUp(quiet: quiet)
        }
    }

    /// Puts the keyboard away. Focus stays where it is, so shortcuts and the clipboard keep working.
    func hideKeyboard() {
        webView.evaluateJavaScript("window.__figpad ? window.__figpad.hideKeyboard() : false") { [weak self] result, _ in
            guard let self, result as? Bool != true else { return }
            // An input the bridge doesn't look after (outside the editor): stop editing it.
            _ = self.webView.endEditing(true)
            self.webView.becomeFirstResponder()
        }
    }

    /// The page wants the keyboard (a double tap into text). If WebKit didn't bring it up, ask again from here.
    func keyboardWanted() {
        Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(350))
            guard let self, !self.model.keyboardVisible, !Self.hasHardwareKeyboard else { return }
            self.showKeyboard(quiet: true)
        }
    }

    /// Makes room for the keyboard on editor pages, so the canvas and panels stay above it.
    func updateKeyboardRoom(duration: Double = 0, curve: UInt = 7) {
        let inset = model.settings.resizeForKeyboard && model.pageActive ? keyboardOverlap : 0
        guard webViewBottom.constant != -inset else { return }
        webViewBottom.constant = -inset
        guard duration > 0 else {
            view.layoutIfNeeded()
            return
        }
        UIView.animate(withDuration: duration, delay: 0, options: UIView.AnimationOptions(rawValue: curve << 16)) {
            self.view.layoutIfNeeded()
        }
    }

    private static var hasHardwareKeyboard: Bool {
        GCKeyboard.coalesced != nil
    }

    private func checkKeyboardCameUp(quiet: Bool) {
        Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(800))
            guard let self, !self.model.keyboardVisible, !Self.hasHardwareKeyboard else { return }
            let reason = self.focusPolicy.isInstalled ? "" : " (WebKit's focus policy isn't available)"
            self.model.append("The keyboard didn't come up\(reason)", level: .warning)
            if !quiet { self.model.show(notice: "The keyboard didn't come up. Try double-tapping the text.") }
        }
    }

    @objc private func keyboardWillChangeFrame(_ note: Notification) {
        guard let end = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue,
              let screen = view.window?.windowScene?.screen
        else { return }
        let frame = view.convert(end, from: screen.coordinateSpace)
        let overlap = frame.intersects(view.bounds) ? max(0, view.bounds.maxY - frame.minY) : 0
        keyboardChanged(overlap: overlap, note: note)
    }

    @objc private func keyboardWillHide(_ note: Notification) {
        keyboardChanged(overlap: 0, note: note)
    }

    private func keyboardChanged(overlap: CGFloat, note: Notification) {
        // A hardware keyboard's shortcuts bar is short; the on-screen keyboard isn't.
        keyboardOverlap = overlap > 120 ? overlap : 0
        model.keyboardVisible = keyboardOverlap > 0
        let duration = note.userInfo?[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double ?? 0.25
        let curve = note.userInfo?[UIResponder.keyboardAnimationCurveUserInfoKey] as? UInt ?? 7
        updateKeyboardRoom(duration: duration, curve: curve)
    }
}
