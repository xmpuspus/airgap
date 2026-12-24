jest.mock('react-native-fs', () => require('./helpers/rn-mocks').rnFs());
jest.mock('react-native-mmkv', () => require('./helpers/rn-mocks').rnMmkv());
jest.mock('../src/services/secureStorage', () => require('./helpers/rn-mocks').secureStorage());
jest.mock('../src/services/connectivityService', () =>
  require('./helpers/rn-mocks').connectivity(),
);

// Each test word maps to one topic. Two texts are close when they share topics.
const TOPICS: Record<string, number> = {
  bill: 0,
  invoice: 0,
  owe: 0,
  roaming: 1,
  overseas: 1,
  abroad: 1,
  cheapest: 2,
  plan: 2,
  recipe: 3,
  adobo: 3,
};
const mockEmbedding = jest.fn(async (text: string) => {
  const vector = [0, 0, 0, 0, 0.1];
  for (const word of text.toLowerCase().match(/[a-z]+/g) ?? [])
    if (word in TOPICS) vector[TOPICS[word]] += 1;
  return {embedding: vector};
});
const mockRelease = jest.fn(async () => undefined);
const mockInitLlama = jest.fn(async (_params: unknown) => ({
  embedding: mockEmbedding,
  release: mockRelease,
}));
jest.mock('llama.rn', () => ({initLlama: (params: unknown) => mockInitLlama(params)}));

const mockDownloaded = jest.fn(async () => true);
jest.mock('../src/services/modelManager', () => ({
  searchModelManager: {
    isModelDownloaded: () => mockDownloaded(),
    getModelPath: () => '/models/search.gguf',
  },
}));

import {config} from '../src/config/loader';
import {replaceKnowledgeFromBundle, revertToCompiledKnowledge} from '../src/knowledge';
import {findRecords, meaningSearch} from '../src/services/meaningSearch';
import {searchKB} from '../src/services/searchService';
import {clearSecureStore} from '../src/services/secureStorage';
import type {KBDocument} from '../src/types/knowledge';

const doc = (id: string, title: string, content: string, extra: Partial<KBDocument> = {}) =>
  ({
    id,
    category: 'faq',
    title,
    content,
    keywords: [id],
    tags: [],
    metadata: {},
    ...extra,
  } as KBDocument);

const records = [
  doc('bill', 'Your bill', 'See the bill in the app.'),
  doc('roaming', 'Roaming rates', 'Roaming costs 5 per day.', {keywords: ['sino ka']}),
  doc('basic', 'Basic plan', 'This plan costs 100.', {metadata: {price: 100}}),
  doc('large', 'Large plan', 'This plan costs 500.', {metadata: {price: 500}}),
];
const load = (docs: KBDocument[]) =>
  replaceKnowledgeFromBundle(JSON.stringify({files: {'all.json': JSON.stringify(docs)}}));
const ids = (docs: KBDocument[]) => docs.map(record => record.id);

const originalSearch = config.knowledge.search;
const originalLlm = config.llm;

beforeEach(async () => {
  jest.clearAllMocks();
  mockDownloaded.mockResolvedValue(true);
  clearSecureStore('model-manager');
  config.llm = {mode: 'prefer-offline'};
  config.knowledge.search = {
    ...originalSearch,
    topK: 1,
    model: {
      url: 'https://models.example/search.gguf',
      filename: 'search.gguf',
      sha256: 'a'.repeat(64),
      queryPrompt: 'query: {text}',
      recordPrompt: '{title} {text}',
      minScore: 0.5,
    },
  };
  load(records);
  await meaningSearch.release();
});

afterEach(() => {
  config.knowledge.search = originalSearch;
  config.llm = originalLlm;
  revertToCompiledKnowledge();
});

test('a question in other words finds the record that shares its meaning', async () => {
  expect(searchKB('owe money')).toEqual([]);
  expect(await meaningSearch.prepare()).toBe(true);
  expect(ids(await findRecords('owe money'))).toEqual(['bill']);
  expect(ids(await findRecords('using my phone overseas'))).toEqual(['roaming']);
});

test('without a downloaded model, search uses the words only', async () => {
  mockDownloaded.mockResolvedValue(false);
  expect(await meaningSearch.prepare()).toBe(false);
  expect(mockInitLlama).not.toHaveBeenCalled();
  expect(await findRecords('owe money')).toEqual([]);
  expect(ids(await findRecords('bill'))).toEqual(['bill']);
});

test('demo mode never loads a model', async () => {
  config.llm = {mode: 'demo'};
  expect(await meaningSearch.prepare()).toBe(false);
  expect(mockInitLlama).not.toHaveBeenCalled();
});

test('a question about something else gets no record', async () => {
  await meaningSearch.prepare();
  // The word "app" is in the bill record, so a search by words returns it.
  expect(ids(searchKB('adobo recipe app'))).toEqual(['bill']);
  expect(await findRecords('adobo recipe app')).toEqual([]);
});

test('a question that equals a record keyword always gets a record', async () => {
  await meaningSearch.prepare();
  expect(ids(await findRecords('sino ka'))).toEqual(['roaming']);
});

test('cheapest compares the prices, not the meaning', async () => {
  await meaningSearch.prepare();
  expect(ids(await findRecords('cheapest plan'))).toEqual(['basic']);
});

test('"premium" does not turn the model off when the records hold no prices', async () => {
  load(records.slice(0, 2));
  await meaningSearch.prepare();
  // The word "app" is in the bill record, so a search by words returns it.
  expect(await findRecords('premium adobo recipe app')).toEqual([]);
});

