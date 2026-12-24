import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {createAirgap} from '../dist/index.mjs';

const records = [
  {id: 'returns', title: 'Returns', content: 'Return an item within 30 days with the receipt.'},
  {
    id: 'delivery',
    title: 'Delivery',
    content: 'Delivery takes 2 days and costs $5.',
    keywords: ['shipping'],
    source: 'https://example.com/delivery',
  },
];
const actions = [
  {id: 'cancel-order', label: 'Cancel an order', keywords: ['cancel my order']},
  {
    id: 'order-status',
    label: 'Order status',
    keywords: ['where is my order'],
    changesSomething: false,
  },
];
const base = {company: 'Example Shop', phone: '555-0100', records, actions};

test('answers with the record as written, and gives its source', async () => {
  const airgap = createAirgap(base);
  const answer = await airgap.ask('how much is shipping');
  assert.equal(answer.kind, 'record');
  assert.match(answer.text, /Delivery takes 2 days and costs \$5\./);
  assert.deepEqual(
    answer.records.map(({id, source}) => [id, source]),
    [['delivery', 'https://example.com/delivery']],
  );
});

test('says that it found nothing, and never sends a question to the backend', async () => {
  const sent = [];
  const airgap = createAirgap({...base, send: async request => sent.push(request)});
  const answer = await airgap.ask('zzxq qqwv');
  assert.equal(answer.kind, 'none');
  assert.deepEqual(answer.records, []);
  assert.match(answer.text, /555-0100/);
  assert.deepEqual(sent, []);
});

test('a request that changes something goes out only after a yes', async () => {
  const sent = [];
  const airgap = createAirgap({
    ...base,
    send: async request => {
      sent.push(request);
      return 'Order 7 is cancelled.';
    },
  });
  const question = await airgap.ask('please cancel my order');
  assert.equal(question.kind, 'confirm');
  assert.match(question.text, /Cancel an order/);
  assert.deepEqual(sent, []);

  assert.equal((await airgap.ask('no')).kind, 'message');
  assert.deepEqual(sent, []);

  await airgap.ask('please cancel my order');
  const done = await airgap.ask('yes');
  assert.deepEqual([done.kind, done.text], ['sent', 'Order 7 is cancelled.']);
  assert.deepEqual(
    sent.map(({action, text}) => [action, text]),
    [['cancel-order', 'please cancel my order']],
  );
});

test('a lookup goes out without a question', async () => {
  const airgap = createAirgap({...base, send: async () => 'It arrives today.'});
  const answer = await airgap.ask('where is my order');
  assert.deepEqual([answer.kind, answer.text], ['sent', 'It arrives today.']);
});

test('offline, the request waits in the outbox and survives a restart', async () => {
  const saved = new Map();
  const storage = {
    getItem: key => saved.get(key) ?? null,
    setItem: (key, value) => void saved.set(key, value),
    removeItem: key => void saved.delete(key),
  };
  const sent = [];
  let online = false;
  const options = {
    ...base,
    storage,
    isOnline: () => online,
    send: async request => {
      sent.push(request);
      return 'Order 7 is cancelled.';
    },
  };
  const first = createAirgap(options);
  await first.ask('cancel my order');
  const queued = await first.ask('yes');
  assert.equal(queued.kind, 'queued');
  assert.deepEqual(sent, []);

  const second = createAirgap(options);
  assert.deepEqual(
    second.outbox().map(({label, text, status}) => [label, text, status]),
    [['Cancel an order', 'cancel my order', 'waiting']],
  );
  assert.deepEqual(await second.sendOutbox(), []);

  online = true;
  const [result] = await second.sendOutbox();
  assert.equal(result.reply, 'Order 7 is cancelled.');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].requestId, result.id);
  assert.deepEqual(await second.sendOutbox(), []);
  assert.equal(sent.length, 1);
});

