#!/bin/bash
# Drives the real app on a running Android emulator or phone.
# Usage: scripts/app-check/android.sh [demo|search-model]...
# It needs a debug build (android: ./gradlew assembleDebug) and Maestro.
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
shots="${APP_CHECK_SHOTS:-$root/tmp/app-check}"
apk="$root/android/app/build/outputs/apk/debug/app-debug.apk"
config="$root/airgap.config.json"
mkdir -p "$shots"
cd "$root"

cp "$config" "$shots/config.before.json"
npx react-native start > "$shots/metro.log" 2>&1 &
metro=$!
finish() {
  cp "$shots/config.before.json" "$config"
  adb logcat -d -t 2000 > "$shots/logcat.txt" 2>/dev/null || true
  kill "$metro" 2>/dev/null || true
}
trap finish EXIT

for _ in $(seq 60); do
  curl -fs http://127.0.0.1:8081/status > /dev/null && break
  sleep 1
done
adb install -r "$apk"
adb reverse tcp:8081 tcp:8081

for check in "${@:-demo}"; do
  if [ "$check" = search-model ]; then
    # Demo mode never downloads a model, so this check runs the app as in production.
    node -e '
      const fs = require("fs");
      const [file] = process.argv.slice(1);
      const config = JSON.parse(fs.readFileSync(file, "utf8"));
      config.llm = {...config.llm, mode: "offline-only", answerStyle: "records"};
      fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
    ' "$config"
  fi
  (cd "$shots" && maestro test --debug-output "$shots/maestro-$check" "$root/scripts/app-check/$check.yaml")
done
