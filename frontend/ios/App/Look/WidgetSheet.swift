import SwiftUI
import UIKit

// Not part of the iPhone app. A small app GitHub builds and opens in the iPhone Simulator to draw the Home Screen widget in every
// theme and size as one picture (scripts/iphone-look.sh). It uses the widget's own file (../CookingNow/HomeWidgetView.swift).
// The themes come from frontend/src/cardLooks.js, which the script puts beside this as themes.json. The words are made up.

private struct Named: Decodable { let name: String; let light: WidgetPicture.Colors; let dark: WidgetPicture.Colors }

private func picture(_ theme: Named, _ change: (inout WidgetPicture) -> Void = { _ in }) -> WidgetPicture {
    var made = WidgetPicture.sample()
    made.look = WidgetPicture.Theme(mode: "system", light: theme.light, dark: theme.dark)
    made.buy = WidgetPicture.Buy(count: 23, lines: ["Eggs (24)", "Buttermilk", "Collards", "Rice", "Butter", "Onions", "Chicken thighs (3 lb)", "Cornmeal", "Pinto beans", "Apples", "Sweet potatoes", "Oats", "Limes", "Flour"])
    change(&made)
    return made
}

private struct Tile: View {
    let picture: WidgetPicture?
    let theme: WidgetPicture.Theme
    let size: WidgetSize
    let dark: Bool
    var date = Date()
    var covered = false

    var body: some View {
        let paint = WidgetPaint(theme, phoneIsDark: dark)
        let wide: CGFloat = size == .small ? 170 : 364, high: CGFloat = size == .large ? 382 : 170
        HomeWidgetView(picture: picture, date: date, size: size, paint: paint)
            .redacted(reason: covered ? .privacy : [])
            .padding(16).frame(width: wide, height: high).background(paint.page).clipShape(RoundedRectangle(cornerRadius: 24))
    }
}

private struct Sheet: View {
    let themes: [Named]
    let dark: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            ForEach(themes, id: \.name) { theme in
                let made = picture(theme)
                HStack(spacing: 16) { Tile(picture: made, theme: made.look, size: .small, dark: dark); Tile(picture: made, theme: made.look, size: .medium, dark: dark) }
            }
        }.padding(16).background(Color.gray)
    }
}

/// What can go wrong: long words, nothing planned, nothing to buy, an old picture, one past its week, off, covered, big text.
private struct Odd: View {
    let theme: Named

    var body: some View {
        let long = picture(theme) { $0.dinners?[0].dinner = "Slow cooked chicken with dumplings, collards and a skillet of cornbread"; $0.buy?.lines[0] = "The big bag of stone ground cornmeal from the mill" }
        let none = picture(theme) { $0.dinners?[0].dinner = ""; $0.dinners?[1].dinner = ""; $0.buy = WidgetPicture.Buy(count: 0, lines: []) }
        let longNone = picture(theme) { $0.dinners?[0].dinner = long.dinners?[0].dinner ?? ""; $0.dinners?[1].dinner = "Chicken spaghetti with the peppers, baked in the big dish"; $0.buy = WidgetPicture.Buy(count: 0, lines: []) }
        let old = picture(theme) { $0.day = "2026-12-30"; $0.words["from"] = "From Dec 30" }
        let noList = picture(theme) { $0.buy = nil }
        let look = long.look
        let nextMonth = Date().addingTimeInterval(30 * 24 * 3600)
        HStack(alignment: .top, spacing: 16) {
            VStack(spacing: 16) {
                ForEach(Array([long, none, longNone, old, noList].enumerated()), id: \.offset) { _, one in
                    HStack(spacing: 16) { Tile(picture: one, theme: look, size: .small, dark: false); Tile(picture: one, theme: look, size: .medium, dark: false) }
                }
                HStack(spacing: 16) { Tile(picture: nil, theme: look, size: .small, dark: false); Tile(picture: nil, theme: look, size: .medium, dark: false) }
                HStack(spacing: 16) { Tile(picture: long, theme: look, size: .small, dark: false, covered: true); Tile(picture: long, theme: look, size: .medium, dark: false, covered: true) }
            }
            VStack(spacing: 16) {
                Tile(picture: long, theme: look, size: .large, dark: false)
                Tile(picture: long, theme: look, size: .medium, dark: false, date: nextMonth)
                Tile(picture: long, theme: look, size: .large, dark: true).environment(\.dynamicTypeSize, .accessibility1)
            }
        }.padding(16).background(Color.gray)
    }
}

@main
struct WidgetSheetApp: App {
    var body: some Scene { WindowGroup { Text("Drawing").task { await draw() } } }

    @MainActor private func draw() async {
        let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        guard let file = Bundle.main.url(forResource: "themes", withExtension: "json"), let data = try? Data(contentsOf: file),
              let themes = try? JSONDecoder().decode([Named].self, from: data) else { fatalError("no themes") }
        func keep(_ view: some View, _ name: String) {
            let renderer = ImageRenderer(content: view)
            renderer.scale = 2
            try? renderer.uiImage?.pngData()?.write(to: folder.appendingPathComponent(name))
        }
        keep(Sheet(themes: themes, dark: false), "widget-light.png")
        keep(Sheet(themes: themes, dark: true), "widget-dark.png")
        keep(Odd(theme: themes[0]), "widget-odd.png")
        try? "done".write(to: folder.appendingPathComponent("done.txt"), atomically: true, encoding: .utf8)
    }
}
