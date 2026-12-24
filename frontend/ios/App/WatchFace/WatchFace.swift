import SwiftUI
import WidgetKit

/// The one Life Is piece for the Apple Watch face (a complication). It changes with what is open, and a tap opens that page:
///
///   a store trip   how many are left to buy
///   a project      the step it is on
///   cooking        the step, or the timer that ends next
///   nothing open   the next thing on the person's day, or tonight's dinner
///
/// It reads two small copies the watch app keeps in the App Group "group.living.lifeis.app.watch": "face" (written by
/// Watch/HomeStore.swift) and "glance" (what is cooking, Shared/CookGlance.swift, written by Watch/CookStore.swift). It
/// never talks to the iPhone, the network or the database.
///
/// A watch face is seen by other people, so the copies say whether names may show. Without the person's yes there are no
/// event titles, dinner, dish, store or project names: only times, counts and step numbers.
///
/// The words come in the copies, in the app's language, with English here for any that are missing. The two strings the
/// system shows while picking the piece are English only: a widget's name cannot come from data.
///
/// Compiled in the cloud only; not yet tried on a real watch.
@main
struct LifeIsFaces: WidgetBundle {
    var body: some Widget {
        LifeIsFace()
    }
}

/// The shape the watch app writes (Watch/HomeStore.swift has the same definitions: keep them alike).
struct FaceItem: Codable {
    let at: Double
    let text: String?
}

struct FaceCopy: Codable {
    var at: Double
    var faceWords: String
    var next: [FaceItem]
    var dinner: String?
    var day: String?
    /// How many grocery lines are still to buy. Missing until there is a list.
    var left: Int?
    var words: [String: String]
    /// What is open on top in the watch app: "shop", "cook" or "fix". Missing when nothing is.
    var open: String? = nil
    var openAt: Double? = nil
    /// The store, or the project's name. Only when names may show.
    var openName: String? = nil
    var step: Int? = nil
    var total: Int? = nil

    static let empty = FaceCopy(at: 0, faceWords: "counts", next: [], dinner: nil, day: nil, left: nil, words: [:])
}

enum FaceStore {
    static func load() -> FaceCopy {
        guard let defaults = UserDefaults(suiteName: "group.living.lifeis.app.watch"),
              let text = defaults.string(forKey: "face"),
              let data = text.data(using: .utf8),
              let copy = try? JSONDecoder().decode(FaceCopy.self, from: data) else {
            return FaceCopy.empty
        }
        return copy
    }
}

/// One thing ahead, with its time as a Date.
struct FaceThing {
    let date: Date
    let text: String?
}

struct FaceEntry: TimelineEntry {
    let date: Date
    let names: Bool
    /// Only the things still ahead of `date`, soonest first.
    let things: [FaceThing]
    let dinner: String?
    let words: [String: String]
    let face: FaceCopy
    let glance: CookGlance

    func word(_ key: String, _ english: String) -> String {
        words[key] ?? english
    }

    /// "1 more ahead", "3 more ahead", or nil when nothing follows the first thing.
    var moreText: String? {
        let others = things.count - 1
        if others <= 0 { return nil }
        if others == 1 { return word("more1", "1 more ahead") }
        return word("moreN", "{n} more ahead").replacingOccurrences(of: "{n}", with: String(others))
    }

    var dinnerText: String? {
        guard names, let title = dinner, !title.isEmpty else { return nil }
        return word("dinner", "Dinner") + ": " + title
    }

    var cooking: Bool { !glance.isEmpty(at: date) || glance.timerDone(at: date) }

    /// What the piece is about. A trip or a project left open for 12 hours is taken to be over.
    var showing: String {
        let fresh = date.timeIntervalSince1970 * 1000 - (face.openAt ?? 0) < openFor
        if fresh, face.open == "shop" || face.open == "fix" { return face.open ?? "next" }
        return cooking ? "cook" : "next"
    }

    var address: URL? {
        switch showing {
        case "shop": return URL(string: "lifeis-watch://shop")
        case "fix": return URL(string: "lifeis-watch://project")
        // With no dish open there is only a timer.
        case "cook": return URL(string: glance.step == nil ? "lifeis-watch://timers" : "lifeis-watch://cook")
        default: return URL(string: "lifeis-watch://home")
        }
    }

