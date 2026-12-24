import Foundation
import SwiftUI
import WatchConnectivity
import WatchKit
import WidgetKit

/// What the iPhone hands the watch besides cooking: the grocery list and today's planned meals, with the words the
/// watch shows (in the app's language). Made by frontend/src/device/watchHome.js from what Life Is already shows
/// this person. The watch keeps the last picture in memory and sends checks and added lines back to the iPhone.
///
/// It also keeps on disk what the person has open or has done here that the iPhone has not dealt with yet (`Kept`
/// below), so a store trip, its count, a dinner started here and its timers are still right after watchOS closes this app.
///
/// The one thing it also keeps on disk (the first, since Dec 18, 2026): a small copy for the watch face, written in
/// `take` to the App Group "group.living.lifeis.app.watch" under the key "face" (see FaceCopy below), so the "What's
/// next" piece (the WatchFace target) can show without this app running. It holds only times, the person's own words
/// for the face, and titles ONLY when the iPhone said faceWords is "names". An empty picture (sign-out) writes an empty
/// copy, which clears the face.

struct HomeLine: Codable, Equatable, Identifiable {
    let id: Int
    var text: String
    var done: Bool
    /// The aisle the line is under, if the iPhone sent one.
    let group: String?
    /// The store the line is for, if it has one.
    var store: String? = nil
}

/// A thing and where it is, for Find.
struct HomeThing: Codable, Equatable, Identifiable {
    let id: Int
    let name: String
    var place: String? = nil
}

/// Tonight's recipe with its steps, so it can be started here with the iPhone locked.
struct HomeDinner: Codable, Equatable {
    let id: Int
    let title: String
    let steps: [CookStep]
}

struct HomeMeal: Codable, Equatable, Identifiable {
    /// "Dinner", or the person's own name for the meal.
    let label: String
    let title: String
    var id: String { label + "|" + title }
}

/// A pantry food, by name only, for "Out of it". Older pictures do not have these.
struct HomePantry: Codable, Equatable, Identifiable {
    let id: Int
    let name: String
    /// True when the iPhone says the food is already on the grocery list.
    let onList: Bool?
}

/// One thing still ahead today or tomorrow. `text` is missing when the person keeps titles private on the watch face.
struct HomeNext: Codable, Equatable {
    let at: Double
    let text: String?
}

/// One next step of a project, as the iPhone sent it.
struct HomeStep: Codable, Equatable, Identifiable {
    let id: Int
    let text: String
}

/// An open project with up to three next steps not done, in the order the Projects page keeps them.
struct HomeProject: Codable, Equatable, Identifiable {
    let id: Int
    let name: String
    let steps: [HomeStep]
    /// How many steps are done, and how many there are.
    var done: Int? = nil
    var total: Int? = nil
}

struct HomeState: Codable, Equatable {
    var at: Double
    var groceries: [HomeLine]
    var today: [HomeMeal]
    var words: [String: String]?
    /// Optional, so a picture from an older iPhone app (no pantry) still decodes.
    var pantry: [HomePantry]?
    /// Optional, so a picture from an older iPhone app (no project steps) still decodes.
    var projects: [HomeProject]?
    /// An opaque stamp for the person signed in on the iPhone. It goes back with everything queued here, so the iPhone
    /// can drop what was queued under another person. Optional, so an older picture still decodes.
    var who: String?
    /// What is ahead today and tomorrow, soonest first, for the watch face. Optional, so an older picture still decodes.
    var next: [HomeNext]?
    /// "names" or "counts". Anything but "names" is treated as "counts".
    var faceWords: String?
    /// The day (the iPhone's own date, "2026-12-18") that `today` and the dinner were made for. Optional, so an older picture still decodes.
    var day: String?
    /// The colors of the theme on the iPhone (Shared/Look.swift). Optional, so an older picture still decodes.
    var colors: LookColors?
    /// The time of the newest thing sent from here that the iPhone has dealt with.
    var heard: Double? = nil
    var stores: [String]? = nil
    var things: [HomeThing]? = nil
    var dinner: HomeDinner? = nil
    /// Today's events with their names, for the Today page only. Never written for the watch face.
    var agenda: [HomeNext]? = nil

    static let empty = HomeState(at: 0, groceries: [], today: [], words: nil, pantry: nil, projects: nil, who: nil, next: nil, faceWords: nil, day: nil)
}

