import ActivityKit
import SwiftUI
import WidgetKit

/// How "cooking now" looks on the iPhone's Lock Screen, in the Dynamic Island and in the watch's Smart Stack.
/// App/LifeIsCooking.swift starts, changes and ends it. What it may say is decided in Shared/CookGlance.swift: without
/// the person's yes to names there is no dish name and no step words here, only "Step 3 of 8" and the timer.
/// In the colors of the theme on the iPhone (Shared/Look.swift); the Dynamic Island stays black, which is Apple's. No art. Timers count down by themselves while the app sleeps.
/// Compiled in the cloud only; not yet tried on a real iPhone and watch.
@main
struct CookingNowWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: CookingAttributes.self) { context in
            let look = Look(context.state.colors)
            CookingNowView(glance: context.state)
                .activityBackgroundTint(look.page)
                .activitySystemActionForegroundColor(look.text)
        } dynamicIsland: { context in
            let glance = context.state
            let look = Look(glance.colors)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Text(glance.line).font(.headline).foregroundStyle(look.text).lineLimit(1).padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    CountDown(glance: glance).font(.title2.monospacedDigit()).bold().foregroundStyle(look.mark).frame(maxWidth: 90, alignment: .trailing)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    if let text = glance.text {
                        Text(text).font(.body).foregroundStyle(look.text).lineLimit(2).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4)
                    }
                }
            } compactLeading: {
                ShortStep(glance: glance).foregroundStyle(look.text)
            } compactTrailing: {
                CountDown(glance: glance).monospacedDigit().foregroundStyle(look.mark).frame(maxWidth: 52)
            } minimal: {
                if glance.running(at: Date()) != nil {
                    CountDown(glance: glance).font(.caption2.monospacedDigit()).foregroundStyle(look.mark)
                } else {
                    ShortStep(glance: glance).foregroundStyle(look.text)
                }
            }
        }
        .withWatchLook()
    }
}

private extension WidgetConfiguration {
    /// From iOS 18 the watch's Smart Stack gets its own layout (WatchLook, below). An older iPhone has only the Lock Screen.
    func withWatchLook() -> some WidgetConfiguration {
        if #available(iOS 18.0, *) {
            return supplementalActivityFamilies([.small])
        } else {
            return self
        }
    }
}

/// "3/8", or a pan when only a timer is left.
private struct ShortStep: View {
    let glance: CookGlance

    var body: some View {
        if let step = glance.step, let total = glance.total {
            Text("\(step)/\(total)").font(.caption.monospacedDigit()).bold()
                .accessibilityLabel(Text(glance.line))
        } else {
            Image(systemName: "frying.pan").accessibilityLabel(Text(glance.line))
        }
    }
}

/// The timer that ends next, counting down. A bell once it is over, and nothing when there was none.
private struct CountDown: View {
    let glance: CookGlance

    var body: some View {
        let now = Date()
        if let timer = glance.running(at: now) {
            Text(timerInterval: now...timer.end, countsDown: true).multilineTextAlignment(.trailing)
        } else if glance.timerDone(at: now) {
            Image(systemName: "bell.fill").accessibilityLabel(Text(glance.word("done", "Timer done")))
        }
    }
}

private struct CookingNowView: View {
    let glance: CookGlance

    var body: some View {
        if #available(iOS 18.0, *) { ByPlace(glance: glance) } else { PhoneLook(glance: glance) }
    }
}

/// The Lock Screen or the watch's Smart Stack, whichever Apple is drawing.
@available(iOS 18.0, *)
private struct ByPlace: View {
    @Environment(\.activityFamily) private var family
    let glance: CookGlance

    var body: some View {
        if family == .small { WatchLook(glance: glance) } else { PhoneLook(glance: glance) }
    }
}

private extension CookGlance {
    /// The dish's name if names may show, or "Cooking".
    var name: String { title ?? word("cooking", "Cooking") }
    var look: Look { Look(colors) }
}

private struct PhoneLook: View {
    let glance: CookGlance

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(glance.name).font(.subheadline).foregroundStyle(glance.look.soft).lineLimit(1)
                if glance.step != nil { Text(glance.line).font(.headline) }
                if let text = glance.text { Text(text).font(.body).lineLimit(3) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            VStack(alignment: .trailing, spacing: 2) {
                CountDown(glance: glance).font(.title.monospacedDigit()).bold().foregroundStyle(glance.look.mark)
                if let under = underTimer { Text(under).font(.caption).foregroundStyle(glance.look.soft).lineLimit(2).multilineTextAlignment(.trailing) }
            }
            .frame(maxWidth: 120, alignment: .trailing)
        }
        .foregroundStyle(glance.look.text)
        .padding()
    }

    private var underTimer: String? {
        let now = Date()
        if let timer = glance.running(at: now) { return timer.label }
        return glance.timerDone(at: now) ? glance.word("done", "Timer done") : nil
    }
}

private struct WatchLook: View {
    let glance: CookGlance

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack(alignment: .firstTextBaseline) {
                Text(glance.line).font(.headline).lineLimit(1).minimumScaleFactor(0.8)
                Spacer(minLength: 4)
                CountDown(glance: glance).font(.headline.monospacedDigit()).foregroundStyle(glance.look.mark).frame(maxWidth: 70, alignment: .trailing)
            }
            if glance.timerDone(at: Date()) {
                Text(glance.word("done", "Timer done")).font(.body).lineLimit(1)
            } else if let text = glance.text {
                Text(text).font(.body).lineLimit(2)
            } else if glance.step != nil {
                Text(glance.name).font(.body).foregroundStyle(glance.look.soft).lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .foregroundStyle(glance.look.text)
        .padding(8)
    }
}
