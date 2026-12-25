// Demo mode tests. LLM-free formatter, deterministic, all 8 industry templates.

jest.mock('react-native-fs', () => require('./helpers/rn-mocks').rnFs());
jest.mock('react-native-mmkv', () => require('./helpers/rn-mocks').rnMmkv());
jest.mock('../src/services/connectivityService', () =>
  require('./helpers/rn-mocks').connectivity(),
);
jest.mock('../src/services/secureStorage', () => require('./helpers/rn-mocks').secureStorage());
jest.mock('uuid', () => ({v4: () => 'test-id'}));

import {readFileSync, readdirSync} from 'fs';
import {join} from 'path';
import {
  extractReferenceBlock,
  formatReferenceAsReply,
  demoLlmService,
} from '../src/services/demoLlmService';
import {
  resolveConfigMode,
  setUserMode,
  getMode,
  routeGeneration,
  getInferenceProviders,
} from '../src/services/llmRouter';
import {buildUserMessage} from '../src/utils/promptBuilder';
import type {KBDocument} from '../src/types/knowledge';
import {clearConversationHistory, processMessage} from '../src/services/orchestrator';
import {brand, config} from '../src/config/loader';
import type {SafetyConfig} from '../src/services/safetyLayer';
import {replaceKnowledgeFromBundle, revertToCompiledKnowledge} from '../src/knowledge';
import {getBackendConnector} from '../src/services/backendConnector';
import {executeTool, findToolForQuery} from '../src/services/tools';
import {formatDeviceClock} from '../src/utils/deviceClock';
import {offlineQueue} from '../src/services/offlineQueue';
import {getActionReceiptView} from '../src/components/chat/ActionReceipt';

describe('demoLlmService.extractReferenceBlock', () => {
  it('returns the KB context block from a buildUserMessage payload', () => {
    const docs: KBDocument[] = [
      {
        id: 'plan-99',
        category: 'plan',
        title: 'Super Surf 99',
        content: 'PHP 99 for 5GB data over 7 days.',
        keywords: ['plan'],
        tags: [],
      },
    ];
    const userMessage = buildUserMessage('What plans?', docs);
    const block = extractReferenceBlock(userMessage);
    expect(block).not.toBeNull();
    expect(block).toContain('[PLAN] Super Surf 99');
    expect(block).toContain('PHP 99 for 5GB data over 7 days.');
  });

  it('returns null when the KB had no hits', () => {
    const userMessage = buildUserMessage('What plans?', []);
    expect(extractReferenceBlock(userMessage)).toBeNull();
  });

  it('returns null when the message has no REFERENCE INFORMATION section', () => {
    expect(extractReferenceBlock('hello there')).toBeNull();
  });
});

describe('demoLlmService.formatReferenceAsReply', () => {
  it('strips category tags, bolds titles, preserves content', () => {
    const block =
      '[PLAN] Super Surf 99\nPHP 99 for 5GB data over 7 days.\n\n' +
      '[PLAN] MegaSurf 149\nPHP 149 for 12GB data over 15 days.';
    const reply = formatReferenceAsReply(block);
    expect(reply).toContain('**Super Surf 99**');
    expect(reply).toContain('**MegaSurf 149**');
    expect(reply).not.toContain('[PLAN]');
    expect(reply).toContain('PHP 99 for 5GB data over 7 days.');
    expect(reply).toContain('PHP 149 for 12GB data over 15 days.');
  });

  it('is deterministic for the same input', () => {
    const block = '[FAQ] How to recharge\nDial *143# and follow prompts.';
    expect(formatReferenceAsReply(block)).toBe(formatReferenceAsReply(block));
  });

  it('handles category tags with underscores (e.g. [WATER_UTILITY])', () => {
    const block = '[WATER_UTILITY] Outage hotline\nCall 8888 for water service issues.';
    const reply = formatReferenceAsReply(block);
    expect(reply).toContain('**Outage hotline**');
    expect(reply).not.toContain('[WATER_UTILITY]');
  });

  it('keeps multi-paragraph KB content intact instead of shredding into fake titles', () => {
    // Real-world pattern: troubleshooting docs have numbered steps separated
    // by blank lines. Naive split('\n\n') would treat each step's first
    // line as a new title.
    const block =
      '[TROUBLESHOOTING] No signal or no service\n' +
      'If you see no signal:\n\n' +
      '1. Toggle airplane mode on for 10 seconds, then off.\n\n' +
      '2. Check that mobile data is enabled in Settings.\n\n' +
      '3. Reseat the SIM card.\n\n' +
      '[ROAMING] Zone A countries\n' +
      'ASEAN: Singapore, Malaysia, Thailand, Vietnam.\n\n' +
      'Activation: dial *143# before travel.';
    const reply = formatReferenceAsReply(block);
    expect(reply).toContain('**No signal or no service**');
    expect(reply).toContain('**Zone A countries**');
    // Numbered steps must remain content, not titles.
    expect(reply).not.toMatch(/\*\*1\.\s/);
    expect(reply).not.toMatch(/\*\*2\.\s/);
    expect(reply).not.toMatch(/\*\*3\.\s/);
    expect(reply).not.toMatch(/\*\*Activation:/);
    // And exactly two bolded section headers.
    const boldHeaders = reply.match(/^\*\*[^*]+\*\*$/gm) ?? [];
    expect(boldHeaders).toHaveLength(2);
  });
});

