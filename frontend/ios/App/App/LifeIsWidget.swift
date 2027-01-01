import Foundation
import Capacitor
import WidgetKit

/// The Home Screen widget, from the pages' side (frontend/src/device/homeWidget.js). CookingNow/HomeWidget.swift draws it.
///
///   setPicture({ picture })  keeps the picture (JSON text: this week's dinners, what is still to buy, words and colors) in
///                            the App Group's shared defaults, under the key "homeWidget", and draws the widget again.
///   clear()                  removes it. The widget then says how to turn it on.
///   status()                 answers { available, canPin: false }: an iPhone app can't offer to place a widget.
///   pin()                    does nothing here (it is Android's).
///
/// The picture is a plain copy on the phone, so the pages hand it over only while the person has the widget on in Settings.
/// Nothing is sent anywhere.
@objc(LifeIsWidget)
public class LifeIsWidget: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LifeIsWidget"
    public let jsName = "LifeIsWidget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setPicture", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pin", returnType: CAPPluginReturnPromise),
    ]

    private static let group = "group.living.lifeis.app"
    private static let key = "homeWidget"
    /// The widget's kind in CookingNow/HomeWidget.swift.
    private static let kind = "LifeIsHome"

    private func space() -> UserDefaults? { UserDefaults(suiteName: LifeIsWidget.group) }

    @objc func setPicture(_ call: CAPPluginCall) {
        guard let text = call.getString("picture"), let defaults = space() else {
            call.reject("The widget's picture could not be kept.")
            return
        }
        defaults.set(text, forKey: LifeIsWidget.key)
        WidgetCenter.shared.reloadTimelines(ofKind: LifeIsWidget.kind)
        call.resolve()
    }

    @objc func clear(_ call: CAPPluginCall) {
        if let defaults = space(), defaults.object(forKey: LifeIsWidget.key) != nil {
            defaults.removeObject(forKey: LifeIsWidget.key)
            WidgetCenter.shared.reloadTimelines(ofKind: LifeIsWidget.kind)
        }
        call.resolve()
    }

    @objc func status(_ call: CAPPluginCall) {
        // UserDefaults answers even when the App Group is missing from the build; this address does not. The widget needs iOS 16.2.
        let shared = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: LifeIsWidget.group)
        var recent = false
        if #available(iOS 16.2, *) { recent = true }
        call.resolve(["available": shared != nil && recent, "canPin": false])
    }

    @objc func pin(_ call: CAPPluginCall) { call.resolve() }
}
