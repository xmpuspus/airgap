# Record release GIFs

Airgap keeps sixteen GIFs as product evidence. The set has one Android flow, one iOS flow, one
joint README flow, eight industry recordings, a ten-prompt take, a seven-prompt replay take, a
five-prompt service take, and two composed GIFs with a card per beat. The government services
recordings run the downloaded Gemma 4 model on an Android emulator. One composed GIF puts the
replay take next to published replies. The other labels each service prompt with the control it
proves.

Each native GIF must come from a named target and a committed application state. `demo/kb-studio.gif`
is a terminal recording of the KB Studio tool from `demo/kb-studio.tape`. It is not app
evidence, so the manifest does not list it.

The [public-service capture kit](public-service-showcase.md) adds five browser targets in
`demo/public-service/`. They are separate from these sixteen historical native GIFs. The
new manifest binds committed source and knowledge to exact file hashes. The generated model
report and browser data pack are hashed separately. Commit reviewed source before capture, then
review the derived media. The clips run in a desktop browser, not on a phone.

`npm run public:qa` checks build freshness and drives the sequential desktop/mobile journey,
checks downloads and source updates, and writes only ignored screenshots and JSON under
`tmp/public-showcase`. It does not create or replace release assets.
Run `npm run public:capture` explicitly to record five browser features from the built site
and saved model report. It writes raw WebM files under ignored `tmp/recordings/public-service`.
All five exports must succeed in the run's staging directory before the release is replaced.
The previous release is retained under that run; failed exports leave it unchanged.
FFmpeg exports uncut GIF and MP4 files without generated
frames, captions or omitted waits. Each beat records visible text, route, observation time
and whether it shows recorded model results.

Read all screenshots and watch each full loop before setting `loopReviewed: true` in the
new manifest. `public:verify` requires all five files, matching runtime/data hashes and
that review. The existing `recordings:validate` command also checks the new manifest when
present, while retaining the original sixteen-recording contract. The
[current manifest](../demo/public-service/recordings.json) lists the five GIFs, and their
[visual review](../evidence/public-service/visual-review.md) records the inspected loops and
approved hashes. The [reproduction review](../evidence/public-service/reproduction-review.md)
records the full demo command run in a separate checkout. Its outputs remain separate from
the reviewed release media.

## Needed tools

- Node.js 22.18 or newer, but not Node 23, 24.0 to 24.2, or 25
- FFmpeg and FFprobe
- ImageMagick 7 for the text cards of the comparison GIF. The cards use the macOS font file
  `/System/Library/Fonts/Helvetica.ttc`, so the comparison build runs on macOS only.
- Maestro with JDK 17
- Android SDK platform tools for Android capture
- Xcode and an installed iOS Simulator runtime for iOS capture

Set `ANDROID_HOME` or `ANDROID_SDK_ROOT` so the recording script can find `adb`. Set `JAVA_HOME` to
a JDK 17 installation before running Maestro.

Build and install iOS recordings with normal simulator signing. The project chooses
`AirgapSimulator.entitlements` for simulator targets so the fresh install can open its private
Keychain group. A `CODE_SIGNING_ALLOWED=NO` build checks compilation but does not test startup or
secure storage access.

## Commit code before capture

Commit interface, provider, flow, and fixture changes before recording. The source commit in
`demo/recordings.json` records the application behavior shown in the media. The later media
commit can contain the GIF and manifest update.

Check the capture targets.

```bash
adb devices -l
xcrun simctl list devices booted
xcrun xctrace list devices
```

Use `emulator`, `simulator`, or `physical-device` only when it matches the named target. A native
bridge compile or simulator run is not physical-device provider evidence.

Capture hardware and provider proof are separate fields. `evidenceClass` records the capture target.
`providerEvidenceClass` records the answer path: `deterministic-runtime`, `simulated-provider`,
`host-native-model`, `virtual-device-model`, or `target-device`. Follow
[`provider-validation.md`](provider-validation.md) before recording a native-provider claim.

## Record the platform flows