/// The copy kept for the watch face. WatchFace/WatchFace.swift reads the same shape (it has its own copy of this
/// definition, so keep the two alike).
struct FaceCopy: Codable {
    var at: Double
    var faceWords: String
    var next: [HomeNext]
    var dinner: String?
    /// The day the dinner is for (the iPhone's date). The face shows the dinner only on that day.
    var day: String?
    /// How many grocery lines are still to buy, for the "Groceries" piece. Missing when nobody is signed in.
    var left: Int?
    var words: [String: String]
    /// What is open on top in the watch app: "shop", "cook" or "fix". Missing when nothing is.
    var open: String? = nil
    var openAt: Double? = nil
    /// The store, or the project's name. Only when names may show.
    var openName: String? = nil
    /// The project's open step and how many there are.
    var step: Int? = nil
    var total: Int? = nil
}

/// A group of grocery lines under one heading (the heading is nil when the iPhone sent no aisles).
struct HomeGroup: Identifiable {
    let name: String?
    let lines: [HomeLine]
    var id: String { name ?? "" }
}

/// A check made here that the iPhone has not dealt with yet.
struct LocalCheck: Codable {
    var done: Bool
    var at: Double
}

/// A line added here that the iPhone has not dealt with yet.
struct LocalAdd: Codable, Identifiable {
    let at: Double
    let text: String
    var id: Double { at }
}

struct LocalStep: Codable {
    let project: Int
    let at: Double
}

/// Where the person is in the dinner started here.
struct LocalDinner: Codable {
    let id: Int
    var step: Int
    var cs: [Int]
    var at: Double
}

/// A timer that runs on the watch itself.
struct LocalTimer: Codable {
    let id: String
    let minutes: Int
    let ends: Double
    var dish: Int? = nil
    var p: Int? = nil
}

/// All that is written to disk, apart from the copies for the watch face. Cleared when another person signs in.
struct Kept: Codable {
    var who: String? = nil
    var checks: [Int: LocalCheck] = [:]
    var adds: [LocalAdd] = []
    var steps: [Int: LocalStep] = [:]
    /// The store of the trip that is open ("" for a trip with no store), and when it was started.
    var trip: String? = nil
    var tripAt: Double = 0
    var project: Int? = nil
    var projectAt: Double = 0
    var cookAt: Double = 0
    var dinner: LocalDinner? = nil
    /// Dishes closed here with "Done cooking": the dish's id and when.
    var closed: [Int: Double] = [:]
    var timers: [LocalTimer] = []
}

/// The one thing on top of Home and on the watch face.
enum OpenNow: String {
    case shop, cook, fix
}

/// A trip or project left open longer than this was most likely finished without saying so.
private let openFor: Double = 12 * 60 * 60 * 1000
private let dayMs: Double = 24 * 60 * 60 * 1000

final class HomeStore: ObservableObject {
    @Published var state = HomeState.empty
    /// A short line for the person, such as "Saved. Your iPhone gets it when Life Is opens."
    @Published var note: String?

    @Published var kept = Kept() {
        didSet { save() }
    }
    /// Pantry foods tapped here (id -> time) that the iPhone has not shown as on the list yet.
    private var outOf: [Int: Double] = [:]
    /// Things to send that could not be queued yet because the link was not up.
    private var unsent: [[String: Any]] = []
    /// Whether a dish is cooking, as CookStore last said.
    private var isCooking = false

    private let defaults = UserDefaults(suiteName: "group.living.lifeis.app.watch")

    init() {
        if let data = defaults?.data(forKey: "kept"), let old = try? JSONDecoder().decode(Kept.self, from: data) { kept = old }
    }

    private func save() {
        if let data = try? JSONEncoder().encode(kept) { defaults?.set(data, forKey: "kept") }
    }

    func word(_ key: String, _ english: String) -> String {
        state.words?[key] ?? english
    }

    private func nowMs() -> Double {
        Date().timeIntervalSince1970 * 1000
    }

    var names: Bool { state.faceWords == "names" }

    // ---------- what is open ----------

    var tripOpen: Bool { kept.trip != nil && nowMs() - kept.tripAt < openFor }

    /// The project opened here, while it still has a step to do.
    var openProject: HomeProject? {
        guard let id = kept.project, nowMs() - kept.projectAt < openFor else { return nil }
        return projectNext.first(where: { $0.id == id })
    }

    /// The one opened last.
    var top: OpenNow? {
        var open: [(OpenNow, Double)] = []
        if tripOpen { open.append((.shop, kept.tripAt)) }
        if openProject != nil { open.append((.fix, kept.projectAt)) }
        if isCooking { open.append((.cook, kept.cookAt)) }
        return open.max(by: { $0.1 < $1.1 })?.0
    }

