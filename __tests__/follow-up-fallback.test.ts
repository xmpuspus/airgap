// A short follow-up is searched together with the topic before it. When that
// finds nothing, the app searches for the words of the person alone.

jest.mock('react-native-fs', () => require('./helpers/rn-mocks').rnFs());
jest.mock('react-native-mmkv', () => require('./helpers/rn-mocks').rnMmkv());
jest.mock('../src/services/connectivityService', () =>
  require('./helpers/rn-mocks').connectivity(),
);
jest.mock('../src/services/secureStorage', () => require('./helpers/rn-mocks').secureStorage());
jest.mock('uuid', () => ({v4: () => 'test-id'}));

const mockFindRecords = jest.fn();
jest.mock('../src/services/meaningSearch', () => ({
  findRecords: (query: string) => mockFindRecords(query),
}));

import {getAllDocuments} from '../src/knowledge';
import {clearConversationHistory, processMessage} from '../src/services/orchestrator';

test('a follow-up that finds nothing with its topic is searched on its own', async () => {
  clearConversationHistory();
  const [first, second] = getAllDocuments();
  mockFindRecords.mockResolvedValueOnce([first]);
  await processMessage('How do I activate roaming?');

  mockFindRecords.mockReset();
  mockFindRecords.mockResolvedValueOnce([]).mockResolvedValueOnce([second]);
  // "and the price?" has no topic of its own, so it stays on the record of the last answer.
  const response = await processMessage('and gift cards?');

  const [[withTopic], [alone]] = mockFindRecords.mock.calls;
  expect(withTopic).not.toBe('and gift cards?');
  expect(alone).toBe('and gift cards?');
  expect(response.audit?.kbDocIds).toEqual([second.id]);
});