```bash
git rev-parse HEAD
node scripts/record-demo.mjs \
  --platform android \
  --device emulator-5554 \
  --commit <40-character-commit> \
  --provider demo \
  --model-identity document-formatter-v1 \
  --evidence-class emulator

node scripts/record-demo.mjs \
  --platform ios \
  --device <simulator-udid> \
  --commit <40-character-commit> \
  --provider demo \
  --model-identity document-formatter-v1 \
  --evidence-class simulator
```

The release flows start from cleared app state, show the active answer path, ask a local support
question, wait for `Document answer`, and capture source evidence. Android records the outbox
and privacy states. iOS records settings and privacy in a separate evidence flow.

Build the joint README asset only after both platform recordings use the same source commit.

```bash
node scripts/build-readme-gif.mjs --commit <40-character-commit>
```

The platform GIFs and the seven fictional industry GIFs use `providerId: demo` and
`providerEvidenceClass: deterministic-runtime`. The six government services GIFs use
`providerId: llama-rn` with Gemma 4 E2B. The provider scenario harness is debug-only and
does not change that recorded path, so adding or extending a scenario does not by itself need a
new GIF. Re-record when visible release behavior, the recording flow, the configured provider,
model identity, source commit, capture target, or recorded facts change.

## Record industry fixtures

```bash
node scripts/record-industries.mjs \
  --device emulator-5554 \
  --commit <40-character-commit>
```

The industry runner copies each fixture's configuration and knowledge into a temporary application
state, chooses a local-information quick reply, and restores tracked source files after capture.
Never use real customer data, accounts, tokens, locations, or support systems in release media.

After an interrupted batch, rerun one fixture without replacing successful captures.

```bash
node scripts/record-industries.mjs \
  --device emulator-5554 \
  --commit <40-character-commit> \
  --industry water-utility
```

Record one fixture with the configured downloaded model instead of the demo formatter. The runner
clears the app state, streams the model file into the app directory, switches the copied
configuration to `offline-only` with the `llama-rn` provider, and runs a flow that keeps state.
The manifest then records `mode: offline-only`, the model file name, and
`providerEvidenceClass: virtual-device-model`. The shipped fixture stays in demo mode.

The runner also points the debug build at `localhost:8081` over an `adb reverse` tunnel, because
the airplane-mode beat cuts the emulator network and a lost Metro link paints a banner into the
footage. The model file is not in the repository. [`DEPLOYMENT.md`](../DEPLOYMENT.md) gives the
download and the checksum. Place the file in `models/` before the take.

```bash
node scripts/record-industries.mjs \
  --device emulator-5554 \
  --commit <40-character-commit> \
  --industry government-services \
  --flow government-android-model.yaml \
  --llm-mode offline-only \
  --provider llama-rn \
  --model-identity gemma-4-e2b-it-q3ks.gguf \
  --model-file models/gemma-4-e2b-it-q3ks.gguf
```

The runner can also record the fixture on an iOS Simulator with the Apple on-device model. No
release GIF uses that path. The Mac must run macOS 26 with Apple Intelligence on, and the Debug
app must be installed on the booted simulator. The take needs no model file. Its output gets the
`-ios` suffix, and the manifest validator only accepts outputs in its release list. The ten-prompt
flow has an iOS version, `government-ios-showcase.yaml`, for the same optional path.

```bash
node scripts/record-industries.mjs \
  --platform ios \
  --device <simulator-udid> \
  --commit <40-character-commit> \
  --industry government-services \
  --flow government-ios-model.yaml \
  --llm-mode offline-only \
  --provider apple-foundation-models \
  --model-identity apple-system-model/iOS-26.4
```

Android and industry GIFs play at four times the source-video speed so a public loop does not spend
more than a minute showing streamed text. The Gemma 4 takes play at eight times. The manifest
records `playbackSpeed`. Source MP4 files keep the original timing. Rebuild GIFs from those
sources without operating the apps again.

If a development-only notice appears in otherwise valid source footage, record its exact source
timestamps in `omittedSourceRangesSeconds`. The public GIF can omit that interval, but the source MP4
must stay unchanged. The Gemma 4 takes also omit each model wait, from 1.5 seconds after the send
tap to half a second before the answer shows, and list it in the same field. The industry and
iOS demo flows scroll once after the answer, because the recordings write a frame only on change.
Omit that closing scroll from its first frame, so the loop ends on the answer at rest.

