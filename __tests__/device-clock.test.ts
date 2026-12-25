// A date or time question gets the device clock as a system answer. A model
// has no clock, and a record only knows the date it was checked.

jest.mock('react-native-fs', () => require('./helpers/rn-mocks').rnFs());
jest.mock('react-native-mmkv', () => require('./helpers/rn-mocks').rnMmkv());
jest.mock('../src/services/connectivityService', () =>
  require('./helpers/rn-mocks').connectivity(),
);
jest.mock('../src/services/secureStorage', () => require('./helpers/rn-mocks').secureStorage());
jest.mock('uuid', () => ({v4: () => 'test-id'}));

import {replaceKnowledgeFromBundle, revertToCompiledKnowledge} from '../src/knowledge';
import {clearConversationHistory, processMessage} from '../src/services/orchestrator';
import {formatDeviceClock, isClockQuestion} from '../src/utils/deviceClock';

describe('formatDeviceClock', () => {
  it('writes the full date, the time, and the zone in the configured language', () => {
    const text = formatDeviceClock(new Date('2026-10-07T08:30:00Z'), 'en', 'Asia/Manila');
    expect(text).toMatch(/Wednesday/);
    expect(text).toMatch(/October 7, 2026|7 October 2026/);
    expect(text).toMatch(/4:30/);
    expect(text).toContain('Asia/Manila');
  });
});

describe('isClockQuestion', () => {
  it.each([
    'What date and time now?',
    'what time is it',
    'Anong oras na?',
    'Ano ang petsa ngayon?',
    'What day is it today?',
    "What's the time?",
    'what is the date today',
    'what time is it now',
    'time now',
    "what's today's date?",
    'What day of the week is it?',
    'What time is it, please?',
    'What time is it right now?',
    'hi, what time is it?',
    'can you tell me the time',
    'do you know what time it is?',
    'whats the date today',
    'anong oras na po?',
    'Anong petsa na po ngayon',
    'Date and time?',
    'What time is it, exactly?',
    'What time exactly now?',
    'What time is it on my phone?',
    "What is today's date exactly?",
    'What day of the month is it?',
    'What time is it on my iPhone?',
    'what time is it on this tablet',
  ])('matches %s', question => {
    expect(isClockQuestion(question)).toBe(true);
  });

  it('reads a very long message at once', () => {
    const start = Date.now();
    expect(isClockQuestion(`what time ${'?'.repeat(200_000)}x`)).toBe(false);
    expect(Date.now() - start).toBeLessThan(500);
    // It does not read a long message at all, also one that starts like a clock question.
    expect(isClockQuestion(`what time is it${'?'.repeat(200)}`)).toBe(false);
  });

  it.each([
    'How long does passport processing take?',
    'Opening time of the DFA office',
    'What time do you open?',
    'what day do you deliver',
    'what date does my warranty end',
    'Anong oras kayo bukas?',
    'is the store open today',
    'what time exactly?',
  ])('does not match %s', question => {
    expect(isClockQuestion(question)).toBe(false);
  });
});

describe('date and time questions in the orchestrator', () => {
  beforeEach(() => clearConversationHistory());

  it('answers from the device clock as a system message', async () => {
    const response = await processMessage('What date and time now?');
    expect(response.source).toBe('system');
    expect(response.text).toContain(String(new Date().getFullYear()));
    expect(response.text).toContain('clock');
  });

  it('answers a question about opening hours from the records', async () => {
    const hours = {id: 'hours', title: 'Opening hours', content: 'We open at 9:15 each day.'};
    const records = [{...hours, category: 'faq', keywords: ['hours'], tags: [], metadata: {}}];
    replaceKnowledgeFromBundle(JSON.stringify({files: {'all.json': JSON.stringify(records)}}));
    const response = await processMessage('What time do you open?');
    revertToCompiledKnowledge();
    expect(response.audit?.kbDocIds).toEqual(['hours']);
    expect(response.text).toContain('We open at 9:15');
  });

  it.each(['What time do you open?', 'store hours', 'when do you close'])(
    'gives the store hours of the sample app for "%s"',
    async question => {
      const response = await processMessage(question);
      expect(response.audit?.kbDocIds[0]).toBe('faq-056');
      expect(response.text).toContain('from 10:00 AM to 9:00 PM');
    },
  );
});
