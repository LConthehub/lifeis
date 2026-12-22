import Foundation
import SwiftUI
import WatchConnectivity
import UserNotifications
import WatchKit
import WidgetKit

/// What the iPhone hands the watch while cooking mode is open there: the open dishes, each with its steps, the
/// running timers, and the few words the buttons show (in the app's language). Made by
/// frontend/src/device/watchCook.js. The watch keeps none of it once cooking ends, except timers still running.

struct CookStep: Codable, Equatable, Identifiable {
    /// Where the step is in the recipe (the number the iPhone knows it by).
    let p: Int
    let text: String
    /// The heading the step is under, if the recipe has headings.
    let head: String?
    /// What the step uses: "Butter: 4 tbsp in the recipe".
    let uses: [String]?
    /// The minutes the step's words name, if any.
    let min: Int?
    /// The words for its timer button: "Start 12 min timer".
    let tl: String?
    var id: Int { p }
}

struct CookDish: Codable, Equatable, Identifiable {
    let id: Int
    let title: String
    /// The open step (a `p`).
    var step: Int
    /// The steps that are checked off.
    var cs: [Int]
    /// When this place was made, in milliseconds. The newer place wins, on the watch and on the iPhone.
    var at: Double
    let steps: [CookStep]
}

struct CookTimer: Codable, Equatable, Identifiable {
    let id: String
    let label: String
    let dish: Int?
    /// The step it was started from (a step's `p`), when that is known.
    var p: Int?
    /// When it ends, in milliseconds since 1970.
    let ends: Double
}

struct CookState: Codable, Equatable {
    var at: Double
    var active: Int?
    var dishes: [CookDish]
    var timers: [CookTimer]
    var words: [String: String]?
    /// Whether names may show on the watch face. Optional, so an older picture still decodes; missing means no.
    var names: Bool?
    /// The colors of the theme on the iPhone (Shared/Look.swift).
    var colors: LookColors?

    static let empty = CookState(at: 0, active: nil, dishes: [], timers: [], words: nil, names: nil)
}

final class CookStore: NSObject, ObservableObject, WCSessionDelegate, UNUserNotificationCenterDelegate {
    @Published var state = CookState.empty
    /// The dish on the watch's screen.
    @Published var shown: Int?
    /// A short line for the person, such as why a timer did not start.
    @Published var note: String?

    private var askedToNotify = false

    /// The grocery list and today's meals (HomeStore.swift). It shares this store's link to the iPhone.
    let home = HomeStore()

    override init() {
        super.init()
        UNUserNotificationCenter.current().delegate = self
        if WCSession.isSupported() {
            let session = WCSession.default
            session.delegate = self
            session.activate()
        }
    }

    // ---------- words ----------

    /// A word or sentence in the app's language, as the iPhone sent it, or the English one.
    func word(_ key: String, _ english: String) -> String {
        state.words?[key] ?? english
    }

    // ---------- the dish and step showing ----------

    var dish: CookDish? {
        state.dishes.first(where: { $0.id == shown }) ?? state.dishes.first
    }

    var timerRunning: Bool {
        let now = Date().timeIntervalSince1970 * 1000
        return state.timers.contains(where: { $0.ends > now })
    }

    func index(of dish: CookDish) -> Int {
        dish.steps.firstIndex(where: { $0.p == dish.step }) ?? 0
    }

    func next() {
        guard var dish = dish else { return }
        let at = index(of: dish)
        guard at < dish.steps.count - 1 else { return }
        let here = dish.steps[at].p
        if !dish.cs.contains(here) { dish.cs.append(here); dish.cs.sort() }
        dish.step = dish.steps[at + 1].p
        keep(dish)
    }

    func back() {
        guard var dish = dish else { return }
        let at = index(of: dish)
        guard at > 0 else { return }
        let to = dish.steps[at - 1].p
        dish.cs.removeAll(where: { $0 == to })
        dish.step = to
        keep(dish)
    }

    /// The next dish that is open, when there is more than one.
    func nextDish() {
        guard state.dishes.count > 1, let now = dish, let at = state.dishes.firstIndex(where: { $0.id == now.id }) else { return }
        shown = state.dishes[(at + 1) % state.dishes.count].id
        writeGlance(at: Date().timeIntervalSince1970 * 1000)
        WKInterfaceDevice.current().play(.click)
    }

    private func keep(_ changed: CookDish) {
        var dish = changed
        dish.at = max(Date().timeIntervalSince1970 * 1000, changed.at + 1)
        if let i = state.dishes.firstIndex(where: { $0.id == dish.id }) { state.dishes[i] = dish }
        note = nil
        WKInterfaceDevice.current().play(.click)
        send(place: dish)
        writeGlance(at: dish.at)
    }

    // ---------- the "Cooking" piece on the watch face ----------

    /// Keeps the few words the piece shows (Shared/CookGlance.swift) in the App Group, and asks for it to be drawn again.
    private func writeGlance(at made: Double? = nil) {
        var picture = state
        picture.active = shown ?? state.active
        guard let data = try? JSONEncoder().encode(picture), var glance = CookGlance.make(from: data) else { return }
        if let made = made { glance.at = max(glance.at, made) }
        keep(glance)
    }

