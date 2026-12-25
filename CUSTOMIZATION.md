# Customize an Airgap app

Most product changes start in `airgap.config.json` and the active knowledge directory. Native
application names, signing identities, icons, and platform permissions still need Android or
iOS project changes. The exact machine-readable contract is in
[`airgap.schema.json`](airgap.schema.json).

## Start from a checked template

The package command copies a complete application and applies one of the eight included fixtures.

```bash
npx create-airgap-bot field-help --template water-utility
cd field-help
npm install
npm run android
```

To work from this repository instead, copy a fixture and rebuild the knowledge manifest.

```bash
cp examples/banking/airgap.config.json airgap.config.json
cp examples/banking/knowledge/*.json src/knowledge/
node scripts/generate-manifest.js
npm run kb:validate
```

Seven templates use fictional brands, prices, locations, policies, and account responses. The
`government-services` template uses dated public records with official source URLs. Replace and
review all example content before any pilot.

## Brand and interface

The `brand` object controls the displayed company name, assistant name, support number, website,
tagline, and logo path. The `theme` object controls light and optional dark palettes.

Set these values.

- `brand.name`, `brand.botName`, and `brand.hotline`
- `theme.primary`, `theme.secondary`, and `theme.background`

Colors use six-digit hex values such as `#0E7490`. Link a custom `theme.font` in both
native projects. `theme.darkMode` accepts `false`, `true`, or `"auto"`.

The `onboarding` object controls the title, subtitle, ability list, and downloaded-model copy.
The `quickReplies` array sets the suggested questions shown in chat.

## Records as written, or reworded by a model

An answer shows your approved record as written. `llm.answerStyle` is `"records"` by default, and
the app does not run a text model.

Set `llm.answerStyle` to `"reworded"` to let a model phrase the records. The app then checks each
amount, date, and sentence against the record, and shows the record if the check fails. The check reads
words and numbers. It does not understand meaning, so a wrong sentence can still pass.

