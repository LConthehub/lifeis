import SwiftUI

/// Life Is on the Apple Watch: a cooking remote for the iPhone app. It has one screen (CookScreen.swift) and
/// shows only what the iPhone hands it while cooking mode is open there (CookStore.swift). It keeps no data of
/// its own, has no sign-in and never talks to anything but its own iPhone. See docs/iphone.md.
@main
struct LifeIsOnWatch: App {
    @StateObject private var store = CookStore()

    var body: some Scene {
        WindowGroup {
            WatchRoot().environmentObject(store).environmentObject(store.home)
        }
    }
}
