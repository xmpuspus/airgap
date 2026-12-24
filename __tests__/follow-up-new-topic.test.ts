// A short question can continue the last topic or start a new one. "gift cards"
// after a question about refunds must not get the refund record again.

jest.mock('react-native-fs', () => require('./helpers/rn-mocks').rnFs());
jest.mock('react-native-mmkv', () => require('./helpers/rn-mocks').rnMmkv());
jest.mock('../src/services/connectivityService', () =>
  require('./helpers/rn-mocks').connectivity(),
);
jest.mock('../src/services/secureStorage', () => require('./helpers/rn-mocks').secureStorage());
jest.mock('uuid', () => ({v4: () => 'test-id'}));

import {
  getAllDocuments,
  replaceKnowledgeFromBundle,
  revertToCompiledKnowledge,
} from '../src/knowledge';
import {clearConversationHistory, processMessage} from '../src/services/orchestrator';
import {recordsForFollowUp} from '../src/utils/followUpDetector';

const record = (id: string, title: string, content: string, keywords: string[]) => ({
  id,
  title,
  content,
  keywords,
  category: 'faq',
  tags: [],
});
const RECORDS = [
  record('returns', 'Returns', 'Bring an item back within 30 days with the receipt.', ['refund']),
  record('warranty', 'Warranty', 'The warranty covers a product for 2 years.', ['broken product']),
  record('delivery', 'Delivery', 'Delivery takes 2 days and costs 5 dollars.', ['shipping fee']),
];

const load = () =>
  replaceKnowledgeFromBundle(JSON.stringify({files: {'all.json': JSON.stringify(RECORDS)}}));
beforeAll(load);
afterAll(() => revertToCompiledKnowledge());

async function second(first: string, next: string) {
  clearConversationHistory();
  await processMessage(first);
  return (await processMessage(next)).audit?.kbDocIds;
}

test.each([
  ['can I get a refund', 'gift cards', []],
  ['how long is the warranty', 'delivery', ['delivery']],
  ['how long is the warranty', 'returns policy', ['returns']],
  ['how long is the warranty', 'what about delivery?', ['delivery']],
  ['can I get a refund', 'and what about gift cards?', []],
  ['how long is the warranty', 'actually, when do you open?', []],
  ['can I get a refund', 'what is the wifi password', []],
  ['can I get a refund', 'but do you sell pizza', []],
  ['can I get a refund', 'what about gift cards, do they expire?', []],
  ['can I get a refund', 'what is the wifi password for this store', []],
  ['how does shipping work', "what about 'warranty'?", ['warranty']],
])('after "%s", "%s" is a new topic', async (first, next, records) => {
  expect(await second(first, next)).toEqual(records);
});

test.each([
  'the price?',
  'monthly price?',
  'any cheaper options?',
  'are both free?',
  'why?',
  'how much is it?',
  'how many?',
  'how long?',
  'days?',
  'is it free?',
  'who qualifies?',
  'tell me more',
  'what about the price?',
  'what do you mean?',
  "I don't understand",
  'I dont understand',
  "what's included?",
  'what’s the price?',
  'whats the fee?',
  "what's next?",
  'yes',
  'huh?',
  'anything else?',
  'the one you mentioned',
  'how do I apply?',
  'what is the time limit?',
  'ok',
  'what days does it come?',
  'can it break?',
  'what if it gets damaged during transit?',
  'can you explain it to us?',
  "what if that's too heavy?",
  'what time exactly?',
])('after a question about shipping, "%s" stays on that topic', async next => {
  expect((await second('how does shipping work', next))?.[0]).toBe('delivery');
});

test.each([
  ['is it free?', 'how do I apply?'],
  ["what's included?", 'yes'],
])('"%s" and then "%s" stay on the record', async (next, last) => {
  await second('can I get a refund', next);
  expect((await processMessage(last)).audit?.kbDocIds).toEqual(['returns']);
});

test('a very long message does not hold up the follow-up check', async () => {
  const start = Date.now();
  const text = 'aé'.repeat(25_000);
  await recordsForFollowUp(text, {withTopic: getAllDocuments(), findAlone: async () => []});
  expect(Date.now() - start).toBeLessThan(500);
});

test.each([
  ['are there any monthly fees?', 'monthly'],
  ['what about monthly fees?', 'monthly'],
  ['how do I apply?', 'apply'],
  ['is there a late fee?', 'late'],
  ['do I need any requirements?', 'needs'],
  ['what are your rates?', 'rates'],
  ['is there a late fee for it?', 'delivery'],
  ['how much is it?', 'delivery'],
  // Only "monthly" or "late" says which fee, so a plain fee is about the last record.
  ['is there a fee?', 'warranty', 'how long is the warranty'],
  ['how much is the fee?', 'warranty', 'how long is the warranty'],
  ['what is the monthly fee?', 'warranty', 'how long is the warranty'],
  ['do they charge?', 'warranty', 'how long is the warranty'],
])('"%s" gets the record %s', async (next, id, first = 'how long does delivery take') => {
  const general = [
    record('apply', 'How to apply', 'Fill in the form at the desk.', []),
    record('late', 'Late fees', 'A late item costs 1 dollar for each day.', []),
    record('monthly', 'Monthly maintenance fees', 'An account costs 2 dollars.', []),
    record('needs', 'Requirements', 'Bring an identity card.', []),
    record('rates', 'Rates', 'A desk costs 9 dollars for each day.', []),
  ];
  const files = {'all.json': JSON.stringify([...RECORDS, ...general])};
  replaceKnowledgeFromBundle(JSON.stringify({files}));
  try {
    expect((await second(first, next))?.[0]).toBe(id);
  } finally {
    load();
  }
});

test('"how much is it?" is about the record on the screen', async () => {
  revertToCompiledKnowledge();
  try {
    const shown = await second('how much is roaming in the US', 'is it free?');
    expect(shown?.[0]).toBe((await second('hello', 'how much is roaming in the US'))?.[0]);
    clearConversationHistory();
    const first = await processMessage('roaming for the US');
    const next = await processMessage('how much is it?');
    expect(next.audit?.kbDocIds).toEqual(first.audit?.kbDocIds);
    const last = await processMessage('how long does it take?');
    expect(last.audit?.kbDocIds).toEqual(first.audit?.kbDocIds);
  } finally {
    load();
  }
});

test('a follow-up after a sync shows the new text of the record', async () => {
  clearConversationHistory();
  await processMessage('how does shipping work');
  const changed = RECORDS.map(({content, ...rest}) => ({
    ...rest,
    content: content.replace('costs 5 dollars', 'is free'),
  }));
  replaceKnowledgeFromBundle(JSON.stringify({files: {'all.json': JSON.stringify(changed)}}));
  try {
    expect((await processMessage('how much is it?')).text).toContain('is free');
  } finally {
    load();
  }
});

test('a follow-up can ask for another record', async () => {
  revertToCompiledKnowledge();
  try {
    clearConversationHistory();
    await processMessage('show me postpaid plans');
    const cheapest = await processMessage('the cheapest one');
    expect(cheapest.audit?.kbDocIds).toEqual(['plan-postpaid-599']);
    await processMessage('roaming in Japan');
    const next = await processMessage('what about the US?');
    expect(next.text).toContain('USA');
  } finally {
    load();
  }
});
