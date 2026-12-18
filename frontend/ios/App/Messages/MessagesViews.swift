import SwiftUI

// The screens of the Messages app. Plain system look: no custom colors or pictures.
// Written for Swift 5 and iOS 15. Not yet tried on a real iPhone. See docs/iphone.md.

/// What the screens read and the three things they can ask for. The view controller fills it in.
final class ShareModel: ObservableObject {
    @Published var picture: SharePicture?
    @Published var card: Card?
    @Published var localId: String = ""

    var onCompose: (Card) -> Void = { _ in }
    var onReply: (Card) -> Void = { _ in }
    var onExpand: () -> Void = { }

    var words: ShareWords {
        return ShareWords(table: picture?.words ?? [:])
    }
}

struct RootView: View {
    @ObservedObject var model: ShareModel

    var body: some View {
        if let card = model.card {
            CardView(model: model, card: card)
        } else if let picture = model.picture {
            HomeView(model: model, picture: picture)
        } else {
            OffView(words: model.words)
        }
    }
}

/// With the switch off in Life Is (or nobody signed in): one line.
struct OffView: View {
    let words: ShareWords

    var body: some View {
        VStack {
            Text(words.off)
                .multilineTextAlignment(.center)
                .padding()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

// MARK: - Sending

struct HomeView: View {
    @ObservedObject var model: ShareModel
    let picture: SharePicture

    var body: some View {
        let words = model.words
        NavigationView {
            List {
                Section(header: Text(words.send)) {
                    NavigationLink(destination: ListPicker(model: model, picture: picture)) {
                        Text(words.list)
                    }
                    NavigationLink(destination: RecipePicker(model: model, picture: picture)) {
                        Text(words.recipe)
                    }
                    NavigationLink(destination: EventPicker(model: model, picture: picture)) {
                        Text(words.event)
                    }
                    NavigationLink(destination: MealsPicker(model: model, picture: picture)) {
                        Text(words.vote)
                    }
                    NavigationLink(destination: GrabPicker(model: model, picture: picture)) {
                        Text(words.grab)
                    }
                }
                Section(footer: Text(words.pressSend)) {
                    EmptyView()
                }
            }
            .navigationTitle("Life Is")
            .navigationBarTitleDisplayMode(.inline)
        }
        .navigationViewStyle(StackNavigationViewStyle())
    }
}

struct ListPicker: View {
    @ObservedObject var model: ShareModel
    let picture: SharePicture

    var body: some View {
        let words = model.words
        let lists = picture.lists ?? []
        List {
            if lists.isEmpty {
                Text(words.nothing)
            }
            ForEach(Array(lists.enumerated()), id: \.offset) { _, item in
                Button(action: { model.onCompose(makeListCard(item)) }) {
                    VStack(alignment: .leading) {
                        Text(item.name ?? "")
                        Text(words.lines((item.lines ?? []).count))
                            .font(.caption)
                            .foregroundColor(.secondary)
                    }
                }
            }
        }
        .navigationTitle(words.pickList)
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { model.onExpand() }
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

    var body: some View {
        let words = model.words
        let recipes = picture.recipes ?? []
        List {
            if recipes.isEmpty {
                Text(words.nothing)
            }
            ForEach(Array(recipes.enumerated()), id: \.offset) { _, item in
                Button(action: { model.onCompose(makeRecipeCard(item)) }) {
                    Text(item.title ?? "")
                }
            }
        }
        .navigationTitle(words.pickRecipe)
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { model.onExpand() }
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

    var body: some View {
        let words = model.words
        let events = picture.events ?? []
        List {
            if events.isEmpty {
                Text(words.nothing)
            }
            ForEach(Array(events.enumerated()), id: \.offset) { _, item in
                Button(action: { model.onCompose(makeEventCard(item)) }) {
                    VStack(alignment: .leading) {
                        Text(item.title ?? "")
                        Text(item.when ?? "")
                            .font(.caption)
                            .foregroundColor(.secondary)
                    }
                }
            }
        }
        .navigationTitle(words.pickEvent)
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { model.onExpand() }
    }

    private func makeEventCard(_ item: PictureEvent) -> Card {
        var card = Card(kind: "event", title: cutText(item.title ?? "", 80))
        card.wh = cutText(item.when ?? "", 80)
        card.pl = cutText(item.place ?? "", 80)
        return card
    }
}

/// Dinner vote: pick 2 to 4 meals, by title.
struct MealsPicker: View {
    @ObservedObject var model: ShareModel
    let picture: SharePicture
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
        List {
            if all.isEmpty {
                Text(words.nothing)
            }
            ForEach(Array(all.enumerated()), id: \.offset) { _, title in
                Button(action: { toggle(title) }) {
                    HStack {
                        Text(title)
                        Spacer()
                        if chosen.contains(title) {
                            Image(systemName: "checkmark")
                        }
                    }
                }
            }
            if !all.isEmpty {
                Section(footer: Text(words.pickMeals)) {
                    Button(action: send) {
                        Text(words.addToMessage)
                    }
                    .disabled(chosen.count < 2 || chosen.count > 4)
                }
            }
        }
        .navigationTitle(words.vote)
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { model.onExpand() }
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
        model.onCompose(card)
    }
}

/// "Can you grab this?": one line of the grocery list.
struct GrabPicker: View {
    @ObservedObject var model: ShareModel
    let picture: SharePicture

    private var lines: [String] {
        let lists = picture.lists ?? []
        let grocery = lists.first(where: { $0.id == "grocery" })
        return (grocery?.lines ?? []).map { cutText($0, 100) }
    }

    var body: some View {
        let words = model.words
        let all = lines
        List {
            if all.isEmpty {
                Text(words.nothing)
            }
            ForEach(Array(all.enumerated()), id: \.offset) { _, line in
                Button(action: { model.onCompose(Card(kind: "grab", title: line)) }) {
                    Text(line)
                }
            }
        }
        .navigationTitle(words.pickLine)
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { model.onExpand() }
    }
}

// MARK: - Reading a card

struct CardView: View {
    @ObservedObject var model: ShareModel
    let card: Card

    var body: some View {
        let words = model.words
        List {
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
                Text(card.ti)
            }
        }
    }

    @ViewBuilder
    private func listBody(_ words: ShareWords) -> some View {
        Section(header: Text(card.ti), footer: Text(words.readOnly)) {
            ForEach(Array(card.ln.enumerated()), id: \.offset) { _, line in
                Text(line)
            }
            if card.more > 0 {
                Text(words.andMore(card.more)).foregroundColor(.secondary)
            }
        }
    }

    @ViewBuilder
    private func recipeBody(_ words: ShareWords) -> some View {
        Section(header: Text(card.ti)) {
            EmptyView()
        }
        Section(header: Text(words.ingredients)) {
            ForEach(Array(card.ln.enumerated()), id: \.offset) { _, line in
                Text(line)
            }
            if card.more > 0 {
                Text(words.andMore(card.more)).foregroundColor(.secondary)
            }
        }
        Section(header: Text(words.steps), footer: Text(words.readOnly)) {
            ForEach(Array(card.st.enumerated()), id: \.offset) { index, line in
                Text(String(index + 1) + ". " + line)
            }
            if card.moreSteps > 0 {
                Text(words.andMore(card.moreSteps)).foregroundColor(.secondary)
            }
        }
    }

    @ViewBuilder
    private func eventBody(_ words: ShareWords) -> some View {
        Section(footer: Text(words.readOnly)) {
            Text(card.ti).font(.headline)
            if !card.wh.isEmpty {
                Text(card.wh)
            }
            if !card.pl.isEmpty {
                Text(card.pl)
            }
        }
    }

    @ViewBuilder
    private func voteBody(_ words: ShareWords) -> some View {
        let counts = card.tally()
        let mine = card.choice(of: model.localId)
        Section(header: Text(card.ti), footer: Text(words.tapOne)) {
            ForEach(Array(card.opts.enumerated()), id: \.offset) { index, option in
                Button(action: { model.onReply(card.voted(index, by: model.localId)) }) {
                    HStack {
                        Text(option)
                        Spacer()
                        if mine == index {
                            Image(systemName: "checkmark.circle.fill")
                        }
                        Text(String(index < counts.count ? counts[index] : 0))
                            .foregroundColor(.secondary)
                    }
                }
                .disabled(model.localId.isEmpty)
            }
        }
    }

    @ViewBuilder
    private func grabBody(_ words: ShareWords) -> some View {
        Section(header: Text(words.grab), footer: Text(words.grabNote)) {
            Text(card.ti).font(.headline)
            if card.got {
                HStack {
                    Image(systemName: "checkmark.circle.fill")
                    Text(words.gotIt)
                }
            } else {
                Button(action: { model.onReply(card.gotten()) }) {
                    Text(words.gotIt)
                }
            }
        }
    }
}
