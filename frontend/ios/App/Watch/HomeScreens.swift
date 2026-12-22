import SwiftUI

enum WatchPage: Hashable {
    case cooking, timers, groceries, today, outOf, projects
}

/// The watch's pages, one under the other: Cooking and Timers (CookScreen.swift), Groceries, Today, Out of it and Projects.
/// In the colors of the theme on the iPhone (Shared/Look.swift), no art. What they show is only what the iPhone last handed the watch.
///
/// Where it opens: on the open step while a dish is cooking, on Timers while only a timer is running, or else on
/// Groceries, with Timers and Cooking just above. Coming back after a while goes to the step again. A tap on a piece of
/// the watch face goes to that piece's page, whatever is cooking.
struct WatchRoot: View {
    @EnvironmentObject var store: CookStore
    @EnvironmentObject var home: HomeStore
    @Environment(\.scenePhase) private var phase
    @State private var page = WatchPage.groceries
    /// When a tap on the watch face last picked a page. The iPhone's picture arrives a moment later and must not move it.
    @State private var picked = Date.distantPast
    @State private var wasAway = false

    var body: some View {
        TabView(selection: $page) {
            CookScreen().containerBackground(look.page, for: .tabView).tag(WatchPage.cooking)
            TimersScreen().containerBackground(look.page, for: .tabView).tag(WatchPage.timers)
            GroceryScreen().containerBackground(look.page, for: .tabView).tag(WatchPage.groceries)
            TodayScreen().containerBackground(look.page, for: .tabView).tag(WatchPage.today)
            OutOfScreen().containerBackground(look.page, for: .tabView).tag(WatchPage.outOf)
            ProjectsScreen().containerBackground(look.page, for: .tabView).tag(WatchPage.projects)
        }
        .tabViewStyle(.verticalPage)
        .environment(\.look, look)
        // When a dish opens on the iPhone, the watch goes to it.
        .onReceive(store.$shown) { shown in
            if shown != nil { goToCooking() }
        }
        .onChange(of: phase) { _, now in
            if now == .background { wasAway = true }
            if now == .active && wasAway {
                wasAway = false
                goToCooking()
            }
        }
        // A tap on the "Cooking" or "Groceries" piece (WatchFace/MoreFaces.swift).
        .onOpenURL { address in
            switch address.host {
            case "cooking":
                picked = Date()
                page = store.dish == nil && store.timerRunning ? .timers : .cooking
            case "groceries":
                picked = Date()
                page = .groceries
            default:
                break
            }
        }
    }

    /// The colors of the newer picture, or of the other one if that has none (an older iPhone app).
    private var look: Look {
        let cook = store.state.colors, list = home.state.colors
        return Look(store.state.at >= home.state.at ? cook ?? list : list ?? cook)
    }

    private func goToCooking() {
        guard Date().timeIntervalSince(picked) > 5 else { return }
        if store.state.dishes.isEmpty == false {
            page = .cooking
        } else if store.timerRunning {
            page = .timers
        }
    }
}

private extension View {
    /// A row in the theme's color, with the words in its light one.
    func colored(_ look: Look) -> some View {
        foregroundStyle(look.text).listRowBackground(RoundedRectangle(cornerRadius: 12).fill(look.row))
    }
}

/// The grocery list: lines still to buy first (under their aisles if the iPhone sent them), then the ones checked off.
/// A tap checks a line off or puts it back. The text row at the top opens the watch's own entry (dictation or
/// scribble, which is Apple's; Life Is does not listen) to add a line.
struct GroceryScreen: View {
    @EnvironmentObject var home: HomeStore
    @Environment(\.look) private var look
    @State private var typed = ""

    var body: some View {
        List {
            Section {
                TextField(home.word("addTitle", "Add a grocery item"), text: $typed,
                          prompt: Text(home.word("addTitle", "Add a grocery item")).foregroundStyle(look.soft))
                    .frame(minHeight: 44)
                    .submitLabel(.done)
                    .onSubmit {
                        home.add(typed)
                        typed = ""
                    }
                    .colored(look)
            }
            if let note = home.note {
                Text(note).font(.footnote).fixedSize(horizontal: false, vertical: true).colored(look)
            }
            if home.lines.isEmpty {
                Text(home.word("noGroceries", "The grocery list is empty."))
                    .font(.body)
                    .fixedSize(horizontal: false, vertical: true)
                    .colored(look)
            }
            ForEach(home.open) { group in
                Section(header: Text(group.name ?? home.word("groceries", "Groceries")).foregroundStyle(look.soft)) {
                    ForEach(group.lines) { line in
                        GroceryRow(line: line).colored(look)
                    }
                }
            }
            if !home.checked.isEmpty {
                Section(header: Text(home.word("checked", "Checked off")).foregroundStyle(look.soft)) {
                    ForEach(home.checked) { line in
                        GroceryRow(line: line).colored(look)
                    }
                }
            }
        }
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

/// Today's planned meals, names only: "Dinner: Slow Tomato Stew", or one short line when nothing is planned.
struct TodayScreen: View {
    @EnvironmentObject var home: HomeStore
    @Environment(\.look) private var look

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 8) {
                Text(home.word("today", "Today")).font(.footnote).bold().foregroundStyle(look.soft)
                if home.state.today.isEmpty {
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
    }
}

/// "Out of it": pantry foods by name, the ones running low first. A tap asks the iPhone to put the food on the
/// grocery list, and the row then says "On the list" until the iPhone's next picture.
struct OutOfScreen: View {
    @EnvironmentObject var home: HomeStore
    @Environment(\.look) private var look

    var body: some View {
        List {
            Section(header: Text(home.word("outTitle", "Out of it")).foregroundStyle(look.soft)) {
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
    }
}

/// Projects: each open project's name, with only its next step under it. A tap checks the step off at once and shows the
/// following step from the picture, if there is one. When nothing is left, one short line says so.
struct ProjectsScreen: View {
    @EnvironmentObject var home: HomeStore
    @Environment(\.look) private var look

    var body: some View {
        List {
            if home.projectNext.isEmpty {
                Section(header: Text(home.word("projects", "Projects")).foregroundStyle(look.soft)) {
                    Text(home.word("noProjectSteps", "No project steps to do."))
                        .font(.body)
                        .fixedSize(horizontal: false, vertical: true)
                        .colored(look)
                }
            }
            ForEach(home.projectNext) { project in
                Section(header: Text(project.name).foregroundStyle(look.soft)) {
                    ForEach(project.steps) { step in
                        Button(action: { home.finish(project, step) }) {
                            HStack(spacing: 8) {
                                Image(systemName: "circle").foregroundStyle(look.mark)
                                Text(step.text)
                                    .font(.body)
                                    .lineLimit(3)
                                    .multilineTextAlignment(.leading)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                            .frame(minHeight: 44, alignment: .leading)
                        }
                        .colored(look)
                    }
                }
            }
        }
    }
}
