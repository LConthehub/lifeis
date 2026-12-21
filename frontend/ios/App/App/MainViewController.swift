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
    }
}
