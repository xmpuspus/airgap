const mockExecuteAction = jest.fn();

jest.mock('uuid', () => ({v4: jest.fn(() => 'queue-record-1')}));
jest.mock('react-native-mmkv', () => require('./helpers/rn-mocks').rnMmkv());
jest.mock('../src/services/secureStorage', () => require('./helpers/rn-mocks').secureStorage());
jest.mock('../src/services/backendConnector', () => ({
  getBackendConnector: () => ({executeAction: mockExecuteAction}),
}));
jest.mock('../src/services/connectivityService', () => ({
  connectivityService: {isOnline: () => true},
}));
jest.mock('../src/config/loader', () => ({
  config: {queue: {maxRetries: 3}},
  actions: [],
  interpolate: (value: string) => value,
}));

import * as uuid from 'uuid';
import {offlineQueue} from '../src/services/offlineQueue';

describe('offline action queue', () => {
  beforeEach(() => {
    offlineQueue.clear();
    mockExecuteAction.mockReset();
  });

  test('marks a backend error as failed', async () => {
    mockExecuteAction.mockRejectedValue(new Error('down'));
    offlineQueue.enqueue('tool_call', 'Create a ticket', 'chat-1', 'create_ticket');

    const [result] = await offlineQueue.processQueue();

    expect(result.action.status).toBe('failed');
    expect(result.action.errorCode).toBe('backend_error');
    expect(result.action.retryCount).toBe(1);
  });

  test.each(['TypeError', 'AbortError', 'TimeoutError'])(
    'a request without an answer (%s) waits, however often it happens',
    async name => {
      const {id} = offlineQueue.enqueue('tool_call', 'Create a ticket', 'chat-1', 'create_ticket');
      mockExecuteAction.mockRejectedValue(Object.assign(new Error('no answer'), {name}));
      for (let i = 1; i < 5; i++) {
        expect(await offlineQueue.processQueue()).toEqual([]);
        expect(mockExecuteAction).toHaveBeenCalledTimes(i);
        expect(offlineQueue.getQueue()).toMatchObject([{id, status: 'pending', retryCount: 0}]);
      }
      mockExecuteAction.mockResolvedValue({message: 'Ticket created'});
      expect(await offlineQueue.processQueue()).toHaveLength(1);
    },
  );

  test('a request that gets a gateway error each time does not hold up the next one', async () => {
    (uuid.v4 as jest.Mock).mockReturnValueOnce('first').mockReturnValueOnce('second');
    offlineQueue.enqueue('tool_call', 'First', 'chat-1', 'one');
    offlineQueue.enqueue('tool_call', 'Second', 'chat-1', 'two');
    const lostReply = Object.assign(new Error('HTTP 502'), {name: 'LostReplyError'});
    mockExecuteAction.mockRejectedValueOnce(lostReply).mockResolvedValue({message: 'Done'});

    const sent = await offlineQueue.processQueue();

    // The server can have the first one, so it waits. It does not count as failed.
    expect(sent.map(({action}) => action.id)).toEqual(['second']);
    expect(offlineQueue.getQueue()).toMatchObject([
      {id: 'first', status: 'pending', retryCount: 0},
      {id: 'second', status: 'completed'},
    ]);
    expect((await offlineQueue.processQueue()).map(({action}) => action.id)).toEqual(['first']);
    // The server drops the repeat only if the key stays the same.
    const keys = mockExecuteAction.mock.calls.map(([, , options]) => options.idempotencyKey);
    expect(keys).toEqual(['first', 'second', 'first']);
  });

  describe('while the first request is on its way', () => {
    let answer: (result: {message: string}) => void;
    let sending: ReturnType<typeof offlineQueue.processQueue>;
    beforeEach(() => {
      (uuid.v4 as jest.Mock).mockReturnValueOnce('first').mockReturnValueOnce('second');
      offlineQueue.enqueue('tool_call', 'First', 'chat-1', 'one');
      offlineQueue.enqueue('tool_call', 'Second', 'chat-1', 'two');
      mockExecuteAction.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)));
      mockExecuteAction.mockResolvedValue({message: 'Done'});
      sending = offlineQueue.processQueue();
    });

    test('a request that the person removes is not sent', async () => {
      offlineQueue.remove('second');
      answer({message: 'Done'});
      expect((await sending).map(({action}) => action.id)).toEqual(['first']);
      expect(mockExecuteAction).toHaveBeenCalledTimes(1);
      expect(offlineQueue.getQueue().map(({id, status}) => [id, status])).toEqual([
        ['first', 'completed'],
      ]);
    });

    test('a late tap on Remove keeps the receipt of a request that is on its way', async () => {
      offlineQueue.remove('first');
      answer({message: 'Done'});
      expect((await sending).map(({action}) => action.status)).toEqual(['completed', 'completed']);
    });

    test('a new request is not lost, and goes out last', async () => {
      (uuid.v4 as jest.Mock).mockReturnValueOnce('third');
      offlineQueue.enqueue('tool_call', 'Third', 'chat-1', 'three');
      answer({message: 'Done'});
      await sending;
      expect(offlineQueue.getQueue().map(({id, status}) => [id, status])).toEqual([
        ['first', 'completed'],
        ['second', 'completed'],
        ['third', 'completed'],
      ]);
      expect(mockExecuteAction.mock.calls.map(([tool]) => tool)).toEqual(['one', 'two', 'three']);
    });

    test('a cleared outbox stays empty', async () => {
      offlineQueue.clear();
      answer({message: 'Done'});
      expect(await sending).toEqual([]);
      expect(mockExecuteAction).toHaveBeenCalledTimes(1);
      expect(offlineQueue.getQueue()).toEqual([]);
    });
  });

  test('a screen that sends the outbox on each change does not start a second pass', async () => {
    (uuid.v4 as jest.Mock).mockReturnValueOnce('first').mockReturnValueOnce('second');
    offlineQueue.enqueue('tool_call', 'First', 'chat-1', 'one');
    offlineQueue.enqueue('tool_call', 'Second', 'chat-1', 'two');
    let running = 0;
    mockExecuteAction.mockImplementation(async () => {
      expect(++running).toBe(1);
      await Promise.resolve();
      running--;
      return {message: 'Done'};
    });
    let second: Promise<unknown> | undefined;
    const unsubscribe = offlineQueue.subscribe(() => {
      second = second ?? offlineQueue.processQueue();
    });
    await offlineQueue.processQueue();
    await second;
    unsubscribe();
    expect(mockExecuteAction.mock.calls.map(([tool]) => tool)).toEqual(['one', 'two']);
    expect(offlineQueue.getQueue().map(({status}) => status)).toEqual(['completed', 'completed']);
  });

  test('does not retry a failed record in the same cycle', async () => {
    mockExecuteAction.mockRejectedValue(new Error('down'));
    offlineQueue.enqueue('tool_call', 'Create a ticket', 'chat-1', 'create_ticket');

    await offlineQueue.processQueue();

    expect(mockExecuteAction).toHaveBeenCalledTimes(1);
  });

  test('retries only after an explicit retry request', async () => {
    mockExecuteAction
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce({message: 'Ticket created'});
    const queued = offlineQueue.enqueue('tool_call', 'Create a ticket', 'chat-1', 'create_ticket');

    await offlineQueue.processQueue();
    expect(offlineQueue.retry(queued.id).status).toBe('pending');
    const [result] = await offlineQueue.processQueue();

    expect(result.action.status).toBe('completed');
    expect(result.response).toBe('Ticket created');
    expect(mockExecuteAction).toHaveBeenLastCalledWith(
      'create_ticket',
      {query: 'Create a ticket'},
      {idempotencyKey: queued.id},
    );
  });

  test('notifies subscribers after queue changes', () => {
    const listener = jest.fn();
    const unsubscribe = offlineQueue.subscribe(listener);

    const queued = offlineQueue.enqueue('tool_call', 'Create a ticket', 'chat-1', 'create_ticket');
    offlineQueue.remove(queued.id);
    unsubscribe();

    expect(listener).toHaveBeenCalledTimes(2);
  });

  test('sends a configured action without a dedicated method to the backend', async () => {
    mockExecuteAction.mockResolvedValue({message: 'Refill request sent.'});
    const queued = offlineQueue.enqueue('prescription_refill', 'Refill my prescription', 'chat-1');

    const [result] = await offlineQueue.processQueue();

    expect(mockExecuteAction).toHaveBeenCalledWith(
      'prescription_refill',
      {query: 'Refill my prescription'},
      {idempotencyKey: queued.id},
    );
    expect(result.action.status).toBe('completed');
    expect(result.response).toBe('Refill request sent.');
  });

  test('keeps a running record in processing for other readers', async () => {
    let finish: (value: {message: string}) => void = () => undefined;
    mockExecuteAction.mockReturnValue(new Promise(resolve => (finish = resolve)));
    offlineQueue.enqueue('tool_call', 'Create a ticket', 'chat-1', 'create_ticket');

    const run = offlineQueue.processQueue();
    expect(offlineQueue.getQueue()[0].status).toBe('processing');
    finish({message: 'Ticket created'});
    await run;

    expect(offlineQueue.getQueue()[0].status).toBe('completed');
  });

  // The queue as it is on the phone when the app starts.
  function loadSaved(record: object, useStore?: (store: never) => void): typeof offlineQueue {
    let loaded: typeof offlineQueue;
    jest.isolateModules(() => {
      const {getSecureStore} = require('../src/services/secureStorage');
      useStore?.(getSecureStore('offline-queue') as never);
      getSecureStore('offline-queue').set(
        'queued_actions',
        JSON.stringify([
          {
            id: 'saved',
            type: 'tool_call',
            toolName: 'create_ticket',
            query: 'Create a ticket',
            createdAt: 1,
            status: 'pending',
            retryCount: 0,
            chatMessageId: 'chat-1',
            ...record,
          },
        ]),
      );
      loaded = require('../src/services/offlineQueue').offlineQueue;
    });
    return loaded!;
  }

  test('returns a record left in processing to pending when the queue loads', () => {
    const loaded = loadSaved({status: 'processing', confirmed: true});
    expect(loaded.getQueue()[0].status).toBe('pending');
  });

  test.each(['pending', 'processing'])(
    'a %s request of an older version, which did not ask for a yes, waits for a tap on Retry',
    async status => {
      mockExecuteAction.mockResolvedValue({message: 'Ticket created'});
      const loaded = loadSaved({status});
      expect(await loaded.processQueue()).toEqual([]);
      expect(mockExecuteAction).not.toHaveBeenCalled();
      expect(loaded.getQueue()).toMatchObject([{status: 'failed', errorCode: 'not_confirmed'}]);

      expect(loaded.retry('saved')).toMatchObject({status: 'pending', confirmed: true});
      expect(await loaded.processQueue()).toHaveLength(1);
      expect(mockExecuteAction).toHaveBeenCalledTimes(1);
    },
  );

  test('a storage fault at the start does not send such a request later', async () => {
    let store: {set: (key: string, value: string) => void};
    const loaded = loadSaved({}, saved => (store = saved));
    const write = jest.spyOn(store!, 'set').mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    await expect(loaded.processQueue()).rejects.toThrow('disk full');
    expect(await loaded.processQueue()).toEqual([]);
    expect(mockExecuteAction).not.toHaveBeenCalled();
    write.mockRestore();
  });
});
