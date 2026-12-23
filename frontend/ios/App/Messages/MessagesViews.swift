import SwiftUI

// The screens of the Messages app, in the look picked in Life Is: the same bar, paper, box and fonts the cards have
// (CardPicture.swift). An opened card keeps the look it was sent in.
// Written for Swift 5 and iOS 15. Not yet tried on a real iPhone. See docs/iphone.md.

/// What the screens read and the three things they can ask for. The view controller fills it in.
final class ShareModel: ObservableObject {
    @Published var picture: SharePicture?
    @Published var card: Card?
    @Published var localId: String = ""
    /// Card ids whose button was tapped in this session of the extension.
    @Published var saved: Set<String> = []
    /// True when the picture in the shared space is more than 24 hours old: it is not used, and the screen asks the person to open Life Is.
    @Published var stale: Bool = false
    /// The words of that old picture, so the line can still be in the app's language.
    var staleWords: [String: String]? = nil
    var staleLook: PictureLook? = nil
    /// True when the opened card was sent by this person on this phone. Any other card came from outside and shows no wording that vouches for it.
    @Published var fromMe: Bool = false

    var onCompose: (Card) -> Void = { _ in }
    var onReply: (Card) -> Void = { _ in }
    var onExpand: () -> Void = { }

    var words: ShareWords {
        return ShareWords(table: picture?.words ?? staleWords ?? [:])
    }

    /// The look picked in Life Is. `dark` is how this iPhone is set, for a person whose Life Is follows it.
    func ownLook(dark: Bool) -> CardLook {
        let look = picture?.look ?? staleLook
        let isDark = look?.mode == "dark" || (look?.mode != "light" && dark)
        return CardLook(look?.theme, dark: isDark)
    }

    /// Leaves a note for Life Is and remembers that this card's button was tapped. Needs the picture's owner stamp.
    func leaveNote(cardId: String, kind: String, extra: [String: Any]) {
        guard let who = picture?.who, !who.isEmpty else { return }
        var note: [String: Any] = extra
        note["kind"] = kind
        note["at"] = nowMilliseconds()
        note["who"] = who
        queueShareAction(note)
        saved.insert(cardId)
    }
}

struct RootView: View {
    @ObservedObject var model: ShareModel
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let own = model.ownLook(dark: scheme == .dark)
        if let card = model.card {
            CardView(model: model, card: card, look: card.th == nil ? own : CardLook(card.th, dark: card.dk ?? false))
        } else if let picture = model.picture {
            HomeView(model: model, picture: picture, look: own)
        } else {
            OffView(words: model.words, look: own, stale: model.stale)
        }
    }
}

// MARK: - The pieces every screen is made of

/// The theme's bar on top and its paper under it. `back` shows a Back button.
struct PaperScreen<Content: View>: View {
    let look: CardLook
    let title: String
    var kind: String = ""
    var backWords: String = ""
    var back: (() -> Void)? = nil
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                if let goBack = back {
                    Button(action: goBack) {
                        Image(systemName: "chevron.backward")
                            .font(.body.weight(.bold))
                            .frame(width: 44, height: 44)
                            .contentShape(Rectangle())
                    }
                    .accessibilityLabel(Text(backWords))
                    .padding(.leading, -12)
                }
                Text(title)
                    .font(look.displayText(17))
                    .lineLimit(2)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 0)
                if !kind.isEmpty {
                    Text(kind).font(look.sansText(15)).multilineTextAlignment(.trailing)
                }
            }
            .foregroundColor(look.barText)
            .padding(.horizontal, 18)
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(look.bar.ignoresSafeArea(edges: [.top, .horizontal]))
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    content()
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .font(look.sansText(17))
        .foregroundColor(look.text)
        .background(look.page.ignoresSafeArea())
        .buttonStyle(.plain)
    }
}

/// The theme's box.
struct PaperBox<Content: View>: View {
    let look: CardLook
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            content()
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: look.corner).fill(look.box))
        .overlay(RoundedRectangle(cornerRadius: look.corner).stroke(look.line, lineWidth: 1))
    }
}

/// A heading in the theme's heading color, with its shadow.
struct PaperTitle: View {
    let look: CardLook
    let text: String

