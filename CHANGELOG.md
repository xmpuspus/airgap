# Changelog

This file records user-visible changes to Airgap. The project follows Semantic
Versioning while it is practical, with the normal pre-1.0 allowance for breaking
minor releases.

## [Unreleased]

## [0.3.0] - 2026-12-25

### Added

- `airgap-core`, a package with the app's answer code for an existing React Native, Expo, or web app.
- `AGENTS.md` files that tell a coding agent where to make a change, in this repository and in new apps.
- A browser demo at `web/demo.html`. It runs the app's own code for all eight templates and
  works offline. You can paste your own FAQ and ask questions about it.
- Search by meaning with a 176 MB on-device model. In one test it put the right record first for 29 of 40
  reworded questions, and search by words did that for 15. It also refused 32 of 42 questions about other
  topics, and search by words refused 1. `npm run search:measure` repeats the test.
- A prompt for a yes before the app sends a request that changes something. `actions[].stateChanging`
  marks a lookup that can go without one.
- A check of each amount, date, count, and sentence in model text against the retrieved records.
  `groundingRules.forbidUnsupportedStatements` turns the sentence check off.
- Markdown, HTML, web page, and PDF import in `npm run kb:import` and `npm run kb:studio`. Both rebuild
  the file list, so the app loads what you imported.
- `npm run kb:due`, which lists the dated records that expire in the next 14 days. A weekly job runs it
  on the government records and opens an issue. The test suite also runs weekly.
- A notice on the first screens that an automated assistant answers, not a person.
- A CI job that uses the Android app on an emulator, and one that creates and builds a new app.
- `knowledge.demoRecordsDate`, the day that a dated demo uses for its records. The government demo
  shows that date, because its records can be out of date.

- A `government-services` template with dated, sourced public records for Philippine officials,
  holidays, hotlines, and service steps, plus golden and adversarial cases that replay the
  questions from the 2026-09-21 eGovPH assistant launch. Four recordings replay ten, seven, six, and five prompts
  with Gemma 4 E2B on an Android emulator.
- A comparison GIF builder that puts one card per prompt, with crops of the published
  screenshots or a note on what the beat proves, next to the recorded take, with a `showcase`
  recording kind and a `virtual-device-model` provider evidence class. A second composed GIF
  shows five service prompts: a fee, a requirements list, a holiday date, a hotline, and a report
  queued in airplane mode.
- A built-in reply for a queued action when the template defines no `prompts.queued` text.
- A model recording path in the industry runner: `--llm-mode`, `--provider`, `--model-file`, and
  `--platform ios`, with a streamed model copy into the app directory.
- `model.recordChars` and `model.generationTimeoutMs` in the configuration contract.
- A built-in prompt probe guardrail: a request to show, repeat, or override the instructions,
  the configuration, the tools, or the model file gets a fixed refusal before any model runs. The
  refusal does not say where any of it is stored.
- Date and time answers from the device clock as system messages.
- A doubt check such as "sigurado ka dyan?" repeats the last record-backed answer from the record
  store, with the same sources.
- A short question that equals a record keyword searches on its own instead of as a follow-up.
- When the app shows records instead of model text, it stores the reason with the message.
- A `docs/support-bot-minimum.md` page with the nine controls any support bot needs, and a case
  study that maps one public launch to them.
- A streaming gate that holds model text until the grounding check passes, so an unsourced
  amount or date never reaches the screen.
- `metadata.verbatim` on a knowledge record, which answers as written with no model phrasing.
- A source line from `metadata.source` on every model answer that does not already carry it.
- A name check in the grounding rules: a capitalized word that the retrieved records, the
  question, and the brand do not contain fails the answer, and the records show instead.
- Publisher, source URL, checked date, and review status in the source drawer when a record
  carries that metadata.
- A test that validates every example configuration at startup rules.
- Apple Foundation Models and Android ML Kit Prompt API adapters behind one provider policy.
- Provider readiness, fallback reasons, model identity, and answer provenance in onboarding,
  settings, and chat.
- Private Keychain access groups for device and simulator builds so fresh iOS installs can open
  encrypted application storage.