    var leftText: String {
        let left = face.left ?? 0
        if left == 0 { return word("left0", "Nothing to buy.") }
        return word("leftN", "{n} to buy").replacingOccurrences(of: "{n}", with: String(left))
    }

    var projectStep: String {
        guard let step = face.step, let total = face.total else { return word("repair", "Project") }
        return word("stepOf", "Step {n} of {total}")
            .replacingOccurrences(of: "{n}", with: String(step))
            .replacingOccurrences(of: "{total}", with: String(total))
    }
}

/// How long a trip or a project stays on the face with nothing done, in milliseconds: 12 hours.
private let openFor: Double = 12 * 60 * 60 * 1000

/// How long after the last word from the iPhone, or the last timer's end, the piece still says something is cooking: 3 hours.
/// It covers an iPhone that was switched off in the middle of a dish.
private let cookStaleAfter: TimeInterval = 3 * 60 * 60

private func loadGlance() -> CookGlance {
    guard let text = UserDefaults(suiteName: "group.living.lifeis.app.watch")?.string(forKey: "glance"),
          let data = text.data(using: .utf8),
          let glance = try? JSONDecoder().decode(CookGlance.self, from: data) else { return .nothing }
    return glance
}

private func cookOver(_ glance: CookGlance) -> Date {
    let made = Date(timeIntervalSince1970: glance.at / 1000)
    return max(made, glance.timers.last?.end ?? made).addingTimeInterval(cookStaleAfter)
}

/// What is cooking as it stands at a moment: nothing once it is too old, and no ended timers after their minute.
private func cookingAt(_ glance: CookGlance, _ date: Date) -> CookGlance {
    if date >= cookOver(glance) {
        var none = CookGlance.nothing
        none.words = glance.words
        return none
    }
    var shown = glance
    shown.timers = glance.timers.filter { $0.end.addingTimeInterval(60) > date }
    return shown
}

/// How old the copy may be before the face shows counts only (no titles, no dinner), in milliseconds: 3 hours.
private let faceStaleAfter: Double = 3 * 60 * 60 * 1000

/// The date as "2026-12-18" on the watch's own calendar, to compare with the day the copy was made for.
private func dayText(_ date: Date) -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.calendar = Calendar.current
    formatter.timeZone = TimeZone.current
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter.string(from: date)
}

private func entryFor(_ copy: FaceCopy, _ glance: CookGlance, at date: Date) -> FaceEntry {
    // The rules are applied for the entry's own time, not only for now: a copy that is 3 hours old by then shows counts only,
    // and the dinner shows only on the day the copy was made for.
    let age = date.timeIntervalSince1970 * 1000 - copy.at
    let fresh = copy.at > 0 && age <= faceStaleAfter
    let names = copy.faceWords == "names" && fresh
    let sameDay = copy.day != nil && copy.day == dayText(date)
    let ahead = copy.next
        .map { FaceThing(date: Date(timeIntervalSince1970: $0.at / 1000), text: names ? $0.text : nil) }
        .filter { $0.date > date }
        .sorted { $0.date < $1.date }
    return FaceEntry(date: date, names: names, things: ahead, dinner: (names && sameDay) ? copy.dinner : nil,
                     words: glance.words.merging(copy.words) { _, newer in newer }, face: copy, glance: cookingAt(glance, date))
}

struct FaceProvider: TimelineProvider {
    func placeholder(in context: Context) -> FaceEntry {
        FaceEntry(date: Date(), names: false, things: [], dinner: nil, words: [:], face: .empty, glance: .nothing)
    }

