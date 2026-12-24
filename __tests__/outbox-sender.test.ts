// "I will send it when the device is back online" must be true without a tap.

const mockListeners = new Set<(online: boolean) => void>();
let mockOnline = false;
jest.mock('../src/services/connectivityService', () => ({
  connectivityService: {
    isOnline: () => mockOnline,
    checkOnline: async () => mockOnline,
    addListener: (listener: (online: boolean) => void) => {
      mockListeners.add(listener);
      return () => mockListeners.delete(listener);
    },
  },
}));
jest.mock('react-native-mmkv', () => require('./helpers/rn-mocks').rnMmkv());
jest.mock('../src/services/secureStorage', () => require('./helpers/rn-mocks').secureStorage());
let mockId = 0;
jest.mock('uuid', () => ({v4: () => `request-${++mockId}`}));

const mockCreateTicket = jest.fn();
jest.mock('../src/services/backendConnector', () => ({
  getBackendConnector: () => ({
    createTicket: (...args: unknown[]) => mockCreateTicket(...args),
  }),
}));

let mockQuestion: object | null = null;
jest.mock('../src/services/orchestrator', () => ({waitingQuestion: () => mockQuestion}));

import {AppState} from 'react-native';
import {offlineQueue} from '../src/services/offlineQueue';
import {startOutboxSender} from '../src/services/outboxSender';

// The error of fetch() on a phone when no server answers.
const NO_ANSWER = new TypeError('Network request failed');

const settle = () => new Promise(resolve => setImmediate(resolve));
const connect = async (online: boolean) => {
  mockOnline = online;
  for (const listener of mockListeners) listener(online);
  await settle();
};
const states = () => offlineQueue.getQueue().map(({status}) => status);
const save = (text: string) => offlineQueue.enqueue('tool_call', text, '', 'createTicket');

let messages: string[];
let stop: () => void;
beforeEach(() => {
  offlineQueue.clear();
  mockCreateTicket.mockReset();
  mockCreateTicket.mockResolvedValue({message: 'Ticket 42 is open.'});
  messages = [];
  mockOnline = false;
});
afterEach(() => stop());

test('sends a saved request when the connection is back, and says so', async () => {
  save('My router is dead');
  stop = startOutboxSender(text => messages.push(text));
  await settle();
  expect(mockCreateTicket).not.toHaveBeenCalled();

  await connect(true);
  expect(mockCreateTicket).toHaveBeenCalledTimes(1);
  expect(states()).toEqual(['completed']);
  expect(messages).toEqual(['I sent your saved request: Ticket 42 is open.']);

  await connect(false);
  await connect(true);
  expect(mockCreateTicket).toHaveBeenCalledTimes(1);
});

test('asks an open question again, so "ok" to this message cannot send that request', async () => {
  const suggestedReplies = [{title: 'Yes, send it', value: 'Yes, send it'}];
  mockQuestion = {text: 'Do you want me to send this request?', suggestedReplies};
  const told: unknown[][] = [];
  save('My router is dead');
  stop = startOutboxSender((...args) => told.push(args));
  await connect(true);
  mockQuestion = null;
  expect(told).toEqual([
    ['I sent your saved request: Ticket 42 is open.'],
    ['Do you want me to send this request?', suggestedReplies],
  ]);
});

test('sends a request from an earlier session when the app starts online', async () => {
  save('My router is dead');
  mockOnline = true;
  stop = startOutboxSender(text => messages.push(text));
  await settle();
  expect(states()).toEqual(['completed']);
  expect(messages).toHaveLength(1);
});

