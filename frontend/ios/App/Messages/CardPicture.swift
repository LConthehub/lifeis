import CoreText
import SwiftUI
import UIKit

// The look of a message card ("Paper", the owner's pick, Dec 23, 2026): the theme's bar on top, then its paper, box,
// heading color, font and corner. CardPicture draws the picture a card shows in the chat. CardLook gives the
// extension's own screens the same colors and fonts. The colors come from CardLooks.swift, made by
// frontend/scripts/themes.mjs; the pages draw the same card for Android (frontend/src/cardPicture.js).
// Written for Swift 5 and iOS 15. Not yet tried on a real iPhone. See docs/iphone.md.

/// The fonts in the Fonts folder. Each file is named "LifeIsCard-<file>" inside (scripts/make-card-fonts.py).
enum CardFont {
    private static var tried: Set<String> = []

    private static func ready(_ file: String) -> Bool {
        let name = "LifeIsCard-" + file
        if !tried.contains(file) {
            tried.insert(file)
            if let url = Bundle.main.url(forResource: file, withExtension: "ttf", subdirectory: "Fonts") {
                CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
            }
        }
        return UIFont(name: name, size: 12) != nil
    }

    /// The first file's font. Letters it lacks come from the next file, then from the phone's own fonts.
    static func get(_ files: [String], _ size: CGFloat, bold: Bool = false) -> UIFont {
        let found = files.filter { ready($0) }
        guard let first = found.first, let font = UIFont(name: "LifeIsCard-" + first, size: size) else {
            return UIFont.systemFont(ofSize: size, weight: bold ? .bold : .medium)
        }
        let rest = found.dropFirst().map { UIFontDescriptor(name: "LifeIsCard-" + $0, size: size) }
        if rest.isEmpty { return font }
        return UIFont(descriptor: font.fontDescriptor.addingAttributes([.cascadeList: Array(rest)]), size: size)
    }
}

/// One theme, light or dark, ready to draw with.
struct CardLook {
    let id: String
    let dark: Bool
    let theme: CardTheme
    let colors: CardColors

    init(_ name: String?, dark: Bool) {
        let known = name.flatMap { cardThemes[$0] == nil ? nil : $0 } ?? "classic"
        id = known
        self.dark = dark
        theme = cardThemes[known]!
        colors = dark ? theme.dark : theme.light
    }

    static func ink(_ hex: UInt32) -> UIColor {
        return UIColor(red: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255,
                       blue: CGFloat(hex & 255) / 255, alpha: 1)
    }

    func display(_ size: CGFloat) -> UIFont { return CardFont.get(theme.display, size * CGFloat(theme.bigger), bold: true) }
    func sans(_ size: CGFloat) -> UIFont { return CardFont.get([theme.sans], size) }
    func bold(_ size: CGFloat) -> UIFont { return CardFont.get([theme.bold], size, bold: true) }

    // For the screens: the same fonts, growing with the person's text size.
    func displayText(_ size: CGFloat) -> Font { return Font(UIFontMetrics(forTextStyle: .title2).scaledFont(for: display(size))) }
    func sansText(_ size: CGFloat) -> Font { return Font(UIFontMetrics(forTextStyle: .body).scaledFont(for: sans(size))) }
    func boldText(_ size: CGFloat) -> Font { return Font(UIFontMetrics(forTextStyle: .body).scaledFont(for: bold(size))) }

    var page: Color { return Color(CardLook.ink(colors.page)) }
    var box: Color { return Color(CardLook.ink(colors.box)) }
    var line: Color { return Color(CardLook.ink(colors.line)) }
    var bar: Color { return Color(CardLook.ink(colors.bar)) }
    var barText: Color { return Color(CardLook.ink(colors.barText)) }
    var title: Color { return Color(CardLook.ink(colors.title)) }
    var shade: Color { return Color(CardLook.ink(colors.shade)) }
    var head: Color { return Color(CardLook.ink(colors.head)) }
    var text: Color { return Color(CardLook.ink(colors.text)) }
    var button: Color { return Color(CardLook.ink(colors.button)) }
    var corner: CGFloat { return CGFloat(theme.corner) }
}

