# Deterministic tools and customer actions

Airgap chooses backend tools with fixed keyword rules. A model does not emit a tool name,
tool input, or authorization decision, and it does not word the result. This keeps account actions
separate from answer wording and makes the action path testable without a model.

## Tool choice happens before generation

`processMessage()` follows this order.

1. Check the safety blocklist.
2. Find the first tool whose keyword the message asks for.
3. If the tool changes something, show the request and wait for a yes.
4. Run the known backend method, queue it if policy permits, or fail closed.
5. Show the summary that the backend result gives.

## A question or a "don't" does not start an action

[`src/utils/actionIntent.ts`](../src/utils/actionIntent.ts) reads the clause around the keyword.

| Message                                               | Result                                 |
| ----------------------------------------------------- | -------------------------------------- |
| `change my plan to 999`                               | Asks for a yes, then sends             |
| `what is the fee to change my plan`                   | Answers from the documents             |
| `don't file a complaint yet, what is the refund rule` | Answers from the documents             |
| `what is my balance`                                  | Runs the lookup, because it only reads |
| `how do I check my balance`                           | Answers from the documents             |
| `file a complaint about hidden fees`                  | Asks for a yes, then sends             |

A yes can have polite words with it, such as `yes, please send it` or `sige po`. A reply that adds
anything else, such as `yes but change it to 1499`, is not a yes. The app then says that it did not send
the request. A cleared conversation, "Delete all my data", or a restart also drops it. The outbox
stores the words of the request, not the word "yes".

The rules cover English and common Filipino phrases. They do not understand meaning, so a rare
phrasing can still ask for a yes when the person did not want the action. It cannot send one.

## Tool definition

```json
{
  "name": "checkBalance",
  "description": "Check the current account balance",
  "keywords": ["my balance", "bill amount", "data usage"],
  "offlineQueueEligible": false,
  "stateChanging": false,
  "vertical": "telco",
  "backendMethod": "checkBalance"
}
```

| Field                  | Meaning                                                   |
| ---------------------- | --------------------------------------------------------- |
| `name`                 | Stable audit and outbox identifier                        |
| `description`          | Human label for status and receipts                       |
| `keywords`             | Whole-word phrases. The first listed match wins           |
| `offlineQueueEligible` | Allows a state-changing call into the outbox when offline |
| `stateChanging`        | Set `false` for a lookup. Any other tool waits for a yes  |
| `vertical`             | Optional fixture or diagnostics group                     |
| `backendMethod`        | Method on `BackendConnector`. The default is `name`       |

Place specific keywords before broad ones. Add tests for similar phrases and words that must not
match. The router uses whole-word, case-insensitive regular expressions.

## Backend methods

The shipped connectors expose these typed methods.

| Method                                   | Purpose                    |
| ---------------------------------------- | -------------------------- |
| `checkBalance(accountId)`                | Read an account summary    |
| `changePlan(accountId, planId, options)` | Request a plan change      |
| `createTicket(description, options)`     | Create a support ticket    |
| `checkOutage(location, options)`         | Read service status        |
| `executeAction(type, params, options)`   | Operator-defined extension |

The mock connector returns fictional development data. The REST connector sends requests to an
operator service and adds an idempotency key when the outbox supplies one.

Airgap does not pick a plan ID from a sentence. So `changePlan` gets an empty `planId`, and the person's
words in `options.request`, for example `change my plan to 999`. The REST body has both fields. Your
service must read the plan from the words, or ask the person.

## Offline behavior

| State                                   | Result                                                |
| --------------------------------------- | ----------------------------------------------------- |
| Read-only tool while online             | Call backend and display the result                   |
| State-changing, queue eligible, offline | After a yes, store in encrypted outbox with a receipt |
| Tool marked not queue eligible, offline | Show a network-needed failure                         |
| Backend call fails                      | Show a retry or hotline response without fake data    |

The app sends its saved requests when it starts online, when the connection is back, and when the person
returns to the app. It adds the reply of your service to the chat.

- Each action reply needs a text in `message`. A reply without it, or with a blank one, counts as a
  refusal, because the app shows that text as the proof. A balance reply needs a text in `balance`,
  `data`, and `promos`.
- If your service refuses a request, it stays in the outbox with a Retry button.
- If your service does not answer, the request waits, and the app sends it again with the same request ID.
  A custom connector must then throw the error of `fetch`: a `TypeError`, an `AbortError`, or a
  `TimeoutError`.

Queue eligibility is an operator safety decision. Do not queue work whose price, consent,
identity, or urgency can change while the device is offline.

## Add a tool

1. Add the definition under `tools` in `airgap.config.json`.
2. Add or map the method in `BackendConnector`, `MockBackendConnector`, and the production adapter.
3. Add keyword, near-match, offline, and backend-failure tests.
4. Add an industry journey with the expected `expectTool` value.
5. Check the receipt, outbox, retry, removal, and answer provenance in the app.
6. Document the server authorization and idempotency rule.

Run these checks.

```bash
npm test -- --runInBand __tests__/tool-router.test.ts __tests__/offline-queue.test.ts
npm run journeys
```

See [`enterprise-integration.md`](enterprise-integration.md) for the server boundary and
[`safety-layer.md`](safety-layer.md) for the answer checks.
