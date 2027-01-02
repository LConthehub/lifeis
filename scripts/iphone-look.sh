#!/usr/bin/env bash
# Looks at the Home Screen widget and the Share button in the iPhone Simulator. Needs a Mac with Xcode, so it runs on GitHub
# (.github/workflows/iphone-look.yml). Nothing is signed with an Apple account and nothing leaves the Mac.
#   bash scripts/iphone-look.sh sheet <folder>   draws the widget in every theme and size (quick: the whole app is not built)
#   bash scripts/iphone-look.sh use <folder>     builds the app and uses it with Safari and the Home Screen, as a person would.
#                                                The phone pages must be built and copied in first (npm run ios in frontend).
set -euo pipefail
what=$1
out="$(mkdir -p "$2" && cd "$2" && pwd)"
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root/frontend/ios/App"
# Puts the words in the pictures in the log.
reader="$(mktemp -d)/read"
xcrun swiftc -swift-version 5 Look/ReadPictures.swift -o "$reader" || reader=true

# An ordinary iPhone with one screen, on the newest iOS there is.
phone="$(xcrun simctl list devices available -j | python3 -c "
import json, re, sys
found = [d['udid'] for name, all in json.load(sys.stdin)['devices'].items() if 'iOS' in name for d in all if re.match(r'iPhone \d+( Pro)?$', d['name'])]
print(found[-1])")"
xcrun simctl boot "$phone" || true
xcrun simctl bootstatus "$phone" -b > /dev/null

if [ "$what" = sheet ]; then
  app="$(mktemp -d)/WidgetSheet.app"
  id=living.lifeis.widgetsheet
  mkdir -p "$app"
  xcrun -sdk iphonesimulator swiftc -swift-version 5 -parse-as-library -target arm64-apple-ios17.0-simulator \
    CookingNow/HomeWidgetView.swift Look/WidgetSheet.swift -o "$app/WidgetSheet"
  node --input-type=module -e "
    import { CARD_LOOKS } from '$root/frontend/src/cardLooks.js';
    const some = ({ page, text, title, head }) => ({ page, text, title, head });
    console.log(JSON.stringify(Object.entries(CARD_LOOKS).map(([name, t]) => ({ name, light: some(t.light), dark: some(t.dark) }))));" > "$app/themes.json"
  plutil -create xml1 "$app/Info.plist"
  for pair in "CFBundleIdentifier $id" "CFBundleExecutable WidgetSheet" "CFBundleName WidgetSheet" "CFBundlePackageType APPL" "CFBundleVersion 1" "CFBundleShortVersionString 1.0" "MinimumOSVersion 17.0"; do
    plutil -insert "${pair%% *}" -string "${pair#* }" "$app/Info.plist"
  done
  plutil -insert UILaunchScreen -json '{}' "$app/Info.plist"
  xcrun simctl install "$phone" "$app"
  xcrun simctl launch "$phone" "$id"
  box="$(xcrun simctl get_app_container "$phone" "$id" data)"
  for _ in $(seq 60); do [ -f "$box/Documents/done.txt" ] && break; sleep 1; done
  cp "$box"/Documents/widget-*.png "$out/"
  "$reader" "$out"/*.png
  exit 0
fi

# The real app, signed only for this Simulator ("-"), so its pieces share their App Group as they do on a phone.
xcodebuild build -project App.xcodeproj -scheme App -configuration Debug -destination "id=$phone" -derivedDataPath build \
  -skipPackagePluginValidation ARCHS=arm64 CODE_SIGN_IDENTITY=- CODE_SIGNING_ALLOWED=YES CODE_SIGNING_REQUIRED=NO > "$out/build.log" 2>&1 || { grep -E "error:" "$out/build.log" | sort -u | head -20; tail -20 "$out/build.log"; exit 1; }
xcrun simctl install "$phone" build/Build/Products/Debug-iphonesimulator/App.app

# Two made-up recipe pages on this Mac, which the Simulator sees as localhost. The cornbread one turns Life Is away, as some
# sites do, so its recipe can only come from the page that was open in Safari.
site=$(mktemp -d)
page() { cat > "$site/$1.html" <<PAGE
<!doctype html><meta name="viewport" content="width=device-width"><title>$2</title><h1>$2</h1><p>A made-up recipe page.</p>
<script type="application/ld+json">{"@type":"Recipe","name":"$2","recipeIngredient":["$3"],"recipeInstructions":[{"@type":"HowToStep","text":"$4"}]}</script>
PAGE
}
page cornbread "Skillet cornbread" "2 cups cornmeal" "Bake 20 minutes."
page beans "Pot of beans" "1 lb pinto beans" "Simmer until soft."
cat > "$site/serve.py" <<'SERVE'
import http.server
class Site(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if 'LifeIs' in self.headers.get('User-Agent', '') and 'cornbread' in self.path: self.send_error(402)
        else: super().do_GET()
    def log_message(self, *_): open('asked.txt', 'a').write(f"{self.path} {self.headers.get('User-Agent', '')[:60]}\n")
http.server.ThreadingHTTPServer(('', 8123), Site).serve_forever()
SERVE
(cd "$site" && exec python3 serve.py > /dev/null 2>&1) &
server=$!
trap 'kill $server' EXIT

ok=0
xcodebuild test -project Look/Look.xcodeproj -scheme LookTests -destination "id=$phone" -derivedDataPath build-look -resultBundlePath "$out/look.xcresult" > "$out/look.log" 2>&1 || ok=1
xcrun xcresulttool export attachments --path "$out/look.xcresult" --output-path "$out/raw" > /dev/null 2>&1 || true
# The pictures come out under made-up names, with a list that says what each is.
python3 - "$out" <<'PY'
import json, os, shutil, sys
out = sys.argv[1]; raw = os.path.join(out, 'raw'); listed = os.path.join(raw, 'manifest.json')
if os.path.exists(listed):
    for test in json.load(open(listed)):
        for one in test.get('attachments', []):
            name = one.get('suggestedHumanReadableName', one['exportedFileName'])
            if name.endswith('.png'): shutil.copy(os.path.join(raw, one['exportedFileName']), os.path.join(out, name.split('_')[0] + '.png'))
shutil.rmtree(raw, ignore_errors=True)
PY
rm -rf "$out/look.xcresult"
"$reader" "$out"/*.png || true
echo "What the made-up site was asked for:"; sort "$site/asked.txt" | uniq -c || true
grep -E "error:|Test Case|In the share list|\*\* TEST" "$out/look.log" | cut -c1-600 | head -40 || true
# What was on the screen when it stopped.
if [ "$ok" = 1 ]; then awk '/error:/{p=1} p' "$out/look.log" | grep -E "label: '|identifier: '|value: " | sed -E 's/^ +//' | grep -v "scroll bar" | cut -c1-170 | head -300 || true; fi
exit $ok
