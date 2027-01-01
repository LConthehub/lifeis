import Foundation

/// Recipes shared to Life Is that it has not opened yet, kept in the App Group: an array of { text, at }, the oldest first.
/// Written by the share extension (ShareExt/ShareViewController.swift), read and removed by App/LifeIsSharedIn.swift.
enum SharedIn {
    static let group = "group.living.lifeis.app"
    static let key = "sharedIn"
    /// The notice that says one is waiting.
    static let notice = "shared-recipe"
    private static let most = 20
    private static let longest = 20_000
    private static let week: TimeInterval = 7 * 24 * 60 * 60

    static func waiting(_ defaults: UserDefaults) -> [[String: Any]] {
        let found = defaults.array(forKey: key) as? [[String: Any]] ?? []
        return found.filter { Date().timeIntervalSince1970 - ($0["at"] as? Double ?? 0) < week }
    }

    /// False when the shared space can't be reached, or too many are waiting already.
    static func add(_ text: String) -> Bool {
        guard FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) != nil,
              let defaults = UserDefaults(suiteName: group) else { return false }
        defaults.synchronize()
        var all = waiting(defaults)
        if all.contains(where: { $0["text"] as? String == text }) { return true }
        if all.count >= most { return false }
        all.append(["text": String(text.prefix(longest)), "at": Date().timeIntervalSince1970])
        defaults.set(all, forKey: key)
        return true
    }
}