Test a model on your own documents before you use this setting. In one test, Gemma 3 1B got the right
record for 24 telecom questions. At least five of its 24 replies were wrong. One told a parent to text
SAFE OFF to block adult content, and that command turns the filter off. The check rejected all 24, also
the right ones, because the model added sentences of its own. You can
[read the replies](https://github.com/xmpuspus/airgap/blob/main/validation/reworded-answers.json).

## Search by meaning

Customers often use other words than your documents. `knowledge.search.model` sets a small model that
finds the record by meaning. It only orders records. The person downloads it once, from the first
screen or from Settings, and it runs on the phone.

```json
{
  "knowledge": {
    "search": {
      "model": {
        "url": "https://models.example.com/search.gguf",
        "filename": "search.gguf",
        "sha256": "64-lowercase-hex-characters",
        "sizeBytes": 175673856,
        "sizeMB": 176,
        "queryPrompt": "task: search result | query: {text}",
        "recordPrompt": "title: {title} | text: {text}",
        "minScore": 0.68
      }
    }
  }
}
```

The templates use EmbeddingGemma 2 in a 176 MB file, under the Apache 2.0 license. These counts are from
one run of the app's search code on a Mac.
[The 192 questions](https://github.com/xmpuspus/airgap/blob/main/validation/search-questions.json) cover
three templates, and an AI agent wrote them. In a clone of the Airgap repository,
`npm run search:measure -- <model file>` repeats the run.

| Questions                                | Words only | With the search model |
| ---------------------------------------- | ---------- | --------------------- |
| Right record first, all 150 questions    | 115        | 131                   |
| Right record first, 40 in other words    | 15         | 29                    |
| Right record in the first three, all 150 | 133        | 139                   |
| Refused, 42 questions about other topics | 1          | 32                    |

An answer shows only records at or above `minScore`. If each record is below it, the app says that it did
not find one. The right value depends on the model.
Raise it to refuse more questions about other topics. Then check that good questions still find their
record, because 5 of the 150 good questions fell below 0.68.

- Until the model is ready, the app searches by words.
- Demo mode does not use the model. Leave out the `model` object to search by words only.
- "Cheapest" and "fastest" compare the values in your records, if a record has a price or a speed.

## Answer providers

Two configuration sections have different jobs.

- `model` describes the optional GGUF file used by the downloaded `llama.rn` provider. The current
  downloaded-model engine is `llama.cpp`.
- `llm` controls operating mode, provider order, platform rules, and cloud endpoint settings.

Airgap recognizes five provider IDs.

| ID                        | Purpose                                      |
| ------------------------- | -------------------------------------------- |
| `apple-foundation-models` | Apple on-device model on an eligible device  |
| `android-aicore`          | Android ML Kit Prompt API on a listed device |
| `llama-rn`                | App-downloaded GGUF model                    |
| `cloud`                   | Operator service with fresh authentication   |
| `demo`                    | Deterministic local document formatter       |

The provider list matters only when `llm.answerStyle` is `"reworded"`. This configuration keeps the app
offline. It tries the downloaded model first and uses document answers if that model is not available. The Apple entry is an optional provider. Set its `enabled`
value to `true` to use it on an eligible iOS 26 device.

```json
{
  "llm": {
    "mode": "offline-only",
    "answerStyle": "reworded",
    "supportDomain": "banking",
    "providers": [
      {
        "id": "llama-rn",
        "enabled": true,
        "priority": 0,
        "platform": "all",
        "allowModelDownload": true,
        "allowCloudFallback": false
      },
      {
        "id": "apple-foundation-models",
        "enabled": false,
        "priority": 10,
        "platform": "ios",
        "minimumOsVersion": "26.0",
        "locales": ["en", "en-US"],
        "allowModelDownload": false,
        "allowCloudFallback": false
      },
      {
        "id": "demo",
        "enabled": true,
        "priority": 30,
        "platform": "all"
      }
    ]
  }
}
```

Lower priority numbers run first. `demo` mode uses only `demo`. `offline-only` always removes
cloud. `prefer-offline` and `prefer-online` follow the listed order after policy filtering.

For each provider, check `enabled`, `platform`, domain lists, locale lists, OS floor, download
permission, and cloud permission. The app refreshes provider status before each request.

See [`DEPLOYMENT.md`](DEPLOYMENT.md) for native provider requirements, rollout, and rollback.

## Downloaded model

The `model` object needs a URL, filename, exact byte count, and SHA-256 digest for a production
download. The app checks the byte count and digest before loading the file.

```json
{
  "model": {
    "provider": "llama.cpp",
    "url": "https://models.example.com/support-model.gguf",
    "filename": "support-model.gguf",
    "sha256": "64-lowercase-hex-characters",
    "sizeBytes": 123456789,
    "contextSize": 4096,
    "maxTokens": 256,
    "temperature": 0.3,
    "topP": 0.9,
    "recordChars": 400,
    "generationTimeoutMs": 15000
  }
}
```

`recordChars` caps each retrieved record that the model receives. Raise it when a record must
keep its source line and the model context allows it. Demo mode shows whole records.
`generationTimeoutMs` limits one answer, including prompt processing, and stops the model at the
limit.

Do not publish an empty digest or a moving model URL. Measure memory, latency, heat, and answer
quality on every supported device class.

## Knowledge documents

Every `kbdoc-v1` record needs `id`, `category`, `title`, `content`, `keywords`, and `tags`.

```json
{
  "id": "faq-001",
  "category": "faq",
  "title": "Replace a lost card",
  "content": "Call the support number immediately. A verified agent can block the card.",
  "keywords": ["lost card", "stolen card", "block card"],
  "tags": ["cards", "security"],
  "metadata": {}
}
```

Use plain customer language in titles and keywords. Put dates, prices, eligibility rules, and
emergency instructions in the content because the answer checker compares answer amounts and
dates with retrieved documents.

Set `metadata.verbatim` to `true` on a record that must answer as written, such as an identity
statement or a legal notice. When that record is the top result, the app shows it without a model.

Import and check content with these commands.

```bash
npm run kb:import -- help.md prices.csv https://example.com/faq --replace
npm run kb:validate
npm run kb:studio
```

The importer reads CSV, Markdown, text, HTML, PDF, and `https` pages. `--replace` removes the sample
documents. Without it, the importer adds your records to them. See [`docs/kb-studio.md`](docs/kb-studio.md).

## Prompts and safety

`prompts.system` tells a model how to phrase retrieved facts. It must not grant authority to choose
tools, approve account changes, or invent missing company information. `prompts.welcome`,
`prompts.fallback`, `prompts.queued`, and `prompts.noModel` control customer-facing fallback copy.

The `safety` section has a literal topic blocklist, per-reason refusal copy, and checks for
unsourced amounts and dates. These checks are narrow. They do not show factual accuracy or legal
compliance. Add domain review and adversarial fixtures for every intended audience.

See [`docs/safety-layer.md`](docs/safety-layer.md) for exact behavior and limits.

## Actions, tools, and the backend

The `actions` array defines customer intents that need a network and their fallback copy. Give each action
its own `id`. The app logs a warning at the start for a repeated one. The `tools` array maps approved
keywords to a known backend method. A model never emits the tool name.

```json
{
  "name": "createTicket",
  "description": "Create a support ticket",
  "keywords": ["create ticket", "open a case"],
  "stateChanging": true,
  "offlineQueueEligible": true,
  "backendMethod": "createTicket",
  "vertical": "telco"
}
```

When a state-changing tool is eligible and the device is offline, Airgap stores it in the
encrypted outbox. A production backend must authenticate the user, authorize the exact action,
honor the idempotency key, and return a stable result. The reference connector does not replace
those controls.

Set `backend.type` to `rest`, use an HTTPS `baseUrl`, set `auth.type` to `provider`, and pin at least
one knowledge-signing public key. Install the access-token provider in application startup code.
Never place a bearer token or client secret in JSON.

See [`docs/enterprise-integration.md`](docs/enterprise-integration.md),
[`docs/tool-calling.md`](docs/tool-calling.md), and
[`docs/sync-architecture.md`](docs/sync-architecture.md).

## Privacy, telemetry, and language

The `privacy` section controls retention, export, deletion, and the privacy-policy link. The
`analytics` switch enables event hooks, but a production telemetry sink still needs an explicit
integration and retention policy. Airgap does not send raw questions or answers by default.

The `locale` object controls language, region, currency, date format, and number format. The
`i18n.strings` map overrides named interface strings. A translated interface does not mean that
language reviewers approved the knowledge documents or model.

## Native identity and assets

The scaffolder renames the common React Native, Android, and iOS identifiers. Review these paths
before signing a store build.

| Path                                             | Purpose                         |
| ------------------------------------------------ | ------------------------------- |
| `app.json`                                       | React Native name               |
| `android/app/build.gradle`                       | Android application ID          |
| `android/app/src/main/res/values/strings.xml`    | Android display name            |
| `android/app/src/main/res/mipmap-*`              | Android icons                   |
| `ios/Airgap.xcodeproj/project.pbxproj`           | iOS product and bundle settings |
| `ios/Airgap/Info.plist`                          | iOS display and privacy values  |
| `ios/Airgap/Images.xcassets/AppIcon.appiconset/` | iOS icons                       |
| `assets/images/`                                 | In-app logo and assistant image |

Set your own signing team, bundle identifiers, privacy disclosures, and store metadata. Do not
reuse the sample identity for a customer build.

## Check a customization

```bash
npm run docs:check
npm run kb:validate
npm run journeys
npm run lint
npx tsc --noEmit
npm test -- --runInBand
```

Run both native debug builds after configuration fields, native files, dependencies, or platform
providers change. Record the changed journey when interface copy or example content changes.
