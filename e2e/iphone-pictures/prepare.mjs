// Gets the copy on GitHub's Mac ready for pictures. It changes app files in place, so it refuses to run anywhere else.
import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.env.GITHUB_ACTIONS !== 'true') { console.error('Only on GitHub: this changes app files in place.'); process.exit(1); }
const here = path.dirname(fileURLToPath(import.meta.url));
const front = path.join(here, '..', '..', 'frontend');
const swap = (file, from, to) => {
  const name = path.join(front, file);
  const text = readFileSync(name, 'utf8');
  if (!text.includes(from)) throw new Error(`${file} no longer has: ${from}`);
  writeFileSync(name, text.replace(from, () => to));
};

// The demo's household names some real brands and stores. In store pictures they are plain names.
const PLAIN = { Cheerwine: 'Root beer', "Duke's mayonnaise": 'Mayonnaise', 'Texas Pete hot sauce': 'Hot sauce', 'Food Lion': 'Corner market', 'Harris Teeter': 'Green grocer', Costco: 'Warehouse store', Aldi: 'Village foods' };
const samples = path.join(front, '..', 'server/src');
for (const name of readdirSync(samples).filter((n) => /^demo.*\.ts$/.test(n))) {
  let text = readFileSync(path.join(samples, name), 'utf8');
  for (const [from, to] of Object.entries(PLAIN)) text = text.replaceAll(from, to);
  writeFileSync(path.join(samples, name), text);
}

copyFileSync(path.join(here, 'start.jsx'), path.join(front, 'src/device/picturesStart.jsx'));
swap('device.html', '/src/device/main.jsx', '/src/device/picturesStart.jsx');

// The iPhone app: every moment it looks for a question from the script (a piece of page code), runs it, and writes the answer.
swap('ios/App/App/MainViewController.swift', 'override func capacitorDidLoad() {', 'override func capacitorDidLoad() {\n        PictureOrders.shared.follow(webView)');
const main = path.join(front, 'ios/App/App/MainViewController.swift');
writeFileSync(main, `${readFileSync(main, 'utf8')}
import WebKit

final class PictureOrders {
    static let shared = PictureOrders()
    private var timer: Timer?
    private var last = ""

    func follow(_ web: WKWebView?) {
        guard let folder = ProcessInfo.processInfo.environment["LIFEIS_PICTURES"] else { return }
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak web] _ in
            guard let web = web, let text = try? String(contentsOfFile: folder + "/ask.js", encoding: .utf8), text != self.last else { return }
            self.last = text
            let id = String(text.prefix(while: { $0 != "\\n" }).dropFirst(3))
            web.callAsyncJavaScript(text, arguments: [:], in: nil, in: .page) { result in
                var answer: [String: Any] = ["id": id]
                switch result {
                case .success(let value): answer["value"] = value as? String ?? ""
                case .failure(let error): answer["error"] = String(describing: error)
                }
                if let data = try? JSONSerialization.data(withJSONObject: answer) {
                    try? data.write(to: URL(fileURLWithPath: folder + "/answer.json"), options: .atomic)
                }
            }
        }
    }
}
`);

// The watch app: takes the same two pictures the iPhone would hand it from files, and opens on the page it is told to.
swap('ios/App/Watch/CookStore.swift', '        UNUserNotificationCenter.current().delegate = self\n', `        UNUserNotificationCenter.current().delegate = self
        if let folder = ProcessInfo.processInfo.environment["LIFEIS_PICTURES"] {
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                if let text = try? String(contentsOfFile: folder + "/home.json", encoding: .utf8) { self.home.take(text) }
                if ProcessInfo.processInfo.environment["LIFEIS_COOK"] != nil,
                   let text = try? String(contentsOfFile: folder + "/cook.json", encoding: .utf8) { self.take(text) }
            }
            return
        }
`);
swap('ios/App/Watch/HomeScreens.swift', '@State private var page = WatchPage.groceries', `@State private var page: WatchPage = {
        switch ProcessInfo.processInfo.environment["LIFEIS_PAGE"] {
        case "today": return .today
        case "outOf": return .outOf
        case "projects": return .projects
        case "cooking": return .cooking
        default: return .groceries
        }
    }()`);
console.log('Ready for pictures.');
