#!/bin/bash
# Drives the real app on a running Android emulator or phone, with Maestro.
# Usage: scripts/app-check/android.sh [demo|search-model]...
# Build the APKs first: scripts/app-check/build-android.sh
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
out="${APP_CHECK_OUT:-$root/tmp/app-check}"
hidden="$(adb shell settings get global hide_error_dialogs | tr -d '\r')"
finish() {
  adb logcat -d -t 3000 > "$out/logcat.txt" 2>/dev/null || true
  # This can be somebody's phone, so it gets its own setting back.
  if [ "$hidden" = null ]; then
    adb shell settings delete global hide_error_dialogs > /dev/null || true
  else
    adb shell settings put global hide_error_dialogs "$hidden" || true
  fi
}
trap finish EXIT

# A slow emulator shows "Pixel Launcher isn't responding" on top of the app.
adb shell settings put global hide_error_dialogs 1
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS > /dev/null

for check in "${@:-demo}"; do
  adb install -r "$out/$check.apk"
  maestro test --debug-output "$out/$check" --flatten-debug-output "$root/scripts/app-check/$check.yaml"
done
