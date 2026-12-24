import SwiftUI

/// Life Is on the Apple Watch: Home, shopping, cooking, timers, finding things and a few more pages (WatchRoot in HomeScreens.swift), showing
/// only what the iPhone hands it (CookStore.swift, HomeStore.swift). It has no sign-in and never talks to anything but its
/// own iPhone. It keeps little: the last picture lives in memory, and what is written
/// to disk, in the App Group "group.living.lifeis.app.watch", is two small copies for the watch face (keys "face" and
/// "glance") and what is open or not yet dealt with by the iPhone (key "kept", HomeStore.swift). Signing out clears them.
/// See docs/iphone.md.
@main
struct LifeIsOnWatch: App {
    @StateObject private var store = CookStore()

    var body: some Scene {
        WindowGroup {
            WatchRoot().environmentObject(store).environmentObject(store.home)
        }
    }
}