test('a topic that the question excludes stays out', async () => {
  await meaningSearch.prepare();
  expect(ids(await findRecords('abroad without roaming'))).not.toContain('roaming');
});

test('each record in an answer is close enough, not only the first one', async () => {
  await meaningSearch.prepare();
  expect(ids(await findRecords('owe money', {topK: 3}))).toEqual(['bill']);
  expect(ids(await findRecords('sino ka', {topK: 3}))).toEqual(['roaming']);
});

test('an excluded record does not let a distant record in', async () => {
  await meaningSearch.prepare();
  // Only the excluded record is close to "abroad".
  expect(await findRecords('abroad without roaming')).toEqual([]);
});

test('a release during the load frees the model and keeps it off', async () => {
  let finishLoad: () => void = () => undefined;
  const loading = new Promise<void>(resolve => (finishLoad = resolve));
  mockInitLlama.mockImplementationOnce(async () => {
    await loading;
    return {embedding: mockEmbedding, release: mockRelease};
  });
  const prepared = meaningSearch.prepare();
  await new Promise(resolve => setImmediate(resolve));
  mockRelease.mockClear();
  await meaningSearch.release();
  finishLoad();
  expect(await prepared).toBe(false);
  expect(mockRelease).toHaveBeenCalledTimes(1);
  expect(meaningSearch.isReady()).toBe(false);

  expect(await meaningSearch.prepare()).toBe(true);
});

test('a record that is too long for the model is compared by its first part', async () => {
  const readTopics = mockEmbedding.getMockImplementation()!;
  mockEmbedding.mockImplementation(async (text: string) => {
    if (text.length > 1500) throw new Error('prompt is longer than the context');
    return readTopics(text);
  });
  try {
    load([
      doc('long', 'Long terms', `About roaming. ${'More words follow. '.repeat(200)}`),
      doc('bill', 'Your bill', 'See the bill in the app.'),
    ]);
    expect(await meaningSearch.prepare()).toBe(true);
    expect(ids(await findRecords('overseas'))).toEqual(['long']);
  } finally {
    mockEmbedding.mockImplementation(readTopics);
  }
});

test('a short fault does not leave half a record in the saved numbers', async () => {
  const text = `${'More words follow. '.repeat(100)} About roaming.`;
  load([doc('long', 'Long terms', text)]);
  mockEmbedding.mockRejectedValueOnce(new Error('native failure'));
  expect(await meaningSearch.prepare()).toBe(true);

  await meaningSearch.release();
  expect(await meaningSearch.prepare()).toBe(true);
  expect(ids(await findRecords('overseas'))).toEqual(['long']);
});

test('a sync during a question does not rank the new records with the old numbers', async () => {
  await meaningSearch.prepare();
  const giftCards = [doc('bill', 'Gift cards', 'A gift card has no end date.')];
  const question = findRecords('owe money');
  load(giftCards);
  expect(await question).toEqual([]);

  // The sync can also come after the app compared the question with the old records.
  load(records);
  await meaningSearch.prepare();
  const compare = jest.spyOn(meaningSearch, 'scores').mockImplementationOnce(async () => {
    load(giftCards);
    return new Map([['bill', 1]]);
  });
  expect(await findRecords('owe money')).toEqual([]);
  compare.mockRestore();
});

test('a model that stops during a question leaves the search by words', async () => {
  await meaningSearch.prepare();
  const question = findRecords('see the bill');
  await meaningSearch.release();
  expect(ids(await question)).toEqual(['bill']);
});

test('the app computes each record once, and again only after a change', async () => {
  await meaningSearch.prepare();
  expect(mockEmbedding).toHaveBeenCalledTimes(records.length);

  await meaningSearch.release();
  await meaningSearch.prepare();
  expect(mockEmbedding).toHaveBeenCalledTimes(records.length);

  load([...records.slice(1), doc('bill', 'Your invoice', 'See the invoice by mail.')]);
  // Vectors of the old records must not rank the new ones.
  expect(meaningSearch.isReady()).toBe(false);
  await meaningSearch.prepare();
  expect(mockEmbedding).toHaveBeenCalledTimes(records.length + 1);
  expect(ids(await findRecords('owe money'))).toEqual(['bill']);
});

test('a failing model leaves the search by words in place', async () => {
  await meaningSearch.prepare();
  mockEmbedding.mockRejectedValueOnce(new Error('native failure'));
  expect(ids(await findRecords('bill'))).toEqual(['bill']);

  await meaningSearch.release();
  mockInitLlama.mockRejectedValueOnce(new Error('out of memory'));
  expect(await meaningSearch.prepare()).toBe(false);
  expect(ids(await findRecords('bill'))).toEqual(['bill']);
});

test.each([
  ['no numbers', []],
  ['too few numbers', [1, 0]],
  ['too many numbers', [1, 0, 0, 0, 0, 0]],
  ['a broken number', [NaN, 0, 0, 0, 1]],
])('a model that returns %s leaves the search by words', async (_name, embedding) => {
  await meaningSearch.prepare();
  mockEmbedding.mockResolvedValueOnce({embedding});
  expect(ids(await findRecords('see the bill'))).toEqual(['bill']);
});

test('two callers at the same time load the model once', async () => {
  const [first, second] = await Promise.all([meaningSearch.prepare(), meaningSearch.prepare()]);
  expect([first, second]).toEqual([true, true]);
  expect(mockInitLlama).toHaveBeenCalledTimes(1);
});
