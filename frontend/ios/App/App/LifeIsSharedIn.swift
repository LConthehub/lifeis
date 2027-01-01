import Foundation
import Capacitor
import UserNotifications

/// "Share, then Life Is" from Safari or another app. The share extension (../ShareExt) keeps what was shared in the App Group;
/// the pages ask for it here when Life Is opens or comes to the front (frontend/src/device/sharedIn.js).
///
///   take()  answers { text, left }: the oldest one that is waiting, which is then forgotten, and how many more there are.
///           Nothing when none is waiting. One that has waited more than a week is dropped.
///
/// Several can wait, because an iPhone's share extension can't open its app: a person may share three recipes in a row.
@objc(LifeIsSharedIn)
public class LifeIsSharedIn: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LifeIsSharedIn"
    public let jsName = "LifeIsSharedIn"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "take", returnType: CAPPluginReturnPromise),
    ]

    private static let queue = DispatchQueue(label: "living.lifeis.sharedin")

    @objc func take(_ call: CAPPluginCall) {
        let (text, left): (String?, Int) = LifeIsSharedIn.queue.sync {
            guard let defaults = UserDefaults(suiteName: SharedIn.group) else { return (nil, 0) }
            defaults.synchronize()
            var waiting = SharedIn.waiting(defaults)
            if waiting.isEmpty { return (nil, 0) }
            let first = waiting.removeFirst()
            if waiting.isEmpty { defaults.removeObject(forKey: SharedIn.key) } else { defaults.set(waiting, forKey: SharedIn.key) }
            return (first["text"] as? String, waiting.count)
        }
        guard let found = text else {
            call.resolve()
            return
        }
        // The extension's "Recipe saved for Life Is" notice has done its work.
        UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [SharedIn.notice])
        call.resolve(["text": found, "left": left])
    }
}
