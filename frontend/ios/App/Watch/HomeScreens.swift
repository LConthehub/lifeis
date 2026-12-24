import SwiftUI

enum WatchPage: Hashable {
    case shop, cook, timers, find, more, today, outOf, projects
    case project(Int)
}

/// The watch app: Home, and one page at a time on top of it. In the colors of the theme on the iPhone (Shared/Look.swift),
/// no art. What the pages show is what the iPhone last handed the watch, plus what was done here since.
///
/// A page stays until Back or Done. Nothing moves the person by itself: a dish opened on the iPhone shows up on top of
/// Home, it does not jump there. A tap on the watch face piece opens the page it was showing.
struct WatchRoot: View {
    @EnvironmentObject var store: CookStore
    @EnvironmentObject var home: HomeStore
    @State private var path: [WatchPage] = []

    var body: some View {
        NavigationStack(path: $path) {
            HomeScreen()
                .containerBackground(look.page, for: .navigation)
                .navigationDestination(for: WatchPage.self) { page in
                    screen(page).containerBackground(look.page, for: .navigation)
                }
        }
        .environment(\.look, look)
        // The piece on the watch face (WatchFace/WatchFace.swift).
        .onOpenURL { address in
            switch address.host {
            case "shop":
                path = [.shop]
            case "cook":
                path = [.cook]
            case "timers":
                path = [.timers]
            case "project":
                path = home.openProject.map { [.project($0.id)] } ?? []
            default:
                path = []
            }
        }
    }

    @ViewBuilder
    private func screen(_ page: WatchPage) -> some View {
        switch page {
        case .shop: ShopScreen(path: $path)
        case .cook: CookScreen()
        case .timers: TimersScreen()
        case .find: FindScreen()
        case .more: MoreScreen()
        case .today: TodayScreen()
        case .outOf: OutOfScreen()
        case .projects: ProjectsScreen()
        case .project(let id): ProjectScreen(id: id, path: $path)
        }
    }

    /// The colors of the newer picture, or of the other one if that has none (an older iPhone app).
    private var look: Look {
        let cook = store.state.colors, list = home.state.colors
        return Look(store.state.at >= home.state.at ? cook ?? list : list ?? cook)
    }
}

private extension View {
    /// A row in the theme's color, with the words in its light one.
    func colored(_ look: Look) -> some View {
        foregroundStyle(look.text).listRowBackground(RoundedRectangle(cornerRadius: 12).fill(look.row))
    }
}

/// One of the four boxes under what is open.
private struct Box: Identifiable {
    let page: WatchPage
    let icon: String
    let name: String
    var id: WatchPage { page }
}

/// Shop, Cook and Timers, less the one on top, the first two of them; then Find and More. Always four.
private func boxes(_ top: OpenNow?, _ home: HomeStore) -> [Box] {
    var usual: [Box] = []
    if top != .shop { usual.append(Box(page: .shop, icon: "cart", name: home.word("shop", "Shop"))) }
    if top != .cook { usual.append(Box(page: .cook, icon: "frying.pan", name: home.word("cook", "Cook"))) }
    usual.append(Box(page: .timers, icon: "timer", name: home.word("timers", "Timers")))
    return Array(usual.prefix(2)) + [
        Box(page: .find, icon: "magnifyingglass", name: home.word("find", "Find")),
        Box(page: .more, icon: "ellipsis", name: home.word("more", "More")),
    ]
}

/// Whatever is open on top, tonight's dinner when nothing is, and the four boxes.
struct HomeScreen: View {
    @EnvironmentObject var store: CookStore
    @EnvironmentObject var home: HomeStore
    @Environment(\.look) private var look

