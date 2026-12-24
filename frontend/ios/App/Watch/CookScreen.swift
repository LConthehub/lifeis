import SwiftUI

/// The cooking remote: the open step of the dish the iPhone is cooking, a big Next step button (Double Tap presses
/// it, so messy hands never touch the screen), Back, the step's timer, and the timers that are running.
/// The dish comes from cooking mode on the iPhone, or is tonight's dinner started here (CookStore.swift). With nothing
/// cooking it offers tonight's dinner. The theme's colors (Shared/Look.swift), no art.
struct CookScreen: View {
    @EnvironmentObject var store: CookStore
    @EnvironmentObject var home: HomeStore
    @Environment(\.look) private var look

    var body: some View {
        if let dish = store.dish {
            DishView(dish: dish)
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    if let dinner = home.state.dinner, !dinner.steps.isEmpty {
                        Text(home.word("tonight", "Tonight")).font(.footnote).bold().foregroundStyle(look.soft)
                        Text(dinner.title).font(.title3).foregroundStyle(look.text).fixedSize(horizontal: false, vertical: true)
                        Button(home.word("startCooking", "Start cooking")) { store.startDinner() }
                            .buttonStyle(.borderedProminent)
                            .tint(look.button)
                            .foregroundStyle(.white)
                            .handGestureShortcut(.primaryAction)
                    } else {
                        Text(store.word("idle", "Nothing planned to cook tonight."))
                            .font(.body)
                            .foregroundStyle(look.text)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 4)
            }
        }
    }
}

private struct DishView: View {
    @EnvironmentObject var store: CookStore
    @EnvironmentObject var home: HomeStore
    @Environment(\.look) private var look
    @Environment(\.dismiss) private var dismiss
    let dish: CookDish