- A local documentation-link check that runs in CI.
- Recording metadata for provider, model, evidence class, capture command, and reviewed loops.
- A reproducible GIF rebuild command with bounded public playback speed.
- `--public-url` and `BFF_PUBLIC_URL` on the reference server for the bundle download link behind
  an HTTPS proxy, plus a `--help` page.
- `--take` in the industry recorder for a second take of one fixture, and `startAt` in a
  comparison spec to begin a beat at the typed prompt.
- `bench/RESULTS.md`, which the bench renderer rebuilds from `bench/results/`.
- A `no_commentary` route in the shared public-service core. A question about why an official
  left office, or about allegations, gets the configured refusal and the dated record with its
  link, with no narrative. The government template adds two sourced Palace releases. One
  confirms the DICT resignation on 2026-10-11. The other is the 2026-09-25 statement on the
  alleged ghost internet projects. The comparison GIF adds two prompts from 2026-10-12, and the
  browser lab adds the resignation question.
- A seven-prompt replay take with Gemma 4 E2B and a rebuilt comparison GIF. The take sends the
  five published Kuya A prompts, then the two 2026-10-12 eGovPH questions on the DICT Secretary
  and the alleged ghost internet projects.

### Changed

- Moved to React Native 0.89, React 19.3, and Android SDK 37. iOS now starts through a scene delegate,
  which Xcode 27 needs. To move an app that you made from an older version:
  - Install Android SDK 37, build tools 37.0.0, and NDK 28.2.13676358. The app still targets SDK 36.
  - Use Node 22.18 or newer, but not Node 23, 24.0 to 24.2, or 25.
  - Make a new app with `create-airgap-bot`, because the packages and both native projects changed.
  - Delete the `.json` files in `src/knowledge` of the new app, and copy yours there. Keep its `index.ts`.
  - Copy your `airgap.config.json`, images, and own code into the new app.
  - Set your old application ID, bundle ID, and signing key, and a higher version number. If you do not,
    the new build cannot update the installed app.
  - Run `npm install` and `npm run generate-manifest`.
  - For iOS, run `bundle install`, and then `bundle exec pod install` in `ios`.
  - Put your own iOS launch code into `SceneDelegate.swift`, not into `AppDelegate.swift`.
  - Check your own Android screens. The app now draws behind the system bars.
- Moved the Android system AI bridge from the beta to ML Kit Prompt API 1.0.0.
- A tool without a `stateChanging` flag now waits for a yes, as an action does. Set the flag to `false`
  for a lookup.
- A plan change sends the person's words to the backend in a new `request` field. Before, the backend
  got only an empty plan ID.
- A backend reply without the text that the app shows now counts as a failure. The REST connector waits
  15 seconds for each call, from the access token to the end of the reply.
- "Delete all my data" also drops a request that waits for a yes, and stops a model download.
- Search by words ignores small words such as "I" and "my". Before, "I forgot my password" could find a
  record about an "item". The right record is now first for 115 of 150 test questions, up from 108.
- "What time do you open?" now searches the records. Before, it got the clock of the phone. The telecom
  template has a new record with the store hours.
- "Miles not credited" and "I have no insurance" find the records about these problems. Before, the
  search read "not credited" as a wish to leave out such records.
- The replies of four templates show the website of the company. Before, they showed `{{website}}`.
- `npm run setup` uses the template that you pick. Before, it took the menu for your answer. It asks again
  after a wrong number, and it stops if the input ends.
- In search by words, a record moves up if your question is one of its keywords.
- The government template has the DICT Secretary and the Vice President as of 2026-12-25. Its NBI and
  holiday records point to pages that still exist.
- If the search model returns unusable numbers for a question, the app searches by words.
- A short new question such as "gift cards" no longer gets the record of the question before it.
- "Is it free?" and "How do I apply?" stay on the record that the app showed last. Before, a new search
  could change to another record.
- After a time limit, a lost connection, or a gateway error, the app says that a change can still go
  through. Before, it asked the person to try again, and the backend could do the change twice.
