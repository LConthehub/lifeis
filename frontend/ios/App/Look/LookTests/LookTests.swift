import XCTest

// Not part of the iPhone app. GitHub runs this in the iPhone Simulator (scripts/iphone-look.sh): it uses the real app, Safari and
// the Home Screen the way a person would, and keeps a picture of each step. It shares two made-up recipe pages from Safari to
// Life Is, looks them over in Life Is, then puts the widget on the Home Screen, taps it and turns it off.
final class LookTests: XCTestCase {
    private let life = XCUIApplication(bundleIdentifier: "living.lifeis.app")
    private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    private let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    private var step = 0

    override func setUp() { continueAfterFailure = false }

    func testShareAndWidget() throws {
        life.launch()
        press(life, "Start on this phone", wait: 90)
        for _ in 0..<3 where !shows(life, "Choose everything myself", wait: 8) { press(life, "Next") }
        press(life, "Choose everything myself")
        press(life, "Food")
        press(life, "Set up Life Is")
        sleep(4)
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

        // ---- The widget ----
        press(life, "Groceries", exactly: true)
        let box = life.webViews.textFields.firstMatch
        XCTAssert(box.waitForExistence(timeout: 10), "no box on Groceries")
        for food in ["Buttermilk", "Collards", "Rice"] { box.tap(); box.typeText(food + "\n"); sleep(2) }
        picture("groceries")
        XCUIDevice.shared.press(.home)
        sleep(2)
        addWidget()
        picture("widget-off")
        // Off until it is turned on: a tap on it opens the switch.
        press(home, "Tap to turn on this widget", wait: 10)
        XCTAssert(shows(life, "Show dinner and groceries on the widget", wait: 20), "the widget did not open its switch")
        picture("switch")
        press(life, "Show dinner and groceries on the widget")
        sleep(3)
        XCUIDevice.shared.press(.home)
        XCTAssert(shows(home, "Pot of beans", wait: 20), "the widget has no dinner")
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
        XCUIDevice.shared.system.open(URL(string: address)!)
        XCTAssert(safari.wait(for: .runningForeground, timeout: 20), "Safari did not open")
        sleep(6)
        if first { picture("safari") }
        // Newer Safaris keep Share behind a "more" button.
        if !tapFirst(safari, ["Share", "ShareButton"], wait: 4) {
            XCTAssert(tapFirst(safari, ["More", "PageFormatMenuButton", "MoreMenuButton", "Page Menu"], wait: 6), "no way to Share in Safari:\n" + safari.debugDescription)
            XCTAssert(tapFirst(safari, ["Share", "ShareButton"], wait: 6), "no Share in Safari's menu:\n" + safari.debugDescription)
        }
        sleep(3)
        if first { picture("share-sheet") }
        let ours = find(safari, "Life Is", exactly: true)
        XCTAssert(ours.waitForExistence(timeout: 10), "Life Is is not in the share sheet:\n" + safari.debugDescription)
        ours.tap()
        XCTAssert(shows(safari, "Saved for Life Is", wait: 15), "Life Is's card did not say it was saved:\n" + safari.debugDescription)
        if first { picture("saved") }
        press(safari, "Done", exactly: true)
        sleep(1)
    }

    private func addWidget() {
        home.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.62)).press(forDuration: 2.5)
        sleep(1)
        picture("editing")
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
        _ = tapFirst(home, ["Done"], wait: 4)
        XCUIDevice.shared.press(.home)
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
        step += 1
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = String(format: "%02d-%@", step, name)
        shot.lifetime = .keepAlways
        add(shot)
    }
}
