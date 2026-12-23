import XCTest

/// Opens Life Is inside the simulator's own Messages app, the way a person would, and takes a picture at each step.
/// Everything is written to /tmp/lifeis-pictures/messages: the pictures, and what was on the screen in words (.txt).
/// Apple's Messages app changes from one iOS to the next, so each step tries a few ways and says what it saw.
@MainActor
final class MessagesPictures: XCTestCase {
    private let box = "/tmp/lifeis-pictures/messages"
    private lazy var chat = XCUIApplication(bundleIdentifier: "com.apple.MobileSMS")
    private lazy var part = XCUIApplication(bundleIdentifier: "living.lifeis.app.messages")

    private func say(_ words: String) {
        print("PICTURES \(words)")
        let file = box + "/steps.txt"
        let old = (try? String(contentsOfFile: file, encoding: .utf8)) ?? ""
        try? (old + words + "\n").write(toFile: file, atomically: true, encoding: .utf8)
    }
    private func rest(_ seconds: Double) { Thread.sleep(forTimeInterval: seconds) }

    private func snap(_ name: String) {
        let shot = XCUIScreen.main.screenshot()
        do { try shot.pngRepresentation.write(to: URL(fileURLWithPath: "\(box)/\(name).png")) } catch { say("not written \(name): \(error)") }
        let kept = XCTAttachment(screenshot: shot, quality: .original)
        kept.name = name; kept.lifetime = .keepAlways
        add(kept)
        var words = chat.debugDescription
        if part.state == .runningForeground { words += "\n\nTHE PART\n" + part.debugDescription }
        try? words.write(toFile: "\(box)/\(name).txt", atomically: true, encoding: .utf8)
        say("picture \(name)")
    }

    private var places: [XCUIApplication] { part.state == .runningForeground ? [chat, part] : [chat] }

    /// The first thing on screen with one of these names that can be touched. `loose` also takes a name that only starts with it.
    private func find(_ names: [String], loose: Bool = false, wait: Double = 0) -> XCUIElement? {
        let until = Date().addingTimeInterval(wait)
        repeat {
            for place in places {
                for name in names {
                    let rule = loose ? NSPredicate(format: "label CONTAINS[c] %@", name) : NSPredicate(format: "label == %@ OR identifier == %@", name, name)
                    for kind in [XCUIElement.ElementType.button, .cell, .staticText, .any] {
                        let all = place.descendants(matching: kind).matching(rule)
                        let count = min(all.count, 6)
                        for i in 0..<max(count, 0) {
                            let one = all.element(boundBy: i)
                            if one.exists && one.isHittable && one.frame.width > 0 { return one }
                        }
                    }
                }
            }
            if wait > 0 { rest(1) }
        } while Date() < until
        return nil
    }

    @discardableResult
    private func touch(_ names: [String], loose: Bool = false, wait: Double = 10) -> Bool {
        guard let one = find(names, loose: loose, wait: wait) else { say("not found: \(names.joined(separator: " / "))"); return false }
        say("touch \(one.label.prefix(60)) at \(one.frame)")
        one.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        rest(2)
        return true
    }