    func getSnapshot(in context: Context, completion: @escaping (FaceEntry) -> Void) {
        completion(entryFor(FaceStore.load(), loadGlance(), at: Date()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<FaceEntry>) -> Void) {
        let now = Date()
        let copy = FaceStore.load()
        let glance = loadGlance()
        // One entry now, and one at each thing's time, so a thing that has passed drops off without the phone.
        var moments = [now]
        for item in copy.next {
            let moment = Date(timeIntervalSince1970: item.at / 1000)
            if moment > now && !moments.contains(moment) { moments.append(moment) }
        }
        let hour = now.addingTimeInterval(3600)
        let midnight = Calendar.current.nextDate(after: now, matching: DateComponents(hour: 0, minute: 0), matchingPolicy: .nextTime) ?? hour
        // Also one entry when the copy turns 3 hours old (titles and dinner go) and one at midnight (the dinner is for another day).
        if copy.at > 0 {
            let staleAt = Date(timeIntervalSince1970: (copy.at + faceStaleAfter) / 1000)
            if staleAt > now && !moments.contains(staleAt) { moments.append(staleAt) }
        }
        if midnight > now && !moments.contains(midnight) { moments.append(midnight) }
        // And as each cooking timer ends, a minute after, when the cooking is too old, and when a trip or project is.
        var more = glance.timers.flatMap { [$0.end, $0.end.addingTimeInterval(60)] }
        if glance.at > 0 { more.append(cookOver(glance)) }
        if let openAt = copy.openAt { more.append(Date(timeIntervalSince1970: (openAt + openFor) / 1000)) }
        for moment in more where moment > now && !moments.contains(moment) { moments.append(moment) }
        moments.sort()
        let entries = moments.prefix(20).map { entryFor(copy, glance, at: $0) }
        // Look again at the next midnight or in an hour, whichever is sooner.
        completion(Timeline(entries: Array(entries), policy: .after(min(hour, midnight))))
    }
}

/// The time on the watch's own clock settings, such as "2:30 PM" or "14:30".
private func clock(_ date: Date) -> String {
    date.formatted(date: .omitted, time: .shortened)
}

/// The same, with "Tomorrow" in front when it is not on the entry's day.
private func clockWithDay(_ thing: FaceThing, _ entry: FaceEntry) -> String {
    if Calendar.current.isDate(thing.date, inSameDayAs: entry.date) { return clock(thing.date) }
    return entry.word("tomorrow", "Tomorrow") + " " + clock(thing.date)
}

/// A time cut at its space, for two lines: ["2:30", "PM"], or ["14:30"].
private func clockParts(_ date: Date) -> [String] {
    clock(date).split(whereSeparator: { $0.isWhitespace }).map { String($0) }
}

struct FaceView: View {
    @Environment(\.widgetFamily) private var family
    let entry: FaceEntry

    private var glance: CookGlance { entry.glance }
    private var timer: CookGlanceTimer? { glance.running(at: entry.date) }
    private var done: Bool { glance.timerDone(at: entry.date) }
    private var doneWord: String { entry.word("done", "Timer done") }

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
        .widgetURL(entry.address)
    }

