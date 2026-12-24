#!/bin/bash
# Builds one APK for each app check, with the JavaScript inside.
# Usage: scripts/app-check/build-android.sh [demo|search-model]...
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
out="${APP_CHECK_OUT:-$root/tmp/app-check}"
config="$root/airgap.config.json"
mkdir -p "$out"

cp "$config" "$out/config.before.json"
trap 'cp "$out/config.before.json" "$config"' EXIT

for check in "${@:-demo}"; do
  cp "$out/config.before.json" "$config"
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
  (cd "$root/android" && ./gradlew assembleDebug -PbundleInDebug -PreactNativeArchitectures="${APP_CHECK_ARCH:-x86_64}")
  cp "$root/android/app/build/outputs/apk/debug/app-debug.apk" "$out/$check.apk"
done
