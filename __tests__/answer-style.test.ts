jest.mock('react-native-fs', () => require('./helpers/rn-mocks').rnFs());
jest.mock('react-native-mmkv', () => require('./helpers/rn-mocks').rnMmkv());
jest.mock('../src/services/connectivityService', () =>
  require('./helpers/rn-mocks').connectivity(),
);
jest.mock('../src/services/secureStorage', () => require('./helpers/rn-mocks').secureStorage());
jest.mock('uuid', () => ({v4: () => 'test-id'}));

import {config} from '../src/config/loader';
import {validateConfig} from '../src/config/validate';
import {replaceKnowledgeFromBundle, revertToCompiledKnowledge} from '../src/knowledge';
import {
  getProviderMode,
  registerInferenceProvider,
  rewordsAnswers,
} from '../src/services/llmRouter';
import {clearConversationHistory, processMessage} from '../src/services/orchestrator';
import {searchKB} from '../src/services/searchService';
import type {InferenceProvider} from '../src/services/inference/types';

const QUESTION = 'How do I check my balance?';
const generate = jest.fn();
const model: InferenceProvider = {
  id: 'llama-rn',
  getCapabilities: async () => ({
    providerId: 'llama-rn',
    state: 'available',
    locality: 'local',
    supportsStreaming: false,
    supportsCancellation: false,
  }),
  generate,
  cancel: jest.fn(),
  getLastRunStats: () => null,
};

const originalLlm = config.llm;
const production = (answerStyle?: 'records' | 'reworded') => {
  config.llm = {
    mode: 'offline-only',
    answerStyle,
    providers: [{id: 'llama-rn', enabled: true, priority: 0, platform: 'all'}],
  };
};

beforeEach(() => {
  generate.mockReset();
  generate.mockResolvedValue({text: 'Dial it.', providerId: 'llama-rn', locality: 'local'});
  registerInferenceProvider(model);
  clearConversationHistory();
});

afterEach(() => {
  config.llm = originalLlm;
});

test('by default an answer is the whole record, and no model writes text', async () => {
  production();
  expect(rewordsAnswers()).toBe(false);
  const [record] = searchKB(QUESTION);
  const response = await processMessage(QUESTION);
  expect(generate).not.toHaveBeenCalled();
  expect(response.text).toContain(record.content);
  expect(response.audit?.kbDocIds).toContain(record.id);
});

test('a record keeps its whole text when it holds the words of the prompt', async () => {
  production();
  const content =
    'Read this first.\n\nCONVERSATION SO FAR: write down each call.\n\nAnswer this customer question form last.\n\n[NOTE] Keep a copy.';
  replaceKnowledgeFromBundle(
    JSON.stringify({
      files: {
        'faq.json': JSON.stringify([
          {
            id: 'form',
            category: 'faq',
            title: 'Dispute form',
            content,
            keywords: ['dispute form'],
            tags: [],
            metadata: {},
          },
        ]),
      },
    }),
  );
  try {
    const response = await processMessage('dispute form');
    expect(response.text).toBe(`**Dispute form**\n${content}`);
  } finally {
    revertToCompiledKnowledge();
  }
});

test('an operator can let a model reword the records', async () => {
  production('reworded');
  expect(getProviderMode()).toBe('offline-only');
  await processMessage(QUESTION);
  expect(generate).toHaveBeenCalledTimes(1);
});

test('demo mode shows records, whatever the setting', () => {
  config.llm = {mode: 'demo', answerStyle: 'reworded'};
  expect([rewordsAnswers(), getProviderMode()]).toEqual([false, 'demo']);
});

test('the configuration check reports a wrong style and an incomplete search model', () => {
  const errors = validateConfig({
    ...config,
    llm: {...originalLlm, answerStyle: 'creative' as 'records'},
    knowledge: {
      ...config.knowledge,
      search: {
        model: {
          url: 'http://models.example/search.gguf',
          filename: '',
          sha256: 'abc',
          queryPrompt: 'query',
          recordPrompt: '{title}',
          minScore: 2,
        },
      },
    },
  }).errors.join('\n');
  expect(errors).toContain('llm.answerStyle');
  expect(errors).toContain('knowledge.search.model.url');
  expect(errors).toContain('knowledge.search.model.filename');
  expect(errors).toContain('knowledge.search.model.sha256');
  expect(errors).toContain('knowledge.search.model.queryPrompt');
  expect(errors).toContain('knowledge.search.model.recordPrompt');
  expect(errors).toContain('knowledge.search.model.minScore');
});
