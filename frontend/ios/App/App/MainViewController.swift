import UIKit
import Capacitor

/// The app's one screen. Our own plugins are registered here, once the bridge is up
/// (the iPhone's twin of MainActivity.java: registerPlugin(LifeIsBilling.class) and LifeIsPrint).
/// Main.storyboard names this class in place of Capacitor's CAPBridgeViewController.
class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(LifeIsBilling())
        bridge?.registerPluginInstance(LifeIsPrint())
        bridge?.registerPluginInstance(LifeIsWatch())
        bridge?.registerPluginInstance(LifeIsListen())
        bridge?.registerPluginInstance(LifeIsShare())
        bridge?.registerPluginInstance(LifeIsReview())
        bridge?.registerPluginInstance(LifeIsWidget())
        bridge?.registerPluginInstance(LifeIsSharedIn())
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardGone),
                                               name: UIResponder.keyboardDidHideNotification, object: nil)
    }

    /// iOS 26 can leave the pages' bottom bar where the keyboard's top edge was. Making the web view a point shorter and
    /// back again makes it work out the bottom of the screen afresh. frontend/src/keyboard.js does the same in a browser.
    @objc private func keyboardGone() {
        guard let web = webView, web.window != nil else { return }
        let full = web.frame
        web.frame.size.height = full.height - 1
        DispatchQueue.main.async { if web.frame.width == full.width { web.frame = full } else { web.setNeedsLayout() } }
    }
}