    /// CookStore says whether anything is cooking, and when a dish was last opened or moved.
    func cooking(_ now: Bool, at: Double = 0) {
        let changed = now != isCooking
        isCooking = now
        let newer = at > kept.cookAt
        if newer { kept.cookAt = at }
        if changed || newer { writeFace() }
    }

    // ---------- the store trip ----------

    func startTrip(_ store: String) {
        let at = nowMs()
        kept.trip = store
        kept.tripAt = at
        WKInterfaceDevice.current().play(.start)
        if !store.isEmpty { queue(["kind": "trip", "store": store, "at": at]) }
        writeFace()
    }

    func endTrip() {
        kept.trip = nil
        note = nil
        WKInterfaceDevice.current().play(.success)
        writeFace()
    }

    // ---------- what is shown ----------

    /// The lines as shown: the iPhone's picture, with checks made here that it has not dealt with yet.
    var lines: [HomeLine] {
        state.groceries.map { line in
            var shown = line
            if let mine = kept.checks[line.id] { shown.done = mine.done }
            return shown
        }
    }

    /// The lines to get at a store: its own and those for no store. With nothing set to that store, the whole list.
    func lines(at store: String) -> [HomeLine] {
        let all = lines
        guard !store.isEmpty, all.contains(where: { $0.store == store }) else { return all }
        return all.filter { $0.store == store || $0.store == nil }
    }

    /// How many are still to buy, at the store of the open trip or in all.
    var left: Int {
        lines(at: tripOpen ? kept.trip ?? "" : "").filter { !$0.done }.count + kept.adds.count
    }

    /// Lines in groups the way the iPhone sent them (aisles in the order they first appear).
    func groups(_ lines: [HomeLine]) -> [HomeGroup] {
        var names: [String?] = []
        for line in lines where !names.contains(where: { $0 == line.group }) {
            names.append(line.group)
        }
        return names.map { name in HomeGroup(name: name, lines: lines.filter { $0.group == name }) }
    }

    // ---------- from the iPhone ----------

    func take(_ text: String) {
        guard let data = text.data(using: .utf8), let new = try? JSONDecoder().decode(HomeState.self, from: data) else { return }
        guard new.at >= state.at else { return }   // an older picture that arrived late
        let now = nowMs()
        var keep = kept
        // Another person is signed in on the iPhone now: nothing held here belongs to them.
        if new.who != keep.who {
            keep = Kept()
            keep.who = new.who
            outOf = [:]
            note = nil
        }
        // What was done here is held until the iPhone says it has dealt with it, however many pictures come first, so
        // the count does not jump back while the iPhone is out of reach. A day is as long as the iPhone trusts it.
        let heard = new.heard ?? 0
        keep.checks = keep.checks.filter { id, mine in
            mine.at > heard && now - mine.at < dayMs && new.groceries.contains(where: { $0.id == id })
        }
        keep.adds = keep.adds.filter { $0.at > heard && now - $0.at < dayMs }
        keep.steps = keep.steps.filter { _, mine in mine.at > heard && now - mine.at < dayMs }
        for (id, at) in outOf {
            let seen = new.pantry?.first(where: { $0.id == id })
            if seen == nil || seen?.onList == true || at <= heard || now - at > 600_000 { outOf[id] = nil }
        }
        state = new
        kept = keep
        writeFace()
    }

    /// Keeps the small copy for the watch face and asks the system to draw the face again.
    func writeFace() {
        guard state.at > 0 else { return }   // nothing from the iPhone since this app opened: the copy on disk stands
        let picture = state
        let names = picture.faceWords == "names"
        var dinner: String?
        if names {
            let label = picture.words?["dinner"] ?? "Dinner"
            dinner = picture.today.first(where: { $0.label == label })?.title
        }
        let keep = ["nothingNext", "dinner", "tomorrow", "more1", "moreN", "groceries", "left0", "leftN", "shopping", "cooking", "repair", "stepOf", "next", "done", "notCooking"]
        var words: [String: String] = [:]
        for key in keep {
            if let one = picture.words?[key] { words[key] = one }
        }
        var face = FaceCopy(
            at: picture.at,
            faceWords: names ? "names" : "counts",
            // Titles never reach the face unless the person chose names.
            next: (picture.next ?? []).map { HomeNext(at: $0.at, text: names ? $0.text : nil) },
            dinner: dinner,
            day: picture.day,
            left: picture.who == nil ? nil : left,
            words: words
        )
        if let open = top {
            face.open = open.rawValue
            switch open {
            case .shop:
                face.openAt = kept.tripAt
                if names, let store = kept.trip, !store.isEmpty { face.openName = store }
            case .cook:
                face.openAt = kept.cookAt
            case .fix:
                face.openAt = kept.projectAt
                if let project = openProject {
                    if names { face.openName = project.name }
                    face.step = stepNumber(project)
                    face.total = project.total
                }
            }
        }
        if let defaults = defaults,
           let data = try? JSONEncoder().encode(face),
           let text = String(data: data, encoding: .utf8) {
            defaults.set(text, forKey: "face")
        }
        WidgetCenter.shared.reloadAllTimelines()
    }

