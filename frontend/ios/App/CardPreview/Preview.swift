import SwiftUI
import UIKit

// Not part of the iPhone app. A small app GitHub builds and opens in the iPhone Simulator to take pictures of the
// message cards and the Messages screens, so a change can be looked at without a phone (scripts/card-pictures.sh).
// It uses the extension's own files (../Messages), so what it draws is what the extension draws. The words are made up.

private func sample(_ kind: String, spanish: Bool = false) -> Card {
    var card: Card
    switch kind {
    case "list":
        card = Card(kind: "list", title: spanish ? "Compras" : "Groceries")
        card.ln = spanish ? ["Huevos (24)", "Leche entera", "Muslos de pollo (3 lb)", "Piña", "Mantequilla"]
            : ["Eggs (24)", "Whole milk", "Chicken thighs (3 lb)", "Collards", "Butter", "Rice"]
    case "event":
        card = Card(kind: "event", title: spanish ? "Cena de Año Nuevo" : "New Year's supper")
        card.wh = spanish ? "viernes, 1 de ene, 5:00 p. m." : "Friday, Jan 1, 5:00 PM"
        card.tm = spanish ? "5:00 p. m." : "5:00 PM"
    case "recipe":
        card = Card(kind: "recipe", title: "Skillet cornbread")
        card.ln = ["2 cups cornmeal", "2 cups buttermilk", "2 eggs", "1 tsp salt", "1 tsp baking soda", "Bacon grease, for the pan"]
        card.st = ["Heat the oven and the skillet to 450.", "Stir it all together.", "Pour it in the hot skillet.", "Bake 20 minutes.", "Turn it out."]
    case "vote":
        card = Card(kind: "vote", title: "What's for dinner?")
        card.opts = ["Tacos", "Chicken and rice", "Soup"]
        card.votes = ["a": 0, "b": 0, "c": 1]
    default:
        card = Card(kind: "grab", title: "Buttermilk")
        card.gid = 7
    }
    return card
}

private func samplePicture(_ theme: String, _ mode: String) -> SharePicture {
    var picture = SharePicture()
    picture.at = Double(nowMilliseconds())
    picture.who = "someone"
    picture.look = PictureLook(theme: theme, mode: mode)
    picture.lists = [PictureList(id: "grocery", name: "Groceries", lines: ["Eggs (24)", "Buttermilk"], ids: [1, 7]),
                     PictureList(id: "media-1", name: "Movies to watch", lines: ["One", "Two", "Three"], ids: nil)]
    picture.events = [PictureEvent(id: "1", title: "New Year's supper", when: "Friday, Jan 1, 5:00 PM", time: "5:00 PM")]
    picture.meals = [PictureMeal(title: "Tacos"), PictureMeal(title: "Chicken and rice"), PictureMeal(title: "Soup")]
    return picture
}

/// Every theme down the side, the five kinds across, as one picture.
private func sheet(dark: Bool) -> UIImage {
    let words = ShareWords(table: [:])
    var long = sample("list")
    long.ti = "A very long name for a list that goes on and on to see where it stops"
    var got = sample("grab")
    got.got = true
    let cards = [sample("list"), sample("event"), sample("recipe"), sample("vote"), sample("grab"), got, sample("event", spanish: true), long]
    let rows = ["classic", "plain", "cyber", "school", "term", "cute", "cape", "ship", "motel", "frog", "island"].map { theme in
        cards.map { CardPicture.draw($0.face(words), CardLook(theme, dark: dark)) }
    }
    let tall = rows.map { ($0.map { $0.size.height }.max() ?? 0) + 16 }
    let format = UIGraphicsImageRendererFormat()
    format.scale = 2
    let size = CGSize(width: CGFloat(cards.count) * 316 + 16, height: tall.reduce(16, +))
    return UIGraphicsImageRenderer(size: size, format: format).image { context in
        (dark ? UIColor.black : UIColor.white).setFill()
        context.fill(CGRect(origin: .zero, size: size))
        var y: CGFloat = 16
        for (index, row) in rows.enumerated() {
            for (column, picture) in row.enumerated() { picture.draw(at: CGPoint(x: 16 + CGFloat(column) * 316, y: y)) }
            y += tall[index]
        }
    }
}

/// What can be checked without looking: every theme's fonts are the ones asked for, the paper and the bar have the theme's
/// colors, and a card survives the trip through its address with its look.
private func report() -> String {
    var lines: [String] = []
    func say(_ ok: Bool, _ what: String) { lines.append((ok ? "PASS " : "FAIL ") + what) }
    for (id, theme) in cardThemes.sorted(by: { $0.key < $1.key }) {
        let look = CardLook(id, dark: true)
        let got = [look.display(20), look.sans(15), look.bold(15)].map { $0.fontName }
        say(got == ["LifeIsCard-" + theme.display[0], "LifeIsCard-" + theme.sans, "LifeIsCard-" + theme.bold], id + " fonts: " + got.joined(separator: ", "))
        for dark in [false, true] {
            let colors = dark ? theme.dark : theme.light
            let picture = CardPicture.draw(sample("vote").face(ShareWords(table: [:])), CardLook(id, dark: dark))
            let bar = pixel(picture, 4, 4), page = pixel(picture, 4, picture.size.height - 4)
            say(bar == colors.bar && page == colors.page, id + (dark ? " dark" : " light") + ": " + String(Int(picture.size.width)) + " by " + String(Int(picture.size.height))
                + ", bar " + String(bar, radix: 16) + ", paper " + String(page, radix: 16))
        }
    }
    var sent = sample("event", spanish: true)
    sent.th = "school"
    sent.dk = true
    let back = sent.url().flatMap { Card.from(url: $0) }
    say(back == sent && back?.dayAndTime.time == "5:00 p. m.", "a card comes back from its address the same")
    sent.th = "no-such-theme"
    say(sent.url().flatMap { Card.from(url: $0) }?.th == nil, "a theme this version does not have is dropped")
    return lines.joined(separator: "\n") + "\n"
}

private func pixel(_ image: UIImage, _ x: CGFloat, _ y: CGFloat) -> UInt32 {
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    let context = CGContext(data: nil, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    // One point of the picture, moved to the only point there is. Core Graphics counts from the bottom.
    context.draw(image.cgImage!, in: CGRect(x: -x, y: y - image.size.height + 1, width: image.size.width, height: image.size.height))
    let bytes = context.data!.assumingMemoryBound(to: UInt8.self)
    return UInt32(bytes[0]) << 16 | UInt32(bytes[1]) << 8 | UInt32(bytes[2])
}

@main
struct PreviewApp: App {
    @StateObject private var model = ShareModel()

    var body: some Scene {
        WindowGroup {
            RootView(model: model).onAppear(perform: start)
        }
    }

    /// Told what to show by its arguments: "sheets", or a theme, "light" or "dark", and a kind of card or "home".
    private func start() {
        let given = Array(CommandLine.arguments.dropFirst())
        if given.first == "sheets" {
            let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            try? sheet(dark: false).pngData()?.write(to: folder.appendingPathComponent("cards-light.png"))
            try? sheet(dark: true).pngData()?.write(to: folder.appendingPathComponent("cards-dark.png"))
            try? report().write(to: folder.appendingPathComponent("report.txt"), atomically: true, encoding: .utf8)
            return
        }
        guard given.count >= 3 else { return }
        model.picture = samplePicture(given[0], given[1])
        model.localId = "a"
        if given[2] != "home" {
            var card = sample(given[2])
            card.th = given[0]
            card.dk = given[1] == "dark"
            model.card = card
            model.fromMe = true
        }
    }
}