describe('two requests, with the first one on its way', () => {
  let answer: (result: {message: string}) => void;
  let refuse: (error: Error) => void;
  const sent = () => mockCreateTicket.mock.calls.map(([text]) => text);
  beforeEach(async () => {
    mockCreateTicket.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          answer = resolve;
          refuse = reject;
        }),
    );
    save('First');
    save('Second');
    stop = startOutboxSender(text => messages.push(text));
    await connect(true);
  });

  test('a connection that comes back again sends each request once, in order', async () => {
    await connect(true);
    expect(sent()).toEqual(['First']);
    answer({message: 'Ticket 41 is open.'});
    await settle();
    expect(sent()).toEqual(['First', 'Second']);
    expect(states()).toEqual(['completed', 'completed']);
    expect(messages).toHaveLength(2);
  });

  test('the second one waits when the connection drops', async () => {
    await connect(false);
    answer({message: 'Ticket 41 is open.'});
    await settle();
    expect(sent()).toEqual(['First']);
    expect(states()).toEqual(['completed', 'pending']);
    await connect(true);
    expect(states()).toEqual(['completed', 'completed']);
  });

  test('the first one is sent again when the connection drops before the answer', async () => {
    await connect(false);
    refuse(NO_ANSWER);
    await settle();
    expect(states()).toEqual(['pending', 'pending']);
    expect(messages).toEqual([]);
    await connect(true);
    expect(sent()).toEqual(['First', 'First', 'Second']);
    expect(states()).toEqual(['completed', 'completed']);
    // The service can drop the repeat, because both have the same ID.
    const [[, before], [, after]] = mockCreateTicket.mock.calls;
    expect(after).toEqual(before);
  });

  test('a connection that is back before the error arrives does not fail the request', async () => {
    await connect(false);
    await connect(true);
    refuse(NO_ANSWER);
    await settle();
    expect(sent()).toEqual(['First', 'First', 'Second']);
    expect(states()).toEqual(['completed', 'completed']);
    expect(messages).toHaveLength(2);
  });

  test('an error that arrives before the news of the lost connection does not fail it', async () => {
    refuse(NO_ANSWER);
    await settle();
    expect(sent()).toEqual(['First']);
    expect(states()).toEqual(['pending', 'pending']);
    expect(messages).toEqual([]);
    await connect(false);
    await connect(true);
    expect(sent()).toEqual(['First', 'First', 'Second']);
    expect(states()).toEqual(['completed', 'completed']);
  });

  test('a refusal is not sent again, also when the connection drops at that moment', async () => {
    await connect(false);
    await connect(true);
    refuse(new Error('POST /api/v1/tickets -> HTTP 403'));
    await settle();
    expect(sent()).toEqual(['First', 'Second']);
    expect(states()).toEqual(['failed', 'completed']);
    expect(messages).toHaveLength(2);
  });

  test('a person who deletes all data gets no reply afterwards', async () => {
    offlineQueue.clear();
    answer({message: 'Ticket 41 is open.'});
    await settle();
    expect(sent()).toEqual(['First']);
    expect(messages).toEqual([]);
  });
});

test('sends again when the person opens the app after the service was down', async () => {
  const appState = jest.spyOn(AppState, 'addEventListener');
  const remove = jest.fn();
  appState.mockReturnValueOnce({remove} as never);
  mockCreateTicket.mockRejectedValueOnce(NO_ANSWER);
  save('My router is dead');
  stop = startOutboxSender(text => messages.push(text));
  await connect(true);
  expect(states()).toEqual(['pending']);

  const [[event, change]] = appState.mock.calls;
  expect(event).toBe('change');
  change('background');
  await settle();
  expect(mockCreateTicket).toHaveBeenCalledTimes(1);
  change('active');
  await settle();
  expect(states()).toEqual(['completed']);
  expect(messages).toEqual(['I sent your saved request: Ticket 42 is open.']);
  stop();
  expect(remove).toHaveBeenCalledTimes(1);
});

test('shows the reply to a tap on Retry too', async () => {
  mockCreateTicket.mockRejectedValueOnce(new Error('HTTP 500'));
  const {id} = save('My router is dead');
  stop = startOutboxSender(text => messages.push(text));
  await connect(true);
  offlineQueue.retry(id);
  await offlineQueue.processQueue();
  expect(messages[1]).toBe('I sent your saved request: Ticket 42 is open.');
});

test('says where to try again when the service refuses the request', async () => {
  mockCreateTicket.mockRejectedValue(new Error('HTTP 500'));
  save('My router is dead');
  stop = startOutboxSender(text => messages.push(text));
  await connect(true);
  expect(states()).toEqual(['failed']);
  expect(messages).toEqual(['I could not send your saved request. Open the Outbox to try again.']);
});

test('stops with the chat screen', async () => {
  save('My router is dead');
  stop = startOutboxSender(text => messages.push(text));
  stop();
  await connect(true);
  expect(states()).toEqual(['pending']);
});
