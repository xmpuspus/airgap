// Online actions use the template's own brand and hotline. A request the app
// cannot complete says so, instead of a promise of a follow-up that never comes.

jest.mock('react-native-fs', () => require('./helpers/rn-mocks').rnFs());
jest.mock('react-native-mmkv', () => require('./helpers/rn-mocks').rnMmkv());
jest.mock('../src/services/connectivityService', () =>
  require('./helpers/rn-mocks').connectivity(),
);
jest.mock('../src/services/secureStorage', () => require('./helpers/rn-mocks').secureStorage());
jest.mock('uuid', () => ({v4: () => 'test-id'}));

let mockActionType = 'account_action';
jest.mock('../src/utils/onlineCheck', () => ({
  requiresOnline: () => true,
  getOnlineActionType: () => mockActionType,
}));

const mockBackend = {
  checkBalance: jest.fn(),
  changePlan: jest.fn(),
  executeAction: jest.fn(async () => {
    throw new Error('HTTP 404');
  }),
};
jest.mock('../src/services/backendConnector', () => ({
  ...jest.requireActual('../src/services/backendConnector'),
  getBackendConnector: () => mockBackend,
}));

import {brand} from '../src/config/loader';
import {connectivityService} from '../src/services/connectivityService';
import {logger} from '../src/services/logger';
import {clearConversationHistory, processMessage} from '../src/services/orchestrator';

const PROMPT = 'please handle my request';

describe('online actions', () => {
  const originalBrand = {...brand};

  beforeEach(() => {
    clearConversationHistory();
    (connectivityService.isOnline as jest.Mock).mockReturnValue(true);
  });

  afterEach(() => {
    Object.assign(brand, originalBrand);
  });

  it('names the template brand and hotline for an account change', async () => {
    mockActionType = 'account_action';
    Object.assign(brand, {
      name: 'Northwind Water',
      hotline: '1800-555-0199',
      hotlineLabel: 'toll-free',
    });

    const response = await processMessage(PROMPT);

    expect(response.text).toContain('visit any Northwind Water store');
    expect(response.text).toContain('call 1800-555-0199 (toll-free)');
    expect(response.text).not.toContain('ACME');
    expect(response.text).not.toContain('211');
  });

  it('leaves out an empty hotline label', async () => {
    mockActionType = 'account_action';
    Object.assign(brand, {name: 'Northwind Water', hotline: '1800-555-0199', hotlineLabel: ''});

    const response = await processMessage(PROMPT);

    expect(response.text).toContain('call 1800-555-0199 or visit');
    expect(response.text).not.toContain('()');
  });

  it('logs a failed backend call and says the request did not complete', async () => {
    mockActionType = 'balance_check';
    mockBackend.checkBalance.mockRejectedValue(new Error('backend down'));
    const warn = jest.spyOn(logger, 'warn');

    const response = await processMessage(PROMPT);
    const calls = [...warn.mock.calls];
    warn.mockRestore();

    expect(calls).toContainEqual([
      'orchestrator',
      expect.any(String),
      expect.objectContaining({actionType: 'balance_check', err: 'Error: backend down'}),
    ]);
    expect(response.text).toContain('I could not complete that request');
    expect(response.text).toContain(brand.hotline);
    expect(response.text).not.toContain('Let me look into that');
  });

  it.each([
    ['the time limit', Object.assign(new Error('No answer'), {name: 'TimeoutError'})],
    ['a lost connection', new TypeError('Network request failed')],
    ['a gateway error', Object.assign(new Error('HTTP 502'), {name: 'LostReplyError'})],
    ['a time limit without an Error object', {name: 'TimeoutError'}],
  ])('after %s, does not ask for a second try of a change', async (_name, noAnswer) => {
    mockActionType = 'plan_change';
    mockBackend.changePlan.mockRejectedValue(noAnswer);

    await processMessage(PROMPT);
    const response = await processMessage('yes');

    expect(response.text).toContain('I do not know if your request went through');
    expect(response.text).toContain(brand.hotline);
    expect(response.text).not.toContain('try again');
  });

  it('asks for a second try of a lookup that got no answer', async () => {
    mockActionType = 'balance_check';
    const noAnswer = Object.assign(new Error('The service did not answer'), {name: 'TimeoutError'});
    mockBackend.checkBalance.mockRejectedValue(noAnswer);

    expect((await processMessage(PROMPT)).text).toContain('Please try again later');
  });

  it('says the request did not complete for an action it has no handler for', async () => {
    mockActionType = 'pigeon_post';

    await processMessage(PROMPT);
    const response = await processMessage('yes');

    expect(response.text).toContain('I could not complete that request');
    expect(response.text).not.toContain('Let me look into that');
  });
});
