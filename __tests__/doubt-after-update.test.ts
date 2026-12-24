jest.mock('react-native-fs', () => require('./helpers/rn-mocks').rnFs());
jest.mock('react-native-mmkv', () => require('./helpers/rn-mocks').rnMmkv());
jest.mock('../src/services/connectivityService', () =>
  require('./helpers/rn-mocks').connectivity(),
);
jest.mock('../src/services/secureStorage', () => require('./helpers/rn-mocks').secureStorage());
jest.mock('uuid', () => ({v4: () => 'test-id'}));

import {replaceKnowledgeFromBundle, revertToCompiledKnowledge} from '../src/knowledge';
import {clearConversationHistory, processMessage} from '../src/services/orchestrator';

const load = (content: string, id = 'fee', title = 'Transfer fee', metadata = {}) =>
  replaceKnowledgeFromBundle(
    JSON.stringify({
      files: {
        'faq.json': JSON.stringify([
          {
            id,
            category: 'faq',
            title,
            content,
            keywords: ['transfer fee'],
            tags: [],
            metadata,
          },
        ]),
      },
    }),
  );

beforeEach(() => clearConversationHistory());
afterEach(() => revertToCompiledKnowledge());

test('a doubt repeats the record while it stays the same', async () => {
  load('A transfer costs 10 pesos.');
  await processMessage('transfer fee');
  const again = await processMessage('are you sure?');
  expect(again.text).toContain('The record has not changed');
  expect(again.text).toContain('10 pesos');
});

test('a doubt repeats a record that must stay word for word', async () => {
  load('A transfer costs 10 pesos.', 'fee', 'Transfer fee', {verbatim: true});
  await processMessage('transfer fee');
  const again = await processMessage('are you sure?');
  expect(again.text).toContain('The record has not changed');
  expect(again.text).toContain('10 pesos');
  expect(again.audit?.kbDocIds).toEqual(['fee']);
});

test('a doubt after a sync shows a title that changed', async () => {
  load('It costs 10 pesos.');
  await processMessage('transfer fee');
  load('It costs 10 pesos.', 'fee', 'Fee for a new SIM');
  const again = await processMessage('are you sure?');
  expect(again.text).toContain('This changed since my last answer');
  expect(again.text).toContain('Fee for a new SIM');
});

test('a doubt after a sync does not repeat a record that the sync removed', async () => {
  load('A transfer costs 10 pesos.');
  await processMessage('transfer fee');
  load('Our office opens at 9.', 'hours');
  const again = await processMessage('are you sure?');
  expect(again.text).not.toContain('10 pesos');
  expect(again.text).toContain('That information is no longer in my records');
  expect(again.audit?.kbDocIds).toEqual([]);
});

test('a doubt after a sync does not repeat the old record', async () => {
  load('A transfer costs 10 pesos.');
  await processMessage('transfer fee');
  load('A transfer costs 25 pesos.');
  const again = await processMessage('are you sure?');
  expect(again.text).not.toContain('10 pesos');
  expect(again.text).not.toContain('The record has not changed');
  expect(again.text).toContain('This changed since my last answer');
  expect(again.text).toContain('25 pesos');
});
