import XCTest

// Not part of the iPhone app. GitHub runs this in the iPhone Simulator (scripts/iphone-look.sh): it uses the real app, Safari and
// the Home Screen the way a person would, and keeps a picture of each step. It shares two made-up recipe pages from Safari to
// Life Is, looks them over in Life Is, then puts the widget on the Home Screen, turns it on and taps it. Two parts, so that
// trouble in the first does not hide what the second would show. They run in this order.
final class LookTests: XCTestCase {
    private let life = XCUIApplication(bundleIdentifier: "living.lifeis.app")
    private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    private let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    private static var step = 0
    private static var dinnerPlanned = false

    override func setUp() { continueAfterFailure = false }

    private func start() {
        life.launch()
        guard shows(life, "Start on this phone", wait: 30) else { return }
        press(life, "Start on this phone")
        press(life, "Skip, show me everything", wait: 60)
        sleep(4)
    }

    func test1Share() throws {
        start()
        picture("life-is")

        // ---- Two recipes shared from Safari, one after the other, with Life Is not in front ----
        share("http://localhost:8123/cornbread.html", first: true)
        share("http://localhost:8123/beans.html", first: false)
        life.activate()
        XCTAssert(shows(life, "Import a recipe", wait: 20), "the shared recipe did not come up in Life Is")
        picture("address-filled-in")
        press(life, "Read it")   // an address like localhost is not read until a tap; a public one is read at once
        XCTAssert(shows(life, "Look it over, then save", wait: 20), "the draft did not come up")
        XCTAssert(shows(life, "1 more shared recipe comes up after this one", wait: 5), "it does not say another is waiting")
        // This site turns Life Is away (scripts/iphone-look.sh), so the recipe came from the page that was open in Safari.
        XCTAssert(shows(life, "2 cups cornmeal", wait: 5), "the recipe did not come along from Safari")
        picture("draft")
        press(life, "Save", exactly: true)
        XCTAssert(shows(life, "Import a recipe", wait: 10), "the second one did not come up")
        press(life, "Read it")
        XCTAssert(shows(life, "Look it over, then save", wait: 20))
        press(life, "Save", exactly: true)
        press(life, "Add to the week", wait: 15)
        press(life, "Add", exactly: true)
        sleep(2)
        picture("planned")
        Self.dinnerPlanned = true
    }

    func test2Widget() throws {
        start()
        press(life, "The week →")
        press(life, "Groceries", exactly: true)
        let box = life.descendants(matching: .any).matching(NSPredicate(format: "label == 'Add to the list' AND elementType IN %@", [XCUIElement.ElementType.textField.rawValue, XCUIElement.ElementType.comboBox.rawValue])).firstMatch
        XCTAssert(box.waitForExistence(timeout: 15), "no box on Groceries:\n" + life.debugDescription)
        for food in ["Buttermilk", "Collards", "Rice"] { box.tap(); box.typeText(food + "\n"); sleep(2) }
        picture("groceries")
        for food in ["Buttermilk", "Collards", "Rice"] { XCTAssert(shows(life, food, wait: 5), "\(food) is not on the list:\n" + life.debugDescription) }
        XCUIDevice.shared.press(.home)
        sleep(2)
        addWidget()
        turnTo("Tap to turn on this widget")
        picture("widget-off")
        // Off until it is turned on: a tap on it opens the switch.
        press(home, "Tap to turn on this widget", wait: 10)
        XCTAssert(shows(life, "Show dinner and groceries on the widget", wait: 20), "the widget did not open its switch")
        picture("switch")
        press(life, "Show dinner and groceries on the widget")
        sleep(3)
        XCUIDevice.shared.press(.home)
        turnTo("to buy")
        XCTAssert(shows(home, Self.dinnerPlanned ? "Pot of beans" : "No dinner planned", wait: 20), "the widget does not say what is for dinner:\n" + home.debugDescription)
        XCTAssert(shows(home, "3 to buy", wait: 5), "the widget has no count")
        sleep(2)
        picture("widget-on")
        XCUIDevice.shared.appearance = .dark
        sleep(4)
        picture("widget-dark")
        XCUIDevice.shared.appearance = .light
        sleep(2)
        press(home, "3 to buy")
        XCTAssert(life.wait(for: .runningForeground, timeout: 15), "a tap did not open Life Is")
        sleep(3)
        picture("widget-tapped")
    }