test('a failed send stays in the outbox', async () => {
  let online = false;
  const airgap = createAirgap({
    ...base,
    isOnline: () => online,
    send: async () => {
      throw new Error('server down');
    },
  });
  await airgap.ask('cancel my order');
  await airgap.ask('yes');
  online = true;
  const status = () => airgap.outbox().map(item => item.status);
  // A person can try again as often as needed.
  for (let i = 0; i < 5; i++) {
    assert.deepEqual(await airgap.sendOutbox(), []);
    assert.deepEqual(status(), ['failed']);
    airgap.retry(airgap.outbox()[0].id);
    assert.deepEqual(status(), ['waiting']);
  }
  airgap.retry('another-id');
  airgap.remove('another-id');
  assert.deepEqual(status(), ['waiting']);
  airgap.remove(airgap.outbox()[0].id);
  assert.deepEqual(status(), []);
});

test('a send without an answer waits for the next one', async () => {
  let online = false;
  let sends = 0;
  const airgap = createAirgap({
    ...base,
    isOnline: () => online,
    send: async () => {
      // The error of fetch() when no server answers.
      if (sends++ === 0) throw new TypeError('Network request failed');
      return 'Order 7 is cancelled.';
    },
  });
  await airgap.ask('cancel my order');
  await airgap.ask('yes');
  online = true;
  assert.deepEqual(await airgap.sendOutbox(), []);
  assert.deepEqual(
    airgap.outbox().map(({status}) => status),
    ['waiting'],
  );
  const [result] = await airgap.sendOutbox();
  assert.equal(result.reply, 'Order 7 is cancelled.');
});

test('two instances do not share records or requests', async () => {
  const shop = createAirgap(base);
  const bank = createAirgap({
    company: 'Example Bank',
    phone: '555-0199',
    records: [{id: 'card', title: 'Lost card', content: 'Call us to block the card.'}],
  });
  assert.equal((await bank.ask('lost card')).records[0].id, 'card');
  assert.equal((await shop.ask('lost card')).kind, 'none');
});

test('new records replace the old ones', async () => {
  const airgap = createAirgap(base);
  airgap.setRecords([{id: 'hours', title: 'Opening hours', content: 'Open from 9 to 5.'}]);
  assert.equal((await airgap.ask('opening hours')).records[0].id, 'hours');
  assert.equal((await airgap.ask('delivery')).records.length, 1);

  await airgap.ask('opening hours');
  airgap.setRecords(records);
  // No record was shown since the change, so there is nothing to repeat.
  assert.doesNotMatch((await airgap.ask('are you sure?')).text, /9 to 5/);
});

test('an embedding function finds a record that shares no words with the question', async () => {
  const near = text => (/refund|return/i.test(text) ? [1, 0] : [0, 1]);
  const airgap = createAirgap({
    ...base,
    meaning: {embed: async text => near(text), minScore: 0.5},
  });
  assert.equal(await airgap.prepare(), true);
  assert.equal((await airgap.ask('refund')).records[0].id, 'returns');
});

test('works on an engine without a crypto object, as older Hermes versions', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', {value: undefined, configurable: true});
  try {
    const airgap = createAirgap({...base, isOnline: () => false});
    await airgap.ask('cancel my order');
    assert.equal((await airgap.ask('yes')).kind, 'queued');
    await airgap.ask('cancel my order');
    await airgap.ask('yes');
    assert.equal(new Set(airgap.outbox().map(({id}) => id)).size, 2);
  } finally {
    Object.defineProperty(globalThis, 'crypto', original);
  }
});

test('a wrong setup fails at once with a clear message', () => {
  assert.throws(() => createAirgap({...base, records: []}), /records/);
  assert.throws(() => createAirgap({...base, company: ''}), /company/);
  assert.throws(
    () => createAirgap({...base, records: [records[0], records[0]]}),
    /two records with the id "returns"/,
  );
});

test('the CommonJS build has the same function', async () => {
  const require = createRequire(import.meta.url);
  const airgap = require('../dist/index.cjs').createAirgap(base);
  assert.equal((await airgap.ask('returns')).records[0].id, 'returns');
});