The finished screen can last a fraction of a second in a sped-up GIF. Set `endHoldSeconds`, up
to 5, on the manifest entry to hold the last frame at the end of the loop. Do not omit product errors, other
delays, failed actions, or other app behavior.

```bash
npm run recordings:rebuild -- --commit <40-character-commit>
```

The rebuild resets `loopReviewed` to `false`. Inspect the new public loops before changing it back.

## Build the comparison GIF

The ten-prompt take records every replay prompt. Record it with `--kind showcase` and the
ten-prompt flow.

```bash
node scripts/record-industries.mjs \
  --device emulator-5554 \
  --commit <40-character-commit> \
  --industry government-services \
  --kind showcase \
  --flow government-android-showcase.yaml \
  --llm-mode offline-only \
  --provider llama-rn \
  --model-identity gemma-4-e2b-it-q3ks.gguf \
  --model-file models/gemma-4-e2b-it-q3ks.gguf
```

The comparison uses a separate seven-prompt replay take, so the loop shows no exchange that its
cards do not describe. The take sends the five published prompts in their published order, then
the two prompts from the 2026-10-12 screenshots. Record it with `--take replay`, then build the
comparison from the spec. The left card of each beat shows crops of the published screenshots in
`demo/showcase/sources/`, or the quoted reply when no screenshot exists, and says where the
evidence came from. Nothing on the left is a recording of another app. The builder prints each
panel's playback speed from the manifest.

```bash
node scripts/record-industries.mjs \
  --device emulator-5554 \
  --commit <40-character-commit> \
  --industry government-services \
  --kind showcase \
  --take replay \
  --flow government-android-replay.yaml \
  --llm-mode offline-only \
  --provider llama-rn \
  --model-identity gemma-4-e2b-it-q3ks.gguf \
  --model-file models/gemma-4-e2b-it-q3ks.gguf

node scripts/build-showcase-gif.mjs --spec demo/showcase/government.json
```

A spec beat can pick a take beat by its one-based `takeBeat` number, so a spec can skip beats.
A beat can also set `"startAt": "input"` to begin at the typed prompt instead of the end of the
beat before it. The service take uses `--take services` for its own output name and the
five-prompt service flow.

```bash
node scripts/record-industries.mjs \
  --device emulator-5554 \
  --commit <40-character-commit> \
  --industry government-services \
  --kind showcase \
  --take services \
  --flow government-android-services.yaml \
  --llm-mode offline-only \
  --provider llama-rn \
  --model-identity gemma-4-e2b-it-q3ks.gguf \
  --model-file models/gemma-4-e2b-it-q3ks.gguf

node scripts/build-showcase-gif.mjs --spec demo/showcase/government-services.json
```

## Inspect every output

Each run writes raw video, screenshots, and a first-middle-final contact sheet under
`tmp/recordings/<commit>/`. The `tmp` directory stays out of Git. The manifest `source` and
`contactSheet` paths point there, so only the machine that recorded a take can rebuild its GIF.

Check each GIF as follows.

1. Inspect the first, middle, and final frames.
2. Play the full loop and check pacing, touch results, scrolling, text wrapping, and the loop seam.
3. Check that the visible provider and source match `providerId` and `modelIdentity`.
4. Check the recorded playback speed against the unchanged source video.
5. Check that no notification, account value, machine path, or private data appears.
6. Set `loopReviewed` to `true` only after the full check.

The README GIF must stay under 5 MiB. Platform GIFs must stay under 8 MiB. Industry GIFs must stay
under 5 MiB. The validator checks dimensions, frame rate, duration, file header, and exact byte
count.

```bash
npm test -- --runInBand __tests__/scripts/validate-recordings.test.js
npm run recordings:validate
```

## Publish only reviewed media

Update the README description when its GIF, provider, model, device class, or unchecked behavior
changes. Stage only the GIFs that the current recording run produced, plus their manifest, flow,
script, test, and documentation changes. Do not stage raw videos or local helper scripts.

Use `git diff --cached --stat` and `git diff --cached` before the commit. After the push, check that
the remote README points to the expected GIF and commit.
