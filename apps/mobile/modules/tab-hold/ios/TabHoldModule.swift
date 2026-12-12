import ExpoModulesCore
import UIKit

// A long press on a tab of the system tab bar (UITabBar, which react-native-screens' native tabs
// use): says which tab, by the label iOS reads out for it. The tab bar's own gestures wait for this
// one to fail, so a hold never also selects the tab; a tap still does at once.
public class TabHoldModule: Module {
  private var holds: [ObjectIdentifier: HoldTarget] = [:]

  public func definition() -> ModuleDefinition {
    Name("TabHold")
    Events("onTabHold")

    Function("start") {
      DispatchQueue.main.async { [weak self] in self?.attach(tries: 20) }
    }
  }

  private func attach(tries: Int) {
    let bars = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap { $0.windows }
      .flatMap { tabBars(in: $0) }
    for bar in bars where holds[ObjectIdentifier(bar)] == nil {
      let target = HoldTarget { [weak self] hold in self?.held(hold) }
      let hold = UILongPressGestureRecognizer(target: target, action: #selector(HoldTarget.fire(_:)))
      hold.minimumPressDuration = 0.5
      bar.addGestureRecognizer(hold)
      holds[ObjectIdentifier(bar)] = target
      waitForHold(in: bar, hold: hold)
    }
    if bars.isEmpty && tries > 0 {
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in self?.attach(tries: tries - 1) }
    }
  }

  private func tabBars(in view: UIView) -> [UITabBar] {
    if let bar = view as? UITabBar { return [bar] }
    return view.subviews.flatMap { tabBars(in: $0) }
  }

  private func waitForHold(in view: UIView, hold: UILongPressGestureRecognizer) {
    for g in view.gestureRecognizers ?? [] where g !== hold { g.require(toFail: hold) }
    for sub in view.subviews { waitForHold(in: sub, hold: hold) }
  }

  private func held(_ hold: UILongPressGestureRecognizer) {
    guard hold.state == .began, let bar = hold.view as? UITabBar, let items = bar.items, !items.isEmpty, bar.bounds.width > 0 else { return }
    let at = hold.location(in: bar)
    let titles = items.compactMap { $0.title }
    // The tab under the finger, by the label its button reads out; else by where it sits in the bar.
    var view = bar.hitTest(at, with: nil)
    while let v = view, v !== bar {
      if let label = v.accessibilityLabel, let title = titles.first(where: { label.hasPrefix($0) }) {
        sendEvent("onTabHold", ["label": title])
        return
      }
      view = v.superview
    }
    let index = min(items.count - 1, max(0, Int(at.x / (bar.bounds.width / CGFloat(items.count)))))
    sendEvent("onTabHold", ["label": items[index].title ?? ""])
  }
}

/** The target of a hold: an Objective-C object, as UIKit's target-action needs. */
private final class HoldTarget: NSObject {
  private let action: (UILongPressGestureRecognizer) -> Void

  init(_ action: @escaping (UILongPressGestureRecognizer) -> Void) {
    self.action = action
  }

  @objc func fire(_ hold: UILongPressGestureRecognizer) {
    action(hold)
  }
}