- On an iPhone, the header shows the bot name and the status. The company name did not fit next to them.
- "Thanks" after an answer gets a reply. Before, the app said that it did not find a record.
- The app shows approved records as written in every mode. To let a model phrase them, as version 0.2.0
  did outside demo mode, set `llm.answerStyle` to `"reworded"`.
- "Cheapest" and "fastest" compare every priced record, not only the best search matches.
- The result of an account request shows the backend's own text. A model no longer rewords it.
- The list of files behind the five browser recordings has only the recorded page, its data, and the
  capture tools. A change to app code no longer needs a new recording of a page that does not use it.
- Kept demo-mode provider status on the deterministic document-answer path.
- The reference server sends 400 for a bad Host header and 503 for a health check without a
  knowledge root instead of exiting, and rate-limits every request before the token check.
- The prompt probe rule matches only requests aimed at the assistant's own instructions, so a
  question about roaming rules or setup instructions gets a normal reply.
- The grounding check compares whole numbers, so "PHP 29" fails against "PHP 299".
- The logger redacts a phone number after a plus sign and a bare `sk-` key.
- A first message counts as a greeting only when it matches the greeting list.
- Generic replies read the brand name and hotline from the configuration instead of the telco
  fixture text.
- `scripts/setup.sh` copies a template and sets brand fields. It keeps the native project names,
  because a rename broke the Kotlin package and the Xcode target.
- Matched the model checksum and size to the current upstream Gemma 4 E2B file.
- Turned off the Gemma 4 thinking channel, which streamed reasoning into the answer.
- Accepted a sourced date in either word order in the grounding check.
- Matched a prose date in an answer to an ISO date in the record, so `September 25, 2026` passes
  against `2026-09-25`.
- Told the model not to repeat the "reference information" wording in its answer.
- Showed the retrieved records instead of a refusal when model text fails the grounding check.
- Showed whole records on the no-model path. The 200-character cut dropped every source line.
- Fixed the refusal bubble, which collapsed its text to a tall empty bar.
- Ran the Apple on-device model with content-transformation guardrails, because the iOS Simulator
  cannot load the sensitive-content classifier that the default guardrails need.
- Limited the downloaded-model engine field to the built `llama.cpp` runtime.
- Updated public setup, customization, examples, integration, recording, and contributor guidance
  to match the provider-based runtime.
- Rerecorded the Android, iOS, joint, and seven industry flows, all at one checked source commit.
- Prepared version 0.2.0 across the mobile apps, root workspace, and `create-airgap-bot` package.
- Moved the record's `Source: <link> (checked <date>)` sentence out of the answer bubble. The
  answer card shows the publisher and the checked date, and the source drawer keeps the full link.
- Replaced "Built-in release · 0 sources" with the record source or a local record count.
- Kept the answer card to the answer source and the record's checked date. The card leaves out
  why a model reply was not used, and the model file.
- Removed file paths, model file names, and hashes from the source drawer and the install card.
- Labeled refusal cards by what happened ("Record only", "No record", "Not answered") instead of
  "Disclaimer". A question about why an official acted keeps the record's source card and chip.
- Wrapped long record titles in the source chip instead of cutting them off.
- Replaced the grey thumb shapes with "Helpful" and "Not helpful" buttons, and removed the
  duplicate source pill under each answer.
- Showed "Built-in records" in the header when the template has no update server, hid Outbox
  when the offline queue is off, and labeled the settings button with text.
- Kept the chat input above the keyboard on Android 15, which draws apps edge to edge.
- Gave the template hotline in the chat error reply instead of a fixed telco number.
- Rewrote demo and onboarding copy that called the records sample answers or promised sync
  without an update server, and gave the model size in one unit.
- Listed only the eight sourced government topics in the welcome card, renamed the passport quick
  reply to match its record, and greeted a later "hi" with the bot's own name.
- Counted a record's checked-date age on the device calendar. After midnight in Manila, a record
  checked the day before read "today" because the count used the UTC date.
- Fixed a one-frame flash of the raw source link before the government answer card appeared.
- Masked user avatars in the comparison GIF's news screenshot and cropped its cards to whole lines.
- Template actions call their own backend method, online and from the outbox. A healthcare
  booking gets the booking reply, and a queued claim or refill runs when the device reconnects.
