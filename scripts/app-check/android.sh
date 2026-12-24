#!/bin/bash
# Drives the real app on a running Android emulator or phone, with Maestro.
# Usage: scripts/app-check/android.sh [demo|search-model]...
# Build the APKs first: scripts/app-check/build-android.sh
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
out="${APP_CHECK_OUT:-$root/tmp/app-check}"
trap 'adb logcat -d -t 3000 > "$out/logcat.txt" 2>/dev/null || true' EXIT

for check in "${@:-demo}"; do
  adb install -r "$out/$check.apk"
  maestro test --debug-output "$out/$check" --flatten-debug-output "$root/scripts/app-check/$check.yaml"
done