    var body: some View {
        let at = store.index(of: dish)
        let step: CookStep? = dish.steps.indices.contains(at) ? dish.steps[at] : nil
        let last = at >= dish.steps.count - 1

        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                if store.dishes.count > 1 {
                    // More than one dish is open: a tap here goes to the next one.
                    Button(action: { store.nextDish() }) {
                        HStack(spacing: 4) {
                            Text(dish.title).font(.footnote).bold().lineLimit(1)
                            Image(systemName: "arrow.triangle.2.circlepath").font(.footnote)
                        }
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(look.mark)
                    .accessibilityLabel(Text(store.word("otherDish", "Next dish")))
                } else {
                    Text(dish.title).font(.footnote).bold().lineLimit(1).foregroundStyle(look.soft)
                }

                TimersView(timers: store.timers, dishes: store.dishes, open: dish.id, step: step?.p, done: store.word("done", "Timer done"))

                if let step = step {
                    Text(count(at + 1, dish.steps.count)).font(.caption2).foregroundStyle(look.soft)
                    if let head = step.head, !head.isEmpty {
                        Text(head).font(.caption2).bold().foregroundStyle(look.soft)
                    }
                    Text(step.text).font(.title3).foregroundStyle(look.text).fixedSize(horizontal: false, vertical: true)
                    if let uses = step.uses, !uses.isEmpty {
                        VStack(alignment: .leading, spacing: 2) {
                            ForEach(uses, id: \.self) { use in
                                Text(use).font(.footnote).fixedSize(horizontal: false, vertical: true)
                            }
                        }
                        .padding(.top, 2)
                        .foregroundStyle(look.soft)
                    }
                    if step.min != nil {
                        Button(step.tl ?? store.word("timer", "Start timer")) { store.startTimer(step, in: dish) }
                            .buttonStyle(.borderedProminent)
                            .tint(look.row)
                            .foregroundStyle(look.text)
                            .padding(.top, 4)
                    }
                    if last {
                        Text(store.word("last", "That is the last step.")).font(.footnote).foregroundStyle(look.soft)
                        Button(home.word("doneCooking", "Done cooking")) {
                            store.close(dish)
                            dismiss()
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(look.row)
                        .foregroundStyle(look.text)
                        .padding(.top, 4)
                    }
                } else {
                    Text(store.word("noSteps", "This recipe has no steps.")).font(.body).foregroundStyle(look.text)
                }
                if let note = store.note {
                    Text(note).font(.footnote).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 4)
        }
        .safeAreaInset(edge: .bottom) {
            HStack(spacing: 6) {
                Button(action: { store.back() }) {
                    Image(systemName: "chevron.left")
                }
                .buttonStyle(.borderedProminent)
                .tint(look.row)
                .foregroundStyle(look.text)
                .frame(width: 52)
                .disabled(at <= 0)
                .accessibilityLabel(Text(store.word("back", "Back")))

                Button(action: { store.next() }) {
                    Text(store.word("next", "Next step")).bold().lineLimit(1).minimumScaleFactor(0.7)
                }
                .buttonStyle(.borderedProminent)
                .tint(look.button)
                .foregroundStyle(.white)
                .disabled(step == nil || last)
                // Double Tap (pinch thumb and finger twice, Series 9 and later) presses this button.
                .handGestureShortcut(.primaryAction)
            }
            .padding(.horizontal, 2)
            .background(look.page)
        }
    }

    /// "Step 3 of 8", in the words the iPhone sent.
    private func count(_ n: Int, _ total: Int) -> String {
        store.word("stepOf", "Step {n} of {total}")
            .replacingOccurrences(of: "{n}", with: String(n))
            .replacingOccurrences(of: "{total}", with: String(total))
    }
}

/// Every timer that is running, big, soonest first, and four to start. A timer started here runs on the watch and can
/// be stopped here; one from the iPhone is stopped there.
struct TimersScreen: View {
    @EnvironmentObject var store: CookStore
    @EnvironmentObject var home: HomeStore
    @Environment(\.look) private var look

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let now = context.date
            let shown = store.timers.filter { now.timeIntervalSince1970 - $0.ends / 1000 < 60 }
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    if shown.isEmpty {
                        Text(store.word("noTimers", "No timers running."))
                            .font(.body)
                            .foregroundStyle(look.text)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    ForEach(shown) { timer in
                        let end = Date(timeIntervalSince1970: timer.ends / 1000)
                        VStack(alignment: .leading, spacing: 0) {
                            if end > now {
                                Text(timerInterval: now...end, countsDown: true).font(.title.monospacedDigit()).bold().foregroundStyle(look.mark)
                            } else {
                                Text(store.word("done", "Timer done")).font(.title3).bold().foregroundStyle(look.mark)
                            }
                            Text(timer.label).font(.footnote).foregroundStyle(look.soft).lineLimit(2)
                            if store.isOwn(timer) {
                                Button(home.word("stopTimer", "Stop timer")) { store.stop(timer) }
                                    .buttonStyle(.bordered)
                                    .foregroundStyle(look.text)
                            }
                        }
                    }
                    Text(home.word("startOne", "Start one")).font(.footnote).bold().foregroundStyle(look.soft)
                    LazyVGrid(columns: [GridItem(.flexible(), spacing: 4), GridItem(.flexible(), spacing: 4)], spacing: 4) {
                        ForEach([5, 10, 15, 30], id: \.self) { minutes in
                            Button(home.word("minutes", "{n} min").replacingOccurrences(of: "{n}", with: String(minutes))) {
                                store.startTimer(minutes: minutes)
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(look.row)
                            .foregroundStyle(look.text)
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 4)
            }
        }
        .navigationTitle(home.word("timers", "Timers"))
    }
}

/// The timers that are running, counting down, soonest first. One that ended in the last minute says so.
/// The open step's own timer has no name beside it: the step is right below, so its words and number are said once.
private struct TimersView: View {
    @Environment(\.look) private var look
    let timers: [CookTimer]
    let dishes: [CookDish]
    let open: Int
    let step: Int?
    let done: String

    var body: some View {
        if !timers.isEmpty {
            TimelineView(.periodic(from: .now, by: 1)) { context in
                let now = context.date
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(timers.sorted(by: { $0.ends < $1.ends })) { timer in
                        let end = Date(timeIntervalSince1970: timer.ends / 1000)
                        if end > now {
                            HStack(alignment: .firstTextBaseline, spacing: 6) {
                                Text(timerInterval: now...end, countsDown: true)
                                    .font(.body.monospacedDigit()).bold().foregroundStyle(look.mark)
                                    .frame(minWidth: 54, alignment: .leading)
                                if let words = name(timer) {
                                    Text(words).font(.caption2).lineLimit(1).foregroundStyle(look.soft)
                                }
                            }
                        } else if now.timeIntervalSince(end) < 60 {
                            Text(name(timer).map { "\(done): \($0)" } ?? done).font(.caption2).bold().foregroundStyle(look.mark).lineLimit(2)
                        }
                    }
                }
                .padding(.bottom, 2)
            }
        }
    }

    private func name(_ timer: CookTimer) -> String? {
        if let step = step, timer.dish == open, timer.p == step { return nil }
        if dishes.count > 1, let dish = dishes.first(where: { $0.id == timer.dish }) { return "\(dish.title): \(timer.label)" }
        return timer.label
    }
}
