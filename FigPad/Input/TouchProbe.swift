import UIKit
import UIKit.UIGestureRecognizerSubclass

/// Watches touches on their way to the web view and never recognizes, so it doesn't change what WebKit gets.
final class TouchProbe: UIGestureRecognizer, UIGestureRecognizerDelegate {
    var onBegan: (@MainActor (UITouch) -> Void)?

    override init(target: Any?, action: Selector?) {
        super.init(target: target, action: action)
        cancelsTouchesInView = false
        delaysTouchesBegan = false
        delaysTouchesEnded = false
        requiresExclusiveTouchType = false
        delegate = self
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        for touch in touches { onBegan?(touch) }
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
        finishWhenIdle(event)
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
        finishWhenIdle(event)
    }

    private func finishWhenIdle(_ event: UIEvent) {
        let live = event.allTouches?.contains { $0.phase != .ended && $0.phase != .cancelled } ?? false
        if !live { state = .failed }
    }

    override func canPrevent(_ preventedGestureRecognizer: UIGestureRecognizer) -> Bool { false }
    override func canBePrevented(by preventingGestureRecognizer: UIGestureRecognizer) -> Bool { false }

    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer,
        shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool {
        true
    }
}
