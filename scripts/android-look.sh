#!/usr/bin/env bash
# Opens a built Android app in a pretend phone and looks for trouble. Used by .github/workflows/android.yml.
#   bash scripts/android-look.sh app.apk
# It chooses "Start on this phone", which opens the encrypted database and the keystore, closes the app and opens it again.
# Then it shares a made-up recipe page to Life Is, saves it, plans it for dinner, puts the widget on the Home Screen, taps it
# and turns it off. It fails if any of that does not work, the app crashed, or a part of it could not be found.
set -euo pipefail
apk=$1
app=living.lifeis.app
out=android-look
image="system-images;android-34;google_apis;x86_64"
bin="$ANDROID_HOME/cmdline-tools/latest/bin"
mkdir -p "$out"
# The two tools look in different places for the pretend phone unless told.
export ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$ANDROID_AVD_HOME"

sudo chmod 666 /dev/kvm
"$bin/sdkmanager" --install "$image" emulator platform-tools > /dev/null
echo no | "$bin/avdmanager" create avd --force --name look --package "$image" --device pixel_6 > /dev/null
"$ANDROID_HOME/emulator/emulator" -avd look -no-window -no-audio -no-boot-anim -no-snapshot -gpu swangle_indirect -feature -Vulkan -memory 3072 -skin 480x960 > "$out/emulator.log" 2>&1 &
export PATH="$ANDROID_HOME/platform-tools:$PATH"
stuck() { echo "::error title=Pretend phone::It never started"; tail -40 "$out/emulator.log"; exit 1; }
timeout 120 adb wait-for-device || stuck
timeout 240 bash -c 'until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d "\r")" = 1 ]; do sleep 3; done' || stuck
adb shell settings put global window_animation_scale 0
# 480 dots across at this size is a page 384 wide, as on an ordinary phone.
adb shell wm density 200
adb shell wm dismiss-keyguard
# The old answer is thrown away first, so a screen that could not be read is never taken for the one before it.
words() { adb shell rm -f /sdcard/look.xml || true; timeout 20 adb shell uiautomator dump /sdcard/look.xml > /dev/null 2>&1 || true; adb shell cat /sdcard/look.xml 2>/dev/null || true; }
picture() { adb exec-out screencap -p > "$out/$1.png"; words > "$out/$1.xml"; }
# Waits up to $2 seconds for words on the screen.
sees() { local end=$((SECONDS + $2)); until words | grep -qiE "$1"; do alive; [ "$SECONDS" -lt "$end" ] || return 1; sleep 2; done; }
# The emulator itself stopping says nothing about the app, so it is told apart.
alive() { adb get-state > /dev/null 2>&1 || { echo "::error title=Pretend phone::The emulator itself stopped. This says nothing about the app: run the check again"; tail -30 "$out/emulator.log"; exit 1; }; }
# Taps the middle of the first thing with these words, moving down the page until it shows (off the screen it has no size).
# With "last" after the words, the last thing with them: what is in a dialog comes after the page under it.
# It drags on the top half only: lower down the keyboard may be up, and a drag there types words.
tap() {
  local at i pick="${2:-first}"
  # Back puts the keyboard away, and does nothing else while it is up.
  if adb shell dumpsys input_method | grep -q "mInputShown=true"; then adb shell input keyevent KEYCODE_BACK; sleep 1; fi
  for i in $(seq 16); do
    at=$(words | tr '>' '\n' | grep -iE "(text|content-desc)(=\"[^\"]*)?($1)" | if [ "$pick" = last ]; then tail -1; else head -1; fi | sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/' || true)
    # shellcheck disable=SC2086
    set -- "$1" ${at:-0 0 0 0}
    if [ $(($5 - $3)) -gt 20 ]; then adb shell input tap $((($2 + $4) / 2)) $((($3 + $5) / 2)); return 0; fi
    adb shell input swipe 240 430 240 150 400; sleep 1
  done
  return 1
}

bad=0
# Words that only show once a home is kept on this phone.
setup="What bugs you most at home.|You...re all set|Who lives here.|What do you want help with.|Start with the usual upkeep.|A sample to look at.|Choose everything myself|Good (morning|afternoon|evening)|Your jottings"
say() { echo "$1"; echo "::${2:-notice} title=Pretend phone::$1"; }
# What was on the screen when it went wrong goes in the log: no picture needed to see why.
fail() { say "FAIL $1" error; bad=1; words | tr '>' '\n' | grep -oE "(text|content-desc)=\"[^\"]+\"" | awk '!seen[$0]++' | cut -c1-160 | tail -45 | paste -sd' ' || true; }
# Where each of the widget's words sits, to check that nothing is cut off or on top of something else.
layout() { echo "== $1"; words | tr '>' '\n' | grep -E "widget_" | sed -E 's/.*text="([^"]*)".*resource-id="[^"]*\/([^"]*)".*bounds="([^"]*)".*/\3 \2 \1/' || true; }

adb install "$apk"
adb logcat -c
adb shell am start -W -n "$app/.MainActivity"
if sees "Start on this phone" 90; then say "PASS the first page shows"; else fail "the first page never showed"; fi
picture 1-first
tap "Start on this phone" || fail "nothing to tap"
if sees "$setup" 90; then say "PASS the encrypted database opens and setup shows"; else fail "nothing came after Start on this phone"; fi
picture 2-started
adb shell am force-stop "$app"
sleep 3
adb shell am start -W -n "$app/.MainActivity"
if sees "$setup" 90; then say "PASS opened again with what was kept"; else fail "opening it again did not find what was kept"; fi
picture 3-again

# ---- "Share, then Life Is", and the Home Screen widget ----
# Past the first questions, the quickest way.
tap "Skip, show me everything" || fail "could not get past setup"
sleep 4
# A made-up recipe page on this computer, which the pretend phone sees at 10.0.2.2. An address like that is read only after a tap.
site=$(mktemp -d)
cat > "$site/cornbread.html" <<'PAGE'
<title>Skillet cornbread</title><script type="application/ld+json">{"@type":"Recipe","name":"Skillet cornbread","recipeYield":"8","recipeIngredient":["2 cups cornmeal","2 cups buttermilk"],"recipeInstructions":[{"@type":"HowToStep","text":"Bake 20 minutes."}]}</script>
PAGE
(cd "$site" && exec python3 -m http.server 8123 > /dev/null 2>&1) &
if adb shell cmd package query-activities --brief -a android.intent.action.SEND -t text/plain | grep -q "$app/"; then say "PASS Life Is is in the phone's share list"; else fail "Life Is is not in the phone's share list"; fi
adb shell "am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'Skillet cornbread http://10.0.2.2:8123/cornbread.html' -n $app/.MainActivity"
if sees "10.0.2.2:8123/cornbread" 30; then say "PASS a shared page's address is filled in"; else fail "the shared address never showed"; fi
picture 4-shared
tap "Read it" || fail "no Read it button"
if sees "Look it over, then save" 30 && sees "2 cups buttermilk" 10; then say "PASS the shared recipe opens as a draft"; else fail "the draft never came"; fi
picture 5-draft
tap "=\"Save\"" || fail "no Save button"
if sees "Add to the week" 20; then say "PASS the shared recipe is saved"; else fail "Save did not save it"; fi
planned=0
for _ in 1 2 3; do
  tap "Add to the week" && sees "=\"Servings" 10 && sleep 2 && tap "=\"Add\"" last || true
  if sees "Cook this meal" 12; then planned=1; break; fi
done
if [ "$planned" = 1 ]; then say "PASS it is planned for dinner today"; else fail "could not plan it for dinner"; fi
# The widget, turned on and placed the way a person would.
adb shell "am start -W -a android.intent.action.VIEW -d 'living.lifeis.app://open/widgets' -n $app/.MainActivity" > /dev/null
sees "Show dinner and groceries on the widget" 20 || fail "the widget is not in Settings"
picture 6-widget-off
tap "Show dinner and groceries on the widget" || fail "no widget switch"
sleep 2
tap "Add it to your Home Screen" || fail "no button to place the widget"
sleep 3
picture 7-placing
tap "Add to home screen|Add automatically|=\"Add\"" || fail "the phone did not offer to place it"
sleep 3
adb shell input keyevent KEYCODE_HOME
# The phone may put it on the next Home Screen page.
sees "to buy" 12 || adb shell input swipe 430 500 50 500 200
if sees "Skillet cornbread" 20 && sees "Nothing to buy" 5; then say "PASS the widget shows dinner with nothing to buy"; else fail "the widget is empty before anything is on the list"; fi
sleep 2
picture 8-widget-nothing
layout "the widget with nothing to buy"
for food in Buttermilk Collards Rice Butter Onions; do
  adb shell "am start -W -a android.intent.action.VIEW -d 'living.lifeis.app://do/add-to-groceries?item=$food' -n $app/.MainActivity" > /dev/null
  sees "Do it" 15 && tap "Do it" && sees "Added $food" 10 || fail "could not add $food"
  adb shell "am start -W -a android.intent.action.VIEW -d 'living.lifeis.app://open/groceries' -n $app/.MainActivity" > /dev/null
  sees "$food" 10 || fail "$food is not on the list"
done
adb shell input keyevent KEYCODE_HOME
sees "5 to buy" 12 || adb shell input swipe 430 500 50 500 200
if sees "Skillet cornbread" 20 && sees "5 to buy" 5; then say "PASS the widget shows dinner and what is to buy"; else fail "the widget is empty"; fi
sleep 2
picture 8-widget-list
layout "the widget as placed"
adb shell cmd uimode night yes; sleep 4
picture 9-widget-dark
adb shell cmd uimode night no; sleep 2
tap "5 to buy" || fail "the widget can't be tapped"
if sees "Got Collards" 20; then say "PASS a tap on the groceries opens the list"; else fail "the tap did not open the list"; fi
picture 10-tapped
# With the app closed, its picture stays. Turned off, nothing of the person's is left on the Home Screen.
adb shell "am start -W -a android.intent.action.VIEW -d 'living.lifeis.app://open/widgets' -n $app/.MainActivity" > /dev/null
sees "Show dinner and groceries on the widget" 20 && tap "Show dinner and groceries on the widget" || fail "could not turn the widget off"
sleep 2
adb shell input keyevent KEYCODE_HOME
if sees "Tap to turn on this widget" 20 && ! words | grep -q "5 to buy"; then say "PASS turning it off empties the widget"; else fail "the widget still shows something after it was turned off"; fi
picture 11-widget-emptied

adb logcat -d > "$out/logcat.txt"
# Only this app's own lines count: the pretend phone's own apps complain about missing pieces all day.
adb logcat -b crash -d > "$out/crash.txt"
mine=$(grep -oE "Start proc [0-9]+:$app/" "$out/logcat.txt" | grep -oE "[0-9]+" | sort -u | paste -sd'|' || true)
trouble=$( { grep -A12 "Process: $app" "$out/crash.txt"; grep -A3 -F ">>> $app <<<" "$out/crash.txt"
  if [ -n "$mine" ]; then grep -E "^[0-9-]+ [0-9:.]+ +($mine) " "$out/logcat.txt" | grep -E "ClassNotFoundException|NoSuchMethodError|NoSuchFieldError|NoClassDefFoundError|UnsatisfiedLinkError|VerifyError|Unable to load plugin|not implemented on android"; fi; } | cut -c32- | awk '!seen[$0]++' | head -25 || true)
if [ -n "$trouble" ]; then echo "$trouble"; fail "in the phone's log: $(echo "$trouble" | tr '\n' ' ' | cut -c1-900)"; else say "PASS no crash and no missing part in the phone's log"; fi
if [ "$bad" = 1 ]; then for f in "$out"/*.xml; do echo "== $f"; grep -oE "(text|content-desc)=\"[^\"]+\"" "$f" | head -30 || true; done
  echo "== the app's own log"; [ -z "$mine" ] || grep -E "^[0-9-]+ [0-9:.]+ +($mine) " "$out/logcat.txt" | cut -c7-300 | tail -60 || true
  echo "== what the phone did with it"; grep -E "$app" "$out/logcat.txt" | grep -E "ActivityManager|ActivityTaskManager|lmkd|Killing|Force|died|WindowManager" | cut -c7-260 | tail -40 || true; adb shell wm size; adb shell dumpsys window | grep -E "mCurrentFocus|isKeyguardShowing" || true; fi
exit "$bad"
