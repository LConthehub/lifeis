import ActivityKit
import SwiftUI
import WidgetKit

/// How "cooking now" looks on the iPhone's Lock Screen, in the Dynamic Island and in the watch's Smart Stack.
/// App/LifeIsCooking.swift starts, changes and ends it. What it may say is decided in Shared/CookGlance.swift: without
/// the person's yes to names there is no dish name and no step words here, only "Step 3 of 8" and the timer.
/// Plain system look, no art. Timers count down by themselves while the app sleeps.
/// Compiled in the cloud only; not yet tried on a real iPhone and watch.
@main
struct CookingNowWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: CookingAttributes.self) { context in
            CookingNowView(glance: context.state)
        } dynamicIsland: { context in
            let glance = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Text(glance.line).font(.headline).lineLimit(1).padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    CountDown(glance: glance).font(.title2.monospacedDigit()).bold().frame(maxWidth: 90, alignment: .trailing)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    if let text = glance.text {
                        Text(text).font(.body).lineLimit(2).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4)
                    }
                }
            } compactLeading: {
                ShortStep(glance: glance)
            } compactTrailing: {
                CountDown(glance: glance).monospacedDigit().frame(maxWidth: 52)
            } minimal: {
                if glance.running(at: Date()) != nil {
                    CountDown(glance: glance).font(.caption2.monospacedDigit())
                } else {
                    ShortStep(glance: glance)
                }
            }
        }
        // The watch's Smart Stack gets its own layout, below.
        .supplementalActivityFamilies([.small])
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
    @Environment(\.activityFamily) private var family
    let glance: CookGlance

    var body: some View {
        if family == .small { watch } else { phone }
    }

    /// The dish's name if names may show, or "Cooking".
    private var name: String { glance.title ?? glance.word("cooking", "Cooking") }

    private var phone: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(name).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                if glance.step != nil { Text(glance.line).font(.headline) }
                if let text = glance.text { Text(text).font(.body).lineLimit(3) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            VStack(alignment: .trailing, spacing: 2) {
                CountDown(glance: glance).font(.title.monospacedDigit()).bold()
                if let under = underTimer { Text(under).font(.caption).foregroundStyle(.secondary).lineLimit(2).multilineTextAlignment(.trailing) }
            }
            .frame(maxWidth: 120, alignment: .trailing)
        }
        .padding()
    }

    private var watch: some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack(alignment: .firstTextBaseline) {
                Text(glance.line).font(.headline).lineLimit(1).minimumScaleFactor(0.8)
                Spacer(minLength: 4)
                CountDown(glance: glance).font(.headline.monospacedDigit()).frame(maxWidth: 70, alignment: .trailing)
            }
            if glance.timerDone(at: Date()) {
                Text(glance.word("done", "Timer done")).font(.body).lineLimit(1)
            } else if let text = glance.text {
                Text(text).font(.body).lineLimit(2)
            } else if glance.step != nil {
                Text(name).font(.body).foregroundStyle(.secondary).lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(8)
    }

    private var underTimer: String? {
        let now = Date()
        if let timer = glance.running(at: now) { return timer.label }
        return glance.timerDone(at: now) ? glance.word("done", "Timer done") : nil
    }
}
