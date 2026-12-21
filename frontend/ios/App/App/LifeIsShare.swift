import Foundation
import Capacitor

/// The iPhone's side of Messages cards (the Messages app is in ../Messages).
/// The pages call it through frontend/src/device/shareCards.js.
///
///   setPicture({ picture })  keeps the picture (JSON text: the lists, recipes, events and meals the person may send)
///                            in the App Group's shared defaults, under the key "sharePicture".
///   clear()                  removes it.
///   status()                 answers { available }: true when the shared space can be opened.
///   takeActions()            answers { actions } and removes them: notes the Messages app left under "shareActions".
///
/// The picture is a plain copy on the phone, so the pages call setPicture only while the person has turned
/// "Messages cards" on in Settings, and call clear() when it goes off or they sign out. Nothing is sent anywhere
/// from here: the Messages extension reads the same defaults. The extension ignores a picture older than 24 hours.
/// Not yet tried on a real iPhone. The App Group must exist and be ticked on both app ids. See docs/iphone.md.
@objc(LifeIsShare)
public class LifeIsShare: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LifeIsShare"
    public let jsName = "LifeIsShare"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setPicture", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeActions", returnType: CAPPluginReturnPromise),
    ]

    private static let group = "group.living.lifeis.app"
    private static let key = "sharePicture"
    private static let actionsKey = "shareActions"

    /// One queue for every read and remove of the notes inside this app, so a read and its remove are one step. (The
    /// Messages app is another program: a note it writes in the instant between this read and this remove is lost. That
    /// is a missed button, never a wrong change.)
    private static let queue = DispatchQueue(label: "living.lifeis.share.actions")

    private func space() -> UserDefaults? {
        return UserDefaults(suiteName: LifeIsShare.group)
    }

    @objc func setPicture(_ call: CAPPluginCall) {
        guard let text = call.getString("picture") else {
            call.reject("No picture was given.")
            return
        }
        guard let defaults = space() else {
            call.reject("The shared space is not available.")
            return
        }
        defaults.set(text, forKey: LifeIsShare.key)
        call.resolve()
    }

    @objc func clear(_ call: CAPPluginCall) {
        LifeIsShare.queue.sync {
            self.space()?.removeObject(forKey: LifeIsShare.key)
            self.space()?.removeObject(forKey: LifeIsShare.actionsKey)
        }
        call.resolve()
    }

    /// takeActions() answers { actions: [...] }: the notes the Messages app left (a button the person tapped), and
    /// removes them from the shared defaults in the same step. The pages check every one before doing anything.
    @objc func takeActions(_ call: CAPPluginCall) {
        let found: [Any] = LifeIsShare.queue.sync { () -> [Any] in
            guard let defaults = self.space() else { return [] }
            defaults.synchronize()
            let list: [Any] = defaults.array(forKey: LifeIsShare.actionsKey) ?? []
            defaults.removeObject(forKey: LifeIsShare.actionsKey)
            return list
        }
        call.resolve(["actions": found])
    }

    @objc func status(_ call: CAPPluginCall) {
        // UserDefaults answers even when the App Group is missing from the build; this address does not.
        let shared = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: LifeIsShare.group)
        call.resolve(["available": shared != nil])
    }
}
