// A short question can continue the last topic or start a new one. "gift cards"
// after a question about refunds must not get the refund record again.

jest.mock('react-native-fs', () => require('./helpers/rn-mocks').rnFs());
jest.mock('react-native-mmkv', () => require('./helpers/rn-mocks').rnMmkv());
jest.mock('../src/services/connectivityService', () =>
  require('./helpers/rn-mocks').connectivity(),
);
jest.mock('../src/services/secureStorage', () => require('./helpers/rn-mocks').secureStorage());
jest.mock('uuid', () => ({v4: () => 'test-id'}));

import {replaceKnowledgeFromBundle, revertToCompiledKnowledge} from '../src/knowledge';
import {clearConversationHistory, processMessage} from '../src/services/orchestrator';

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
  'ok',
  'what days does it come?',
  'can it break?',
])('after a question about shipping, "%s" stays on that topic', async next => {
  expect((await second('how does shipping work', next))?.[0]).toBe('delivery');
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
    const {text} = await processMessage('the cheapest one');
    expect(text).toMatch(/PHP/);
    await processMessage('roaming in Japan');
    const next = await processMessage('what about the US?');
    expect(next.text).toContain('USA');
  } finally {
    load();
  }
});
