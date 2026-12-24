// Checks your own configuration and documents. The cases read both, so they stay
// valid after you change the brand, the questions or the records.

jest.mock('react-native-fs', () => require('./helpers/rn-mocks').rnFs());
jest.mock('react-native-mmkv', () => require('./helpers/rn-mocks').rnMmkv());
jest.mock('../src/services/connectivityService', () =>
  require('./helpers/rn-mocks').connectivity(),
);
jest.mock('../src/services/secureStorage', () => require('./helpers/rn-mocks').secureStorage());
jest.mock('uuid', () => ({v4: () => 'test-id'}));

import {config, quickReplies} from '../src/config/loader';
import {validateConfig} from '../src/config/validate';
import {getAllDocuments} from '../src/knowledge';
import {offlineQueue} from '../src/services/offlineQueue';
import {clearConversationHistory, processMessage} from '../src/services/orchestrator';
import {listRegisteredTools} from '../src/services/tools';

beforeEach(() => {
  offlineQueue.clear();
  clearConversationHistory();
});

test('the configuration is valid', () => {
  expect(validateConfig(config).errors).toEqual([]);
});

test('the app loads your documents, and each one has its own id', () => {
  const ids = getAllDocuments().map(doc => doc.id);
  expect(ids.length).toBeGreaterThan(0);
  expect(new Set(ids).size).toBe(ids.length);
});

test('each suggested question gets an answer', async () => {
  for (const {title, value} of quickReplies) {
    clearConversationHistory();
    const response = await processMessage(value);
    // A document, a prompt for a yes, or a lookup that waits for the connection.
    const answered =
      (response.audit?.kbDocIds?.length ?? 0) > 0 ||
      response.audit?.responseReason === 'awaiting_confirmation' ||
      response.source === 'queue';
    expect([title, answered]).toEqual([title, true]);
  }
});

test('a question that no document covers never invents an amount', async () => {
  const response = await processMessage('zzxq qqwv');
  expect(response.source).not.toBe('llm');
  expect(response.text).not.toMatch(/(?:PHP|USD|EUR|GBP|[$₱€£])\s?\d|\d\.\d{2}\b/);
});

const changes = listRegisteredTools().filter(tool => tool.stateChanging);
if (changes.length > 0) {
  test('a request that changes something waits for a yes', async () => {
    const request = changes[0].keywords[0];
    const asked = await processMessage(request);
    expect(asked.audit?.responseReason).toBe('awaiting_confirmation');
    expect(offlineQueue.getQueue()).toEqual([]);
    await processMessage('yes');
    // The tests run offline, so the request waits in the outbox.
    expect(offlineQueue.getQueue().map(record => record.query)).toEqual([request]);
  });
}
