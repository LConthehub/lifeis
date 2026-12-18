import Foundation
import SwiftUI
import WatchConnectivity
import WatchKit

/// What the iPhone hands the watch besides cooking: the grocery list and today's planned meals, with the words the
/// watch shows (in the app's language). Made by frontend/src/device/watchHome.js from what Life Is already shows
/// this person. The watch keeps only the last picture, in memory, and sends checks and added lines back to the iPhone.

struct HomeLine: Codable, Equatable, Identifiable {
    let id: Int
    var text: String
    var done: Bool
    /// The aisle the line is under, if the iPhone sent one.
    let group: String?
}

struct HomeMeal: Codable, Equatable, Identifiable {
    /// "Dinner", or the person's own name for the meal.
    let label: String
    let title: String
    var id: String { label + "|" + title }
}

/// A pantry food, by name only, for "We're out of it". Older pictures do not have these.
struct HomePantry: Codable, Equatable, Identifiable {
    let id: Int
    let name: String
    /// True when the iPhone says the food is already on the grocery list.
    let onList: Bool?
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

    static let empty = HomeState(at: 0, groceries: [], today: [], words: nil, pantry: nil, projects: nil, who: nil)
}

/// A group of grocery lines under one heading (the heading is nil when the iPhone sent no aisles).
struct HomeGroup: Identifiable {
    let name: String?
    let lines: [HomeLine]
    var id: String { name ?? "" }
}

/// A check made here that the iPhone has not shown back yet.
private struct LocalCheck {
    var done: Bool
    var at: Double
}

final class HomeStore: ObservableObject {
    @Published var state = HomeState.empty
    /// A short line for the person, such as "Saved. Your iPhone gets it when Life Is opens."
    @Published var note: String?

    private var checks: [Int: LocalCheck] = [:]
    /// Pantry foods tapped here (id -> time) that the iPhone has not shown as on the list yet.
    private var outOf: [Int: Double] = [:]
    /// Project steps checked here (id -> time) that the iPhone has not shown as done yet.
    private var stepMarks: [Int: Double] = [:]
    /// Things to send that could not be queued yet because the link was not up.
    private var unsent: [[String: Any]] = []

    func word(_ key: String, _ english: String) -> String {
        state.words?[key] ?? english
    }

    private func nowMs() -> Double {
        Date().timeIntervalSince1970 * 1000
    }

    // ---------- what is shown ----------

    /// The lines as shown: the iPhone's picture, with checks made here that it has not confirmed yet.
    var lines: [HomeLine] {
        state.groceries.map { line in
            var shown = line
            if let mine = checks[line.id] { shown.done = mine.done }
            return shown
        }
    }

    /// Lines still to buy, in groups the way the iPhone sent them (aisles in the order they first appear).
    var open: [HomeGroup] {
        let left = lines.filter { !$0.done }
        var names: [String?] = []
        for line in left where !names.contains(where: { $0 == line.group }) {
            names.append(line.group)
        }
        return names.map { name in HomeGroup(name: name, lines: left.filter { $0.group == name }) }
    }

    var checked: [HomeLine] {
        lines.filter { $0.done }
    }

    // ---------- from the iPhone ----------

    func take(_ text: String) {
        guard let data = text.data(using: .utf8), let new = try? JSONDecoder().decode(HomeState.self, from: data) else { return }
        guard new.at >= state.at else { return }   // an older picture that arrived late
        // A check the iPhone now shows, or one that is old, no longer needs holding here.
        let now = nowMs()
        // Another person is signed in on the iPhone now: nothing held here belongs to them.
        if new.who != state.who {
            checks = [:]
            outOf = [:]
            stepMarks = [:]
        }
        // Any picture made after the mark (with a little allowance) already knows about it, so the mark is let go.
        // Ten minutes is only the backstop.
        for (id, mine) in checks {
            let seen = new.groceries.first(where: { $0.id == id })
            if seen == nil || seen?.done == mine.done || new.at > mine.at + 3000 || now - mine.at > 600_000 {
                checks[id] = nil
            }
        }
        for (id, at) in outOf {
            let seen = new.pantry?.first(where: { $0.id == id })
            if seen == nil || seen?.onList == true || new.at > at + 3000 || now - at > 600_000 {
                outOf[id] = nil
            }
        }
        // A step checked here is let go once the picture no longer lists it (the iPhone did it), or when a picture made
        // after the mark still lists it (the iPhone refused it). Ten minutes is only the backstop.
        for (id, at) in stepMarks {
            let listed = (new.projects ?? []).contains(where: { project in project.steps.contains(where: { $0.id == id }) })
            if !listed || new.at > at + 3000 || now - at > 600_000 {
                stepMarks[id] = nil
            }
        }
        state = new
    }

    // ---------- to the iPhone ----------

    /// Checks a line off, or puts it back. It shows at once and is queued for the iPhone, which keeps it even when
    /// the iPhone app is closed right now.
    func toggle(_ line: HomeLine) {
        let done = !line.done
        let at = nowMs()
        checks[line.id] = LocalCheck(done: done, at: at)
        objectWillChange.send()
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
            if let next = project.steps.first(where: { stepMarks[$0.id] == nil }) {
                shown.append(HomeProject(id: project.id, name: project.name, steps: [next]))
            }
        }
        return shown
    }

    /// Checks a project step off. It shows at once (the next step, if any, takes its place) and is queued for the iPhone.
    func finish(_ project: HomeProject, _ step: HomeStep) {
        guard stepMarks[step.id] == nil else { return }
        let at = nowMs()
        stepMarks[step.id] = at
        objectWillChange.send()
        WKInterfaceDevice.current().play(.click)
        queue(["kind": "projectStep", "project": project.id, "step": step.id, "at": at])
    }

    /// Sends a line the person typed or dictated, to be added to the grocery list.
    func add(_ text: String) {
        let line = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !line.isEmpty else { return }
        WKInterfaceDevice.current().play(.success)
        queue(["kind": "addGrocery", "text": line, "at": nowMs()])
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
