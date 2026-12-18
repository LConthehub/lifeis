import Foundation

// What the Messages app knows: the picture the iPhone app keeps for it, and the cards it puts in a chat.
// Written for Swift 5 and iOS 15. Not yet tried on a real iPhone. See docs/iphone.md.

/// The shared space (an App Group) both the iPhone app and this extension are in.
let shareGroup = "group.living.lifeis.app"
let shareKey = "sharePicture"
/// The fixed address every card's message carries. People without Life Is never open it.
let cardBase = "https://lifeis.living/card"
/// Where the extension leaves a note for the iPhone app: an array of small dictionaries, the newest last, at most 20.
let actionsKey = "shareActions"
let mostActions = 20

/// Leaves a note for Life Is (kind, at, who and what it needs). The app reads and removes it the next time it opens.
func queueShareAction(_ action: [String: Any]) {
    guard let defaults = UserDefaults(suiteName: shareGroup) else { return }
    var list: [[String: Any]] = (defaults.array(forKey: actionsKey) as? [[String: Any]]) ?? []
    list.append(action)
    while list.count > mostActions {
        list.removeFirst()
    }
    defaults.set(list, forKey: actionsKey)
}

func nowMilliseconds() -> Int {
    return Int(Date().timeIntervalSince1970 * 1000)
}

func cutText(_ text: String, _ most: Int) -> String {
    let flat = text.replacingOccurrences(of: "\n", with: " ").trimmingCharacters(in: .whitespaces)
    if flat.count <= most { return flat }
    return String(flat.prefix(most - 1)) + "…"
}

// MARK: - The words

/// The words the extension shows. The iPhone app sends them in the app's language; these English ones are the fallback.
struct ShareWords {
    var table: [String: String]

    func get(_ key: String, _ fallback: String) -> String {
        if let found = table[key], !found.isEmpty { return found }
        return fallback
    }

    func withCount(_ key: String, _ fallback: String, _ n: Int) -> String {
        return get(key, fallback).replacingOccurrences(of: "{n}", with: String(n))
    }

    var off: String { return get("off", "Turn on Messages cards in Life Is, under Settings.") }
    var send: String { return get("send", "Send a card") }
    var list: String { return get("list", "A list") }
    var recipe: String { return get("recipe", "A recipe") }
    var event: String { return get("event", "An event") }
    var vote: String { return get("vote", "Dinner vote") }
    var grab: String { return get("grab", "Can you grab this?") }
    var pickList: String { return get("pickList", "Choose a list") }
    var pickRecipe: String { return get("pickRecipe", "Choose a recipe") }
    var pickEvent: String { return get("pickEvent", "Choose an event") }
    var pickMeals: String { return get("pickMeals", "Pick 2 to 4 meals") }
    var pickLine: String { return get("pickLine", "Choose a grocery line") }
    var nothing: String { return get("nothing", "Nothing to choose yet.") }
    var ingredients: String { return get("ingredients", "Ingredients") }
    var steps: String { return get("steps", "Steps") }
    var question: String { return get("question", "What's for dinner?") }
    var tapOne: String { return get("tapOne", "Tap your choice.") }
    var yours: String { return get("yours", "Your vote") }
    var gotIt: String { return get("gotIt", "Got it") }
    var readOnly: String { return get("readOnly", "Read only. Your own copy in Life Is is not changed.") }
    var addToMessage: String { return get("addToMessage", "Add to message") }
    var pressSend: String { return get("pressSend", "Press send to share it.") }
    var grabNote: String { return get("grabNote", "Tapping Got it does not change anyone's grocery list.") }
    var planWinner: String { return get("planWinner", "Put the winner on tonight's plan") }
    var checkOff: String { return get("checkOff", "Check it off my list") }
    var actionSaved: String { return get("actionSaved", "Saved. Life Is does it the next time it opens.") }

    func winnerSoFar(_ title: String) -> String {
        return get("winnerSoFar", "Winner so far: {title}").replacingOccurrences(of: "{title}", with: title)
    }