    var body: some View {
        let flat = look.theme.shadow == "offset"
        let glow = look.theme.shadow == "glow"
        Text(text)
            .font(look.displayText(24))
            .foregroundColor(look.title)
            .shadow(color: flat || glow ? look.shade : .clear, radius: glow ? 8 : 0, x: flat ? 1.5 : 0, y: flat ? 1.5 : 0)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.vertical, 6)
            .accessibilityAddTraits(.isHeader)
    }
}

/// One line in a box, with the theme's thin line above it unless it is the first.
struct PaperLine<Content: View>: View {
    let look: CardLook
    var first = false
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if !first { Rectangle().fill(look.line).frame(height: 1) }
            HStack(spacing: 10) {
                content()
            }
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .contentShape(Rectangle())
        }
    }
}

/// The theme's button.
struct PaperButton: View {
    let look: CardLook
    let text: String
    var under: String = ""
    var off = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 2) {
                Text(text).font(look.boldText(17))
                if !under.isEmpty { Text(under).font(look.sansText(14)) }
            }
            .foregroundColor(.white)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 48)
            .background(RoundedRectangle(cornerRadius: min(look.corner, 24)).fill(look.button))
        }
        .disabled(off)
        .opacity(off ? 0.5 : 1)
        .padding(.vertical, 6)
    }
}

/// Small print on the paper.
struct PaperNote: View {
    let look: CardLook
    let text: String

    var body: some View {
        if !text.isEmpty {
            Text(text).font(look.sansText(14)).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4)
        }
    }
}

/// With the switch off in Life Is (or nobody signed in): one line.
struct OffView: View {
    let words: ShareWords
    let look: CardLook
    var stale: Bool = false

    var body: some View {
        PaperScreen(look: look, title: "Life Is") {
            PaperBox(look: look) {
                Text(stale ? words.stale : words.off)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.vertical, 10)
            }
        }
    }
}

// MARK: - Sending

/// The five kinds of card, and the screen for choosing what goes on the one that was tapped.
struct HomeView: View {
    @ObservedObject var model: ShareModel
    let picture: SharePicture
    let look: CardLook
    @State private var place: String? = nil

    var body: some View {
        let words = model.words
        switch place {
        case "list": ListPicker(model: model, picture: picture, look: look, back: goBack)
        case "recipe": RecipePicker(model: model, picture: picture, look: look, back: goBack)
        case "event": EventPicker(model: model, picture: picture, look: look, back: goBack)
        case "vote": MealsPicker(model: model, picture: picture, look: look, back: goBack)
        case "grab": GrabPicker(model: model, picture: picture, look: look, back: goBack)
        default:
            PaperScreen(look: look, title: "Life Is", kind: words.send) {
                PaperBox(look: look) {
                    way("list", words.list, first: true)
                    way("recipe", words.recipe)
                    way("event", words.event)
                    way("vote", words.vote)
                    way("grab", words.grab)
                }
                PaperNote(look: look, text: words.pressSend)
            }
        }
    }

    private func goBack() { place = nil }

    private func way(_ id: String, _ text: String, first: Bool = false) -> some View {
        Button(action: { place = id; model.onExpand() }) {
            PaperLine(look: look, first: first) {
                Text(text)
                Spacer(minLength: 0)
                Image(systemName: "chevron.forward").font(.footnote.weight(.bold)).foregroundColor(look.head)
            }
        }
    }
}

/// Rows to tap, each with an optional second line. Says "Nothing to choose yet." when there are none.
struct PickRows: View {
    let look: CardLook
    let words: ShareWords
    let rows: [(text: String, under: String)]
    var chosen: (Int) -> Bool = { _ in false }
    let pick: (Int) -> Void

    var body: some View {
        PaperBox(look: look) {
            if rows.isEmpty {
                PaperLine(look: look, first: true) { Text(words.nothing) }
            }
            ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
                Button(action: { pick(index) }) {
                    PaperLine(look: look, first: index == 0) {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(row.text)
                            if !row.under.isEmpty { Text(row.under).font(look.sansText(14)).foregroundColor(look.head) }
                        }
                        .padding(.vertical, 6)
                        Spacer(minLength: 0)
                        if chosen(index) {
                            Image(systemName: "checkmark").font(.body.weight(.bold)).foregroundColor(look.head)
                        }
                    }
                }
                .accessibilityAddTraits(chosen(index) ? .isSelected : [])
            }
        }
    }
}

