import Foundation
import Capacitor
import WatchConnectivity

/// The iPhone's side of the cooking remote on the Apple Watch (the watch app is in ../Watch).
/// The pages call it through frontend/src/device/watchCook.js.
///
///   status()          answers { supported, paired, installed, reachable }
///   show({ cook })    hands the watch what cooking mode is showing: the open dishes, their steps and the timers,
///                     as one piece of JSON text. An empty list of dishes clears the watch.
///   event "fromWatch" what the person did on the watch: { kind: "place", id, step, cs, at } after Next step or
///                     Back, or { kind: "timer", id, p, minutes } to start a step's timer.
///
/// Nothing goes anywhere but the person's own watch, over Apple's link between the two (WatchConnectivity).
/// With no watch paired, or the watch app not installed, show() does nothing.
/// Compiled in the cloud only; not yet tried on a real iPhone and watch. See docs/iphone.md.
@objc(LifeIsWatch)
public class LifeIsWatch: CAPPlugin, CAPBridgedPlugin, WCSessionDelegate {
    public let identifier = "LifeIsWatch"
    public let jsName = "LifeIsWatch"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
    ]

    /// What to show, kept until the link to the watch is up.
    private var waiting: String?

    override public func load() {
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
        DispatchQueue.main.async {
            self.waiting = text
            self.push()
            call.resolve()
        }
    }

    /// Sends the newest picture. It is kept for the watch (the newest one replaces the one before), and also sent
    /// at once when the watch app is open, so the step changes there without a wait.
    private func push() {
        guard WCSession.isSupported(), let text = waiting else { return }
        let session = WCSession.default
        guard session.activationState == .activated, session.isPaired, session.isWatchAppInstalled else { return }
        waiting = nil
        try? session.updateApplicationContext(["cook": text])
        if session.isReachable { session.sendMessage(["cook": text], replyHandler: nil, errorHandler: nil) }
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

    public func sessionDidBecomeInactive(_ session: WCSession) {}

    /// The person switched to another watch: start the link again for the new one.
    public func sessionDidDeactivate(_ session: WCSession) {
        session.activate()
    }

    public func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        DispatchQueue.main.async { self.tell(message) }
    }

    public func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        let place = applicationContext["place"] as? [String: Any]
        DispatchQueue.main.async { if let place = place { self.tell(place) } }
    }
}