    func lines(_ n: Int) -> String {
        if n == 1 { return get("lines1", "1 line") }
        return withCount("linesN", "{n} lines", n)
    }
    func andMore(_ n: Int) -> String { return withCount("andMore", "and {n} more", n) }
    func votes(_ n: Int) -> String {
        if n == 1 { return get("vote1", "1 vote") }
        return withCount("voteN", "{n} votes", n)
    }
}

// MARK: - The picture the iPhone app keeps

struct PictureList: Decodable {
    var id: String?
    var name: String?
    var lines: [String]?
    /// The grocery list only: the id of each line, in the same order as `lines`.
    var ids: [Int]?
}

struct PictureRecipe: Decodable {
    var id: Int?
    var title: String?
    var ingredients: [String]?
    var steps: [String]?
}

struct PictureEvent: Decodable {
    var id: String?
    var title: String?
    var when: String?
    var place: String?
}

struct PictureMeal: Decodable {
    var title: String?
}

struct SharePicture: Decodable {
    var at: Double?
    /// The owner stamp: who this picture was made for. Copied into every note, so the app can tell whose it is.
    var who: String?
    var words: [String: String]?
    var lists: [PictureList]?
    var recipes: [PictureRecipe]?
    var events: [PictureEvent]?
    var meals: [PictureMeal]?

    /// The picture in the shared space, or nil when the person has not turned Messages cards on (or signed out).
    static func load() -> SharePicture? {
        guard let defaults = UserDefaults(suiteName: shareGroup),
              let text = defaults.string(forKey: shareKey),
              let data = text.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(SharePicture.self, from: data)
    }
}

// MARK: - A card in a chat

/// Everything a card shows, small enough to travel in the message's address. `k` is its kind: list, recipe, event,
/// vote or grab.
struct Card: Codable, Equatable {
    var v: Int = 1
    var k: String
    /// One per card, so two cards with the same title are not mixed up.
    var id: String
    /// A list's name, a recipe's or event's title, a vote's question, or the grocery line to grab.
    var ti: String
    var ln: [String] = []
    var st: [String] = []
    /// How many lines (or steps) were cut to fit, said as "and N more".
    var more: Int = 0
    var moreSteps: Int = 0
    /// An event's day and time, written out.
    var wh: String = ""
    var pl: String = ""
    /// A vote's choices.
    var opts: [String] = []
    /// A vote: each person's choice, by the id Messages gives that person on this phone.
    var votes: [String: Int] = [:]
    /// A grab: someone tapped Got it.
    var got: Bool = false
    /// A vote: the sender's recipe id for each choice (0 when it was not a recipe). Only meaningful in the sender's Life Is.
    var rid: [Int] = []
    /// A grab: the sender's grocery line id (0 when unknown). Only meaningful in the sender's Life Is.
    var gid: Int = 0

    enum CodingKeys: String, CodingKey {
        case v, k, id, ti, ln, st, more, moreSteps, wh, pl, opts, votes, got, rid, gid
    }

    init(kind: String, title: String) {
        self.k = kind
        self.id = UUID().uuidString
        self.ti = title
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        v = try c.decodeIfPresent(Int.self, forKey: .v) ?? 1
        k = try c.decode(String.self, forKey: .k)
        id = try c.decodeIfPresent(String.self, forKey: .id) ?? UUID().uuidString
        ti = try c.decodeIfPresent(String.self, forKey: .ti) ?? ""
        ln = try c.decodeIfPresent([String].self, forKey: .ln) ?? []
        st = try c.decodeIfPresent([String].self, forKey: .st) ?? []
        more = try c.decodeIfPresent(Int.self, forKey: .more) ?? 0
        moreSteps = try c.decodeIfPresent(Int.self, forKey: .moreSteps) ?? 0
        wh = try c.decodeIfPresent(String.self, forKey: .wh) ?? ""
        pl = try c.decodeIfPresent(String.self, forKey: .pl) ?? ""
        opts = try c.decodeIfPresent([String].self, forKey: .opts) ?? []
        votes = try c.decodeIfPresent([String: Int].self, forKey: .votes) ?? [:]
        got = try c.decodeIfPresent(Bool.self, forKey: .got) ?? false
        rid = try c.decodeIfPresent([Int].self, forKey: .rid) ?? []
        gid = try c.decodeIfPresent(Int.self, forKey: .gid) ?? 0
    }