struct ListPicker: View {
    @ObservedObject var model: ShareModel
    let picture: SharePicture
    let look: CardLook
    let back: () -> Void

    var body: some View {
        let words = model.words
        let lists = picture.lists ?? []
        PaperScreen(look: look, title: words.pickList, backWords: words.back, back: back) {
            PickRows(look: look, words: words, rows: lists.map { ($0.name ?? "", words.lines(($0.lines ?? []).count)) }) {
                model.onCompose(makeListCard(lists[$0]))
            }
        }
    }

    private func makeListCard(_ item: PictureList) -> Card {
        var card = Card(kind: "list", title: cutText(item.name ?? "", 60))
        card.ln = (item.lines ?? []).map { cutText($0, 100) }
        return card.fitted()
    }
}

struct RecipePicker: View {
    @ObservedObject var model: ShareModel
    let picture: SharePicture
    let look: CardLook
    let back: () -> Void

    var body: some View {
        let words = model.words
        let recipes = picture.recipes ?? []
        PaperScreen(look: look, title: words.pickRecipe, backWords: words.back, back: back) {
            PickRows(look: look, words: words, rows: recipes.map { ($0.title ?? "", "") }) {
                model.onCompose(makeRecipeCard(recipes[$0]))
            }
        }
    }

    private func makeRecipeCard(_ item: PictureRecipe) -> Card {
        var card = Card(kind: "recipe", title: cutText(item.title ?? "", 80))
        card.ln = (item.ingredients ?? []).map { cutText($0, 100) }
        card.st = (item.steps ?? []).map { cutText($0, 220) }
        return card.fitted()
    }
}

struct EventPicker: View {
    @ObservedObject var model: ShareModel
    let picture: SharePicture
    let look: CardLook
    let back: () -> Void

    var body: some View {
        let words = model.words
        let events = picture.events ?? []
        PaperScreen(look: look, title: words.pickEvent, backWords: words.back, back: back) {
            PickRows(look: look, words: words, rows: events.map { ($0.title ?? "", $0.when ?? "") }) {
                model.onCompose(makeEventCard(events[$0]))
            }
        }
    }

    private func makeEventCard(_ item: PictureEvent) -> Card {
        var card = Card(kind: "event", title: cutText(item.title ?? "", 80))
        card.wh = cutText(item.when ?? "", 80)
        card.tm = cutText(item.time ?? "", 40)
        return card
    }
}

/// Dinner vote: pick 2 to 4 meals, by title.
struct MealsPicker: View {
    @ObservedObject var model: ShareModel
    let picture: SharePicture
    let look: CardLook
    let back: () -> Void
    @State private var chosen: [String] = []

    /// This week's planned meals, then the recipes that changed most recently, each title once.
    private var titles: [String] {
        var out: [String] = []
        let all = (picture.meals ?? []).map { $0.title ?? "" } + (picture.recipes ?? []).map { $0.title ?? "" }
        for title in all {
            let one = cutText(title, 40)
            if !one.isEmpty && !out.contains(one) { out.append(one) }
        }
        return out
    }

    var body: some View {
        let words = model.words
        let all = titles
        PaperScreen(look: look, title: words.vote, backWords: words.back, back: back) {
            PaperNote(look: look, text: words.pickMeals)
            PickRows(look: look, words: words, rows: all.map { ($0, "") }, chosen: { chosen.contains(all[$0]) }) { toggle(all[$0]) }
            if !all.isEmpty {
                PaperButton(look: look, text: words.addToMessage, off: chosen.count < 2 || chosen.count > 4, action: send)
            }
        }
    }

    private func toggle(_ title: String) {
        if let at = chosen.firstIndex(of: title) {
            chosen.remove(at: at)
        } else if chosen.count < 4 {
            chosen.append(title)
        }
    }

    private func send() {
        guard chosen.count >= 2 && chosen.count <= 4 else { return }
        var card = Card(kind: "vote", title: model.words.question)
        card.opts = chosen
        card.rid = chosen.map { recipeId(for: $0) }
        model.onCompose(card)
    }

