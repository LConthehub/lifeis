import SwiftUI

/// What the Home Screen widget shows, and how it looks. No WidgetKit here, so CardPreview can draw it for a picture too.
/// The iPhone app leaves the picture in the App Group (App/LifeIsWidget.swift, frontend/src/device/homeWidget.js), only while
/// the person has the widget on in Settings. No picture means it is off, or they signed out: nothing of theirs shows.
struct WidgetPicture: Decodable {
    struct Night: Decodable { var day: String; var dinner: String }
    struct Buy: Decodable { var count: Int; var lines: [String] }
    struct Colors: Decodable { var page: String; var text: String; var title: String; var head: String }
    struct Theme: Decodable { var mode: String; var light: Colors; var dark: Colors }

    /// The day it was made, "2027-01-31".
    var day: String
    var dinners: [Night]?
    var buy: Buy?
    var words: [String: String]
    var look: Theme

    static let group = "group.living.lifeis.app"
    static let key = "homeWidget"

    static func load() -> WidgetPicture? {
        guard let text = UserDefaults(suiteName: group)?.string(forKey: key), let data = text.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(WidgetPicture.self, from: data)
    }

    /// "2027-01-31" for a moment, in the phone's own time.
    static func dayText(_ date: Date) -> String {
        let parts = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    /// That day's dinner, "" when none is planned, or nil when the picture does not reach that day.
    func dinner(on date: Date) -> String? { dinners?.first { $0.day == WidgetPicture.dayText(date) }?.dinner }

    func word(_ key: String, _ fallback: String) -> String {
        if let found = words[key], !found.isEmpty { return found }
        return fallback
    }

    /// Made-up words, for the picture in the phone's list of widgets.
    static func sample(_ now: Date = Date()) -> WidgetPicture {
        let days = (0..<2).map { dayText(Calendar.current.date(byAdding: .day, value: $0, to: now) ?? now) }
        return WidgetPicture(
            day: days[0],
            dinners: [Night(day: days[0], dinner: "Chicken and rice"), Night(day: days[1], dinner: "Skillet cornbread and beans")],
            buy: Buy(count: 6, lines: ["Eggs (24)", "Buttermilk", "Collards", "Rice", "Butter", "Onions"]),
            words: [:],
            look: Theme(mode: "system", light: Colors(page: "#f1e5c8", text: "#33291f", title: "#c2470f", head: "#2f6b2a"),
                        dark: Colors(page: "#2a190d", text: "#fbf4e4", title: "#f9d27a", head: "#f9d27a")))
    }
}

/// The two pages a tap opens (frontend/src/device/main.jsx), and the switch in Settings while the widget is off.
enum WidgetPage {
    static let week = URL(string: "living.lifeis.app://open/week")!
    static let groceries = URL(string: "living.lifeis.app://open/groceries")!
    static let settings = URL(string: "living.lifeis.app://open/widgets")!
}

enum WidgetSize { case small, medium, large }

/// The theme's colors, light or dark as Life Is is set.
struct WidgetPaint {
    let page: Color, text: Color, title: Color, head: Color

    init(_ theme: WidgetPicture.Theme, phoneIsDark: Bool) {
        let dark = theme.mode == "dark" || (theme.mode != "light" && phoneIsDark)
        let colors = dark ? theme.dark : theme.light
        page = WidgetPaint.color(colors.page, dark ? 0x2a190d : 0xf1e5c8)
        text = WidgetPaint.color(colors.text, dark ? 0xfbf4e4 : 0x33291f)
        title = WidgetPaint.color(colors.title, dark ? 0xfbf4e4 : 0x33291f)
        head = WidgetPaint.color(colors.head, dark ? 0xfbf4e4 : 0x33291f)
    }

    private static func color(_ hex: String, _ instead: UInt32) -> Color {
        let number = hex.count == 7 && hex.hasPrefix("#") ? UInt32(hex.dropFirst(), radix: 16) ?? instead : instead
        return Color(.sRGB, red: Double((number >> 16) & 255) / 255, green: Double((number >> 8) & 255) / 255, blue: Double(number & 255) / 255, opacity: 1)
    }
}

struct HomeWidgetView: View {
    let picture: WidgetPicture?
    let date: Date
    let size: WidgetSize
    let paint: WidgetPaint