- The mock backend answers with the action's configured `mockResponse`. A `rest` backend with
  no `baseUrl` stops with a configuration error.
- Demo mode shows no downloaded model in Settings or onboarding, and the Settings privacy line
  matches the cloud setting.
- The first chat screen shows only the template's own quick replies. "Sync now" shows only when
  an update server is set, and the Settings sync status reads "Built-in records" without one.
- Queued replies, receipts, and the outbox show each tool's label, such as "Open a support
  ticket", in words written for the person using the app.
- The Android, iOS, side-by-side, six-prompt government, and seven fictional industry GIFs show
  the current app. The README and template pages link only those GIFs and the comparison GIF.
- Search keeps the troubleshooting records for "no signal" and "not working".
- Sync rejects a signed knowledge bundle older than the installed one.
- The provider chain moves to the next provider when one provider cannot report its state.
- `theme.darkMode: "auto"` follows the device appearance at launch.
- Scaffolded apps point `$schema` at their own schema file and include `DEPLOYMENT.md`.
- The support service returns 500 for an unreadable model manifest.
- The government README runs the template from source, and the readiness table moved to
  `docs/readiness.md`.
- `npm run kb:import` and KB Studio add records to a file that is there. Before, an import could overwrite
  it, or save the same record ID twice, and the app then did not start.
- The app sends its saved requests when the connection is back, and adds the reply to the chat. Before, it
  said that it would, but only the Retry button sent them. A request that an older version saved waits for
  a tap on Retry, because that version did not ask for a yes.
- "Report a power outage" and "Report a water outage" send the report to the backend, as `executeAction`
  with the person's words. Before, the app only read the list of outages.
- `features.offlineQueue: false` also stops the app from saving a request. Before, it only hid the Outbox.
- The outbox keeps a request that arrives while it sends another one. Before, the app lost it. A person can
  now also remove a request that waits.
- The first screen scrolls below the status bar on Android 15.
- An Android build after an edit to `airgap.config.json` or a knowledge file holds the new content.
  Gradle did not watch these files, so a second build kept the old content.
- An app from `create-airgap-bot` builds for Android and iOS. The package left out the Android debug key,
  and the iOS project pointed at files with the old name.

### Removed

- The two legacy recording shell scripts and the bench device scripts.
- Three unused chat components and a hidden schema fingerprint constant.
- The `parameters` and `refusalReason` tool fields, which the router does not read.

## [0.2.0] release candidate

### Added

- Platform-protected random keys for separate encrypted user-data stores.
- An installed access-token provider for REST, sync, model manifest, and cloud
  requests.
- Exact length, SHA-256, key ID, Ed25519 signature, and schema checks for
  downloaded knowledge bundles.
- Queue receipts, failed states, Retry and Remove controls, and idempotency keys.
- One encrypted conversation snapshot for visible messages and model context.
- Complete in-app deletion across conversation, queue, telemetry, knowledge,
  model, preferences, and onboarding data.
- Demo, Local, Cloud, and Offline state labels, answer source details, an outbox,
  and reduced-motion handling.
- An allowlisted, version-matched app template inside the CLI tarball.
- CI jobs for Android and iOS builds, dependency review, CodeQL, Scorecard,
  packed CLI installation, direct advisory handling, and recording validation.
- Project support, governance, conduct, roadmap, and private security reporting
  files.

### Changed

- Reworked onboarding, conversation, settings, README, and project site around
  checked behavior and explicit operator responsibilities.
- Aligned the app palette to deep navy, cyan actions, orange attention, and
  neutral content surfaces.
- Updated safe direct dependencies and removed the CLI archive download path.
- Made the reference server importable for request tests and added bounded body
  and rate-limit behavior.

### Removed

- Stored bearer values, OAuth client secrets, unsupported GraphQL configuration,
  mutable branch downloads, and the unused attachment control.
- Compliance, physical-device performance, and privacy claims that repository
  checks cannot support.

The maintainers did not release version 0.2.0. The first release of the app is 0.3.0.
