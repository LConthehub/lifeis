// Made by frontend/scripts/themes.mjs. Do not change by hand. How a message card looks in each theme, light and dark.
// The pages draw the same card from frontend/src/cardLooks.js, made at the same time.

struct CardColors {
    let page: UInt32
    let box: UInt32
    let line: UInt32
    let bar: UInt32
    let barText: UInt32
    let title: UInt32
    let shade: UInt32
    let head: UInt32
    let text: UInt32
    let button: UInt32
}

struct CardTheme {
    let corner: Double
    /// "offset" (a flat second color behind the title), "glow" or "none".
    let shadow: String
    /// How much larger this theme's headings are set.
    let bigger: Double
    /// Files in Fonts, without ".ttf". A second display font fills in letters the first lacks.
    let display: [String]
    let sans: String
    let bold: String
    let light: CardColors
    let dark: CardColors
}

let cardThemes: [String: CardTheme] = [
    "classic": CardTheme(
        corner: 14, shadow: "offset", bigger: 1,
        display: ["fraunces-600"], sans: "nunito-600", bold: "nunito-800",
        light: CardColors(page: 0xf1e5c8, box: 0xfbf3e0, line: 0xe4cfa4, bar: 0x5f361b, barText: 0xffffff, title: 0xc2470f, shade: 0xf9d27a, head: 0x2f6b2a, text: 0x33291f, button: 0x734825),
        dark: CardColors(page: 0x2a190d, box: 0x4a301b, line: 0x6b4a2b, bar: 0x5f361b, barText: 0xffffff, title: 0xf9d27a, shade: 0xc2470f, head: 0xf9d27a, text: 0xfbf4e4, button: 0x8c5a33)),
    "plain": CardTheme(
        corner: 10, shadow: "none", bigger: 1,
        display: ["inter-800"], sans: "inter-500", bold: "inter-800",
        light: CardColors(page: 0xf4f5f6, box: 0xffffff, line: 0xdcdfe3, bar: 0xe9ebee, barText: 0x2b3138, title: 0x1f242a, shade: 0xdcdfe3, head: 0x2a6661, text: 0x262b31, button: 0x2a6661),
        dark: CardColors(page: 0x15171a, box: 0x1f2226, line: 0x353a40, bar: 0x1b1d21, barText: 0xe6e8eb, title: 0xf0f1f3, shade: 0x353a40, head: 0x7fc8c1, text: 0xe3e5e8, button: 0x596967)),
    "cyber": CardTheme(
        corner: 4, shadow: "glow", bigger: 1,
        display: ["space-mono-700"], sans: "space-grotesk-500", bold: "space-grotesk-700",
        light: CardColors(page: 0xf3efff, box: 0xffffff, line: 0xcfc4f2, bar: 0x1d0b3d, barText: 0xf3efff, title: 0xa3008a, shade: 0xe7b3ff, head: 0x3d2bd6, text: 0x1b1033, button: 0x5c33c1),
        dark: CardColors(page: 0x0b0418, box: 0x170a2e, line: 0x3a2466, bar: 0x050110, barText: 0xe9e2ff, title: 0xff3dd4, shade: 0x8f0078, head: 0x8fa2ff, text: 0xece6ff, button: 0x723fe9)),
    "school": CardTheme(
        corner: 10, shadow: "none", bigger: 1.25,
        display: ["my-print-bold", "lexend-800"], sans: "atkinson-400", bold: "atkinson-700",
        light: CardColors(page: 0xf6edd6, box: 0xfffdf6, line: 0xc9b78f, bar: 0x8a5a33, barText: 0xffffff, title: 0x24503f, shade: 0xd9cba6, head: 0x0b2a6b, text: 0x26221c, button: 0x375284),
        dark: CardColors(page: 0x24503f, box: 0x1b4032, line: 0x7fa596, bar: 0x8a5a33, barText: 0xffffff, title: 0xffffff, shade: 0x1b4032, head: 0xf3d76b, text: 0xffffff, button: 0x4a6d5e)),
    "term": CardTheme(
        corner: 0, shadow: "glow", bigger: 1.2,
        display: ["vt323-400"], sans: "plex-mono-500", bold: "plex-mono-700",
        light: CardColors(page: 0xf3f5ef, box: 0xfbfcf8, line: 0xb8c7b8, bar: 0x10210f, barText: 0xd6ffd9, title: 0x0f5a1f, shade: 0xb8e6c0, head: 0x0b6b24, text: 0x142016, button: 0x295d2f),
        dark: CardColors(page: 0x050805, box: 0x0b120b, line: 0x1f5f2a, bar: 0x000000, barText: 0x5cff7a, title: 0x5cff7a, shade: 0x1f7a33, head: 0x8dffa3, text: 0xc9f7d0, button: 0x00762a)),
    "cute": CardTheme(
        corner: 22, shadow: "offset", bigger: 1,
        display: ["fredoka-700"], sans: "nunito-600", bold: "nunito-800",
        light: CardColors(page: 0xfff0f7, box: 0xffffff, line: 0xffd9eb, bar: 0x922b69, barText: 0xffffff, title: 0xa73178, shade: 0xfbb3d5, head: 0x542b5c, text: 0x3a1e40, button: 0x893064),
        dark: CardColors(page: 0x1b141e, box: 0x221a26, line: 0x3a2a3e, bar: 0x33182f, barText: 0xf2e7ee, title: 0xf08cc3, shade: 0x5a2140, head: 0xe67eb6, text: 0xf2e7ee, button: 0x8d5472)),
    "azalea": CardTheme(
        corner: 20, shadow: "offset", bigger: 1,
        display: ["fraunces-600"], sans: "nunito-600", bold: "nunito-800",
        light: CardColors(page: 0xFBF1EC, box: 0xFBF1EC, line: 0x9AA38B, bar: 0x2F4A3A, barText: 0xFBF1EC, title: 0xD94F87, shade: 0xF6C4D6, head: 0x2F4A3A, text: 0x3B2A20, button: 0x3f5749),
        dark: CardColors(page: 0x18231D, box: 0x27392e, line: 0x7E8A72, bar: 0x5E2A43, barText: 0xFBF1EC, title: 0xF06BA0, shade: 0x5E2A43, head: 0xF2D16B, text: 0xFBF1EC, button: 0x825a6b)),
]