    private func keep(_ glance: CookGlance) {
        guard let defaults = UserDefaults(suiteName: "group.living.lifeis.app.watch") else { return }
        guard let data = try? JSONEncoder().encode(glance), let text = String(data: data, encoding: .utf8) else { return }
        defaults.set(text, forKey: "glance")
        WidgetCenter.shared.reloadTimelines(ofKind: "LifeIsCooking")
    }

    /// The iPhone wakes the watch with this when the watch app is not open (LifeIsWatch.swift, tellFace).
    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
        guard let data = (userInfo["glance"] as? String)?.data(using: .utf8),
              let glance = try? JSONDecoder().decode(CookGlance.self, from: data) else { return }
        DispatchQueue.main.async {
            // One that arrives late, after something newer was written here, is dropped.
            if let old = UserDefaults(suiteName: "group.living.lifeis.app.watch")?.string(forKey: "glance")?.data(using: .utf8),
               let before = try? JSONDecoder().decode(CookGlance.self, from: old), glance.at < before.at { return }
            self.keep(glance)
        }
    }

    // ---------- to the iPhone ----------

    private func send(place dish: CookDish) {
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        guard session.activationState == .activated else { return }
        let message: [String: Any] = ["kind": "place", "id": dish.id, "step": dish.step, "cs": dish.cs, "at": dish.at]
        // The newest place also waits for the iPhone app, in case it is not listening right now.
        try? session.updateApplicationContext(["place": message])
        if session.isReachable { session.sendMessage(message, replyHandler: nil, errorHandler: nil) }
    }

    /// Asks the iPhone to start the timer a step names. The timers belong to the iPhone, so it has to be in reach.
    func startTimer(_ step: CookStep, in dish: CookDish) {
        guard let minutes = step.min, WCSession.isSupported() else { return }
        let session = WCSession.default
        guard session.activationState == .activated, session.isReachable else {
            note = word("open", "Open Life Is on your iPhone to start a timer.")
            return
        }
        note = nil
        WKInterfaceDevice.current().play(.start)
        session.sendMessage(["kind": "timer", "id": dish.id, "p": step.p, "minutes": minutes], replyHandler: nil, errorHandler: { [weak self] _ in
            DispatchQueue.main.async { self?.note = self?.word("open", "Open Life Is on your iPhone to start a timer.") }
        })
    }

    // ---------- from the iPhone ----------

    private func take(_ text: String) {
        guard let data = text.data(using: .utf8), var new = try? JSONDecoder().decode(CookState.self, from: data) else { return }
        guard new.at >= state.at else { return }   // an older picture that arrived late
        // A step moved here that the iPhone has not heard of yet stays, and is sent again.
        var again: [CookDish] = []
        for i in new.dishes.indices {
            if let mine = state.dishes.first(where: { $0.id == new.dishes[i].id }), mine.at > new.dishes[i].at {
                new.dishes[i].step = mine.step
                new.dishes[i].cs = mine.cs
                new.dishes[i].at = mine.at
                again.append(new.dishes[i])
            }
        }
        let timersBefore = state.timers
        let activeBefore = state.active
        state = new
        // The watch shows the dish the iPhone shows, until the person picks another here.
        if shown == nil || !new.dishes.contains(where: { $0.id == shown }) || new.active != activeBefore {
            shown = new.active ?? new.dishes.first?.id
        }
        if new.dishes.isEmpty { note = nil }
        if timersBefore != new.timers { schedule() }
        writeGlance(at: again.map { $0.at }.max())
        for dish in again { send(place: dish) }
    }

    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        let kept = session.receivedApplicationContext["cook"] as? String
        let keptHome = session.receivedApplicationContext["home"] as? String
        DispatchQueue.main.async {
            if let kept = kept { self.take(kept) }
            if let keptHome = keptHome { self.home.take(keptHome) }
            self.home.linkIsUp()
        }
    }

    func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        let text = applicationContext["cook"] as? String
        let homeText = applicationContext["home"] as? String
        DispatchQueue.main.async {
            if let text = text { self.take(text) }
            if let homeText = homeText { self.home.take(homeText) }
        }
    }

    func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        let text = message["cook"] as? String
        let homeText = message["home"] as? String
        DispatchQueue.main.async {
            if let text = text { self.take(text) }
            if let homeText = homeText { self.home.take(homeText) }
        }
    }

    // ---------- a tap on the wrist when a timer ends ----------

    private func schedule() {
        let center = UNUserNotificationCenter.current()
        let timers = state.timers
        let dishes = state.dishes
        let done = word("done", "Timer done")
        let add = {
            center.removeAllPendingNotificationRequests()
            let now = Date().timeIntervalSince1970 * 1000
            for timer in timers where timer.ends > now + 1000 {
                let content = UNMutableNotificationContent()
                content.title = done
                let dish = dishes.first(where: { $0.id == timer.dish })?.title
                content.body = dish != nil ? "\(dish!): \(timer.label)" : timer.label
                content.sound = .default
                let trigger = UNTimeIntervalNotificationTrigger(timeInterval: (timer.ends - now) / 1000, repeats: false)
                center.add(UNNotificationRequest(identifier: "timer-\(timer.id)", content: content, trigger: trigger))
            }
        }
        if timers.isEmpty || askedToNotify { add(); return }
        askedToNotify = true
        center.requestAuthorization(options: [.alert, .sound]) { _, _ in add() }
    }

    /// A timer that ends while the watch app is showing still taps the wrist and shows its notice.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .sound, .list])
    }
}
