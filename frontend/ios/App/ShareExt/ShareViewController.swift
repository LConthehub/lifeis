import SwiftUI
import UIKit
import UniformTypeIdentifiers
import UserNotifications

/// "Life Is" in the share sheet of an iPhone or iPad. It takes a page's address (or the words picked on a page), keeps it for
/// Life Is in the App Group (Shared/SharedIn.swift) and says so. Life Is opens it as a draft the next time it is in front.
///
/// Apple gives a share extension no supported way to open its own app, so the card says to open Life Is. If the person lets
/// Life Is show notices, one appears too, and a tap on it opens Life Is at the draft.
///
/// From Safari it also gets the recipe the open page publishes (SharedPage.js), so a site that turns Life Is away still works.
///
/// This piece asks the web for nothing, can't see the person's records, and sends nothing.
@objc(ShareViewController)
final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        Task { @MainActor in
            let found = await shared()
            let kept = found.map { SharedIn.add($0.text, page: $0.page) } ?? false
            show(found == nil ? .nothing : kept ? .kept : .full)
            if kept { await notice() }
        }
    }

    /// The address of the page, with its recipe when Safari read one, or the words that were shared when there is no address.
    private func shared() async -> (text: String, page: String?)? {
        let all = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
        for one in all where one.hasItemConformingToTypeIdentifier(UTType.propertyList.identifier) {
            guard let given = try? await one.loadItem(forTypeIdentifier: UTType.propertyList.identifier) as? NSDictionary,
                  let read = given[NSExtensionJavaScriptPreprocessingResultsKey] as? NSDictionary,
                  let address = read["url"] as? String, let url = URL(string: address), ["http", "https"].contains(url.scheme?.lowercased()) else { continue }
            return (url.absoluteString, read["page"] as? String)
        }
        for one in all where one.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
            if let url = try? await one.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL, ["http", "https"].contains(url.scheme?.lowercased()) {
                return (url.absoluteString, nil)
            }
        }
        for one in all where one.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
            if let words = try? await one.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String,
               !words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return (words, nil) }
        }
        return nil
    }

    @MainActor private func show(_ outcome: SharedCard.Outcome) {
        let card = UIHostingController(rootView: SharedCard(outcome: outcome) { [weak self] in
            self?.extensionContext?.completeRequest(returningItems: nil)
        })
        addChild(card)
        card.view.frame = view.bounds
        card.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(card.view)
        card.didMove(toParent: self)
    }

    /// Only when the person already lets Life Is show notices: this never asks. It names nothing that was shared.
    private func notice() async {
        let center = UNUserNotificationCenter.current()
        guard await center.notificationSettings().authorizationStatus == .authorized else { return }
        let content = UNMutableNotificationContent()
        content.title = ShareWords.noticeTitle
        content.body = ShareWords.noticeBody
        content.userInfo = ["cap_extra": ["url": "/recipes"]]   // where a tap goes (frontend/src/device/phoneReminders.js)
        try? await center.add(UNNotificationRequest(identifier: SharedIn.notice, content: content, trigger: nil))
    }
}

/// The card's words, in Spanish on an iPhone set to Spanish, else in English. This piece can't see which language Life Is is in.
enum ShareWords {
    private static let spanish = Locale.preferredLanguages.first?.hasPrefix("es") ?? false
    private static func say(_ english: String, _ inSpanish: String) -> String { spanish ? inSpanish : english }

    static let kept = say("Saved for Life Is", "Guardada para Life Is")
    static let keptMore = say("Open Life Is to look it over and save the recipe.", "Abre Life Is para revisar la receta y guardarla.")
    static let full = say("Couldn't save it", "No se pudo guardar")
    static let fullMore = say("Open Life Is and look over the recipes that are waiting, then share this one again.", "Abre Life Is y revisa las recetas que esperan; luego comparte esta otra vez.")
    static let nothing = say("No recipe to save", "No hay receta que guardar")
    static let nothingMore = say("Share a recipe's web page, or pick its words and share them.", "Comparte la página web de una receta, o selecciona su texto y compártelo.")
    static let done = say("Done", "Listo")
    static let noticeTitle = say("Recipe saved for Life Is", "Receta guardada para Life Is")
    static let noticeBody = say("Tap to look it over.", "Toca para revisarla.")
}

struct SharedCard: View {
    enum Outcome { case kept, full, nothing }
    let outcome: Outcome
    let done: () -> Void

    var body: some View {
        VStack(spacing: 12) {
            Spacer()
            Image(systemName: outcome == .kept ? "checkmark.circle" : "exclamationmark.circle").font(.largeTitle).accessibilityHidden(true)
            Text(title).font(.title2.bold())
            Text(more).font(.body).foregroundStyle(.secondary)
            Spacer()
            Button(action: done) { Text(ShareWords.done).font(.headline).frame(maxWidth: .infinity, minHeight: 32) }
                .buttonStyle(.borderedProminent)
                .tint(Color(red: 0.45, green: 0.28, blue: 0.145))   // the classic theme's button
        }
        .multilineTextAlignment(.center)
        .padding(24)
        .frame(maxWidth: 480, maxHeight: .infinity)
        .frame(maxWidth: .infinity)
    }

    private var title: String {
        switch outcome { case .kept: return ShareWords.kept; case .full: return ShareWords.full; case .nothing: return ShareWords.nothing }
    }
    private var more: String {
        switch outcome { case .kept: return ShareWords.keptMore; case .full: return ShareWords.fullMore; case .nothing: return ShareWords.nothingMore }
    }
}
