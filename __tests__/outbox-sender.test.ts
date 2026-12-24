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

import {offlineQueue} from '../src/services/offlineQueue';
import {startOutboxSender} from '../src/services/outboxSender';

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
  expect(messages).toEqual(['Back online. I sent your request: Ticket 42 is open.']);

  await connect(false);
  await connect(true);
  expect(mockCreateTicket).toHaveBeenCalledTimes(1);
});

test('sends a request from an earlier session when the app starts online', async () => {
  save('My router is dead');
  mockOnline = true;
  stop = startOutboxSender(text => messages.push(text));
  await settle();
  expect(states()).toEqual(['completed']);
  expect(messages).toHaveLength(1);
});

test('a connection that comes back twice sends each request once', async () => {
  let answer: (result: {message: string}) => void = () => undefined;
  mockCreateTicket.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)));
  save('First');
  save('Second');
  stop = startOutboxSender(text => messages.push(text));
  await connect(true);
  await connect(true);
  answer({message: 'Ticket 41 is open.'});
  await settle();
  expect(mockCreateTicket.mock.calls.map(([text]) => text)).toEqual(['First', 'Second']);
  expect(states()).toEqual(['completed', 'completed']);
  expect(messages).toHaveLength(2);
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
