import Foundation
import Capacitor
import StoreKit
import UIKit

/// Asks the App Store to show its own rating box, and nothing else. The iPhone's twin of LifeIsReview.java.
/// When to ask is decided in the pages (frontend/src/device/askReview.js).
///
///   ask()  Apple shows the box or not, as it likes: at most 3 times in 365 days, never if the person turned these
///          off in Settings, and never in TestFlight. It does not say which, so this always answers the same.
@objc(LifeIsReview)
public class LifeIsReview: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LifeIsReview"
    public let jsName = "LifeIsReview"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "ask", returnType: CAPPluginReturnPromise),
    ]

    @objc func ask(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let scene = self.bridge?.viewController?.view.window?.windowScene, scene.activationState == .foregroundActive {
                if #available(iOS 16.0, *) {
                    AppStore.requestReview(in: scene)
                } else {
                    SKStoreReviewController.requestReview(in: scene)
                }
            }
            call.resolve()
        }
    }
}
