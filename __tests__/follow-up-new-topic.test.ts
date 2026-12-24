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

beforeAll(() =>
  replaceKnowledgeFromBundle(JSON.stringify({files: {'all.json': JSON.stringify(RECORDS)}})),
);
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
  'ok',
  'what days does it come?',
  'can it break?',
])('after a question about shipping, "%s" stays on that topic', async next => {
  expect((await second('how does shipping work', next))?.[0]).toBe('delivery');
});