    // The size and the address

    private func jsonSize() -> Int {
        let encoder = JSONEncoder()
        return (try? encoder.encode(self).count) ?? 0
    }

    /// The same card with lines cut from the end until its JSON is under about 4000 characters.
    func fitted(limit: Int = 3800) -> Card {
        var c = self
        var turns = 0
        while c.jsonSize() > limit && turns < 2000 {
            turns += 1
            if c.st.count > c.ln.count && !c.st.isEmpty {
                c.st.removeLast()
                c.moreSteps += 1
            } else if !c.ln.isEmpty {
                c.ln.removeLast()
                c.more += 1
            } else if !c.st.isEmpty {
                c.st.removeLast()
                c.moreSteps += 1
            } else {
                break
            }
        }
        return c
    }

    /// The card as the message's address: one base64url piece of JSON in the query item "c".
    func url() -> URL? {
        guard let data = try? JSONEncoder().encode(self) else { return nil }
        var text = data.base64EncodedString()
        text = text.replacingOccurrences(of: "+", with: "-")
        text = text.replacingOccurrences(of: "/", with: "_")
        text = text.replacingOccurrences(of: "=", with: "")
        guard var parts = URLComponents(string: cardBase) else { return nil }
        parts.queryItems = [URLQueryItem(name: "c", value: text)]
        return parts.url
    }

    /// The card in a message's address, or nil when the address is not one of ours.
    static func from(url: URL) -> Card? {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.path == "/card",
              let value = parts.queryItems?.first(where: { $0.name == "c" })?.value else { return nil }
        var text = value.replacingOccurrences(of: "-", with: "+")
        text = text.replacingOccurrences(of: "_", with: "/")
        while text.count % 4 != 0 { text += "=" }
        guard let data = Data(base64Encoded: text) else { return nil }
        return try? JSONDecoder().decode(Card.self, from: data)
    }

    // The votes

    /// How many votes each choice has.
    func tally() -> [Int] {
        var counts = [Int](repeating: 0, count: opts.count)
        for (_, choice) in votes where choice >= 0 && choice < counts.count {
            counts[choice] += 1
        }
        return counts
    }

    /// The choice with the most votes so far; on a tie, the earliest in the list. Nil when nobody has voted.
    func winnerIndex() -> Int? {
        let counts = tally()
        if counts.reduce(0, +) == 0 { return nil }
        var best = 0
        for i in 0..<counts.count {
            if counts[i] > counts[best] { best = i }
        }
        return best
    }

    func choice(of person: String) -> Int? {
        return votes[person]
    }

    /// One vote per person: a second tap moves their vote.
    func voted(_ index: Int, by person: String) -> Card {
        var c = self
        c.votes[person] = index
        return c
    }

    func gotten() -> Card {
        var c = self
        c.got = true
        return c
    }

    // What the bubble says

    func caption(_ words: ShareWords) -> String {
        if k == "grab" { return words.grab }
        return ti
    }

    func subcaption(_ words: ShareWords) -> String {
        switch k {
        case "list":
            return words.lines(ln.count + more)
        case "recipe":
            return words.ingredients + ": " + String(ln.count + more)
        case "event":
            return wh
        case "vote":
            let counts = tally()
            let total = counts.reduce(0, +)
            if total == 0 { return cutText(opts.joined(separator: " / "), 80) }
            return words.votes(total)
        case "grab":
            if got { return words.gotIt + ": " + ti }
            return ti
        default:
            return ""
        }
    }

    func summary(_ words: ShareWords) -> String {
        let second = subcaption(words)
        if second.isEmpty { return caption(words) }
        return caption(words) + ": " + second
    }
}