/// What a card's picture says. Short on purpose: opened, the card shows the rest.
struct CardFace {
    struct Row {
        var text: String
        /// An empty check box in front.
        var box = false
        /// At the right end: how many votes.
        var count = ""
        var strong = false
    }
    var kind: String
    var title: String
    var rows: [Row] = []
    /// Under the rows, in the small heading color: "and 2 more".
    var more = ""
    /// An event's day, set large, and its time under it.
    var big = ""
    var small = ""
    /// Looks like a button: a tap anywhere on the card opens it.
    var tap = ""
}

extension Card {
    /// The day and the time apart, when the card carries the time on its own.
    var dayAndTime: (day: String, time: String) {
        let tail = ", " + tm
        if !tm.isEmpty && wh.hasSuffix(tail) { return (String(wh.dropLast(tail.count)), tm) }
        return (wh, "")
    }

    func face(_ words: ShareWords) -> CardFace {
        var face = CardFace(kind: words.kind(k), title: ti)
        switch k {
        case "list":
            face.rows = ln.prefix(4).map { CardFace.Row(text: $0, box: true) }
            let left = ln.count - face.rows.count + more
            if left > 0 { face.more = words.andMore(left) }
        case "recipe":
            face.rows = ln.prefix(3).map { CardFace.Row(text: $0) }
            let left = ln.count - face.rows.count + more
            let steps = st.count + moreSteps
            face.more = [left > 0 ? words.andMore(left) : "", steps > 0 ? words.stepCount(steps) : ""]
                .filter { !$0.isEmpty }.joined(separator: ", ")
        case "event":
            face.big = dayAndTime.day
            face.small = dayAndTime.time
        case "vote":
            let counts = tally()
            let best = winnerIndex()
            face.rows = opts.enumerated().map { index, option in
                CardFace.Row(text: option, count: String(counts[index]), strong: index == best)
            }
            face.tap = words.tapToVote
        case "grab":
            if got { face.more = "\u{2713} " + words.gotIt } else { face.tap = words.gotIt }
        default:
            break
        }
        return face
    }
}

enum CardPicture {
    /// The card is drawn this wide, in points. Messages takes 6 points off each side (Apple's note on
    /// MSMessageTemplateLayout.image) and rounds the corners itself, so the paper runs to every edge.
    static let width: CGFloat = 300

    static func draw(_ face: CardFace, _ look: CardLook) -> UIImage {
        // Once to measure, once to draw: the same steps, so nothing can be cut off.
        let height = ceil(lay(face, look, nil, .greatestFiniteMagnitude))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 3
        format.opaque = true
        return UIGraphicsImageRenderer(size: CGSize(width: width, height: height), format: format).image { context in
            _ = lay(face, look, context.cgContext, height)
        }
    }

    private static func words(_ text: String, _ font: UIFont, _ color: UInt32, _ align: NSTextAlignment = .natural) -> NSAttributedString {
        let style = NSMutableParagraphStyle()
        style.alignment = align
        style.lineBreakMode = .byWordWrapping
        return NSAttributedString(string: text, attributes: [.font: font, .foregroundColor: CardLook.ink(color), .paragraphStyle: style])
    }

    /// Draws (or only measures) words in a column, at most `lines` lines, the last one ending in "…". Gives the height.
    @discardableResult
    private static func put(_ text: NSAttributedString, _ x: CGFloat, _ y: CGFloat, _ wide: CGFloat, lines: Int, _ on: CGContext?) -> CGFloat {
        guard text.length > 0, let font = text.attribute(.font, at: 0, effectiveRange: nil) as? UIFont else { return 0 }
        let options: NSStringDrawingOptions = [.usesLineFragmentOrigin, .usesFontLeading, .truncatesLastVisibleLine]
        let full = ceil(text.boundingRect(with: CGSize(width: wide, height: .greatestFiniteMagnitude), options: options, context: nil).height)
        let most = ceil((font.lineHeight + max(font.leading, 0)) * CGFloat(lines)) + 2
        let tall = min(full, most)
        if on != nil {
            text.draw(with: CGRect(x: x, y: y, width: wide, height: tall), options: options, context: nil)
        }
        return tall
    }

    private static func fill(_ rect: CGRect, _ color: UInt32, _ on: CGContext?, corner: CGFloat = 0) {
        guard on != nil else { return }
        CardLook.ink(color).setFill()
        UIBezierPath(roundedRect: rect, cornerRadius: min(corner, rect.height / 2)).fill()
    }

