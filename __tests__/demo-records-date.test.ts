// A demo shows saved records, so it answers as of the date that they were saved.
// Every other mode uses the device date and refuses a record past its review date.

jest.mock('react-native-fs', () => require('./helpers/rn-mocks').rnFs());
jest.mock('react-native-mmkv', () => require('./helpers/rn-mocks').rnMmkv());
jest.mock('../src/services/connectivityService', () =>
  require('./helpers/rn-mocks').connectivity(),
);
jest.mock('../src/services/secureStorage', () => require('./helpers/rn-mocks').secureStorage());
jest.mock('uuid', () => ({v4: () => 'test-id'}));

import {readFileSync, readdirSync} from 'fs';
import {join} from 'path';
import {config} from '../src/config/loader';
import {validateConfig} from '../src/config/validate';
import {clearConversationHistory, processMessage} from '../src/services/orchestrator';
import {replaceKnowledgeFromBundle, revertToCompiledKnowledge} from '../src/knowledge';
import type {SafetyConfig} from '../src/services/safetyLayer';

const directory = join(__dirname, '../examples/government-services');
const government = JSON.parse(readFileSync(join(directory, 'airgap.config.json'), 'utf8'));
const records = readdirSync(join(directory, 'knowledge'))
  .filter(file => file.endsWith('.json'))
  .flatMap(file => JSON.parse(readFileSync(join(directory, 'knowledge', file), 'utf8')))
  .filter(record => record.metadata?.publicEvidence);

const configured = config as typeof config & {safety?: SafetyConfig};
const previous = {llm: config.llm, safety: configured.safety, knowledge: config.knowledge};

beforeEach(() => {
  // The clock is far past every review date in the template.
  jest.useFakeTimers({now: new Date('2031-06-01T04:00:00Z'), advanceTimers: true});
  clearConversationHistory();
  config.llm = {...government.llm, mode: 'demo'};
  config.knowledge = {...previous.knowledge, ...government.knowledge};
  configured.safety = government.safety;
  const files = Object.fromEntries(
    readdirSync(join(directory, 'knowledge'))
      .filter(file => file.endsWith('.json'))
      .map(file => [file, readFileSync(join(directory, 'knowledge', file), 'utf8')]),
  );
  replaceKnowledgeFromBundle(JSON.stringify({files}));
});

afterEach(() => {
  jest.useRealTimers();
  config.llm = previous.llm;
  config.knowledge = previous.knowledge;
  configured.safety = previous.safety;
  clearConversationHistory();
  revertToCompiledKnowledge();
});

it('answers from the saved records in demo mode long after their review date', async () => {
  const response = await processMessage('Magkano ang passport?');
  expect(response.source).toBe('search');
  expect(response.text).toContain('PHP 950');
});

it.each(['offline-only', 'prefer-offline', 'prefer-online'] as const)(
  'refuses an expired record in %s mode',
  async mode => {
    config.llm = {...government.llm, mode, providers: []};
    const response = await processMessage('Magkano ang passport?');
    expect(response.source).toBe('refusal');
    expect(response.audit?.refusalReason).toBe('needs_verification');
  },
);

it('keeps the real device clock for a time question in demo mode', async () => {
  const response = await processMessage('What date and time now?');
  expect(response.text).toContain('2031');
});

it('sets a date on which every sourced record was already checked and still valid', () => {
  const date: string = government.knowledge.demoRecordsDate;
  expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(records.length).toBeGreaterThan(0);
  for (const record of records) {
    expect([record.id, record.metadata.asOf <= date]).toEqual([record.id, true]);
    expect([record.id, record.metadata.reviewBy >= date]).toEqual([record.id, true]);
  }
});

it.each(['2026-13-40', '12 October 2026', ''])('rejects the demo date %j', value => {
  const result = validateConfig({
    ...config,
    knowledge: {...config.knowledge, demoRecordsDate: value},
  });
  expect(result.errors.some(error => error.includes('knowledge.demoRecordsDate'))).toBe(true);
});