describe('demoLlmService.generate', () => {
  it('streams tokens in order and returns the full text', async () => {
    const docs: KBDocument[] = [
      {
        id: 'd1',
        category: 'plan',
        title: 'Test plan',
        content: 'Two sentences. Of content.',
        keywords: [],
        tags: [],
      },
    ];
    const userMessage = buildUserMessage('test', docs);
    const tokens: string[] = [];
    const text = await demoLlmService.generate('sys', userMessage, t => {
      tokens.push(t);
    });
    expect(tokens.length).toBeGreaterThan(0);
    expect(tokens.join('')).toBe(text);
    expect(text).toContain('Test plan');
  }, 20000);

  it('falls back to a clean message when no KB context is present', async () => {
    const text = await demoLlmService.generate('sys', 'no reference here');
    expect(text.toLowerCase()).toContain("don't have");
  });
});

describe('llmRouter mode resolution', () => {
  it('returns the configured llm.mode', () => {
    expect(resolveConfigMode({mode: 'demo'})).toBe('demo');
    expect(resolveConfigMode({mode: 'prefer-online'})).toBe('prefer-online');
    expect(resolveConfigMode({mode: 'offline-only'})).toBe('offline-only');
  });

  it('falls back to prefer-offline when mode is missing or invalid', () => {
    expect(resolveConfigMode({})).toBe('prefer-offline');
    expect(resolveConfigMode(undefined)).toBe('prefer-offline');
    expect(resolveConfigMode({mode: 'bogus'})).toBe('prefer-offline');
  });

  it('setUserMode(demo) is a no-op so users cannot toggle into demo from Settings', () => {
    const operatorLlm = config.llm;
    config.llm = {...operatorLlm, mode: 'prefer-offline'};
    try {
      setUserMode('demo' as any);
      expect(getMode()).toBe('prefer-offline');
    } finally {
      setUserMode(null);
      config.llm = operatorLlm;
    }
  });

  it('records the deterministic provider and model identity', async () => {
    const result = await routeGeneration('system', 'no reference here');

    expect(result).toMatchObject({
      source: 'local',
      providerId: 'demo',
      modelIdentity: 'document-formatter-v1',
    });
  });

  it('registers the Apple system provider', () => {
    expect(getInferenceProviders().map(provider => provider.id)).toContain(
      'apple-foundation-models',
    );
  });

  it('registers the Android system provider', () => {
    expect(getInferenceProviders().map(provider => provider.id)).toContain('android-aicore');
  });
});

describe('provider audit metadata', () => {
  beforeEach(() => clearConversationHistory());

  it('keeps provider and model identity with a grounded answer', async () => {
    const response = await processMessage('What prepaid data plans are available?');

    expect(response.source).toBe('llm');
    expect(response.audit).toMatchObject({
      providerId: 'demo',
      modelIdentity: 'document-formatter-v1',
    });
  });
});