    /// Every step of the card, top to bottom. With no context it only measures. Gives the full height.
    private static func lay(_ face: CardFace, _ look: CardLook, _ on: CGContext?, _ height: CGFloat) -> CGFloat {
        let c = look.colors
        if on != nil { fill(CGRect(x: 0, y: 0, width: width, height: height), c.page, on) }

        // The bar: "Life Is" and what kind of card this is.
        let side: CGFloat = 19
        let name = words("Life Is", look.display(15), c.barText)
        let nameSize = name.size()
        let kind = words(face.kind, look.sans(14), c.barText, .right)
        let barHeight = max(38, ceil(nameSize.height) + 14)
        fill(CGRect(x: 0, y: 0, width: width, height: barHeight), c.bar, on)
        if on != nil { name.draw(at: CGPoint(x: side, y: (barHeight - nameSize.height) / 2)) }
        let kindTall = put(kind, 0, 0, width - side * 2 - nameSize.width - 12, lines: 1, nil)
        put(kind, side + nameSize.width + 12, (barHeight - kindTall) / 2, width - side * 2 - nameSize.width - 12, lines: 1, on)

        // The box, drawn before its words once its height is known.
        let edge: CGFloat = 13
        let boxTop = barHeight + 11
        if on != nil {
            let boxRect = CGRect(x: edge, y: boxTop, width: width - edge * 2, height: height - boxTop - 12)
            fill(boxRect, c.line, on, corner: look.corner)
            fill(boxRect.insetBy(dx: 1, dy: 1), c.box, on, corner: max(look.corner - 1, 0))
        }

        let x = edge + 15
        let wide = width - x * 2
        var y = boxTop + 13

        // The title, with the theme's shadow behind it.
        let titleFont = look.display(23)
        let title = words(face.title, titleFont, c.title)
        if let context = on, look.theme.shadow != "none" {
            context.saveGState()
            if look.theme.shadow == "offset" {
                put(words(face.title, titleFont, c.shade), x + 1.5, y + 1.5, wide, lines: 3, on)
            } else {
                context.setShadow(offset: .zero, blur: 24, color: CardLook.ink(c.shade).cgColor)
                put(title, x, y, wide, lines: 3, on)
            }
            context.restoreGState()
        }
        y += put(title, x, y, wide, lines: 3, on) + 6

        if !face.big.isEmpty { y += put(words(face.big, look.display(19), c.head), x, y, wide, lines: 2, on) + 2 }
        if !face.small.isEmpty { y += put(words(face.small, look.sans(16), c.text), x, y, wide, lines: 1, on) }

        for row in face.rows {
            fill(CGRect(x: x, y: y, width: wide, height: 1), c.line, on)
            y += 7
            let font = row.strong ? look.bold(15) : look.sans(15)
            var left = x
            if row.box {
                let square = CGRect(x: x + 1, y: y + (font.lineHeight - 13) / 2, width: 13, height: 13)
                if on != nil {
                    CardLook.ink(c.head).setStroke()
                    let path = UIBezierPath(roundedRect: square, cornerRadius: min(4, look.corner))
                    path.lineWidth = 2
                    path.stroke()
                }
                left += 23
            }
            let count = words(row.count, look.bold(15), c.head, .right)
            let room = row.count.isEmpty ? 0 : ceil(count.size().width) + 10
            if !row.count.isEmpty { put(count, x + wide - room, y, room, lines: 1, on) }
            y += put(words(row.text, font, c.text), left, y, x + wide - left - room, lines: 2, on) + 6
        }
        if !face.more.isEmpty {
            fill(CGRect(x: x, y: y, width: wide, height: 1), c.line, on)
            y += 8
            y += put(words(face.more, look.bold(15), c.head), x, y, wide, lines: 2, on)
        }
        if !face.tap.isEmpty {
            y += 6
            let label = words(face.tap, look.bold(15), 0xffffff, .center)
            let tall = put(label, x, y, wide - 20, lines: 1, nil)
            let button = CGRect(x: x, y: y, width: wide, height: tall + 20)
            fill(button, c.button, on, corner: look.corner)
            put(label, x + 10, y + 10, wide - 20, lines: 1, on)
            y += button.height
        }
        return y + 14 + 12
    }
}
