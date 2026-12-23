import SwiftUI

/// Life Is on the Apple Watch: cooking, timers, groceries and a few more pages (WatchRoot in HomeScreens.swift), showing
/// only what the iPhone hands it (CookStore.swift, HomeStore.swift). It has no sign-in and never talks to anything but its
/// own iPhone. It keeps almost nothing: the last picture lives in memory, and the only things written to disk are two small
/// copies for the watch face (keys "face" and "glance" in the App Group "group.living.lifeis.app.watch"), which
/// sign-out clears. See docs/iphone.md.
@main
struct LifeIsOnWatch: App {
    @StateObject private var store = CookStore()

    var body: some Scene {
        WindowGroup {
            WatchRoot().environmentObject(store).environmentObject(store.home)
        }
    }
}
