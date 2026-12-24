const mockRefresh = jest.fn();
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    addEventListener: () => () => undefined,
    // The library answers with its last known state here, which can be old.
    fetch: async () => ({isConnected: true, isInternetReachable: true}),
    refresh: () => mockRefresh(),
  },
}));

import {connectivityService} from '../src/services/connectivityService';

test.each([
  ['a network that reaches the internet', {isConnected: true, isInternetReachable: true}, true],
  ['a network without internet', {isConnected: true, isInternetReachable: false}, false],
  ['a check that has no answer yet', {isConnected: true, isInternetReachable: null}, false],
  ['airplane mode', {isConnected: false, isInternetReachable: false}, false],
])('reads %s', async (_name, state, online) => {
  mockRefresh.mockResolvedValue(state);
  expect(await connectivityService.checkOnline()).toBe(online);
});

test('counts a failed check as offline, so a saved request stays saved', async () => {
  mockRefresh.mockRejectedValue(new Error('no permission'));
  expect(await connectivityService.checkOnline()).toBe(false);
});
