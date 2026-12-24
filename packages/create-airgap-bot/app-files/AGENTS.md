# Guidance for coding agents

This is an offline customer support app, made with Airgap. It shows approved records as written. Read
`README.md` first.

## Where to make a change

| Change                                     | File                                          |
| ------------------------------------------ | --------------------------------------------- |
| Name, colors, hotline, suggested questions | `airgap.config.json`                          |
| Answers                                    | `src/knowledge/*.json`                        |
| Actions that go to a server                | `actions` and `tools` in `airgap.config.json` |
| The server connection                      | `src/services/backendConnector.ts`            |
| Screens                                    | `src/screens/` and `src/components/`          |

`airgap.schema.json` describes every setting. `CUSTOMIZATION.md` explains them.

## Rules

- Do not write an answer yourself. Import the owner's documents with `npm run kb:import -- FILE`, or ask the
  owner for them. Add `--replace` only to remove all current documents, for example the samples.
- Copy prices, dates, and rules exactly. The app shows a record word for word.
- Leave `stateChanging` out, or set it to `true`, on each action that changes something. The app then asks
  for a yes before it sends the request.
- Do not let a model choose an action or approve one.
- Do not put a token or a password in `airgap.config.json`, because the app ships that file.

## Checks

```bash
npm test
npm run kb:validate
npx tsc --noEmit
npm run lint
```
