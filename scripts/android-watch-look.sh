#!/usr/bin/env bash
# Opens the built Android watch app in a pretend round watch, the size of a small Pixel Watch, and looks for trouble.
# Used by .github/workflows/android.yml.
#   bash scripts/android-watch-look.sh watch.apk
# There is no phone beside it, so a made-up grocery list and recipe are put where the watch keeps the phone's last copy
# (Link.java). The link between a real phone and a real watch is NOT checked here.
set -euo pipefail
apk=$1
app=living.lifeis.app
screens=living.lifeis.watch
out=android-watch-look
image="system-images;android-34;android-wear;x86_64"
bin="$ANDROID_HOME/cmdline-tools/latest/bin"
mkdir -p "$out"
export ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$ANDROID_AVD_HOME"

sudo chmod 666 /dev/kvm
"$bin/sdkmanager" --install "$image" emulator platform-tools > /dev/null
echo no | "$bin/avdmanager" create avd --force --name watch --package "$image" --device wearos_small_round > /dev/null
"$ANDROID_HOME/emulator/emulator" -avd watch -no-window -no-audio -no-boot-anim -no-snapshot -gpu swangle_indirect -feature -Vulkan > "$out/emulator.log" 2>&1 &
export PATH="$ANDROID_HOME/platform-tools:$PATH"
stuck() { echo "::error title=Pretend watch::It never started"; tail -40 "$out/emulator.log"; exit 1; }
timeout 120 adb wait-for-device || stuck
timeout 300 bash -c 'until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d "\r")" = 1 ]; do sleep 3; done' || stuck

bad=0
say() { echo "$1"; echo "::${2:-notice} title=Pretend watch::$1"; }
fail() { say "FAIL $1" error; bad=1; }
alive() { adb get-state > /dev/null 2>&1 || { echo "::error title=Pretend watch::The emulator itself stopped. This says nothing about the app: run the check again"; tail -30 "$out/emulator.log"; exit 1; }; }
words() { timeout 20 adb shell uiautomator dump /sdcard/look.xml > /dev/null 2>&1 || true; adb shell cat /sdcard/look.xml 2>/dev/null || true; }
picture() { adb exec-out screencap -p > "$out/$1.png"; words > "$out/$1.xml"; }
sees() { local end=$((SECONDS + $2)); until words | grep -qiE "$1"; do alive; [ "$SECONDS" -lt "$end" ] || return 1; sleep 2; done; }
check() { if sees "$2" "${3:-30}"; then say "PASS $1"; else fail "$1"; fi; }
tap() {
  local at
  at=$(words | tr '>' '\n' | grep -E "(text|content-desc)=\"$1\"" | head -1 | sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/' || true)
  [ -n "$at" ] || { fail "no \"$1\" to tap"; return 0; }
  # shellcheck disable=SC2086
  set -- $at
  adb shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2)); sleep 1
}

adb root > /dev/null; sleep 3; timeout 60 adb wait-for-device || stuck
[ "$(adb shell id -u | tr -d '\r')" = 0 ] || { fail "this pretend watch does not let the made-up list in"; exit 1; }
adb shell settings put system screen_off_timeout 1800000
adb shell svc power stayon true
adb install "$apk"
adb shell pm grant "$app" android.permission.POST_NOTIFICATIONS || true
adb logcat -c

open() { adb shell input keyevent KEYCODE_WAKEUP; adb shell am start -W -n "$app/$screens.GroceryActivity"; }
# A watch that just started brings its own face up once more, over whatever was opened. So it is opened again if that happens.
for _ in 1 2 3 4; do open; sleep 10; if sees "turn on Android watch" 10; then break; fi; done
check "a new watch says what to turn on" "turn on Android watch" 5
picture 1-new
adb shell am force-stop "$app"

# A made-up list and recipe, in the shape Link.java saves.
plant() {
  local home="/data/data/$app/files" who
  adb push "$1" /data/local/tmp/kept.json > /dev/null
  who=$(adb shell stat -c %u "/data/data/$app" | tr -d '\r')
  adb shell "mkdir -p $home && cp /data/local/tmp/kept.json $home/kept.json && chown -R $who:$who $home && restorecon -R $home"
}
now=$(($(adb shell date +%s | tr -d '\r') * 1000))
jq -n --argjson at "$now" '{home: {at: $at, who: "1", groceries: [
  {id: 1, text: "Bananas (6)", done: false, group: "Produce"}, {id: 2, text: "Spinach", done: false, group: "Produce"},
  {id: 3, text: "Whole milk (1 gallon)", done: false, group: "Dairy"}, {id: 4, text: "Rice", done: true}]}}' > "$out/groceries.json"
plant "$out/groceries.json"
open
check "the grocery list shows" "Bananas"
picture 2-groceries
# 48dp is 96 of this watch's pixels: a row any shorter is easy to miss with a finger.
tall=$(tr '>' '\n' < "$out/2-groceries.xml" | grep 'text="Spinach"' | sed -E 's/.*bounds="\[[0-9]+,([0-9]+)\]\[[0-9]+,([0-9]+)\]".*/\2 \1/' | awk '{print $1 - $2}')
if [ "${tall:-0}" -ge 96 ]; then say "PASS a grocery row is tall enough to tap"; else fail "a grocery row is only ${tall:-0} pixels tall, not 96"; fi
tap "Bananas \(6\)"
adb shell input swipe 192 300 192 60 300; sleep 1
picture 3-checked
adb shell am force-stop "$app"
if adb shell cat "/data/data/$app/files/kept.json" | jq -e '.checks["1"].done == true and (.queue | length) == 1' > /dev/null; then say "PASS a check is kept, and waits for the phone"; else fail "the check was not kept"; fi

now=$(($(adb shell date +%s | tr -d '\r') * 1000))
jq --argjson at "$now" '. + {shown: 7, cook: {at: $at, active: 7, timers: [], dishes: [{id: 7, title: "Weeknight chili", step: 0, cs: [], at: $at, steps: [
  {p: 0, text: "Chop the onion and the peppers.", uses: ["1 onion", "2 bell peppers"], min: null, tl: null},
  {p: 1, text: "Brown the beef over medium heat, breaking it up as it cooks.", uses: ["1 pound ground beef"], min: 8, tl: "Start 8 min timer"},
  {p: 2, text: "Add everything else and simmer.", uses: ["2 cans beans", "1 can tomatoes"], min: 30, tl: "Start 30 min timer"}]}]}}' "$out/groceries.json" > "$out/cooking.json"
plant "$out/cooking.json"
open
check "it opens on the step while cooking" "Step 1 of 3"
picture 4-step
tap "Next step"
check "Next step goes on" "Step 2 of 3"
picture 5-next
tap "Back"
check "Back goes back" "Step 1 of 3"

adb logcat -b crash -d > "$out/crash.txt"
adb logcat -d > "$out/logcat.txt"
trouble=$(grep -A12 "Process: $app" "$out/crash.txt" | cut -c32- | head -25 || true)
if [ -n "$trouble" ]; then echo "$trouble"; fail "it crashed: $(echo "$trouble" | tr '\n' ' ' | cut -c1-900)"; else say "PASS no crash"; fi
if [ "$bad" = 1 ]; then for f in "$out"/*.xml; do echo "== $f"; grep -oE "(text|content-desc)=\"[^\"]+\"" "$f" | head -30 || true; done; fi
exit "$bad"
