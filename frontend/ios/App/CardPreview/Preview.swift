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
    let rows = ["classic", "plain", "cyber", "school", "term", "cute"].map { theme in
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
