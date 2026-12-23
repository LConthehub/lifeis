import SwiftUI
import WidgetKit

/// The pieces a person can put on a watch face: "What's next" (WatchFace.swift), "Cooking" and "Groceries".
/// A tap on Cooking or Groceries opens the watch app on that page (WatchRoot in Watch/HomeScreens.swift reads the address).
///
/// Both read small copies the watch app keeps in the App Group and never talk to the iPhone:
///   "glance"  what is cooking (Shared/CookGlance.swift), written by Watch/CookStore.swift
///   "face"    its `left` is how many grocery lines are still to buy, written by Watch/HomeStore.swift
/// Names show only if the person's reminders say what each thing is. A count is not a name, so it always shows.
///
/// The names and descriptions the system shows while picking a piece are English only: they cannot come from data.
/// Compiled in the cloud only; not yet tried on a real watch.
@main
struct LifeIsFaces: WidgetBundle {
    var body: some Widget {
        LifeIsFace()
        CookFace()
        GroceryFace()
    }
}

private func shared(_ key: String) -> Data? {
    UserDefaults(suiteName: "group.living.lifeis.app.watch")?.string(forKey: key)?.data(using: .utf8)
}

// ---------- Cooking ----------

/// How long after the last word from the iPhone, or the last timer's end, the piece still says something is cooking: 3 hours.
/// It covers an iPhone that was switched off in the middle of a dish.
private let cookStaleAfter: TimeInterval = 3 * 60 * 60

struct CookEntry: TimelineEntry {
    let date: Date
    let glance: CookGlance

    var idle: Bool { glance.isEmpty(at: date) && !glance.timerDone(at: date) }
}

struct CookProvider: TimelineProvider {
    private func load() -> CookGlance {
        guard let data = shared("glance"), let glance = try? JSONDecoder().decode(CookGlance.self, from: data) else { return .nothing }
        return glance
    }

    private func over(_ glance: CookGlance) -> Date {
        let made = Date(timeIntervalSince1970: glance.at / 1000)
        return max(made, glance.timers.last?.end ?? made).addingTimeInterval(cookStaleAfter)
    }

    /// The copy as it stands at a moment: nothing once it is too old, and no ended timers after their minute.
    private func entry(_ glance: CookGlance, _ date: Date) -> CookEntry {
        if date >= over(glance) {
            var none = CookGlance.nothing
            none.words = glance.words
            return CookEntry(date: date, glance: none)
        }
        var shown = glance
        shown.timers = glance.timers.filter { $0.end.addingTimeInterval(60) > date }
        return CookEntry(date: date, glance: shown)
    }

    func placeholder(in context: Context) -> CookEntry { CookEntry(date: Date(), glance: .nothing) }

    func getSnapshot(in context: Context, completion: @escaping (CookEntry) -> Void) { completion(entry(load(), Date())) }

    func getTimeline(in context: Context, completion: @escaping (Timeline<CookEntry>) -> Void) {
        let now = Date()
        let glance = load()
        // One now, one as each timer ends, one a minute after that, and one when the copy is too old.
        var moments = [now]
        for timer in glance.timers { moments += [timer.end, timer.end.addingTimeInterval(60)] }
        if glance.at > 0 { moments.append(over(glance)) }
        let ahead = Array(Set(moments.filter { $0 >= now })).sorted()
        completion(Timeline(entries: ahead.map { entry(glance, $0) }, policy: .never))
    }
}

struct CookFaceView: View {
    @Environment(\.widgetFamily) private var family
    let entry: CookEntry

    private var glance: CookGlance { entry.glance }
    private var timer: CookGlanceTimer? { glance.running(at: entry.date) }
    private var done: Bool { glance.timerDone(at: entry.date) }
    private var doneWord: String { glance.word("done", "Timer done") }
    private var idleWord: String { glance.word("notCooking", "Nothing cooking.") }

    private func countDown(_ timer: CookGlanceTimer) -> Text {
        Text(timerInterval: entry.date...timer.end, countsDown: true)
    }

    var body: some View {
        Group {
            switch family {
            case .accessoryInline: inline
            case .accessoryCircular: circular
            case .accessoryCorner: corner
            default: rectangular
            }
        }
        .widgetURL(URL(string: "lifeis-watch://cooking"))
    }

    private var inline: some View {
        Group {
            if entry.idle {
                Text(idleWord)
            } else if let timer = timer {
                Text("\(countDown(timer)) \(glance.line)")
            } else {
                Text(done ? doneWord : glance.line)
            }
        }
    }

