import SwiftUI

/// Life Is on the Apple Watch: a cooking remote for the iPhone app. It has one screen (CookScreen.swift) and
/// shows only what the iPhone hands it while cooking mode is open there (CookStore.swift). It has no sign-in and
/// never talks to anything but its own iPhone. It keeps almost nothing: the last picture lives in memory, and the one
/// thing written to disk is the small copy for the watch face (HomeStore.swift, key "face" in the App Group
/// "group.living.lifeis.app.watch"), which sign-out clears. See docs/iphone.md.
@main
struct LifeIsOnWatch: App {
    @StateObject private var store = CookStore()

    var body: some Scene {
        WindowGroup {
            WatchRoot().environmentObject(store).environmentObject(store.home)
        }
    }
}
