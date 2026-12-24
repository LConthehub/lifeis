#!/usr/bin/env bash
# Opens a built Android app in a pretend phone and looks for trouble. Used by .github/workflows/android.yml.
#   bash scripts/android-look.sh app.apk
# It chooses "Start on this phone", which opens the encrypted database and the keystore, closes the app, opens it again,
# and fails if the app crashed, a part of it could not be found, or the first page after setup never came.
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
"$ANDROID_HOME/emulator/emulator" -avd look -no-window -no-audio -no-boot-anim -no-snapshot -gpu "${2:-swiftshader_indirect}" -feature -Vulkan -memory 3072 -skin 480x960 > "$out/emulator.log" 2>&1 &
export PATH="$ANDROID_HOME/platform-tools:$PATH"
stuck() { echo "::error title=Pretend phone::It never started"; tail -40 "$out/emulator.log"; exit 1; }
timeout 120 adb wait-for-device || stuck
timeout 240 bash -c 'until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d "\r")" = 1 ]; do sleep 3; done' || stuck
adb shell settings put global window_animation_scale 0
adb shell wm dismiss-keyguard
# With "soft" the app's pages are drawn without the (pretend) graphics chip, which is what brings some emulators down.
if [ "${3:-}" = soft ]; then adb shell 'echo "_ --disable-gpu" > /data/local/tmp/webview-command-line'; fi

words() { timeout 20 adb shell uiautomator dump /sdcard/look.xml > /dev/null 2>&1 || true; adb shell cat /sdcard/look.xml 2>/dev/null || true; }
picture() { adb exec-out screencap -p > "$out/$1.png"; words > "$out/$1.xml"; }
# Waits up to $2 seconds for words on the screen.
sees() { local end=$((SECONDS + $2)); until words | grep -qiE "$1"; do alive; [ "$SECONDS" -lt "$end" ] || return 1; sleep 2; done; }
# The emulator itself stopping says nothing about the app, so it is told apart.
alive() { adb get-state > /dev/null 2>&1 || { echo "::error title=Pretend phone::The emulator itself stopped. This says nothing about the app: run the check again"; tail -30 "$out/emulator.log"; exit 1; }; }
# Taps the middle of the first thing with these words.
tap() {
  local at
  at=$(words | tr '>' '\n' | grep -iE "(text|content-desc)=\"[^\"]*($1)" | head -1 | sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/')
  [ -n "$at" ] || return 1
  # shellcheck disable=SC2086
  set -- $at
  echo "tapping at $((($1 + $3) / 2)) $((($2 + $4) / 2)), bounds $*"
  adb shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2))
}

bad=0
say() { echo "$1"; echo "::${2:-notice} title=Pretend phone::$1"; }
fail() { say "FAIL $1" error; bad=1; }

adb install "$apk"
adb logcat -c
adb shell am start -W -n "$app/.MainActivity"
if sees "Start on this phone" 90; then say "PASS the first page shows"; else fail "the first page never showed"; fi
picture 1-first
tap "Start on this phone" || fail "nothing to tap"
if sees "What do you want help with|Welcome|Next" 90; then say "PASS the encrypted database opens and setup shows"; else fail "nothing came after Start on this phone"; fi
picture 2-started
adb shell am force-stop "$app"
adb shell am start -W -n "$app/.MainActivity"
sleep 25
picture 3-again
if ! grep -q "package=\"$app\"" "$out/3-again.xml" || grep -qiE "Start on this phone|couldn.t open|won.t open|keeps stopping" "$out/3-again.xml"; then fail "opening it again did not find what was kept"; else say "PASS opened again with what was kept"; fi
adb logcat -d > "$out/logcat.txt"
# Only this app's own lines count: the pretend phone's own apps complain about missing pieces all day.
adb logcat -b crash -d > "$out/crash.txt"
mine=$(grep -oE "Start proc [0-9]+:$app/" "$out/logcat.txt" | grep -oE "[0-9]+" | sort -u | paste -sd'|' || true)
trouble=$( { grep -A12 "Process: $app" "$out/crash.txt"; grep -A3 -F ">>> $app <<<" "$out/crash.txt"
  if [ -n "$mine" ]; then grep -E "^[0-9-]+ [0-9:.]+ +($mine) " "$out/logcat.txt" | grep -E "ClassNotFoundException|NoSuchMethodError|NoSuchFieldError|NoClassDefFoundError|UnsatisfiedLinkError|VerifyError|Unable to load plugin|not implemented on android"; fi; } | cut -c32- | awk '!seen[$0]++' | head -25 || true)
if [ -n "$trouble" ]; then echo "$trouble"; fail "in the phone's log: $(echo "$trouble" | tr '\n' ' ' | cut -c1-900)"; else say "PASS no crash and no missing part in the phone's log"; fi
if [ "$bad" = 1 ]; then for f in "$out"/*.xml; do echo "== $f"; grep -oE "(text|content-desc)=\"[^\"]+\"" "$f" | head -30; done
  echo "== the app's own log"; [ -z "$mine" ] || grep -E "^[0-9-]+ [0-9:.]+ +($mine) " "$out/logcat.txt" | cut -c7-300 | tail -150; adb shell wm size; adb shell dumpsys window | grep -E "mCurrentFocus|isKeyguardShowing"; fi
exit "$bad"
