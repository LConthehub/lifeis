import SwiftUI

/// The colors of the theme picked in Life Is (Settings, Look, Theme), in its dark version, for the watch app, the Lock Screen
/// and the watch's Smart Stack. The iPhone's pages send them with each picture (frontend/src/device/watchColors.js, made by
/// frontend/scripts/themes.mjs, which also checks that the words can be read). Missing or unreadable means the classic colors.
/// The pieces on the watch face do not use these: the person's watch face colors them.
struct LookColors: Codable, Hashable {
    /// Each one is "#2a190d".
    let page: String
    let text: String
    let soft: String
    let button: String
    let mark: String
    let row: String

    static let classic = LookColors(page: "#2a190d", text: "#fbf4e4", soft: "#e4cfa4", button: "#8c5a33", mark: "#eead3e", row: "#422a17")
}

struct Look {
    /// Behind everything.
    let page: Color
    let text: Color
    /// Small print: the dish's name, "Step 3 of 8".
    let soft: Color
    /// Next step. Its words are white.
    let button: Color
    /// Timers and check circles.
    let mark: Color
    /// Rows in a list, and the smaller buttons.
    let row: Color

    init(_ sent: LookColors?) {
        let classic = LookColors.classic
        let colors = sent ?? classic
        page = Look.color(colors.page, classic.page)
        text = Look.color(colors.text, classic.text)
        soft = Look.color(colors.soft, classic.soft)
        button = Look.color(colors.button, classic.button)
        mark = Look.color(colors.mark, classic.mark)
        row = Look.color(colors.row, classic.row)
    }

    private static func color(_ hex: String, _ instead: String) -> Color {
        let number = parts(hex) ?? parts(instead) ?? 0
        return Color(.sRGB, red: Double((number >> 16) & 255) / 255, green: Double((number >> 8) & 255) / 255,
                     blue: Double(number & 255) / 255, opacity: 1)
    }

    private static func parts(_ hex: String) -> UInt32? {
        hex.count == 7 && hex.hasPrefix("#") ? UInt32(hex.dropFirst(), radix: 16) : nil
    }
}

private struct LookKey: EnvironmentKey {
    static let defaultValue = Look(nil)
}

extension EnvironmentValues {
    var look: Look {
        get { self[LookKey.self] }
        set { self[LookKey.self] = newValue }
    }
}