    var body: some View {
        ScrollView {
            VStack(spacing: 4) {
                topBox
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 4), GridItem(.flexible(), spacing: 4)], spacing: 4) {
                    ForEach(boxes(home.top, home)) { box in
                        NavigationLink(value: box.page) {
                            VStack(spacing: 2) {
                                Image(systemName: box.icon).font(.title3).foregroundStyle(look.mark)
                                Text(box.name).font(.footnote).bold().lineLimit(1).minimumScaleFactor(0.7)
                            }
                            .foregroundStyle(look.text)
                            .frame(maxWidth: .infinity, minHeight: 56)
                            .background(RoundedRectangle(cornerRadius: 18).fill(look.row))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
        .navigationTitle("Life Is")
    }

    @ViewBuilder
    private var topBox: some View {
        switch home.top {
        case .shop?:
            let store = home.kept.trip ?? ""
            let count = home.word("leftN", "{n} to buy").replacingOccurrences(of: "{n}", with: String(home.left))
            wide(.shop, "cart", home.word("shopping", "Shopping"), store.isEmpty ? count : "\(count), \(store)")
        case .cook?:
            if let dish = store.dish {
                let step = home.word("stepOf", "Step {n} of {total}")
                    .replacingOccurrences(of: "{n}", with: String(store.index(of: dish) + 1))
                    .replacingOccurrences(of: "{total}", with: String(dish.steps.count))
                wide(.cook, "frying.pan", dish.title, step)
            }
        case .fix?:
            if let project = home.openProject {
                wide(.project(project.id), "wrench.and.screwdriver", project.name, project.steps.first?.text ?? "")
            }
        case nil:
            if let dinner = home.state.dinner {
                wide(.cook, "frying.pan", home.word("nextDinner", "Next: dinner"), dinner.title, lit: false)
            } else if let meal = home.state.today.first(where: { $0.label == home.word("dinner", "Dinner") }) {
                wide(.today, "frying.pan", home.word("nextDinner", "Next: dinner"), meal.title, lit: false)
            } else {
                wide(.today, "calendar", home.word("today", "Today"), home.word("nothingToday", "Nothing planned for today."), lit: false)
            }
        }
    }

    /// The box across the top. What is open is lit; the dinner ahead is not.
    private func wide(_ page: WatchPage, _ icon: String, _ title: String, _ under: String, lit: Bool = true) -> some View {
        NavigationLink(value: page) {
            HStack(spacing: 8) {
                Image(systemName: icon).font(.title3)
                VStack(alignment: .leading, spacing: 0) {
                    Text(title).font(.body).bold().lineLimit(2)
                    Text(under).font(.footnote).lineLimit(2)
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .frame(maxWidth: .infinity, minHeight: 62)
            .foregroundStyle(lit ? look.page : look.text)
            .background(RoundedRectangle(cornerRadius: 22).fill(lit ? look.mark : look.row))
        }
        .buttonStyle(.plain)
    }
}

/// With no trip open: which store. During a trip: what is left to buy there, and "Done shopping". A tap checks a line
/// off or puts it back. "Add or find" opens the watch's own entry (dictation or scribble, which is Apple's; Life Is
/// does not listen): what is on the list is shown, and the words can be added.
struct ShopScreen: View {
    @EnvironmentObject var home: HomeStore
    @Environment(\.look) private var look
    @Binding var path: [WatchPage]
    @State private var typed = ""
    @State private var asked = ""

    var body: some View {
        if home.tripOpen {
            trip
        } else {
            stores
        }
    }

    private var stores: some View {
        List {
            let names = home.state.stores ?? []
            if names.isEmpty {
                Button(home.word("shopStart", "Start shopping")) { home.startTrip("") }.colored(look)
            }
            ForEach(names, id: \.self) { name in
                Button(action: { home.startTrip(name) }) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(name).font(.body).lineLimit(2)
                        Text(home.word("leftN", "{n} to buy").replacingOccurrences(of: "{n}", with: String(home.lines(at: name).filter { !$0.done }.count)))
                            .font(.footnote)
                            .foregroundStyle(look.soft)
                    }
                    .frame(minHeight: 44, alignment: .leading)
                }
                .colored(look)
            }
        }
        .navigationTitle(home.word("shopWhere", "Shop where?"))
    }

    private var trip: some View {
        let lines = home.lines(at: home.kept.trip ?? "")
        let open = lines.filter { !$0.done }
        let checked = lines.filter { $0.done }
        let found = asked.isEmpty ? [] : home.lines.filter { $0.text.localizedStandardContains(asked) }
        let title = home.left == 0
            ? home.word("left0", "Nothing to buy.")
            : home.word("leftN", "{n} to buy").replacingOccurrences(of: "{n}", with: String(home.left))
        return List {
            Section {
                TextField(home.word("addOrFind", "Add or find"), text: $typed,
                          prompt: Text(home.word("addOrFind", "Add or find")).foregroundStyle(look.soft))
                    .frame(minHeight: 44)
                    .submitLabel(.done)
                    .onSubmit {
                        let words = typed.trimmingCharacters(in: .whitespacesAndNewlines)
                        typed = ""
                        if home.lines.contains(where: { $0.text.localizedStandardContains(words) }) {
                            asked = words
                        } else {
                            asked = ""
                            home.add(words)
                        }
                    }
                    .colored(look)
            }
            if !found.isEmpty {
                Section {
                    ForEach(found) { line in
                        GroceryRow(line: line).colored(look)
                    }
                    Button(home.word("addThis", "Add {name}").replacingOccurrences(of: "{name}", with: asked)) {
                        home.add(asked)
                        asked = ""
                    }
                    .colored(look)
                }
            }
            if let note = home.note {
                Text(note).font(.footnote).fixedSize(horizontal: false, vertical: true).colored(look)
            }
            ForEach(home.groups(open)) { group in
                Section(header: Text(group.name ?? home.word("groceries", "Groceries")).foregroundStyle(look.soft)) {
                    ForEach(group.lines) { line in
                        GroceryRow(line: line).colored(look)
                    }
                }
            }
            // Added here and not yet back from the iPhone.
            ForEach(home.kept.adds) { added in
                Text(added.text).font(.body).colored(look)
            }
            if !checked.isEmpty {
                Section(header: Text(home.word("checked", "Checked off")).foregroundStyle(look.soft)) {
                    ForEach(checked) { line in
                        GroceryRow(line: line).colored(look)
                    }
                }
            }
            Button(home.word("shopDone", "Done shopping")) {
                home.endTrip()
                path = []
            }
            .foregroundStyle(.white)
            .listRowBackground(RoundedRectangle(cornerRadius: 12).fill(look.button))
        }
        .navigationTitle(title)
    }
}

private struct GroceryRow: View {
    @EnvironmentObject var home: HomeStore
    @Environment(\.look) private var look
    let line: HomeLine

    var body: some View {
        Button(action: { home.toggle(line) }) {
            HStack(spacing: 8) {
                Image(systemName: line.done ? "checkmark.circle.fill" : "circle").foregroundStyle(look.mark)
                Text(line.text)
                    .font(.body)
                    .strikethrough(line.done)
                    .foregroundStyle(line.done ? look.soft : look.text)
                    .lineLimit(3)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(minHeight: 44, alignment: .leading)
        }
    }
}

/// Where a thing is. The words are said or scribbled into the watch's own entry and matched here, on the watch.
struct FindScreen: View {
    @EnvironmentObject var home: HomeStore
    @Environment(\.look) private var look
    @State private var typed = ""
    @State private var asked = ""

    var body: some View {
        List {
            let prompt = asked.isEmpty ? home.word("sayFind", "Say what to find") : home.word("findElse", "Find something else")
            TextField(prompt, text: $typed, prompt: Text(prompt).foregroundStyle(look.soft))
                .frame(minHeight: 44)
                .submitLabel(.search)
                .onSubmit {
                    asked = typed.trimmingCharacters(in: .whitespacesAndNewlines)
                    typed = ""
                }
                .colored(look)
            if !asked.isEmpty {
                let found = matches(asked)
                if found.isEmpty {
                    Text(home.word("notFound", "Nothing by that name.")).font(.body).colored(look)
                }
                ForEach(found) { thing in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(thing.name).font(.footnote).foregroundStyle(look.soft)
                        if let place = thing.place {
                            Text(home.word("itsIn", "It's in")).font(.caption2).foregroundStyle(look.soft)
                            Text(place).font(.title3).bold()
                        } else {
                            Text(home.word("noPlace", "No place set.")).font(.body)
                        }
                    }
                    .fixedSize(horizontal: false, vertical: true)
                    .colored(look)
                }
            }
        }
        .navigationTitle(home.word("find", "Find"))
    }

    /// Things whose name has every word asked for. The words a question is made of are left out, in English and Spanish.
    private func matches(_ question: String) -> [HomeThing] {
        let little: Set<String> = ["where", "wheres", "where's", "is", "are", "my", "the", "a", "an", "find", "donde", "está", "esta", "están", "mi", "mis", "el", "la", "los", "las"]
        let all = question.lowercased().split(whereSeparator: { !$0.isLetter && !$0.isNumber && $0 != "'" }).map(String.init)
        let wanted = all.filter { !little.contains($0) }
        let words = wanted.isEmpty ? all : wanted
        guard !words.isEmpty else { return [] }
        return Array((home.state.things ?? []).filter { thing in words.allSatisfy { thing.name.localizedStandardContains($0) } }.prefix(8))
    }
}

/// The things needed less often.
struct MoreScreen: View {
    @EnvironmentObject var home: HomeStore
    @Environment(\.look) private var look

    var body: some View {
        List {
            if !boxes(home.top, home).contains(where: { $0.page == .timers }) {
                link(.timers, "timer", home.word("timers", "Timers"))
            }
            link(.today, "calendar", home.word("today", "Today"))
            link(.outOf, "basket", home.word("outTitle", "Out of it"))
            link(.projects, "wrench.and.screwdriver", home.word("projects", "Projects"))
        }
        .navigationTitle(home.word("more", "More"))
    }

    private func link(_ page: WatchPage, _ icon: String, _ name: String) -> some View {
        NavigationLink(value: page) {
            Label(name, systemImage: icon).frame(minHeight: 44)
        }
        .colored(look)
    }
}

/// One project: its open step, "Done, next step", and "Done" to take it off Home. It is on top of Home while it is open.
struct ProjectScreen: View {
    @EnvironmentObject var home: HomeStore
    @Environment(\.look) private var look
    let id: Int
    @Binding var path: [WatchPage]

    var body: some View {
        let project = home.projectNext.first(where: { $0.id == id })
        ScrollView {
            VStack(alignment: .leading, spacing: 8) {
                if let project = project, let step = project.steps.first {
                    Text(project.name).font(.footnote).bold().foregroundStyle(look.soft).lineLimit(2)
                    if let number = home.stepNumber(project), let total = project.total {
                        Text(home.word("stepOf", "Step {n} of {total}")
                            .replacingOccurrences(of: "{n}", with: String(number))
                            .replacingOccurrences(of: "{total}", with: String(total)))
                            .font(.caption2)
                            .foregroundStyle(look.soft)
                    }
                    Text(step.text).font(.title3).foregroundStyle(look.text).fixedSize(horizontal: false, vertical: true)
                    let last = home.stepNumber(project) == project.total
                    Button(last ? home.word("finishProject", "Finish the project") : home.word("doneStep", "Done, next step")) {
                        home.finish(project, step)
                        if last {
                            home.closeProject()
                            path = []
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(look.button)
                    .foregroundStyle(.white)
                    .handGestureShortcut(.primaryAction)
                } else {
                    Text(home.word("noProjectSteps", "No project steps to do."))
                        .font(.body)
                        .foregroundStyle(look.text)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let note = home.note {
                    Text(note).font(.footnote).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true)
                }
                Button(home.word("doneButton", "Done")) {
                    home.closeProject()
                    path = []
                }
                .buttonStyle(.borderedProminent)
                .tint(look.row)
                .foregroundStyle(look.text)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 4)
        }
        // Looking at a project is opening it.
        .onAppear {
            if let project = project { home.open(project) }
        }
    }
}

/// Today's events, then the planned meals: "Dinner: Slow Tomato Stew", or one short line when nothing is planned.
struct TodayScreen: View {
    @EnvironmentObject var home: HomeStore
    @Environment(\.look) private var look

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 8) {
                let events = home.state.agenda ?? []
                ForEach(Array(events.enumerated()), id: \.offset) { _, event in
                    VStack(alignment: .leading, spacing: 0) {
                        Text(event.text ?? "").font(.body).fixedSize(horizontal: false, vertical: true)
                        Text(Date(timeIntervalSince1970: event.at / 1000), style: .time).font(.footnote).foregroundStyle(look.soft)
                    }
                }
                if home.state.today.isEmpty && events.isEmpty {
                    Text(home.word("nothingToday", "Nothing planned for today."))
                        .font(.body)
                        .fixedSize(horizontal: false, vertical: true)
                } else {
                    ForEach(home.state.today) { meal in
                        Text("\(meal.label): \(meal.title)")
                            .font(.body)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .foregroundStyle(look.text)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 4)
        }
        .navigationTitle(home.word("today", "Today"))
    }
}

/// "Out of it": pantry foods by name, the ones running low first. A tap asks the iPhone to put the food on the
/// grocery list, and the row then says "On the list" until the iPhone's next picture.
struct OutOfScreen: View {
    @EnvironmentObject var home: HomeStore
    @Environment(\.look) private var look

    var body: some View {
        List {
            Section {
                if home.pantryFoods.isEmpty {
                    Text(home.word("noPantry", "Nothing in the pantry yet."))
                        .font(.body)
                        .fixedSize(horizontal: false, vertical: true)
                        .colored(look)
                }
                ForEach(home.pantryFoods) { food in
                    Button(action: { home.runOut(food) }) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(food.name)
                                .font(.body)
                                .lineLimit(3)
                                .multilineTextAlignment(.leading)
                                .fixedSize(horizontal: false, vertical: true)
                            if food.onList == true {
                                Text(home.word("onList", "On the list"))
                                    .font(.footnote)
                                    .foregroundStyle(look.soft)
                            }
                        }
                        .frame(minHeight: 44, alignment: .leading)
                    }
                    .colored(look)
                }
            }
        }
        .navigationTitle(home.word("outTitle", "Out of it"))
    }
}

/// Projects: each open project's name, with its next step. A tap opens it.
struct ProjectsScreen: View {
    @EnvironmentObject var home: HomeStore
    @Environment(\.look) private var look

    var body: some View {
        List {
            if home.projectNext.isEmpty {
                Text(home.word("noProjectSteps", "No project steps to do."))
                    .font(.body)
                    .fixedSize(horizontal: false, vertical: true)
                    .colored(look)
            }
            ForEach(home.projectNext) { project in
                NavigationLink(value: WatchPage.project(project.id)) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(project.name).font(.body).lineLimit(2)
                        Text(project.steps.first?.text ?? "").font(.footnote).foregroundStyle(look.soft).lineLimit(2)
                    }
                    .frame(minHeight: 44, alignment: .leading)
                }
                .colored(look)
            }
        }
        .navigationTitle(home.word("projects", "Projects"))
    }
}
