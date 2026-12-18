import Foundation
import Capacitor

/// The iPhone's side of Messages cards (the Messages app is in ../Messages).
/// The pages call it through frontend/src/device/shareCards.js.
///
///   setPicture({ picture })  keeps the picture (JSON text: the lists, recipes, events and meals the person may send)
///                            in the App Group's shared defaults, under the key "sharePicture".
///   clear()                  removes it.
///   status()                 answers { available }: true when the shared space can be opened.
///
/// The picture is a plain copy on the phone, so the pages call setPicture only while the person has turned
/// "Messages cards" on in Settings, and call clear() when it goes off or they sign out. Nothing is sent anywhere
/// from here: the Messages extension reads the same defaults.
/// Not yet tried on a real iPhone. The App Group must exist and be ticked on both app ids. See docs/iphone.md.
@objc(LifeIsShare)
public class LifeIsShare: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LifeIsShare"
    public let jsName = "LifeIsShare"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setPicture", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
    ]

    private static let group = "group.living.lifeis.app"
    private static let key = "sharePicture"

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
        space()?.removeObject(forKey: LifeIsShare.key)
        call.resolve()
    }

    @objc func status(_ call: CAPPluginCall) {
        call.resolve(["available": space() != nil])
    }
}
