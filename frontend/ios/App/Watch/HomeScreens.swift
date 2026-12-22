import SwiftUI

enum WatchPage: Hashable {
    case cooking, timers, groceries, today, outOf, projects
}

/// The watch's pages, one under the other: Cooking and Timers (CookScreen.swift), Groceries, Today, Out of it and Projects.
/// Plain system look, no art. What they show is only what the iPhone last handed the watch.
///
/// Where it opens: on the open step while a dish is cooking, on Timers while only a timer is running, or else on
/// Groceries, with Timers and Cooking just above. Coming back after a while goes to the step again. A tap on a piece of
/// the watch face goes to that piece's page, whatever is cooking.
struct WatchRoot: View {
    @EnvironmentObject var store: CookStore
    @Environment(\.scenePhase) private var phase
    @State private var page = WatchPage.groceries
    /// When a tap on the watch face last picked a page. The iPhone's picture arrives a moment later and must not move it.
    @State private var picked = Date.distantPast
    @State private var wasAway = false

    var body: some View {
        TabView(selection: $page) {
            CookScreen().tag(WatchPage.cooking)
            TimersScreen().tag(WatchPage.timers)
            GroceryScreen().tag(WatchPage.groceries)
            TodayScreen().tag(WatchPage.today)
            OutOfScreen().tag(WatchPage.outOf)
            ProjectsScreen().tag(WatchPage.projects)
        }
        .tabViewStyle(.verticalPage)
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

    private func goToCooking() {
        guard Date().timeIntervalSince(picked) > 5 else { return }
        if store.state.dishes.isEmpty == false {
            page = .cooking
        } else if store.timerRunning {
            page = .timers
        }
    }
}

/// The grocery list: lines still to buy first (under their aisles if the iPhone sent them), then the ones checked off.
/// A tap checks a line off or puts it back. The text row at the top opens the watch's own entry (dictation or
/// scribble, which is Apple's; Life Is does not listen) to add a line.
struct GroceryScreen: View {
    @EnvironmentObject var home: HomeStore
    @State private var typed = ""

    var body: some View {
        List {
            Section {
                TextField(home.word("addTitle", "Add a grocery item"), text: $typed)
                    .frame(minHeight: 44)
                    .submitLabel(.done)
                    .onSubmit {
                        home.add(typed)
                        typed = ""
                    }
            }
            if let note = home.note {
                Text(note).font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            if home.lines.isEmpty {
                Text(home.word("noGroceries", "The grocery list is empty."))
                    .font(.body)
                    .fixedSize(horizontal: false, vertical: true)
            }
            ForEach(home.open) { group in
                Section(header: Text(group.name ?? home.word("groceries", "Groceries"))) {
                    ForEach(group.lines) { line in
                        GroceryRow(line: line)
                    }
                }
            }
            if !home.checked.isEmpty {
                Section(header: Text(home.word("checked", "Checked off"))) {
                    ForEach(home.checked) { line in
                        GroceryRow(line: line)
                    }
                }
            }
        }
    }
}

private struct GroceryRow: View {
    @EnvironmentObject var home: HomeStore
    let line: HomeLine

    var body: some View {
        Button(action: { home.toggle(line) }) {
            HStack(spacing: 8) {
                Image(systemName: line.done ? "checkmark.circle.fill" : "circle")
                Text(line.text)
                    .font(.body)
                    .strikethrough(line.done)
                    .foregroundStyle(line.done ? Color.secondary : Color.primary)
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

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 8) {
                Text(home.word("today", "Today")).font(.footnote).bold().foregroundStyle(.secondary)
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
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 4)
        }
    }
}

/// "Out of it": pantry foods by name, the ones running low first. A tap asks the iPhone to put the food on the
/// grocery list, and the row then says "On the list" until the iPhone's next picture.
struct OutOfScreen: View {
    @EnvironmentObject var home: HomeStore

    var body: some View {
        List {
            Section(header: Text(home.word("outTitle", "Out of it"))) {
                if home.pantryFoods.isEmpty {
                    Text(home.word("noPantry", "Nothing in the pantry yet."))
                        .font(.body)
                        .fixedSize(horizontal: false, vertical: true)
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
                                    .foregroundStyle(.secondary)
                            }
                        }
                        .frame(minHeight: 44, alignment: .leading)
                    }
                }
            }
        }
    }
}

/// Projects: each open project's name, with only its next step under it. A tap checks the step off at once and shows the
/// following step from the picture, if there is one. When nothing is left, one short line says so.
struct ProjectsScreen: View {
    @EnvironmentObject var home: HomeStore

    var body: some View {
        List {
            if home.projectNext.isEmpty {
                Section(header: Text(home.word("projects", "Projects"))) {
                    Text(home.word("noProjectSteps", "No project steps to do."))
                        .font(.body)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            ForEach(home.projectNext) { project in
                Section(header: Text(project.name)) {
                    ForEach(project.steps) { step in
                        Button(action: { home.finish(project, step) }) {
                            HStack(spacing: 8) {
                                Image(systemName: "circle")
                                Text(step.text)
                                    .font(.body)
                                    .lineLimit(3)
                                    .multilineTextAlignment(.leading)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                            .frame(minHeight: 44, alignment: .leading)
                        }
                    }
                }
            }
        }
    }
}