    private func share(_ address: String, first: Bool) {
        // The first page Safari ever opens can take a while here. Share is not in its menu until the page is in.
        for _ in 0..<3 {
            XCUIDevice.shared.system.open(URL(string: address)!)
            XCTAssert(safari.wait(for: .runningForeground, timeout: 30), "Safari did not open")
            if shows(safari, "A made-up recipe page", wait: 45) { break }
        }
        sleep(3)
        if first { picture("safari") }
        // Newer Safaris keep Share behind a "more" button.
        if !tapFirst(safari, ["Share", "ShareButton"], wait: 4) {
            XCTAssert(tapFirst(safari, ["MoreMenuButton", "More", "PageFormatMenuButton", "Page Menu"], wait: 6), "no way to Share in Safari:\n" + safari.debugDescription)
            XCTAssert(tapFirst(safari, ["Share", "ShareButton", "Share…"], wait: 6), "no Share in Safari's menu:\n" + safari.debugDescription)
        }
        // The sheet slides up at once, but its apps can take a while to fill in here.
        let apps = safari.cells.matching(NSPredicate(format: "identifier == 'shareCell'"))
        _ = apps.firstMatch.waitForExistence(timeout: 40)
        sleep(5)
        if first { picture("share-sheet") }
        let ours = safari.descendants(matching: .any).matching(NSPredicate(format: "label == 'Life Is'")).firstMatch
        for turn in 0..<6 where !(ours.waitForExistence(timeout: 4) && ours.isHittable) {
            if turn == 0 {   // pull the sheet up to its full height
                drag(safari, from: CGVector(dx: 0.5, dy: 0.6), to: CGVector(dx: 0.5, dy: 0.15))
            } else if let one = apps.allElementsBoundByIndex.first(where: { $0.isHittable }) {
                // The list of apps may need a drag to the side before Life Is shows.
                let y = one.frame.midY / safari.frame.height
                drag(safari, from: CGVector(dx: 0.85, dy: y), to: CGVector(dx: 0.15, dy: y))
            }
            sleep(1)
        }
        print("In the share list: " + apps.allElementsBoundByIndex.map { $0.label }.joined(separator: ", "))
        if !ours.exists || !ours.isHittable { picture("no-life-is"); XCTFail("Life Is is not in the share sheet:\n" + safari.debugDescription) }
        ours.tap()
        XCTAssert(shows(safari, "Saved for Life Is", wait: 20), "Life Is's card did not say it was saved:\n" + safari.debugDescription)
        if first { picture("saved") }
        press(safari, "Done", exactly: true)
        sleep(1)
    }

    private func addWidget() {
        home.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.62)).press(forDuration: 2.5)
        sleep(1)
        picture("editing")
        _ = tapFirst(home, ["Edit Home Screen"], wait: 1)   // when the press landed on an icon
        XCTAssert(tapFirst(home, ["Edit"], wait: 5), "no Edit on the Home Screen:\n" + home.debugDescription)
        XCTAssert(tapFirst(home, ["Add Widget"], wait: 5), "no Add Widget:\n" + home.debugDescription)
        sleep(2)
        let search = home.searchFields.firstMatch
        if search.waitForExistence(timeout: 6) { search.tap(); search.typeText("Life Is"); sleep(2) }
        picture("list-of-widgets")
        let ours = home.cells.containing(NSPredicate(format: "label CONTAINS 'Life Is'")).firstMatch
        if ours.waitForExistence(timeout: 5) { ours.tap() } else { press(home, "Life Is", exactly: true) }
        sleep(2)
        picture("sizes")
        home.swipeLeft()   // from the small size to the wide one
        sleep(1)
        XCTAssert(tapFirst(home, ["Add Widget", " Add Widget"], wait: 5), "no Add Widget button:\n" + home.debugDescription)
        sleep(2)
        // It may land on the next Home Screen page. Pressing Home here would go back to the first one.
        if !tapFirst(home, ["Done"], wait: 4) { XCUIDevice.shared.press(.home) }
        sleep(2)
    }

    // MARK: - Small helpers

    private func find(_ app: XCUIApplication, _ words: String, exactly: Bool = false) -> XCUIElement {
        let match = exactly ? NSPredicate(format: "label ==[c] %@ OR identifier == %@", words, words) : NSPredicate(format: "label CONTAINS[c] %@ OR value CONTAINS[c] %@", words, words)
        return app.descendants(matching: .any).matching(match).allElementsBoundByIndex.last(where: { $0.exists && $0.isHittable }) ?? app.descendants(matching: .any).matching(match).firstMatch
    }

    private func shows(_ app: XCUIApplication, _ words: String, wait: TimeInterval = 10) -> Bool {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@ OR value CONTAINS[c] %@", words, words)).firstMatch.waitForExistence(timeout: wait)
    }

    private func press(_ app: XCUIApplication, _ words: String, exactly: Bool = false, wait: TimeInterval = 15) {
        if !shows(app, words, wait: wait) { picture("missing"); XCTFail("\"\(words)\" never showed:\n" + app.debugDescription) }
        find(app, words, exactly: exactly).tap()
        sleep(1)
    }

    /// Turns the Home Screen's pages until these words are in front: on from here first, then from the first page.
    private func turnTo(_ words: String) {
        for turn in 0..<6 {
            if shows(home, words, wait: 5), find(home, words).isHittable { return }
            if turn == 2 { XCUIDevice.shared.press(.home); sleep(1); XCUIDevice.shared.press(.home) } else { home.swipeLeft() }
            sleep(2)
        }
    }

    private func drag(_ app: XCUIApplication, from: CGVector, to: CGVector) {
        app.coordinate(withNormalizedOffset: from).press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: to))
    }

    private func tapFirst(_ app: XCUIApplication, _ names: [String], wait: TimeInterval) -> Bool {
        let end = Date().addingTimeInterval(wait)
        repeat {
            for name in names {
                let found = app.buttons.matching(NSPredicate(format: "label == %@ OR identifier == %@", name, name)).allElementsBoundByIndex.first { $0.isHittable }
                if let found { found.tap(); return true }
            }
            sleep(1)
        } while Date() < end
        return false
    }

    private func picture(_ name: String) {
        Self.step += 1
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = String(format: "%02d-%@", Self.step, name)
        shot.lifetime = .keepAlways
        add(shot)
    }
}
