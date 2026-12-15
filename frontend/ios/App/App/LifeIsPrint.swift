import UIKit
import Capacitor

/// Opens the iPhone's own print screen for the page that is showing (a printer, or Save to Files as a PDF).
/// The twin of LifeIsPrint.java; the pages' window.print() comes here (frontend/src/device/phonePrint.js).
///
///   print({ landscape })  letter paper to begin with, on its side if asked. The person can change it on the print screen.
///
/// Nothing is sent by this code: the page goes only to the printer or file the person picks.
/// Not compiled or run yet (no Mac was available when this was written). See docs/iphone.md.
@objc(LifeIsPrint)
public class LifeIsPrint: CAPPlugin, CAPBridgedPlugin, UIPrintInteractionControllerDelegate {
    public let identifier = "LifeIsPrint"
    public let jsName = "LifeIsPrint"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "print", returnType: CAPPluginReturnPromise),
    ]

    @objc func print(_ call: CAPPluginCall) {
        let landscape = call.getBool("landscape") ?? false
        // A web view and the print screen may only be used on the main thread.
        DispatchQueue.main.async {
            guard let page = self.bridge?.webView else {
                call.reject("The print screen could not be opened.")
                return
            }
            let info = UIPrintInfo(dictionary: nil)
            info.outputType = .general
            info.jobName = "Life Is"
            info.orientation = landscape ? .landscape : .portrait
            let printing = UIPrintInteractionController.shared
            printing.printInfo = info
            printing.printFormatter = page.viewPrintFormatter()
            printing.delegate = self
            printing.present(animated: true) { _, _, error in
                if error != nil {
                    call.reject("The print screen could not be opened.")
                } else {
                    call.resolve()
                }
            }
        }
    }

    /// Letter paper (8.5 x 11 in) when the printer offers it.
    public func printInteractionController(_ printInteractionController: UIPrintInteractionController, choosePaper paperList: [UIPrintPaper]) -> UIPrintPaper {
        let letter = CGSize(width: 612, height: 792)
        return UIPrintPaper.bestPaper(forPageSize: letter, withPapersFrom: paperList)
    }
}
