#!/bin/bash
# Builds the app, starts it on an iOS simulator, and uses it with Maestro.
# Usage: scripts/app-check/ios.sh
# APP_CHECK_DEVICE picks a simulator by its ID. Without it, the check takes the last iPhone in the list.
# The check clears the Keychain of that simulator for all apps, so do not use one that you need.
# Install the pods first.
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
out="${APP_CHECK_OUT:-$root/tmp/app-check}"
products="$out/ios-build"
mkdir -p "$out"

newest_iphone() {
  xcrun simctl list devices available --json | node -e '
    const {devices} = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const iPhones = Object.entries(devices)
      .filter(([runtime]) => runtime.includes("iOS"))
      .sort(([a], [b]) => a.localeCompare(b, "en", {numeric: true}))
      .flatMap(([, list]) => list.filter(device => device.name.startsWith("iPhone")));
    if (!iPhones.length) throw new Error("No iPhone simulator is installed");
    console.log(iPhones.at(-1).udid);
  '
}
device="${APP_CHECK_DEVICE:-$(newest_iphone)}"

# The Release build has the JavaScript inside. It needs the normal simulator
# signature, or the app cannot open its Keychain group and stops at the start.
xcodebuild -workspace "$root/ios/Airgap.xcworkspace" -scheme Airgap -configuration Release \
  -destination "id=$device" -derivedDataPath "$products" ONLY_ACTIVE_ARCH=YES -quiet build

xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$products/Build/Products/Release-iphonesimulator/Airgap.app"
MAESTRO_DRIVER_STARTUP_TIMEOUT="${MAESTRO_DRIVER_STARTUP_TIMEOUT:-300000}" \
  maestro --device "$device" test --debug-output "$out/ios" --flatten-debug-output \
  "$root/scripts/app-check/ios.yaml"
