import Foundation
#if os(iOS)
import ActivityKit
#endif

/// What is cooking, in a few words: "Step 3 of 8", the timers that are running and, only if the person lets names show,
/// what each thing is, the dish's name, the step's words and the timers' names. Everything that shows cooking outside
/// cooking mode uses this and nothing else, because other people can see those places:
///
///   - the iPhone's Lock Screen and Dynamic Island, and the watch's Smart Stack (CookingNow/CookingNow.swift)
///   - the "Cooking" piece on a watch face (WatchFace/MoreFaces.swift)
///
/// It is made from the picture the pages hand over (frontend/src/device/watchCook.js), on the iPhone by
/// App/LifeIsWatch.swift and on the watch by Watch/CookStore.swift. This one file is built into all four pieces.
/// The picture carries the person's two choices, `lockNames` for the Lock Screen and Smart Stack and `names` for the watch
/// face; anything but a plain yes leaves the names out here.
struct CookGlanceTimer: Codable, Hashable {
    /// When it ends, in milliseconds since 1970.
    let ends: Double
    /// Missing unless names may show.
    let label: String?

    var end: Date { Date(timeIntervalSince1970: ends / 1000) }
}

struct CookGlance: Codable, Hashable {
    /// When it was made, in milliseconds. The newer one wins.
    var at: Double
    /// Missing unless names may show.
    var title: String?
    /// The open step's words. Missing unless names may show.
    var text: String?
    /// The open step, counted from 1. Missing when no dish is open (a timer can outlast cooking mode).
    var step: Int?
    var total: Int?
    /// Soonest first, three at most.
    var timers: [CookGlanceTimer]
    /// The few words needed, in the app's language.
    var words: [String: String]
    /// The theme's colors, for the Lock Screen and the Smart Stack only (Look.swift). The watch face has its own.
    var colors: LookColors? = nil

    static let nothing = CookGlance(at: 0, title: nil, text: nil, step: nil, total: nil, timers: [], words: [:])

    func word(_ key: String, _ english: String) -> String { words[key] ?? english }

    /// Nothing is cooking and no timer is running.
    func isEmpty(at date: Date) -> Bool { step == nil && running(at: date) == nil }

    /// The timer that ends next, or nil.
    func running(at date: Date) -> CookGlanceTimer? { timers.first(where: { $0.end > date }) }

    /// No timer is running, and one has ended since this was made.
    func timerDone(at date: Date) -> Bool { !timers.isEmpty && running(at: date) == nil }

    /// "Step 3 of 8", or "Cooking" when no dish is open.
    var line: String {
        guard let step = step, let total = total else { return word("cooking", "Cooking") }
        return word("stepOf", "Step {n} of {total}")
            .replacingOccurrences(of: "{n}", with: String(step))
            .replacingOccurrences(of: "{total}", with: String(total))
    }

    /// Whether it says the same as another one, whenever each was made.
    func same(as other: CookGlance) -> Bool {
        var mine = self
        mine.at = other.at
        return mine == other
    }

    // ---------- made from the cooking picture ----------

    /// The parts of the picture this needs (watchCook.js, watchPicture).
    private struct Picture: Decodable {
        struct Step: Decodable { let p: Int; let text: String }
        struct Dish: Decodable { let id: Int; let title: String; let step: Int; let at: Double; let steps: [Step] }
        struct Timer: Decodable { let label: String; let ends: Double }
        let at: Double
        let active: Int?
        let dishes: [Dish]
        let timers: [Timer]
        let words: [String: String]?
        let names: Bool?
        let lockNames: Bool?
        let colors: LookColors?
    }

    /// A step moved on the watch that the pages have not answered yet.
    struct Moved {
        let dish: Int
        let step: Int
        let at: Double
    }

    static func make(from picture: Data, onLock: Bool = false, moved: Moved? = nil, now: Date = Date()) -> CookGlance? {
        guard let all = try? JSONDecoder().decode(Picture.self, from: picture) else { return nil }
        var open = all.dishes.first(where: { $0.id == all.active }) ?? all.dishes.first
        var place = open?.step
        var made = all.at
        // A move counts only when it is newer than the place in the picture, the rule used everywhere else.
        if let moved = moved, let dish = all.dishes.first(where: { $0.id == moved.dish }),
           moved.at > dish.at, dish.steps.contains(where: { $0.p == moved.step }) {
            open = dish
            place = moved.step
            made = max(made, moved.at)
        }
        let names = (onLock ? all.lockNames : all.names) == true
        let at = open?.steps.firstIndex(where: { $0.p == place }) ?? 0
        let step = open.flatMap { $0.steps.indices.contains(at) ? $0.steps[at] : nil }
        var words: [String: String] = [:]
        for key in ["stepOf", "cooking", "notCooking", "done"] {
            if let one = all.words?[key] { words[key] = one }
        }
        // One that ended in the last minute stays, so "Timer done" has a moment to be seen.
        let since = now.timeIntervalSince1970 * 1000 - 60_000
        return CookGlance(
            at: made,
            title: names ? open.map { cut($0.title, 60) } : nil,
            text: names ? step.map { cut($0.text, 160) } : nil,
            step: step == nil ? nil : at + 1,
            total: step == nil ? nil : open?.steps.count,
            timers: all.timers.filter { $0.ends > since }.sorted { $0.ends < $1.ends }.prefix(3)
                .map { CookGlanceTimer(ends: $0.ends, label: names ? cut($0.label, 40) : nil) },
            words: words,
            colors: onLock ? all.colors : nil
        )
    }

    private static func cut(_ words: String, _ most: Int) -> String {
        words.count > most ? String(words.prefix(most - 1)) + "\u{2026}" : words
    }
}

#if os(iOS)
/// What Apple calls a Live Activity. All of it changes as the person cooks, so nothing is fixed at the start.
@available(iOS 16.2, *)
struct CookingAttributes: ActivityAttributes {
    typealias ContentState = CookGlance
}
#endif