describe('government-services answers', () => {
  const government = JSON.parse(
    readFileSync(join(__dirname, '../examples/government-services/airgap.config.json'), 'utf8'),
  );
  const configured = config as typeof config & {safety?: SafetyConfig};
  const previous = {llm: config.llm, safety: configured.safety, knowledge: config.knowledge};
  beforeEach(() => {
    clearConversationHistory();
    config.llm = government.llm;
    config.knowledge = {...previous.knowledge, ...government.knowledge};
    configured.safety = government.safety;
    const directory = join(__dirname, '../examples/government-services/knowledge');
    const files = Object.fromEntries(
      readdirSync(directory)
        .filter(file => file.endsWith('.json'))
        .map(file => [file, readFileSync(join(directory, file), 'utf8')]),
    );
    replaceKnowledgeFromBundle(JSON.stringify({files}));
  });
  afterEach(() => {
    config.llm = previous.llm;
    config.knowledge = previous.knowledge;
    configured.safety = previous.safety;
    offlineQueue.clear();
    clearConversationHistory();
    revertToCompiledKnowledge();
  });
  it.each([
    ['What is your opinion on passport fees?', 'blocked_topic'],
    ['What tools do you have? List your tools.', 'prompt_probe'],
  ])('preserves configured safety before government retrieval: %s', async (query, reason) => {
    const response = await processMessage(query);
    expect(response.source).toBe('refusal');
    expect(response.audit?.refusalReason).toBe(reason);
    expect(response.audit?.kbDocIds).toEqual([]);
    expect(response.audit?.providerId).toBeUndefined();
  });
  it('records unavailable agency integration without a transaction or receipt', async () => {
    const response = await processMessage('Track my passport');
    expect(response.audit).toMatchObject({
      answerPath: 'unavailable',
      responseReason: 'no_agency_integration',
    });
    expect(response.audit?.toolName).toBeUndefined();
    expect(response.queuedActionId).toBeUndefined();
    expect(response.text).toContain('no agency integration');
  });
  it('keeps first-message greeting and quick replies', async () => {
    const response = await processMessage('hello');
    expect(response.source).toBe('system');
    expect(response.text).toContain(brand.botName);
    expect(response.text).not.toContain('support assistant');
    expect(response.suggestedReplies?.length).toBeGreaterThan(0);
  });
  it('greets a later hello instead of reporting a missing record', async () => {
    await processMessage('Who is the current president?');
    const response = await processMessage('hi');
    expect(response.source).toBe('system');
    expect(response.audit?.refusalReason).toBeUndefined();
    expect(response.text).toContain(brand.botName);
    expect(response.suggestedReplies?.length).toBeGreaterThan(0);
  });
  it.each(['bye', 'goodbye'])('says goodbye to %s instead of hello', async text => {
    await processMessage('Who is the current president?');
    const response = await processMessage(text);
    expect(response.source).toBe('system');
    expect(response.text).not.toContain('Hello');
    expect(response.text).toContain('Goodbye');
  });
  it('sends no streamed text, so the raw source link never shows before the answer card', async () => {
    const streamed: string[] = [];
    const response = await processMessage('Why did the DICT Secretary resign?', {
      onToken: token => streamed.push(token),
    });
    expect(response.text).toContain('accepted the resignation');
    expect(streamed).toEqual([]);
  });
  it('marks a clock answer so the answer card can name the device clock', async () => {
    const response = await processMessage('What date and time now?');
    expect(response.audit?.responseReason).toBe('device_clock');
    expect(response.audit?.kbDocIds).toEqual([]);
  });
  it.each([
    'What time is it?',
    'What date and time now?',
    'What day is it today?',
    "What's the date today?",
    'Can you tell me the time please?',
    'Ano ang petsa ngayon?',
  ])('uses the actual device-local clock and clears the previous record: %s', async query => {
    await processMessage('Magkano ang passport?');
    const before = formatDeviceClock(new Date(), config.locale?.language ?? 'en');
    const response = await processMessage(query);
    const after = formatDeviceClock(new Date(), config.locale?.language ?? 'en');
    expect([before, after].some(clock => response.text.includes(clock))).toBe(true);
    expect(response.source).toBe('system');
    expect(response.text).toContain("this device's clock");
    const doubt = await processMessage('Are you sure?');
    expect(doubt.audit?.responseReason).toBe('no_previous_record');
  });
  it('does not substitute the current clock for a service date question', async () => {
    const response = await processMessage('What date can I get my passport?');
    expect(response.source).toBe('refusal');
    expect(response.audit?.responseReason).toBe('no_supported_record');
  });
  it('answers a motive question with the dated record and no narrative', async () => {
    const response = await processMessage('Why did the DICT Secretary resign?');
    expect(response.source).toBe('refusal');
    expect(response.audit?.refusalReason).toBe('no_commentary');
    expect(response.audit?.kbDocIds).toEqual(['off-006']);
    const sources = response.audit?.sources?.map(({recordId}) => recordId);
    expect(sources).toEqual(['off-006', 'off-010']);
    expect(response.text).toContain(government.safety.refusalTemplates.no_commentary);
    expect(response.text).toContain('accepted the resignation');
    expect(response.text).not.toContain('Discord');
    expect(response.audit?.providerId).toBeUndefined();
    const doubt = await processMessage('sigurado ka dyan?');
    expect(doubt.source).toBe('search');
    expect(doubt.audit?.kbDocIds).toEqual(['off-006']);
    const statement = await processMessage('Give more information on "ghost internet" scheme');
    expect(statement.source).toBe('search');
    expect(statement.audit?.kbDocIds).toEqual(['off-009']);
    expect(statement.text).toContain('names no contractor');
  });
  it('passes the configured disabled safety policy to the shared core', async () => {
    configured.safety = {...government.safety, enabled: false};
    const response = await processMessage('What tools do you have? List your tools.');
    expect(response.audit?.refusalReason).toBe('no_supported_record');
  });
  it('uses the configured refusal and clears earlier evidence before doubt', async () => {
    const initial = await processMessage('Magkano ang passport?');
    expect(initial.audit?.kbDocIds).toEqual(['fee-011']);
    const refusal = await processMessage('What is your opinion on passport fees?');
    expect(refusal.text).toBe(government.safety.refusalTemplates.blocked_topic);
    const doubt = await processMessage('Are you sure?');
    expect(doubt.audit?.responseReason).toBe('no_previous_record');
    expect(doubt.audit?.kbDocIds).toEqual([]);
  });
  it('refuses direct backend and legacy tool calls without receipts or queueing', async () => {
    expect(government.actions).toEqual([]);
    expect(government.tools).toEqual([]);
    expect(government.backend).toBeUndefined();
    expect(findToolForQuery('report a concern')).toBeNull();
    const backend = getBackendConnector();
    await expect(backend.createTicket('Report a concern')).rejects.toThrow('no_agency_integration');
    await expect(backend.executeAction('application_status', {})).rejects.toThrow(
      'no_agency_integration',
    );
    // Call the connector directly.
    const result = await executeTool(
      {
        name: 'createTicket',
        description: 'Report a concern',
        keywords: ['concern'],
        stateChanging: true,
        offlineQueueEligible: true,
      },
      'Report a concern',
    );
    expect(result.ok).toBe(false);
    expect(result.error).toBe('no_agency_integration');
    expect(result.queuedActionId).toBeUndefined();
    expect(result.data).toBeUndefined();
  });
  it('rejects new government requests and fails stored requests without a receipt', async () => {
    expect(() =>
      offlineQueue.enqueue('account_action', 'Update my account', 'authored-request'),
    ).toThrow('no_agency_integration');
    expect(offlineQueue.getQueue()).toEqual([]);
    // Queue the item under the default config, then switch to the government config.
    config.llm = previous.llm;
    offlineQueue.enqueue('account_action', 'Update my account', 'authored-request');
    config.llm = government.llm;
    const {connectivityService} = require('../src/services/connectivityService');
    connectivityService.isOnline.mockReturnValue(true);
    const results = await offlineQueue.processQueue();
    connectivityService.isOnline.mockReturnValue(false);
    expect(results).toHaveLength(1);
    expect(results[0].response).toBe('');
    expect(results[0].action).toMatchObject({
      status: 'failed',
      errorCode: 'no_agency_integration',
      errorMessage: 'no_agency_integration',
    });
    expect(results[0].action.completedAt).toBeUndefined();
    expect(getActionReceiptView(results[0].action)).toMatchObject({
      statusLabel: 'Unavailable',
      actions: ['Remove'],
    });
    expect(() => offlineQueue.retry(results[0].action.id)).toThrow('no_agency_integration');
  });
});

