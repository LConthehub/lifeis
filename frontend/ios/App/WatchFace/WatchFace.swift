import SwiftUI
import WidgetKit

/// "What's next" for the Apple Watch face (a complication). It shows the next thing on the person's day, from a small
/// copy the watch app keeps in the App Group "group.living.lifeis.app.watch" under the key "face" (written by
/// Watch/HomeStore.swift each time the iPhone hands the watch a picture). This piece never talks to the iPhone, the
/// network or the database.
///
/// A watch face is seen by other people, so the copy says whether titles may show. Unless faceWords is "names",
/// the copy has no titles at all and this piece shows only a time and a count ("2:30 PM, 3 more ahead").
///
/// The words (Dinner, Tomorrow, "Nothing coming up.", "N more ahead") come in the copy, in the app's language, with
/// English here for any that are missing. The two static strings the system shows when the person picks this piece
/// ("What's next" and "The next thing on your day.") are English only: a widget's name cannot come from data.
///
/// Compiled in the cloud only; not yet tried on a real watch.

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
    /// How many grocery lines are still to buy (GroceryFace in MoreFaces.swift). Missing until there is a list.
    var left: Int?
    var words: [String: String]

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

private func entryFor(_ copy: FaceCopy, at date: Date) -> FaceEntry {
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
    return FaceEntry(date: date, names: names, things: ahead, dinner: (names && sameDay) ? copy.dinner : nil, words: copy.words)
}

struct FaceProvider: TimelineProvider {
    func placeholder(in context: Context) -> FaceEntry {
        FaceEntry(date: Date(), names: false, things: [], dinner: nil, words: [:])
    }

    func getSnapshot(in context: Context, completion: @escaping (FaceEntry) -> Void) {
        completion(entryFor(FaceStore.load(), at: Date()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<FaceEntry>) -> Void) {
        let now = Date()
        let copy = FaceStore.load()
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
        moments.sort()
        let entries = moments.prefix(12).map { entryFor(copy, at: $0) }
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

    var body: some View {
        switch family {
        case .accessoryInline:
            inline
        case .accessoryCircular:
            circular
        case .accessoryCorner:
            corner
        default:
            rectangular
        }
    }

    private var nothing: String {
        entry.word("nothingNext", "Nothing coming up.")
    }

    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 1) {
            if let first = entry.things.first {
                if entry.names, let title = first.text, !title.isEmpty {
                    Text(clockWithDay(first, entry)).font(.headline).lineLimit(1)
                    Text(title).font(.body).lineLimit(1)
                    if entry.things.count > 1, let second = entry.things[1].text, !second.isEmpty {
                        Text(clockWithDay(entry.things[1], entry) + " " + second).font(.caption).lineLimit(1)
                    } else if let dinner = entry.dinnerText {
                        Text(dinner).font(.caption).lineLimit(1)
                    }
                } else {
                    Text(clockWithDay(first, entry)).font(.headline).lineLimit(1)
                    if let more = entry.moreText {
                        Text(more).font(.body).lineLimit(1)
                    }
                }
            } else {
                Text(nothing).font(.headline).lineLimit(2)
                if let dinner = entry.dinnerText {
                    Text(dinner).font(.caption).lineLimit(1)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var inline: some View {
        Group {
            if let first = entry.things.first {
                if entry.names, let title = first.text, !title.isEmpty {
                    Text(clock(first.date) + " " + title)
                } else if let more = entry.moreText {
                    Text(clock(first.date) + ", " + more)
                } else {
                    Text(clock(first.date))
                }
            } else {
                Text(nothing)
            }
        }
    }

    private var circular: some View {
        Group {
            if let first = entry.things.first {
                let parts = clockParts(first.date)
                VStack(spacing: 0) {
                    Text(parts.first ?? "").font(.headline)
                    if parts.count > 1 {
                        Text(parts[1]).font(.caption)
                    }
                }
            } else {
                Text("-").font(.title3)
            }
        }
    }

    private var corner: some View {
        Group {
            if let first = entry.things.first {
                let parts = clockParts(first.date)
                Text(parts.first ?? "")
                    .widgetLabel {
                        if entry.names, let title = first.text, !title.isEmpty {
                            Text(title)
                        } else if let more = entry.moreText {
                            Text(more)
                        } else {
                            Text(parts.count > 1 ? parts[1] : clock(first.date))
                        }
                    }
            } else {
                Text("-")
                    .widgetLabel {
                        Text(nothing)
                    }
            }
        }
    }
}

/// One of the pieces in LifeIsFaces (MoreFaces.swift). Its kind stays "LifeIsNext", so a face that has it keeps it.
struct LifeIsFace: Widget {
    let kind = "LifeIsNext"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: FaceProvider()) { entry in
            FaceView(entry: entry)
                .containerBackground(for: .widget) {
                    Color.clear
                }
        }
        .configurationDisplayName("What's next")
        .description("The next thing on your day.")
        .supportedFamilies([.accessoryRectangular, .accessoryInline, .accessoryCircular, .accessoryCorner])
    }
}
