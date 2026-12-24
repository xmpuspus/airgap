import React from 'react';
import {Text} from 'react-native';
import {act, create} from 'react-test-renderer';

const mockNavigator = jest.fn((_props: any) => null);
jest.mock('@react-navigation/native', () => ({NavigationContainer: ({children}: any) => children}));
jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: () => ({
    Navigator: (props: any) => mockNavigator(props),
    Screen: () => null,
  }),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({children}: any) => children,
}));
jest.mock('../../src/services/connectivityService', () => ({
  connectivityService: {destroy: jest.fn()},
}));
jest.mock('../../src/services/syncService', () => ({
  startSyncScheduler: jest.fn(),
  stopSyncScheduler: jest.fn(),
  loadBundleIntoKnowledge: jest.fn(async () => undefined),
}));
jest.mock('../../src/services/modelManager', () => ({
  modelManager: {checkForUpdate: jest.fn(async () => undefined)},
}));
jest.mock('../../src/services/telemetry', () => ({startTelemetryFlusher: jest.fn()}));
jest.mock('../../src/services/secureStorage', () => ({
  initializeSecureStorage: jest.fn(async () => {
    throw new Error('locked');
  }),
  getSecureStore: jest.fn(),
}));
jest.mock('../../src/screens/ChatScreen', () => () => null);
jest.mock('../../src/screens/OnboardingScreen', () => () => null);
jest.mock('../../src/screens/SettingsScreen', () => () => null);
jest.mock('../../src/screens/OutboxScreen', () => () => null);
jest.mock('../../src/components/common/StalenessChip', () => ({StalenessChip: () => null}));

import App from '../../src/App';
import {StalenessChip} from '../../src/components/common/StalenessChip';
import {brand} from '../../src/config/loader';
import {getSecureStore, initializeSecureStorage} from '../../src/services/secureStorage';

test('the clock is light on the dark top of each screen', async () => {
  jest.mocked(initializeSecureStorage).mockResolvedValueOnce(undefined as never);
  jest.mocked(getSecureStore).mockReturnValue({getBoolean: () => true} as never);
  let tree: ReturnType<typeof create>;
  await act(async () => {
    tree = create(<App />);
  });
  const {screenOptions, children} = mockNavigator.mock.calls.at(-1)![0];
  expect(screenOptions.statusBarStyle).toBe('light');

  // iOS 26 puts a light background behind the header buttons, and their text is white.
  const chat = children.find((screen: any) => screen.props.name === 'Chat');
  const navigation = {navigate: jest.fn()};
  const options = chat.props.options({navigation});
  const [buttons] = options.unstable_headerRightItems();
  expect(buttons.hidesSharedBackground).toBe(true);
  buttons.element.props.onOutbox();
  expect(navigation.navigate).toHaveBeenCalledWith('Outbox');
  act(() => tree.unmount());
});

test.each([
  ['an iPhone', 402, false],
  ['an iPad', 820, true],
])('the header of %s shows the company name only when it fits', async (_name, width, shown) => {
  const size = jest.spyOn(require('react-native'), 'useWindowDimensions');
  size.mockReturnValue({width, height: 874, fontScale: 1, scale: 3});
  jest.mocked(initializeSecureStorage).mockResolvedValueOnce(undefined as never);
  jest.mocked(getSecureStore).mockReturnValue({getBoolean: () => true} as never);
  let app: ReturnType<typeof create>;
  await act(async () => {
    app = create(<App />);
  });
  const {children} = mockNavigator.mock.calls.at(-1)![0];
  const chat = children.find((screen: any) => screen.props.name === 'Chat');
  let header: ReturnType<typeof create>;
  act(() => {
    header = create(chat.props.options({navigation: {}}).headerTitle());
  });
  const texts = header!.root.findAllByType(Text).map(node => node.props.children);
  expect(texts).toContain(brand.botName);
  expect(texts.includes(brand.name)).toBe(shown);
  // The status can warn about old records, so it shows at each width.
  expect(header!.root.findAllByType(StalenessChip)).toHaveLength(1);
  act(() => {
    header.unmount();
    app.unmount();
  });
  size.mockRestore();
});

test('names the configured app in the startup error', async () => {
  const original = brand.name;
  brand.name = 'Test Agency';
  let tree: ReturnType<typeof create>;
  await act(async () => {
    tree = create(<App />);
  });
  const text = tree!.root
    .findAllByType(Text)
    .map(node => React.Children.toArray(node.props.children).join(''))
    .join('\n');
  expect(text).toContain('Test Agency could not start');
  expect(text).toContain('restart Test Agency.');
  expect(text).not.toContain('Airgap');
  brand.name = original;
});
