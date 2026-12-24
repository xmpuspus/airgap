# airgap-core

Offline support answers for an app that you already have. It runs in React Native, Expo, and the web. It
does not use native modules.

- An answer is your approved record, as written. The package does not run a text model.
- A request that changes something goes out only after the person says yes.
- Without a connection, the request waits in an outbox.

[Try the same code in your browser](https://xmpuspus.github.io/airgap/demo.html). For a complete app with
screens, use [`create-airgap-bot`](https://www.npmjs.com/package/create-airgap-bot).

## Install the package in an Expo app

```bash
npx create-expo-app@latest shop --template blank-typescript
cd shop
npm install airgap-core
npx expo install expo-sqlite expo-network
```

Replace `App.tsx` with
[this example](https://github.com/xmpuspus/airgap/blob/main/packages/airgap-core/example/App.tsx). Then run
`npx expo start`.

## Ask a question

```ts
import {createAirgap} from 'airgap-core';

const airgap = createAirgap({
  company: 'Example Shop',
  phone: '555-0100',
  records: [
    {
      id: 'returns',
      title: 'Returns',
      content: 'Return an item within 30 days with the receipt.',
      keywords: ['refund'],
    },
  ],
});

const answer = await airgap.ask('can I get a refund');
// answer.kind is 'record', and answer.text has the title and the content of the record.
```

`answer.kind` tells your screen what happened.

| Kind      | Meaning                                                       |
| --------- | ------------------------------------------------------------- |
| `record`  | Approved records, as written                                  |
| `confirm` | The app waits for a yes. `answer.replies` has the two buttons |
| `sent`    | The reply of your backend                                     |
| `queued`  | The request waits in the outbox                               |
| `none`    | None of the records fit. The text gives your phone number     |
| `refused` | A safety rule stopped the question                            |
| `message` | A greeting or a similar reply                                 |

## Send a request to your backend

```ts
const airgap = createAirgap({
  // company, phone and records as above
  actions: [
    {id: 'cancel-order', label: 'Cancel an order', keywords: ['cancel my order']},
    {id: 'status', label: 'Status', keywords: ['where is my order'], changesSomething: false},
  ],
  send: async ({action, text, requestId}) => {
    const response = await fetch('https://api.example.com/support', {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({action, text, requestId}),
    });
    if (!response.ok) throw new Error('The server refused the request');
    return (await response.json()).message;
  },
  isOnline: () => online,
  storage: localStorage,
});
```

- Keywords pick the action. Set `changesSomething: false` only for a lookup, because a lookup goes out at once.
- Your backend must check who the person is. The package does not sign anyone in.
- Call `airgap.sendOutbox()` when the connection is back. If your backend does not answer, the request
  waits for the next call.
- If your backend refuses a request, it stays in `airgap.outbox()` as `failed`. Offer the person
  `airgap.retry(id)` and then `sendOutbox()`, or `airgap.remove(id)`.
- A request from the outbox has a `requestId`. Use it to ignore a repeat of the same request.

`storage` can be any storage that answers at once: `expo-sqlite/localStorage`, MMKV, or the browser's
`localStorage`. The package stores the outbox and the last messages there without encryption. To encrypt
them, pass a storage that does it, such as an encrypted MMKV store.

## Find records by meaning

By default the package searches by words. If your app runs an embedding model, pass its function.

```ts
const airgap = createAirgap({
  // company, phone and records as above
  meaning: {
    embed: text => context.embedding(text).then(result => result.embedding),
    minScore: 0.68,
    queryPrompt: 'task: search result | query: {text}',
    recordPrompt: 'title: {title} | text: {text}',
  },
});
await airgap.prepare();
```

These values fit EmbeddingGemma 2. See the
[measured results](https://github.com/xmpuspus/airgap/blob/main/CUSTOMIZATION.md#search-by-meaning).

## License

MIT. The package includes MiniSearch, which is also MIT. See `THIRD_PARTY_LICENSES`.
