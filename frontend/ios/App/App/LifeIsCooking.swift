import ActivityKit
import UIKit

/// Cooking that stays: while a dish is open in cooking mode, its step and timer show on the iPhone's Lock Screen and in the
/// Dynamic Island, and Apple shows the same thing at the top of the watch's Smart Stack. How it looks is in
/// ../CookingNow; what it may say is in ../Shared/CookGlance.swift. LifeIsWatch.swift calls this, and hands it
/// something to show only while the person has "Cooking on the Lock Screen" on in Settings. It needs no watch. Nothing goes
/// through a server.
///
/// iOS 16.2 and up. The watch's Smart Stack part needs iOS 18 and watchOS 11.
/// Compiled in the cloud only; not yet tried on a real iPhone and watch.
@available(iOS 16.2, *)
enum CookingNow {
    private static var last: Task<Void, Never>?
    /// It was started for this cooking. If the person swipes it away, it stays away until they cook again.
    private static var started = false

    /// Shows this, one change after the other in the order they came. An empty one takes it away.
    static func show(_ glance: CookGlance) {
        let before = last
        last = Task { @MainActor in
            await before?.value
            await apply(glance)
        }
    }

    /// The app was opened again and nothing is cooking in it: what an earlier run left behind goes.
    static func clearLeftOver() {
        show(.nothing)
    }

    @MainActor
    private static func apply(_ glance: CookGlance) async {
        let now = Date()
        let shown = Activity<CookingAttributes>.activities.filter { $0.activityState == .active || $0.activityState == .stale }
        if glance.isEmpty(at: now) {
            for one in shown { await one.end(nil, dismissalPolicy: .immediate) }
            started = false
            return
        }
        // Apple draws it again at the stale date, which is how "Timer done" shows while this app is asleep.
        let content = ActivityContent(state: glance, staleDate: glance.running(at: now)?.end)
        if let one = shown.first {
            await one.update(content)
            started = true
            for extra in shown.dropFirst() { await extra.end(nil, dismissalPolicy: .immediate) }
            return
        }
        // A step, or a timer by itself (the switch turned on, or Apple Watch turned off, while one runs).
        // Apple lets it start only while the app is in front, and only if the person allows Live Activities.
        guard !started, glance.step != nil || glance.running(at: now) != nil, ActivityAuthorizationInfo().areActivitiesEnabled,
              UIApplication.shared.applicationState == .active else { return }
        if (try? Activity.request(attributes: CookingAttributes(), content: content, pushType: nil)) != nil { started = true }
    }
}
