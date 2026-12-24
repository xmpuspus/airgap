# airgap-core

Offline support answers for an app that you already have. It is plain JavaScript without native modules, for
React Native, Expo, and the web. The project tests it in Node.js and in an Expo app in a browser. It has not
run the package on a phone.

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
| `failed`  | Your backend refused the request, or it did not answer        |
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
    // A gateway sends these when it lost the reply. Your backend can still have the request.
    if ([502, 504, 524].includes(response.status))
      throw Object.assign(new Error('No reply'), {name: 'LostReplyError'});
    if (!response.ok) throw new Error('The server refused the request');
    return (await response.json()).message;
  },
  isOnline: () => online,
  storage: localStorage,
});
```

- Keywords pick the action. Set `changesSomething: false` only for a lookup, because a lookup goes out at once.
- Your backend must check who the person is. The package does not sign anyone in.
- `send` must return a text to show. The package counts a blank text as a refusal.
- With a connection, a request goes out at once and does not have a `requestId`. If it fails, `answer.kind` is
  `failed` and the outbox does not keep it.
- After the time limit, a lost connection, or a `LostReplyError`, your backend can still have the request.
  If it was a change, `answer.text` tells the person to call and check before they ask again.
- Give each action its own `id`. `createAirgap` throws an error for two actions with one `id`.
- Show `answer.replies` as buttons only under the last answer. "Yes" always belongs to the last question.
- Without a connection, the request goes to the outbox. Call `airgap.sendOutbox()` when the connection is back.

`sendOutbox()` sends one request after the other. What `send` does decides what happens to each request.

| `send`                                                       | The request                                  |
| ------------------------------------------------------------ | -------------------------------------------- |
| Returns a text                                               | Leaves the outbox. `sendOutbox()` returns it |
| Throws a `TypeError`, as `fetch` does without a connection   | Waits for the next `sendOutbox()`            |
| Throws an error with the name `AbortError` or `TimeoutError` | Waits for the next `sendOutbox()`            |
| Throws an error with the name `LostReplyError`               | Waits, and the outbox sends the next request |
| Takes longer than `sendTimeoutMs` (15 seconds)               | Waits for the next `sendOutbox()`            |
| Throws any other error                                       | Stays as `failed`, until `retry` or `remove` |

A request that waits can already be at your backend. It keeps its `requestId`, so your backend can ignore the
repeat.

## Keep the requests of each person apart

`storage` can be any storage that answers at once, such as `expo-sqlite/localStorage` or the browser's
`localStorage`. `AsyncStorage` gives promises, so `createAirgap` throws an error for it. The package keeps the
outbox and the last messages in the storage without encryption.

- If people sign in, give each of them a `storageKey`, for example `` `airgap.${userId}` ``.
- Call `airgap.forget()` to delete the conversation and the outbox, for example when a person signs out. If
  `ask()` is still running then, do not show its answer to the next person.
- Use one instance for each `storageKey`. Two instances can send the same request twice.

To encrypt the data, pass a storage that does it. This one uses `react-native-mmkv` 4.

```ts
const mmkv = createMMKV({id: 'airgap', encryptionKey});
const storage = {
  getItem: (key: string) => mmkv.getString(key) ?? null,
  setItem: (key: string, value: string) => mmkv.set(key, value),
  removeItem: (key: string) => void mmkv.remove(key),
};
```

## Find records by meaning

By default the package searches by words. It can then show a record that does not fit, when the question has
a word of that record. If your app runs an embedding model, pass its function.

```ts
const airgap = createAirgap({
  // company, phone and records as above
  meaning: {
    model: 'embeddinggemma-2-q4',
    embed: text => context.embedding(text).then(result => result.embedding),
    minScore: 0.68,
    queryPrompt: 'task: search result | query: {text}',
    recordPrompt: 'title: {title} | text: {text}',
  },
});
await airgap.prepare();
```

These values fit EmbeddingGemma 2. See the
[measured results](https://github.com/xmpuspus/airgap/blob/main/CUSTOMIZATION.md#search-by-meaning). If `embed`
fails for a question, the package searches by words. If you change the model, change `model` too.

## License

MIT. The package includes MiniSearch, which is also MIT. See `THIRD_PARTY_LICENSES`.