    /// The id of the recipe with this title (as cut for a vote), or 0 for a meal that is not one of the recipes.
    private func recipeId(for title: String) -> Int {
        for recipe in picture.recipes ?? [] {
            if cutText(recipe.title ?? "", 40) == title {
                return recipe.id ?? 0
            }
        }
        return 0
    }
}

/// "Can you grab this?": one line of the grocery list.
struct GrabPicker: View {
    @ObservedObject var model: ShareModel
    let picture: SharePicture
    let look: CardLook
    let back: () -> Void

    private var lines: [String] {
        let lists = picture.lists ?? []
        let grocery = lists.first(where: { $0.id == "grocery" })
        return (grocery?.lines ?? []).map { cutText($0, 100) }
    }

    /// The id of each line (0 when the picture has none), in the same order as `lines`.
    private var lineIds: [Int] {
        let lists = picture.lists ?? []
        let grocery = lists.first(where: { $0.id == "grocery" })
        return grocery?.ids ?? []
    }

    private func makeCard(_ index: Int, _ line: String) -> Card {
        var card = Card(kind: "grab", title: line)
        let ids = lineIds
        card.gid = index < ids.count ? ids[index] : 0
        return card
    }

    var body: some View {
        let words = model.words
        let all = lines
        PaperScreen(look: look, title: words.pickLine, backWords: words.back, back: back) {
            PickRows(look: look, words: words, rows: all.map { ($0, "") }) { model.onCompose(makeCard($0, all[$0])) }
        }
    }
}

// MARK: - Reading a card

struct CardView: View {
    @ObservedObject var model: ShareModel
    let card: Card
    let look: CardLook

    var body: some View {
        let words = model.words
        PaperScreen(look: look, title: "Life Is", kind: words.kind(card.k)) {
            switch card.k {
            case "list":
                listBody(words)
            case "recipe":
                recipeBody(words)
            case "event":
                eventBody(words)
            case "vote":
                voteBody(words)
            case "grab":
                grabBody(words)
            default:
                PaperTitle(look: look, text: card.ti)
            }
        }
    }

    /// A line of reassurance, only on a card this person sent. A card that came from outside says nothing about itself.
    private func note(_ text: String) -> String {
        return model.fromMe ? text : ""
    }