    // ---------- to the iPhone ----------

    /// Checks a line off, or puts it back. It shows at once and is queued for the iPhone, which keeps it even when
    /// the iPhone app is closed right now.
    func toggle(_ line: HomeLine) {
        let done = !line.done
        let at = nowMs()
        kept.checks[line.id] = LocalCheck(done: done, at: at)
        writeFace()   // the count on the watch face follows at once
        WKInterfaceDevice.current().play(.click)
        queue(["kind": "grocery", "id": line.id, "done": done, "at": at])
    }

    /// The pantry foods as shown, with "On the list" for the ones tapped here or already listed.
    var pantryFoods: [HomePantry] {
        (state.pantry ?? []).map { food in
            HomePantry(id: food.id, name: food.name, onList: food.onList == true || outOf[food.id] != nil)
        }
    }

    /// Asks the iPhone to put a pantry food on the grocery list. It shows "On the list" at once and is queued.
    func runOut(_ food: HomePantry) {
        guard food.onList != true, outOf[food.id] == nil else { return }
        let at = nowMs()
        outOf[food.id] = at
        objectWillChange.send()
        WKInterfaceDevice.current().play(.click)
        queue(["kind": "outOf", "id": food.id, "at": at])
    }

    /// Each open project with only its next step not yet checked here. A project with none left drops out.
    var projectNext: [HomeProject] {
        var shown: [HomeProject] = []
        for project in state.projects ?? [] {
            if let next = project.steps.first(where: { kept.steps[$0.id] == nil }) {
                shown.append(HomeProject(id: project.id, name: project.name, steps: [next], done: project.done, total: project.total))
            }
        }
        return shown
    }

    /// Which step the project is on, counted from 1.
    func stepNumber(_ project: HomeProject) -> Int? {
        guard let done = project.done else { return nil }
        return done + kept.steps.values.filter { $0.project == project.id }.count + 1
    }

    /// Opens a project: it sits on top of Home until it is finished or closed.
    func open(_ project: HomeProject) {
        kept.project = project.id
        kept.projectAt = nowMs()
        writeFace()
    }

    func closeProject() {
        kept.project = nil
        writeFace()
    }

    /// Checks a project step off. It shows at once (the next step, if any, takes its place) and is queued for the iPhone.
    func finish(_ project: HomeProject, _ step: HomeStep) {
        guard kept.steps[step.id] == nil else { return }
        let at = nowMs()
        kept.steps[step.id] = LocalStep(project: project.id, at: at)
        writeFace()
        WKInterfaceDevice.current().play(.click)
        queue(["kind": "projectStep", "project": project.id, "step": step.id, "at": at])
    }

    /// Sends a line the person typed or dictated, to be added to the grocery list.
    func add(_ text: String) {
        let line = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !line.isEmpty else { return }
        WKInterfaceDevice.current().play(.success)
        let at = nowMs()
        kept.adds.append(LocalAdd(at: at, text: line))
        writeFace()
        queue(["kind": "addGrocery", "text": line, "at": at])
    }

    private func queue(_ message: [String: Any]) {
        guard WCSession.isSupported() else { return }
        var info = message
        if let who = state.who { info["who"] = who }
        let session = WCSession.default
        if session.activationState == .activated {
            session.transferUserInfo(info)
            note = session.isReachable ? nil : word("waiting", "Saved. Your iPhone gets it when Life Is opens.")
        } else {
            unsent.append(info)
            note = word("waiting", "Saved. Your iPhone gets it when Life Is opens.")
        }
    }

    /// Called when the link to the iPhone comes up: sends what was waiting for it.
    func linkIsUp() {
        guard !unsent.isEmpty, WCSession.isSupported() else { return }
        let session = WCSession.default
        guard session.activationState == .activated else { return }
        for info in unsent { session.transferUserInfo(info) }
        unsent = []
    }
}