    var body: some View {
        if let picture {
            Group {
                switch size {
                case .small:
                    VStack(alignment: .leading, spacing: 0) { dinner(picture); Spacer(minLength: 6); count(picture) }
                case .medium:
                    if picture.dinners != nil, picture.buy?.count == 0 {
                        // Nothing to buy takes a few words, so dinner gets the whole width and long names fit.
                        VStack(alignment: .leading, spacing: 2) {
                            HStack(alignment: .firstTextBaseline, spacing: 12) {
                                Link(destination: WidgetPage.week) { head(picture.word("dinner", "Dinner")).frame(maxWidth: .infinity, alignment: .leading) }
                                Link(destination: WidgetPage.groceries) { nothing(picture) }
                            }
                            Link(destination: WidgetPage.week) { column { dinner(picture, headed: false) } }
                        }
                    } else {
                        HStack(alignment: .top, spacing: 16) {
                            Link(destination: WidgetPage.week) { column { dinner(picture) } }
                            if picture.buy != nil { Link(destination: WidgetPage.groceries) { column { count(picture); lines(picture) } } }
                        }
                    }
                case .large:
                    VStack(alignment: .leading, spacing: 14) {
                        Link(destination: WidgetPage.week) { dinner(picture).frame(maxWidth: .infinity, alignment: .leading) }
                        if picture.buy != nil { Link(destination: WidgetPage.groceries) { column { count(picture); lines(picture) } } }
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            // Dinner and the list are the person's own: on a locked iPad or iPhone (Today View, StandBy) Apple can cover them.
            .privacySensitive()
        } else {
            VStack(alignment: .leading, spacing: 4) {
                Text("Life Is").font(.headline).foregroundStyle(paint.title)
                Text(WidgetOffWords.off).font(.subheadline).foregroundStyle(paint.text)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        }
    }

    private func column<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 2, content: content).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    @ViewBuilder private func dinner(_ picture: WidgetPicture, headed: Bool = true) -> some View {
        if picture.dinners != nil {
            let tonight = picture.dinner(on: date)
            let tomorrow = picture.dinner(on: Calendar.current.date(byAdding: .day, value: 1, to: date) ?? date) ?? ""
            VStack(alignment: .leading, spacing: 2) {
                if headed { head(picture.word("dinner", "Dinner")) }
                // Past the week in the picture there is nothing true to say about tonight.
                Text(tonight == nil ? picture.word("old", "Open Life Is to bring this up to date.") : tonight == "" ? picture.word("noDinner", "No dinner planned") : tonight ?? "")
                    .font(size == .large ? .title3.bold() : .headline).foregroundStyle(paint.title)
                    .lineLimit(size == .small ? 3 : 4).minimumScaleFactor(0.85)
                if size != .small, !tomorrow.isEmpty {
                    Text(picture.word("tomorrow", "Tomorrow: {dinner}").replacingOccurrences(of: "{dinner}", with: tomorrow))
                        .font(.footnote).foregroundStyle(paint.text).lineLimit(2).padding(.top, 2)
                }
            }
            .multilineTextAlignment(.leading)   // a Link centers its words, like a button
        }
    }

    private func head(_ words: String) -> some View {
        Text(words).font(.footnote.bold()).foregroundStyle(paint.head).lineLimit(1)
    }

    /// "Nothing to buy." on one line, with the day it is from when that is not today.
    private func nothing(_ picture: WidgetPicture) -> some View {
        let from = picture.day == WidgetPicture.dayText(date) ? nil : picture.words["from"]
        return Text([picture.word("nothing", "Nothing to buy."), from].compactMap { $0 }.joined(separator: " · "))
            .font(.footnote).foregroundStyle(paint.text).lineLimit(1)
    }

    @ViewBuilder private func count(_ picture: WidgetPicture) -> some View {
        if let buy = picture.buy {
            VStack(alignment: .leading, spacing: 1) {
                head(picture.word("groceries", "Groceries"))
                Text(buy.count == 0 ? picture.word("nothing", "Nothing to buy.") : picture.word("toBuy", "{n} to buy").replacingOccurrences(of: "{n}", with: String(buy.count)))
                    .font(size == .small ? .subheadline : .footnote).foregroundStyle(paint.text).lineLimit(1)
                // A picture from an earlier day says so: someone may have shopped since.
                if picture.day != WidgetPicture.dayText(date), let from = picture.words["from"] {
                    Text(from).font(.caption2).foregroundStyle(paint.text).lineLimit(1)
                }
            }
        }
    }

    /// As many lines as there is room for, at whatever text size the person uses.
    @ViewBuilder private func lines(_ picture: WidgetPicture) -> some View {
        if let buy = picture.buy, !buy.lines.isEmpty {
            ViewThatFits(in: .vertical) {
                ForEach([12, 10, 9, 8, 7, 6, 5, 4, 3, 2], id: \.self) { room in
                    let shown = HomeWidgetView.shown(buy, room, picture.word("more", "and {n} more"))
                    VStack(alignment: .leading, spacing: 3) {
                        ForEach(Array(shown.enumerated()), id: \.offset) { _, line in
                            Text(line).font(.subheadline).foregroundStyle(paint.text).lineLimit(1)
                        }
                    }
                }
                Color.clear.frame(height: 0)
            }
            .padding(.top, 4)
        }
    }

    /// The first lines, and "and 9 more" in the last place when some are left out.
    static func shown(_ buy: WidgetPicture.Buy, _ room: Int, _ more: String) -> [String] {
        if buy.count <= room && buy.lines.count >= buy.count { return Array(buy.lines.prefix(buy.count)) }
        let take = Array(buy.lines.prefix(room - 1))
        return take + [more.replacingOccurrences(of: "{n}", with: String(buy.count - take.count))]
    }
}

/// Said before Life Is has handed over any words, so it goes by the phone's language.
enum WidgetOffWords {
    private static let spanish = Locale.preferredLanguages.first?.hasPrefix("es") ?? false
    static let off = spanish ? "Toca para activar este widget en Ajustes." : "Tap to turn on this widget in Settings."
    static let name = spanish ? "Cena y compras" : "Dinner and groceries"
    static let about = spanish ? "La cena de hoy y lo que falta comprar." : "Tonight's dinner and what is still to buy."
}
