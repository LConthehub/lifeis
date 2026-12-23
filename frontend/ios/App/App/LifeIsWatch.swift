import Foundation
import Capacitor
import WatchConnectivity
import UIKit

/// The iPhone's side of the cooking remote on the Apple Watch (the watch app is in ../Watch).
/// The pages call it through frontend/src/device/watchCook.js.
///
///   status()          answers { supported, paired, installed, reachable }
///   show({ cook })    hands the watch what cooking mode is showing: the open dishes, their steps and the timers,
///                     as one piece of JSON text. An empty list of dishes clears the watch. With `watch` false nothing goes
///                     to the watch; with `lock` false nothing shows on the iPhone's Lock Screen. Each is a switch in Settings.
///   showHome({ home }) hands the watch the grocery list and today's meals (JSON text, see watchHome.js). The last
///                     cook and home texts are both kept and always sent together.
///   event "fromWatch" what the person did on the watch: { kind: "place", id, step, cs, at } after Next step or
///                     Back, or { kind: "timer", id, p, minutes } to start a step's timer, or { kind: "grocery",
///                     id, done, at } for a check, or { kind: "addGrocery", text, at } for a new line (both queued).
///
/// Each cooking picture is also boiled down to a few words (../Shared/CookGlance.swift) for the places other people can
/// see: the iPhone's Lock Screen (LifeIsCooking.swift) and the "Cooking" piece on the watch face.
///
/// Nothing goes anywhere but the person's own watch, over Apple's link between the two (WatchConnectivity). What is on
/// the Lock Screen, Apple may also show on a Mac or car screen the person linked to the iPhone.
/// With no watch paired, or the watch app not installed, show() does nothing.
/// Compiled in the cloud only; not yet tried on a real iPhone and watch. See docs/iphone.md.
@objc(LifeIsWatch)
public class LifeIsWatch: CAPPlugin, CAPBridgedPlugin, WCSessionDelegate {
    public let identifier = "LifeIsWatch"
    public let jsName = "LifeIsWatch"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showHome", returnType: CAPPluginReturnPromise),
    ]

    /// The newest cooking picture and home picture (grocery list, today's meals). updateApplicationContext replaces
    /// the whole dictionary, so both are kept here and always sent together.
    private var cookText: String?
    private var homeText: String?
    /// The newest cooking picture for the few words outside cooking mode, and where the person said those may go.
    private var glanceText: String?
    private var toWatch = false
    private var toLock = false
    /// Something new has not been sent yet (kept until the link to the watch is up).
    private var waiting = false
    /// The last few words sent to the watch face, so the same thing is never sent twice.
    private var faceSent: CookGlance?

    override public func load() {
        NotificationCenter.default.addObserver(self, selector: #selector(cameToFront), name: UIApplication.didBecomeActiveNotification, object: nil)
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        session.delegate = self
        session.activate()
    }

    @objc func status(_ call: CAPPluginCall) {
        guard WCSession.isSupported() else {
            call.resolve(["supported": false, "paired": false, "installed": false, "reachable": false])
            return
        }
        let session = WCSession.default
        let up = session.activationState == .activated
        call.resolve([
            "supported": true,
            "paired": up && session.isPaired,
            "installed": up && session.isWatchAppInstalled,
            "reachable": up && session.isReachable,
        ])
    }

    @objc func show(_ call: CAPPluginCall) {
        guard let text = call.getString("cook") else {
            call.reject("Nothing to show.")
            return
        }
        let watch = call.getBool("watch") ?? false
        let lock = call.getBool("lock") ?? false
        DispatchQueue.main.async {
            self.glanceText = text
            self.toWatch = watch
            self.toLock = lock
            if watch {
                self.cookText = text
                self.waiting = true
                self.push()
            }
            self.glance()
            call.resolve()
        }
    }

    @objc func showHome(_ call: CAPPluginCall) {
        guard let text = call.getString("home") else {
            call.reject("Nothing to show.")
            return
        }
        DispatchQueue.main.async {
            self.homeText = text
            self.waiting = true
            self.push()
            call.resolve()
        }
    }

    // ---------- the Lock Screen and the watch face ----------

    /// Shows the few words about cooking outside cooking mode. `moved` is a step just moved on the watch: the pages may be
    /// asleep behind a locked screen, so it is followed here at once. They answer with a picture of their own later.
    private func glance(moved: CookGlance.Moved? = nil) {
        guard let data = glanceText?.data(using: .utf8), let locked = CookGlance.make(from: data, onLock: true, moved: moved),
              let now = CookGlance.make(from: data, moved: moved) else { return }
        if #available(iOS 16.2, *) { CookingNow.show(toLock ? locked : .nothing) }
        guard toWatch else { return }
        if moved == nil { tellFace(now) } else { faceSent = nil }   // the watch already shows its own move
    }

    /// Wakes the watch to change the "Cooking" piece on its face. Apple allows about 50 of these a day, so it is used only
    /// when that piece is on the face, the words changed and the watch app is not open to do it itself.
    private func tellFace(_ now: CookGlance) {
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        // The open watch app draws the piece itself, so what was last sent from here no longer says what it shows.
        if session.isReachable { faceSent = nil; return }
        guard session.activationState == .activated, session.isComplicationEnabled,
              session.remainingComplicationUserInfoTransfers > 0 else { return }
        if let sent = faceSent, now.same(as: sent) { return }
        guard let data = try? JSONEncoder().encode(now), let text = String(data: data, encoding: .utf8) else { return }
        faceSent = now
        session.transferCurrentComplicationUserInfo(["glance": text])
    }

    /// The app is in front. If the pages have said nothing about cooking after a while, whatever an earlier run of the app
    /// left on the Lock Screen is over.
    @objc private func cameToFront() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) {
            if self.glanceText != nil {
                self.glance()   // a timer that ended while the app was away goes too
            } else if #available(iOS 16.2, *) {
                CookingNow.clearLeftOver()
            }
        }
    }

    private func follow(_ message: [String: Any]) {
        guard message["kind"] as? String == "place", let dish = (message["id"] as? NSNumber)?.intValue,
              let step = (message["step"] as? NSNumber)?.intValue, let at = (message["at"] as? NSNumber)?.doubleValue else { return }
        glance(moved: CookGlance.Moved(dish: dish, step: step, at: at))
    }

    // ---------- to the watch ----------

    /// Sends the newest pictures. They are kept for the watch (the newest ones replace the ones before), and also sent
    /// at once when the watch app is open, so the step changes there without a wait. Both keys go every time.
    private func push() {
        guard WCSession.isSupported(), waiting else { return }
        let session = WCSession.default
        guard session.activationState == .activated, session.isPaired, session.isWatchAppInstalled else { return }
        var context: [String: Any] = [:]
        if let cook = cookText { context["cook"] = cook }
        if let home = homeText { context["home"] = home }
        guard !context.isEmpty else { return }
        do {
            try session.updateApplicationContext(context)
            waiting = false   // forgotten only once it was handed over
        } catch {
            return   // kept, and tried again when the link changes or the next picture comes
        }
        if session.isReachable { session.sendMessage(context, replyHandler: nil, errorHandler: nil) }
    }

    private func tell(_ message: [String: Any]) {
        guard message["kind"] is String else { return }
        // Kept until the pages are listening, so a step moved on the watch while the page was loading is not lost.
        notifyListeners("fromWatch", data: message, retainUntilConsumed: true)
    }

    // ---------- WCSessionDelegate ----------

    public func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        let place = session.receivedApplicationContext["place"] as? [String: Any]
        DispatchQueue.main.async {
            self.push()
            if let place = place { self.tell(place) }
        }
    }

    /// The watch app was installed or paired, or the person switched watches: send the newest pictures again.
    public func sessionWatchStateDidChange(_ session: WCSession) {
        DispatchQueue.main.async { self.waiting = true; self.push() }
    }

    /// The watch app was opened or closed: send the newest pictures again.
    public func sessionReachabilityDidChange(_ session: WCSession) {
        DispatchQueue.main.async { self.waiting = true; self.push() }
    }

    public func sessionDidBecomeInactive(_ session: WCSession) {}

    /// The person switched to another watch: start the link again for the new one.
    public func sessionDidDeactivate(_ session: WCSession) {
        session.activate()
    }

    public func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        DispatchQueue.main.async {
            self.follow(message)
            self.tell(message)
        }
    }

    /// Checks and added grocery lines from the watch: queued by the system, so they arrive even when this app was closed.
    public func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
        DispatchQueue.main.async { self.tell(userInfo) }
    }

    public func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        let place = applicationContext["place"] as? [String: Any]
        DispatchQueue.main.async {
            guard let place = place else { return }
            self.follow(place)
            self.tell(place)
        }
    }
}
