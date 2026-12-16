import UIKit

/// A ring that fills while a press and hold counts down to a right-click, then pops when it fires.
final class HoldRingView: UIView {
    private static let diameter: CGFloat = 56
    private let track = CAShapeLayer()
    private let fill = CAShapeLayer()

    init() {
        super.init(frame: CGRect(x: 0, y: 0, width: Self.diameter, height: Self.diameter))
        isUserInteractionEnabled = false
        alpha = 0
        for shape in [track, fill] {
            shape.fillColor = nil
            shape.lineCap = .round
            layer.addSublayer(shape)
        }
        track.lineWidth = 7
        track.strokeColor = UIColor.black.withAlphaComponent(0.22).cgColor
        fill.lineWidth = 4
        fill.strokeColor = UIColor.systemBlue.cgColor
        fill.strokeEnd = 0
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let radius = bounds.width / 2 - track.lineWidth / 2
        let path = UIBezierPath(
            arcCenter: CGPoint(x: bounds.midX, y: bounds.midY),
            radius: radius,
            startAngle: -.pi / 2,
            endAngle: 1.5 * .pi,
            clockwise: true
        ).cgPath
        for shape in [track, fill] {
            shape.frame = bounds
            shape.path = path
        }
    }

    func start(at point: CGPoint, duration: TimeInterval) {
        layer.removeAllAnimations()
        transform = .identity
        center = point
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        fill.removeAllAnimations()
        fill.strokeEnd = 1
        CATransaction.commit()
        let animation = CABasicAnimation(keyPath: "strokeEnd")
        animation.fromValue = 0
        animation.toValue = 1
        animation.duration = max(duration, 0.05)
        fill.add(animation, forKey: "fill")
        UIView.animate(withDuration: 0.12, delay: 0, options: [.beginFromCurrentState]) {
            self.alpha = 1
        }
    }

    func cancel() {
        UIView.animate(withDuration: 0.15, delay: 0, options: [.beginFromCurrentState]) {
            self.alpha = 0
        }
    }

    func fire(at point: CGPoint) {
        fill.removeAllAnimations()
        transform = .identity
        center = point
        alpha = 1
        UIView.animate(withDuration: 0.3, delay: 0, options: [.curveEaseOut, .beginFromCurrentState]) {
            self.transform = CGAffineTransform(scaleX: 1.5, y: 1.5)
            self.alpha = 0
        } completion: { _ in
            self.transform = .identity
        }
    }
}
