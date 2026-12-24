# Airgap repository guidance

Airgap is a React Native starter kit for offline-first mobile customer support.
The default ACME Telecom app and seven of the eight industry templates are fictional test fixtures. The
`government-services` template holds dated public records, each with its official source URL.

## Request path

1. `src/services/orchestrator.ts` checks blocked topics and deterministic action routes. A request that
   changes something waits for a yes.
2. `src/services/searchService.ts` retrieves approved local documents by words.
   `src/services/meaningSearch.ts` ranks them by meaning if the search model is on the device.
3. `src/services/inference/providerResolver.ts` picks the provider. By default this is the document
   provider, which gives the retrieved record as written and does not run a model.
4. If `llm.answerStyle` is `"reworded"`, operator policy sets the provider chain, and a model phrases the
   retrieved facts. It does not choose tools or approve actions.
5. `src/services/safetyLayer.ts` checks each value and sentence of the answer before display.

Demo mode uses deterministic document answers and makes no model request. Production modes can
use a downloaded `llama.rn` model, Android ML Kit Prompt API, an authenticated cloud service, or
the optional Apple Foundation Models provider on iOS. Provider state and answer identity must stay visible to the user.

## Key files

- `airgap.config.json` and `airgap.schema.json` define the public configuration contract.
- `src/services/orchestrator.ts` coordinates support requests.
- `src/services/inference/` holds the provider contract, policy, adapters, and status copy.
- `src/services/backendConnector.ts` defines the mock and REST action boundary.
- `src/services/offlineQueue.ts` keeps the outbox, and `src/services/outboxSender.ts` sends it.
- `src/services/syncService.ts` handles signed knowledge updates.
- `src/services/secureStorage.ts` holds encrypted user-data stores.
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
npm run recordings:rebuild -- --commit <40-character-commit>
npm run recordings:validate
```

Use JDK 17 for Android. Xcode 26 or newer is optional and compiles the Foundation Models bridge for
the optional iOS provider. The default demo
works on emulators and simulators. Native provider runtime claims need named physical-device
evidence.

## Change rules

- Write a failing test before a behavior change.
- Change schema, config types, validation, examples, package templates, and public docs together.
- Keep model choice outside tool choice, authorization, and state-changing action approval.
- Never commit model files, credentials, customer data, raw recordings, or native build output.
- Record screenshots or GIFs only from a committed application state, then check and inspect
  the media before marking `loopReviewed` true.

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the full review checklist.
