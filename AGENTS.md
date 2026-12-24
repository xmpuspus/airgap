# Airgap repository guidance

This file is for coding agents and new contributors. Airgap is a React Native starter kit for
offline-first mobile customer support. The default ACME Telecom app and seven of the eight industry
templates are fictional test fixtures. The `government-services` template holds dated public records,
each with its official source URL.

## Request path

1. `src/services/orchestrator.ts` checks blocked topics and deterministic action routes. A request that
   changes something waits for a yes.
2. `src/services/meaningSearch.ts` and `src/services/searchService.ts` find approved local documents.
3. By default the app shows the document as written, and does not run a text model.
4. If `llm.answerStyle` is `"reworded"`, `src/services/inference/providerResolver.ts` picks a provider
   that phrases the document. It does not choose tools or approve actions.
5. `src/services/safetyLayer.ts` checks amounts, dates, and sentences of model text before display.

Provider state and answer identity must stay visible to the user.

## Key files

- `airgap.config.json` and `airgap.schema.json` define the public configuration contract.
- `src/services/inference/` holds the provider contract, policy, adapters, and status copy.
- `src/services/backendConnector.ts` defines the mock and REST action boundary.
- `src/services/offlineQueue.ts` keeps the outbox, and `src/services/outboxSender.ts` sends it.
- `src/services/syncService.ts` handles signed knowledge updates.
- `src/services/secureStorage.ts` holds encrypted user-data stores.
- `packages/create-airgap-bot` creates a new app. `packages/airgap-core` is the answer code as a package.
- `web/demo/` bundles the same answer code for the browser demo.
- `scripts/record-demo.mjs` runs the platform recording workflow.
- `demo/recordings.json` holds checked recording facts.

## Commands

```bash
npm ci
npm run docs:check
npm run format:check
npm run lint
npx tsc --noEmit
npm test -- --runInBand
npm run journeys
npm run kb:validate
npm run core:test
npm run cli:pack:test
npm run web:build && npm run web:check
npm run recordings:validate
```

Use JDK 17 for Android. Xcode 26 or newer compiles the iOS app and the Foundation Models bridge. The
default demo works on emulators and simulators. Native provider runtime claims need named
physical-device evidence.

Without Xcode or the Android SDK, push a branch whose name starts with `ci/`. GitHub then builds both
apps, uses the Android app on an emulator, and saves the iOS lock file.

## Change rules

- Write a failing test before a behavior change.
- Change schema, config types, validation, examples, package templates, and public docs together.
- Do not let a model choose tools, authorize a person, or approve an action.
- Never commit model files, credentials, customer data, raw recordings, or native build output.
- Record screenshots or GIFs only from a committed application state. Watch the media before you set
  `loopReviewed` to true.
- `validation/public-service-lineage.json` lists the files behind five browser recordings. A change to
  one of them needs `npm run public:capture` and a new review.

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the full review checklist.