    // ---------- the wide one ----------

    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 1) {
            switch entry.showing {
            case "shop":
                Text(entry.word("shopping", "Shopping")).font(.caption).lineLimit(1)
                Text(entry.leftText).font(.headline).lineLimit(1)
                if let store = entry.face.openName { Text(store).font(.caption).lineLimit(1) }
            case "fix":
                Text(entry.word("repair", "Project")).font(.caption).lineLimit(1)
                Text(entry.projectStep).font(.headline).lineLimit(1)
                if let name = entry.face.openName { Text(name).font(.caption).lineLimit(1) }
            case "cook":
                if let timer = timer {
                    countDown(timer).font(.headline.monospacedDigit()).lineLimit(1)
                } else if done {
                    Text(doneWord).font(.headline).lineLimit(1)
                }
                Text(glance.line).font(timer == nil && !done ? .headline : .body).lineLimit(1)
                if let text = glance.text ?? glance.title {
                    Text(text).font(.caption).lineLimit(timer == nil && !done ? 2 : 1)
                }
            default:
                ahead
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private var ahead: some View {
        if let first = entry.things.first {
            Text(clockWithDay(first, entry)).font(.headline).lineLimit(1)
            if entry.names, let title = first.text, !title.isEmpty {
                Text(title).font(.body).lineLimit(1)
                if let dinner = entry.dinnerText { Text(dinner).font(.caption).lineLimit(1) }
            } else if let more = entry.moreText {
                Text(more).font(.body).lineLimit(1)
            }
        } else if let dinner = entry.dinnerText {
            Text(dinner).font(.headline).lineLimit(2)
        } else {
            Text(entry.word("nothingNext", "Nothing coming up.")).font(.headline).lineLimit(2)
        }
    }

    // ---------- one line ----------

    private var inline: some View {
        Group {
            switch entry.showing {
            case "shop":
                Text(entry.face.openName.map { "\(entry.leftText), \($0)" } ?? entry.leftText)
            case "fix":
                Text(entry.projectStep)
            case "cook":
                if let timer = timer {
                    Text("\(countDown(timer)) \(glance.line)")
                } else {
                    Text(done ? doneWord : glance.line)
                }
            default:
                if let first = entry.things.first {
                    if entry.names, let title = first.text, !title.isEmpty {
                        Text(clock(first.date) + " " + title)
                    } else {
                        Text(clock(first.date))
                    }
                } else {
                    Text(entry.dinnerText ?? entry.word("nothingNext", "Nothing coming up."))
                }
            }
        }
    }

    // ---------- the round one ----------

    private var circular: some View {
        Group {
            switch entry.showing {
            case "shop":
                VStack(spacing: 0) {
                    Image(systemName: "cart").font(.caption)
                    Text(String(entry.face.left ?? 0)).font(.headline).minimumScaleFactor(0.6)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text(entry.leftText))
            case "fix":
                VStack(spacing: 0) {
                    Image(systemName: "wrench.and.screwdriver").font(.caption)
                    if let step = entry.face.step, let total = entry.face.total {
                        Text("\(step)/\(total)").font(.headline).minimumScaleFactor(0.6)
                    }
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text(entry.projectStep))
            case "cook":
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
                    Image(systemName: "frying.pan").font(.title3).accessibilityLabel(Text(glance.line))
                }
            default:
                if let first = entry.things.first {
                    let parts = clockParts(first.date)
                    VStack(spacing: 0) {
                        Text(parts.first ?? "").font(.headline)
                        if parts.count > 1 { Text(parts[1]).font(.caption) }
                    }
                } else {
                    Image(systemName: "house").font(.title3).accessibilityLabel(Text("Life Is"))
                }
            }
        }
    }

    // ---------- the corner ----------

    private var corner: some View {
        Group {
            switch entry.showing {
            case "shop":
                Image(systemName: "cart").font(.title3).widgetLabel { Text(entry.leftText) }
            case "fix":
                Image(systemName: "wrench.and.screwdriver").font(.title3).widgetLabel { Text(entry.projectStep) }
            case "cook":
                if let timer = timer {
                    countDown(timer).monospacedDigit().minimumScaleFactor(0.5).widgetLabel { Text(glance.line) }
                } else {
                    Image(systemName: done ? "bell.fill" : "frying.pan").font(.title3).widgetLabel { Text(done ? doneWord : glance.line) }
                }
            default:
                if let first = entry.things.first {
                    let parts = clockParts(first.date)
                    Text(parts.first ?? "").widgetLabel {
                        if entry.names, let title = first.text, !title.isEmpty {
                            Text(title)
                        } else {
                            Text(parts.count > 1 ? parts[1] : clock(first.date))
                        }
                    }
                } else {
                    Image(systemName: "house").font(.title3).widgetLabel { Text(entry.dinnerText ?? "Life Is") }
                }
            }
        }
    }
}

/// Its kind stays "LifeIsNext", from when it was "What's next", so a face that has that one keeps it.
struct LifeIsFace: Widget {
    let kind = "LifeIsNext"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: FaceProvider()) { entry in
            FaceView(entry: entry)
                .containerBackground(for: .widget) {
                    Color.clear
                }
        }
        .configurationDisplayName("Life Is")
        .description("What you have open, or what is next.")
        .supportedFamilies([.accessoryRectangular, .accessoryInline, .accessoryCircular, .accessoryCorner])
    }
}
