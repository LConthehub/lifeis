#!/usr/bin/env bash
# Takes pictures of the message cards and the Messages screens in the iPhone Simulator. Needs a Mac with Xcode, so it
# runs on GitHub (.github/workflows/card-pictures.yml). It builds only frontend/ios/App/CardPreview and the extension's own
# drawing files, not the whole iPhone app, and signs nothing.
#   bash scripts/card-pictures.sh <folder for the pictures>
set -euo pipefail
out="$(mkdir -p "$1" && cd "$1" && pwd)"
cd "$(dirname "$0")/../frontend/ios/App"
app="$(mktemp -d)/CardPreview.app"
id=living.lifeis.cardpreview
mkdir -p "$app"
xcrun -sdk iphonesimulator swiftc -swift-version 5 -parse-as-library -target arm64-apple-ios16.0-simulator \
  Messages/ShareModel.swift Messages/CardLooks.swift Messages/CardPicture.swift Messages/MessagesViews.swift CardPreview/Preview.swift \
  -o "$app/CardPreview"
cp -R Messages/Fonts "$app/Fonts"
plutil -create xml1 "$app/Info.plist"
for pair in "CFBundleIdentifier $id" "CFBundleExecutable CardPreview" "CFBundleName CardPreview" "CFBundlePackageType APPL" "CFBundleVersion 1" "CFBundleShortVersionString 1.0" "MinimumOSVersion 16.0"; do
  plutil -insert "${pair%% *}" -string "${pair#* }" "$app/Info.plist"
done
plutil -insert UILaunchScreen -json '{}' "$app/Info.plist"

# An ordinary iPhone with one screen: a folding one has two, and a screenshot there has to be told which.
phone="$(xcrun simctl list devices available -j | python3 -c "
import json, re, sys
found = [d['udid'] for name, all in json.load(sys.stdin)['devices'].items() if 'iOS' in name for d in all if re.match(r'iPhone \d+( Pro)?$', d['name'])]
print(found[-1])")"
xcrun simctl boot "$phone" || true
xcrun simctl bootstatus "$phone" -b >/dev/null
xcrun simctl install "$phone" "$app"

xcrun simctl launch "$phone" "$id" sheets
box="$(xcrun simctl get_app_container "$phone" "$id" data)"
for _ in $(seq 60); do [ -f "$box/Documents/report.txt" ] && break; sleep 1; done
cp "$box"/Documents/cards-*.png "$out/"
cat "$box/Documents/report.txt"
! grep -q '^FAIL' "$box/Documents/report.txt"

shot() {  # theme, light or dark, what to show
  local file="$out/screen-$1-$2-$3.png"
  xcrun simctl terminate "$phone" "$id" 2>/dev/null || true
  xcrun simctl launch "$phone" "$id" "$1" "$2" "$3"
  sleep 4
  # The Simulator's screen is sometimes not ready the first time.
  xcrun simctl io "$phone" screenshot --type=png "$file" || { sleep 15; xcrun simctl io "$phone" screenshot --type=png "$file"; }
}
shot classic light home
shot classic dark vote
shot classic light recipe
shot plain light list
shot cyber dark event
shot school light home
shot school dark list
shot term dark vote
shot cute light grab
ls -la "$out"