    @ViewBuilder
    private func lineRows(_ lines: [String], more: Int, box: Bool = false, _ words: ShareWords) -> some View {
        ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
            PaperLine(look: look) {
                if box {
                    RoundedRectangle(cornerRadius: min(4, look.corner)).stroke(look.head, lineWidth: 2)
                        .frame(width: 15, height: 15).accessibilityHidden(true)
                }
                Text(line).fixedSize(horizontal: false, vertical: true).padding(.vertical, 8)
            }
        }
        if more > 0 {
            PaperLine(look: look) { Text(words.andMore(more)).font(look.boldText(17)).foregroundColor(look.head) }
        }
    }

    @ViewBuilder
    private func listBody(_ words: ShareWords) -> some View {
        PaperBox(look: look) {
            PaperTitle(look: look, text: card.ti)
            lineRows(card.ln, more: card.more, box: true, words)
        }
        PaperNote(look: look, text: note(words.readOnly))
    }

    private func heading(_ text: String) -> some View {
        Text(text).font(look.displayText(18)).foregroundColor(look.head).padding(.vertical, 6).accessibilityAddTraits(.isHeader)
    }

    @ViewBuilder
    private func recipeBody(_ words: ShareWords) -> some View {
        PaperBox(look: look) {
            PaperTitle(look: look, text: card.ti)
            heading(words.ingredients)
            lineRows(card.ln, more: card.more, words)
        }
        if !card.st.isEmpty || card.moreSteps > 0 {
            PaperBox(look: look) {
                heading(words.steps)
                lineRows(card.st.enumerated().map { String($0.offset + 1) + ". " + $0.element }, more: card.moreSteps, words)
            }
        }
        PaperNote(look: look, text: note(words.readOnly))
    }

    @ViewBuilder
    private func eventBody(_ words: ShareWords) -> some View {
        PaperBox(look: look) {
            PaperTitle(look: look, text: card.ti)
            if !card.dayAndTime.day.isEmpty { heading(card.dayAndTime.day) }
            if !card.dayAndTime.time.isEmpty { Text(card.dayAndTime.time).padding(.bottom, 8) }
        }
        PaperNote(look: look, text: note(words.readOnly))
    }

    @ViewBuilder
    private func voteBody(_ words: ShareWords) -> some View {
        let counts = card.tally()
        let mine = card.choice(of: model.localId)
        PaperBox(look: look) {
            PaperTitle(look: look, text: card.ti)
            ForEach(Array(card.opts.enumerated()), id: \.offset) { index, option in
                Button(action: { model.onReply(card.voted(index, by: model.localId)) }) {
                    PaperLine(look: look) {
                        Text(option).font(mine == index ? look.boldText(17) : look.sansText(17)).padding(.vertical, 8)
                        Spacer(minLength: 0)
                        if mine == index {
                            Image(systemName: "checkmark.circle.fill").foregroundColor(look.head)
                                .accessibilityLabel(Text(words.yours))
                        }
                        Text(String(index < counts.count ? counts[index] : 0))
                            .font(look.boldText(17)).foregroundColor(look.head)
                    }
                }
                .disabled(model.localId.isEmpty)
            }
        }
        PaperNote(look: look, text: words.tapOne)
        winnerSection(words)
    }

    /// The winning choice so far, shown only when someone voted and this phone's Life Is has the switch on.
    private func winnerTitle() -> String? {
        guard let who = model.picture?.who, !who.isEmpty else { return nil }
        guard let index = card.winnerIndex(), index < card.opts.count else { return nil }
        // The same 40 character cut the page applies, so the button shows exactly what will be added.
        let shown = cutText(card.opts[index], 40)
        return shown.isEmpty ? nil : shown
    }

    @ViewBuilder
    private func winnerSection(_ words: ShareWords) -> some View {
        if let title = winnerTitle() {
            PaperButton(look: look, text: words.planWinner, under: words.winnerSoFar(title), off: model.saved.contains(card.id)) { planWinner(title) }
            savedNote(words)
        }
    }

    @ViewBuilder
    private func savedNote(_ words: ShareWords) -> some View {
        if model.saved.contains(card.id) { PaperNote(look: look, text: words.actionSaved) }
    }

    private func planWinner(_ title: String) {
        var extra: [String: Any] = ["title": title]
        if let index = card.winnerIndex(), index < card.rid.count, card.rid[index] > 0 {
            extra["recipeId"] = card.rid[index]
        }
        model.leaveNote(cardId: card.id, kind: "planMeal", extra: extra)
    }

    /// The grocery line id, only when this phone's own grocery list has that id with the same text.
    private func groceryId() -> Int? {
        if card.gid <= 0 { return nil }
        let lists = model.picture?.lists ?? []
        guard let grocery = lists.first(where: { $0.id == "grocery" }) else { return nil }
        let lines = grocery.lines ?? []
        let ids = grocery.ids ?? []
        for (index, line) in lines.enumerated() {
            if index < ids.count && ids[index] == card.gid && cutText(line, 100) == card.ti {
                return card.gid
            }
        }
        return nil
    }

    @ViewBuilder
    private func checkOffSection(_ words: ShareWords) -> some View {
        if let id = groceryId(), let who = model.picture?.who, !who.isEmpty, card.got {
            PaperButton(look: look, text: words.checkOff, off: model.saved.contains(card.id)) {
                model.leaveNote(cardId: card.id, kind: "groceryDone", extra: ["id": id, "text": card.ti])
            }
            savedNote(words)
        }
    }

    @ViewBuilder
    private func grabBody(_ words: ShareWords) -> some View {
        PaperBox(look: look) {
            PaperTitle(look: look, text: card.ti)
            if card.got {
                PaperLine(look: look) {
                    Image(systemName: "checkmark.circle.fill").accessibilityHidden(true)
                    Text(words.gotIt).font(look.boldText(17))
                }
                .foregroundColor(look.head)
            } else {
                PaperButton(look: look, text: words.gotIt) { model.onReply(card.gotten()) }
            }
        }
        PaperNote(look: look, text: note(words.grabNote))
        checkOffSection(words)
    }
}
