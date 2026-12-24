jest.mock('../src/services/secureStorage', () => require('./helpers/rn-mocks').secureStorage());
jest.mock('uuid', () => ({v4: () => 'test-id'}));
jest.mock('../src/services/connectivityService', () => ({
  connectivityService: {isOnline: () => true},
}));

import {
  clearAccessTokenProviderForTests,
  installAccessTokenProvider,
} from '../src/services/authProvider';
import {
  RestBackendConnector,
  setBackendConnector,
  type KbManifest,
} from '../src/services/backendConnector';
import {runBackendAction} from '../src/services/offlineQueue';

const jsonResponse = (body: unknown) => ({
  ok: true,
  status: 200,
  headers: {get: () => 'application/json'},
  json: async () => body,
});

describe('REST backend connector', () => {
  beforeEach(() => {
    clearAccessTokenProviderForTests();
    global.fetch = jest
      .fn()
      .mockResolvedValue(jsonResponse({hasOutage: false, message: 'No outage'})) as jest.Mock;
  });

  afterEach(() => jest.restoreAllMocks());

  it('gets a new token for each request', async () => {
    const getAccessToken = jest.fn().mockResolvedValueOnce('one').mockResolvedValueOnce('two');
    installAccessTokenProvider({getAccessToken});
    const connector = new RestBackendConnector('https://bff.example', {
      audience: 'support-api',
    });

    await connector.checkOutage();
    await connector.checkOutage();

    expect(getAccessToken).toHaveBeenCalledTimes(2);
    expect(global.fetch).toHaveBeenNthCalledWith(
      1,
      'https://bff.example/api/v1/outages',
      expect.objectContaining({
        headers: expect.objectContaining({Authorization: 'Bearer one'}),
      }),
    );
    expect(global.fetch).toHaveBeenNthCalledWith(
      2,
      'https://bff.example/api/v1/outages',
      expect.objectContaining({
        headers: expect.objectContaining({Authorization: 'Bearer two'}),
      }),
    );
  });

  it('sends the words of a plan request, because no code picks a plan ID from them', async () => {
    installAccessTokenProvider({getAccessToken: jest.fn().mockResolvedValue('one')});
    setBackendConnector(new RestBackendConnector('https://bff.example'));

    await runBackendAction('changePlan', 'change my plan to 999', {idempotencyKey: 'key-1'});

    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://bff.example/api/v1/accounts/current/plan');
    expect(JSON.parse(init.body)).toEqual({planId: '', request: 'change my plan to 999'});
    expect(init.headers['Idempotency-Key']).toBe('key-1');
  });

  it('counts an empty reply as a failure of the service, and a lost call as no answer', async () => {
    installAccessTokenProvider({getAccessToken: jest.fn().mockResolvedValue('one')});
    setBackendConnector(new RestBackendConnector('https://bff.example'));
    const actions = ['checkBalance', 'changePlan', 'createTicket', 'checkOutage', 'report_fraud'];

    for (const action of actions) {
      const name = () => runBackendAction(action, 'My line is down').catch(e => e.name);
      const balance = {balance: 'PHP 10', data: '1GB', promos: 'none'};
      const parts = [
        {...balance, balance: null},
        {...balance, data: ' '},
        {...balance, promos: 7},
      ];
      for (const body of [null, {}, [], {message: 7}, {message: ' '}, ...parts]) {
        (global.fetch as jest.Mock).mockResolvedValueOnce(jsonResponse(body));
        expect([action, body, await name()]).toEqual([action, body, 'Error']);
      }
      (global.fetch as jest.Mock).mockRejectedValueOnce(new TypeError('Network request failed'));
      expect(await name()).toBe('TypeError');
      // The service can still have the request when a gateway loses its reply.
      const lost = 'LostReplyError';
      const status = {502: lost, 504: lost, 524: lost, 500: 'Error', 503: 'Error'};
      for (const [code, error] of Object.entries(status)) {
        const reply = {...jsonResponse({}), ok: false, status: Number(code)};
        (global.fetch as jest.Mock).mockResolvedValueOnce(reply);
        expect([code, await name()]).toEqual([code, error]);
      }
      // The service said yes, and then the connection cut its reply.
      const json = () => Promise.reject(new SyntaxError('Unexpected end of JSON input'));
      (global.fetch as jest.Mock).mockResolvedValueOnce({...jsonResponse({}), json});
      expect(await name()).toBe(lost);
    }
  });

  it('stops waiting for a reply that starts and never ends', async () => {
    installAccessTokenProvider({getAccessToken: jest.fn().mockResolvedValue('one')});
    const connector = new RestBackendConnector('https://bff.example', {timeoutMs: 5});
    const never = () => new Promise(() => undefined);
    (global.fetch as jest.Mock).mockResolvedValue({
      ...jsonResponse({}),
      json: never,
      arrayBuffer: never,
    });

    const manifest = {url: 'https://bff.example/api/v1/sync/kb/download'} as KbManifest;
    await expect(connector.createTicket('My line is down')).rejects.toThrow('did not answer');
    await expect(connector.fetchKbBytes(manifest)).rejects.toThrow('did not answer');
  });

  it('stops waiting for an access token that never comes, and sends nothing later', async () => {
    let giveToken: (token: string) => void = () => undefined;
    const late = new Promise<string>(resolve => (giveToken = resolve));
    installAccessTokenProvider({getAccessToken: () => late});
    setBackendConnector(new RestBackendConnector('https://bff.example', {timeoutMs: 5}));

    // The outbox reads this name as "no answer", so the request waits for the next try.
    const failure = await runBackendAction('createTicket', 'My line is down').catch(e => e.name);
    expect(failure).toBe('TimeoutError');
    giveToken('token of the next person');
    await new Promise(resolve => setImmediate(resolve));
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('does not call the network without an installed token provider', async () => {
    const connector = new RestBackendConnector('https://bff.example');

    await expect(connector.checkOutage()).rejects.toThrow('auth_provider_not_installed');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('downloads exact bundle bytes with a fresh access token', async () => {
    const manifest = {
      algorithm: 'Ed25519',
      signatureEncoding: 'base64',
      byteLength: 3,
      sha256: '0'.repeat(64),
      version: '2',
      keyId: '0123456789abcdef',
      url: 'https://bff.example/api/v1/sync/kb/download',
      publishedAt: '2026-08-12T00:00:00.000Z',
      signature: 'x',
    } as KbManifest;
    installAccessTokenProvider({getAccessToken: jest.fn().mockResolvedValue('bundle-token')});
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: {get: () => 'application/json'},
      arrayBuffer: async () => Uint8Array.from([1, 2, 3]).buffer,
    }) as jest.Mock;
    const connector = new RestBackendConnector('https://bff.example');

    await expect(connector.fetchKbBytes(manifest)).resolves.toEqual(Uint8Array.from([1, 2, 3]));
    expect(global.fetch).toHaveBeenCalledWith(
      manifest.url,
      expect.objectContaining({
        headers: expect.objectContaining({Authorization: 'Bearer bundle-token'}),
      }),
    );
  });

  it('does not send a token to a bundle URL on another origin', async () => {
    const connector = new RestBackendConnector('https://bff.example');
    const manifest = {
      url: 'https://files.example/bundle.json',
    } as KbManifest;

    await expect(connector.fetchKbBytes(manifest)).rejects.toThrow('bundle_url_origin_invalid');
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