    /// The timer if one is running, or how far along the dish is.
    private var circular: some View {
        Group {
            if let timer = timer {
                countDown(timer).font(.headline.monospacedDigit()).multilineTextAlignment(.center).lineLimit(1).minimumScaleFactor(0.5)
            } else if done {
                Image(systemName: "bell.fill").font(.title3).accessibilityLabel(Text(doneWord))
            } else if let step = glance.step, let total = glance.total {
                Gauge(value: Double(step), in: 0...Double(max(total, step, 1))) {
                    Text(glance.line)
                } currentValueLabel: {
                    Text("\(step)/\(total)").minimumScaleFactor(0.5)
                }
                .gaugeStyle(.accessoryCircularCapacity)
                .accessibilityLabel(Text(glance.line))
            } else {
                Image(systemName: "frying.pan").font(.title3).accessibilityLabel(Text(idleWord))
            }
        }
    }

    private var corner: some View {
        Group {
            if let timer = timer {
                countDown(timer).monospacedDigit().minimumScaleFactor(0.5).widgetLabel { Text(glance.line) }
            } else if done {
                Image(systemName: "bell.fill").font(.title3).widgetLabel { Text(doneWord) }
            } else if let step = glance.step, let total = glance.total {
                Text("\(step)/\(total)").widgetLabel { Text(glance.title ?? glance.line) }
            } else {
                Image(systemName: "frying.pan").font(.title3).widgetLabel { Text(idleWord) }
            }
        }
    }

    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 1) {
            if entry.idle {
                Text(idleWord).font(.headline).lineLimit(2)
            } else {
                if let timer = timer {
                    countDown(timer).font(.headline.monospacedDigit()).lineLimit(1)
                } else if done {
                    Text(doneWord).font(.headline).lineLimit(1)
                }
                Text(glance.line).font(timer == nil && !done ? .headline : .body).lineLimit(1)
                if let text = glance.text ?? glance.title {
                    Text(text).font(.caption).lineLimit(timer == nil && !done ? 2 : 1)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct CookFace: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "LifeIsCooking", provider: CookProvider()) { entry in
            CookFaceView(entry: entry).containerBackground(for: .widget) { Color.clear }
        }
        .configurationDisplayName("Cooking")
        .description("Your step, or the timer that ends next.")
        .supportedFamilies([.accessoryCircular, .accessoryCorner, .accessoryRectangular, .accessoryInline])
    }
}

// ---------- Groceries ----------

struct GroceryEntry: TimelineEntry {
    let date: Date
    /// Nil until the iPhone has handed over a list.
    let left: Int?
    let words: [String: String]

    /// "6 to buy", "Nothing to buy." or, with no list yet, "Groceries".
    var line: String {
        guard let left = left else { return words["groceries"] ?? "Groceries" }
        if left == 0 { return words["left0"] ?? "Nothing to buy." }
        return (words["leftN"] ?? "{n} to buy").replacingOccurrences(of: "{n}", with: String(left))
    }
}

struct GroceryProvider: TimelineProvider {
    private func now() -> GroceryEntry {
        let copy = FaceStore.load()
        return GroceryEntry(date: Date(), left: copy.left, words: copy.words)
    }

    func placeholder(in context: Context) -> GroceryEntry { GroceryEntry(date: Date(), left: nil, words: [:]) }

    func getSnapshot(in context: Context, completion: @escaping (GroceryEntry) -> Void) { completion(now()) }

    /// It changes only when the watch app writes a new count, which asks for a new timeline.
    func getTimeline(in context: Context, completion: @escaping (Timeline<GroceryEntry>) -> Void) {
        completion(Timeline(entries: [now()], policy: .never))
    }
}

struct GroceryFaceView: View {
    @Environment(\.widgetFamily) private var family
    let entry: GroceryEntry

    var body: some View {
        Group {
            switch family {
            case .accessoryInline:
                Text(entry.line)
            case .accessoryCircular:
                VStack(spacing: 0) {
                    Image(systemName: "cart").font(.caption)
                    if let left = entry.left { Text(String(left)).font(.headline).minimumScaleFactor(0.6) }
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text(entry.line))
            case .accessoryCorner:
                Image(systemName: "cart").font(.title3).widgetLabel { Text(entry.line) }
            default:
                VStack(alignment: .leading, spacing: 1) {
                    if entry.left != nil { Text(entry.words["groceries"] ?? "Groceries").font(.caption).lineLimit(1) }
                    Text(entry.line).font(.headline).lineLimit(2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .widgetURL(URL(string: "lifeis-watch://groceries"))
    }
}

struct GroceryFace: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "LifeIsGroceries", provider: GroceryProvider()) { entry in
            GroceryFaceView(entry: entry).containerBackground(for: .widget) { Color.clear }
        }
        .configurationDisplayName("Groceries")
        .description("How many things are left to buy.")
        .supportedFamilies([.accessoryCircular, .accessoryCorner, .accessoryRectangular, .accessoryInline])
    }
}