    private func point(_ x: CGFloat, _ y: CGFloat) -> XCUICoordinate {
        return chat.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y))
    }

    /// Where a message is typed.
    private func field(wait: Double = 0) -> XCUIElement? {
        let until = Date().addingTimeInterval(wait)
        let rule = NSPredicate(format: "identifier == 'messageBodyField' OR label IN {'iMessage', 'Message', 'Text Message'} OR placeholderValue IN {'iMessage', 'Message', 'Text Message'}")
        repeat {
            for kind in [XCUIElement.ElementType.textField, .textView, .any] {
                let one = chat.descendants(matching: kind).matching(rule).firstMatch
                if one.exists && one.frame.width > 60 { return one }
            }
            if wait > 0 { rest(1) }
        } while Date() < until
        return nil
    }

    /// The hello pages and questions Messages shows the first time.
    private func clearHellos() {
        for _ in 0..<5 {
            guard let one = find(["Continue", "Not Now", "OK", "Set Up Later", "Done", "Dismiss"]) else { return }
            say("hello page: \(one.label)")
            one.tap(); rest(3)
        }
    }

    private func openChat() -> Bool {
        // Apple's two stand-in people show as +1 (555) 564-8583 and +1 (888) 555-1212.
        for number in ["564-8583", "555-1212", "Kate", "John"] {
            let row = chat.cells.matching(NSPredicate(format: "label CONTAINS %@", number)).firstMatch
            guard row.waitForExistence(timeout: number == "564-8583" ? 25 : 2) else { continue }
            say("chat: \(row.label) at \(row.frame)")
            row.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.4)).tap()
            rest(5); clearHellos()
            if field(wait: 20) != nil { rest(2); clearHellos(); return true }
            snap("02-row-did-not-open")
        }
        snap("02-no-chat")
        say("asking for a new message to Apple's stand-in person")
        if let address = URL(string: "sms:kate-bell@mac.com") { chat.open(address) }
        rest(6); clearHellos()
        return field(wait: 20) != nil
    }

    /// The + beside the message field, then Life Is in its list.
    private func openPart(_ turn: String) -> Bool {
        guard let box = field(wait: 15) else { say("no message field"); return false }
        let line = box.frame
        let beside = chat.buttons.allElementsBoundByIndex.filter { $0.exists && $0.frame.maxX <= line.minX + 12 && abs($0.frame.midY - line.midY) < 40 && $0.frame.width > 10 && line.minX - $0.frame.maxX < 40 }
        if let plus = beside.max(by: { $0.frame.maxX < $1.frame.maxX }) {
            say("plus: \(plus.label) \(plus.identifier) \(plus.frame)")
            plus.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        } else {
            say("plus by place, field at \(line)")
            point(line.minX - 26, line.midY).tap()
        }
        rest(3)
        snap("\(turn)-menu")
        for round in 0..<7 {
            if let one = find(["Life Is"]) {
                say("Life Is at \(one.frame)")
                one.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
                if find(["A recipe"], wait: 45) != nil { rest(3); return true }
                snap("\(turn)-not-open-\(round)")
                if find(["Turn on Messages cards"], loose: true) != nil { say("the part has no picture to read"); return false }
                continue
            }
            if round == 0, let more = find(["More"]) { more.tap(); rest(2); continue }
            // The list goes on below: pull it up, over where the list is.
            let size = chat.frame.size
            let x = min(max(line.minX + 60, 60), size.width - 40)
            point(x, size.height * 0.72).press(forDuration: 0.05, thenDragTo: point(x, size.height * 0.40))
            rest(2)
        }
        snap("\(turn)-no-life-is")
        return false
    }

    private func send(_ name: String) {
        rest(3)
        if !touch(["sendButton", "Send", "Send Message"], wait: 10) { snap("\(name)-not-sent"); return }
        rest(5); clearHellos()
    }

    func testPictures() {
        continueAfterFailure = true
        try? FileManager.default.createDirectory(atPath: box, withIntermediateDirectories: true)
        say("started")
        chat.launch()
        rest(12); clearHellos()
        snap("01-start")
        guard openChat() else { snap("03-stuck"); return XCTFail("No chat") }
        snap("04-chat")
        guard openPart("05") else { snap("06-stuck"); return XCTFail("Life Is did not open") }
        snap("10-home")

        if touch(["A recipe"]) {
            rest(4); snap("11-pick-recipe")
            if touch(["Leek and potato soup"]) { rest(3); snap("12-in-the-box"); send("12"); snap("13-sent") }
        }
        if openPart("20"), touch(["Dinner vote"]) {
            rest(4)
            for meal in ["Sheet-pan chicken tacos", "Leek and potato soup", "Campfire chili"] { touch([meal]) }
            snap("21-pick-meals")
            if touch(["Add to message"]) { send("22"); snap("22-vote-sent") }
        }
        if openPart("30"), touch(["A list"]) {
            rest(4); snap("31-pick-list")
            if touch(["Groceries"]) { send("32"); snap("32-list-sent") }
        }
        if touch(["What's for dinner?"], loose: true) {
            rest(6); snap("41-vote-open")
            if touch(["Sheet-pan chicken tacos"]) { send("42"); snap("42-voted"); if touch(["What's for dinner?"], loose: true) { rest(6); snap("43-vote-open-again") } }
        }
        say("finished")
    }
}
