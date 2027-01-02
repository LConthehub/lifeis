import Foundation

/// Recipes shared to Life Is that it has not opened yet, kept in the App Group: an array of { text, at, page }, the oldest first.
/// `page` is there only when Safari shared it and the page had a recipe in it (ShareExt/SharedPage.js).
/// Written by the share extension (ShareExt/ShareViewController.swift), read and removed by App/LifeIsSharedIn.swift.
enum SharedIn {
    static let group = "group.living.lifeis.app"
    static let key = "sharedIn"
    /// The notice that says one is waiting.
    static let notice = "shared-recipe"
    private static let most = 20
    private static let longest = 20_000
    private static let longestPage = 160_000   // 20 of these still fit in shared defaults
    private static let week: TimeInterval = 7 * 24 * 60 * 60

    static func waiting(_ defaults: UserDefaults) -> [[String: Any]] {
        let found = defaults.array(forKey: key) as? [[String: Any]] ?? []
        return found.filter { Date().timeIntervalSince1970 - ($0["at"] as? Double ?? 0) < week }
    }

    /// False when the shared space can't be reached, or too many are waiting already.
    static func add(_ text: String, page: String? = nil) -> Bool {
        guard FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) != nil,
              let defaults = UserDefaults(suiteName: group) else { return false }
        defaults.synchronize()
        var all = waiting(defaults)
        let recipe = page.flatMap { $0.isEmpty || $0.utf8.count > longestPage ? nil : $0 }
        if let same = all.firstIndex(where: { $0["text"] as? String == text }) {
            // Shared from another browser first, and from Safari now: this time the recipe came too.
            if let recipe { all[same]["page"] = recipe; defaults.set(all, forKey: key) }
            return true
        }
        if all.count >= most { return false }
        var one: [String: Any] = ["text": String(text.prefix(longest)), "at": Date().timeIntervalSince1970]
        if let recipe { one["page"] = recipe }
        all.append(one)
        defaults.set(all, forKey: key)
        return true
    }
}
