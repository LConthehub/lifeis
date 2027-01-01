import SwiftUI
import WidgetKit

/// Everything Life Is puts outside the app on an iPhone or iPad: the Home Screen widget, and cooking on the Lock Screen.
@main
struct LifeIsOnThePhone: WidgetBundle {
    var body: some Widget {
        HomeWidget()
        CookingNowWidget()
    }
}

/// The Home Screen widget: tonight's dinner and what is still to buy, drawn from the picture the iPhone app left
/// (HomeWidgetView.swift). It never opens the encrypted records and changes nothing; a tap opens the Week or the list.
/// There is no Lock Screen size on purpose, because anyone can read a Lock Screen.
struct HomeWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "LifeIsHome", provider: HomeWidgetProvider()) { HomeWidgetPlace(entry: $0) }
            .configurationDisplayName(WidgetOffWords.name)
            .description(WidgetOffWords.about)
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

struct HomeWidgetEntry: TimelineEntry {
    let date: Date
    let picture: WidgetPicture?
}

struct HomeWidgetProvider: TimelineProvider {
    func placeholder(in context: Context) -> HomeWidgetEntry { HomeWidgetEntry(date: Date(), picture: .sample()) }

    /// In the phone's list of widgets made-up words show until there is a picture.
    func getSnapshot(in context: Context, completion: @escaping (HomeWidgetEntry) -> Void) {
        completion(HomeWidgetEntry(date: Date(), picture: WidgetPicture.load() ?? (context.isPreview ? .sample() : nil)))
    }

    /// Now, and each of the next 8 midnights, so the dinner changes with the day without Life Is being opened. Life Is asks for a
    /// new one whenever something changes.
    func getTimeline(in context: Context, completion: @escaping (Timeline<HomeWidgetEntry>) -> Void) {
        let picture = WidgetPicture.load()
        let now = Date()
        let today = Calendar.current.startOfDay(for: now)
        let days = picture == nil ? [] : (1...8).compactMap { Calendar.current.date(byAdding: .day, value: $0, to: today) }
        // After a restart the phone keeps the picture locked until it is first unlocked. With none to read, look again soon.
        let again: TimelineReloadPolicy = picture == nil ? .after(now.addingTimeInterval(20 * 60)) : .never
        completion(Timeline(entries: ([now] + days).map { HomeWidgetEntry(date: $0, picture: picture) }, policy: again))
    }
}

/// Finds out how big it is and whether the phone is dark, and puts the theme's paper behind.
private struct HomeWidgetPlace: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var scheme
    let entry: HomeWidgetEntry

    var body: some View {
        let paint = WidgetPaint(entry.picture?.look ?? WidgetPicture.sample().look, phoneIsDark: scheme == .dark)
        let size: WidgetSize = family == .systemSmall ? .small : family == .systemMedium ? .medium : .large
        HomeWidgetView(picture: entry.picture, date: entry.date, size: size, paint: paint)
            .widgetURL(entry.picture == nil ? WidgetPage.settings : WidgetPage.week)
            .onPaper(paint.page)
    }
}

private extension View {
    @ViewBuilder func onPaper(_ color: Color) -> some View {
        if #available(iOS 17.0, *) { containerBackground(color, for: .widget) } else { padding().background(color) }
    }
}
