import UIKit
import Messages
import SwiftUI

/// Life Is's Messages app: sends a list, a recipe, an event, a dinner vote or "Can you grab this?" into a chat as a
/// card, and shows a card someone tapped, read only (with the vote buttons or "Got it" for those two kinds).
///
/// It reads the "share picture" the iPhone app keeps in the App Group (see LifeIsShare.swift in ../App). It never
/// sends by itself: a card is put into the message box and the person presses send. A vote or "Got it" goes back
/// the same way, in the same MSSession, so the bubble in the chat updates in place.
/// Written for Swift 5 and iOS 15. Not yet tried on a real iPhone. See docs/iphone.md.
class MessagesViewController: MSMessagesAppViewController {
    private let model = ShareModel()
    private var selectedSession: MSSession?

    override func viewDidLoad() {
        super.viewDidLoad()
        model.onCompose = { [weak self] card in
            self?.put(card, session: nil)
        }
        model.onReply = { [weak self] card in
            self?.put(card, session: self?.selectedSession)
        }
        model.onExpand = { [weak self] in
            self?.expand()
        }

        let host = UIHostingController(rootView: RootView(model: model))
        addChild(host)
        host.view.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(host.view)
        NSLayoutConstraint.activate([
            host.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            host.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            host.view.topAnchor.constraint(equalTo: view.topAnchor),
            host.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        host.didMove(toParent: self)
        refresh(openCard: false)
    }

    override func willBecomeActive(with conversation: MSConversation) {
        super.willBecomeActive(with: conversation)
        refresh(openCard: true)
    }

    override func didSelect(_ message: MSMessage, conversation: MSConversation) {
        super.didSelect(message, conversation: conversation)
        refresh(openCard: true)
    }

    override func didTransition(to presentationStyle: MSMessagesAppPresentationStyle) {
        super.didTransition(to: presentationStyle)
        refresh(openCard: false)
    }

    /// Reads the picture and the tapped card again and lets the screens redraw.
    private func refresh(openCard: Bool) {
        let conversation = activeConversation
        model.localId = conversation?.localParticipantIdentifier.uuidString ?? ""
        let loaded = SharePicture.load()
        if let found = loaded, found.isStale {
            // Too old to use: nothing is offered, and the screen asks the person to open Life Is.
            model.picture = nil
            model.stale = true
            model.staleWords = found.words
        } else {
            model.picture = loaded
            model.stale = false
            model.staleWords = nil
        }
        if let selected = conversation?.selectedMessage,
           let url = selected.url,
           let card = Card.from(url: url) {
            selectedSession = selected.session
            model.fromMe = (selected.senderParticipantIdentifier == conversation?.localParticipantIdentifier)
            model.card = card
            if openCard && presentationStyle == .compact {
                requestPresentationStyle(.expanded)
            }
        } else {
            selectedSession = nil
            model.fromMe = false
            model.card = nil
        }
    }

    private func expand() {
        if presentationStyle == .compact {
            requestPresentationStyle(.expanded)
        }
    }

    /// Puts the card into the message box. The person presses send themselves.
    private func put(_ card: Card, session: MSSession?) {
        guard let conversation = activeConversation, let url = card.url() else { return }
        let words = model.words
        let message = MSMessage(session: session ?? MSSession())
        let layout = MSMessageTemplateLayout()
        layout.caption = card.caption(words)
        layout.subcaption = card.subcaption(words)
        message.layout = layout
        message.url = url
        message.summaryText = card.summary(words)
        conversation.insert(message) { _ in }
        dismiss()
    }
}