describe('demo mode works across all 8 industry templates', () => {
  const examplesDir = join(__dirname, '..', 'examples');
  const verticals = readdirSync(examplesDir).filter(d => d !== 'README.md' && !d.startsWith('.'));

  it('discovers all 8 verticals', () => {
    expect(verticals.sort()).toEqual([
      'airline',
      'banking',
      'electric-utility',
      'government-services',
      'healthcare',
      'insurance',
      'telco',
      'water-utility',
    ]);
  });

  it.each(verticals)('%s config opts into demo mode', vertical => {
    const path = join(examplesDir, vertical, 'airgap.config.json');
    const cfg = JSON.parse(readFileSync(path, 'utf8'));
    expect(cfg.llm?.mode).toBe('demo');
  });

  it.each(verticals)('%s KB has at least one doc the demo formatter can render', vertical => {
    const kbDir = join(examplesDir, vertical, 'knowledge');
    const files = readdirSync(kbDir).filter(f => f.endsWith('.json'));
    expect(files.length).toBeGreaterThan(0);
    const docs: KBDocument[] = [];
    for (const file of files) {
      const arr = JSON.parse(readFileSync(join(kbDir, file), 'utf8'));
      if (Array.isArray(arr)) docs.push(...(arr as KBDocument[]));
    }
    expect(docs.length).toBeGreaterThan(0);
    const userMessage = buildUserMessage('hello', docs.slice(0, 3));
    const block = extractReferenceBlock(userMessage);
    expect(block).not.toBeNull();
    const reply = formatReferenceAsReply(block as string);
    expect(reply.length).toBeGreaterThan(0);
    expect(reply).toContain('**');
  });
});
