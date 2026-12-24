import React from 'react';
import {ScrollView, StyleSheet, Text} from 'react-native';
import {act, create} from 'react-test-renderer';

// Animation timers must not fire after the test environment is torn down.
jest.useFakeTimers();
const mockGetMode = jest.fn();
jest.mock('react-native-mmkv', () => require('../helpers/rn-mocks').rnMmkv());
jest.mock('../../src/services/secureStorage', () => require('../helpers/rn-mocks').secureStorage());
const mockRewords = jest.fn(() => true);
jest.mock('../../src/services/llmRouter', () => ({
  getMode: () => mockGetMode(),
  rewordsAnswers: () => mockGetMode() !== 'demo' && mockRewords(),
}));
jest.mock('../../src/services/modelManager', () => ({
  modelManager: {
    file: {sizeMB: 2445},
    isModelDownloaded: jest.fn(async () => true),
    isDownloading: () => false,
    getModelSizeMB: jest.fn(async () => 2445),
  },
  searchModelManager: {
    file: {sizeMB: 176},
    isModelDownloaded: jest.fn(async () => false),
    isDownloading: () => false,
    getModelSizeMB: jest.fn(async () => 0),
  },
}));
jest.mock('../../src/services/meaningSearch', () => ({
  meaningSearch: {prepare: jest.fn(), release: jest.fn()},
}));
jest.mock('../../src/services/syncService', () => ({isSyncConfigured: () => false}));
jest.mock('../../src/services/authProvider', () => ({hasAccessTokenProvider: () => true}));
const mockInsets = {top: 0, bottom: 0, left: 0, right: 0};
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => mockInsets,
}));
jest.mock('../../src/hooks/useInferenceProviders', () => ({
  useInferenceProviders: () => ({
    providers: [],
    loading: false,
    error: undefined,
    refresh: jest.fn(),
    downloadSystemAi: jest.fn(),
  }),
}));

import {OnboardingScreen} from '../../src/screens/OnboardingScreen';
import {config} from '../../src/config/loader';

async function render() {
  let tree: ReturnType<typeof create>;
  const navigation = {replace: jest.fn()};
  await act(async () => {
    tree = create(<OnboardingScreen {...({navigation} as any)} />);
  });
  return tree!.root
    .findAllByType(Text)
    .map(node => React.Children.toArray(node.props.children).join(''))
    .join('\n');
}

describe('model readiness', () => {
  test('shows no model ready message in demo mode', async () => {
    mockGetMode.mockReturnValue('demo');
    const text = await render();
    expect(text).not.toContain('AI model ready');
    expect(text).not.toContain('Start Chatting');
    expect(text).not.toContain('Install Local AI');
  });

  test('shows the model ready message when a model is stored', async () => {
    mockGetMode.mockReturnValue('prefer-offline');
    const text = await render();
    expect(text).toContain('AI model ready');
    expect(text).toContain('Install Local AI');
  });

  test('an app that shows records needs no download, and offers the search model', async () => {
    mockGetMode.mockReturnValue('prefer-offline');
    mockRewords.mockReturnValue(false);
    const {llm} = config;
    config.llm = {...llm, cloud: {enabled: true}};
    const text = await render();
    config.llm = llm;
    mockRewords.mockReturnValue(true);
    expect(text).toContain('Answers are ready');
    // One start button, also with a large model on the phone and a service set up.
    expect(text.match(/Start Chatting/g)).toHaveLength(1);
    expect(text).not.toContain('Use Set-Up Service');
    expect(text).toContain('Download (176 MB)');
    expect(text).not.toContain('Demo');
    expect(text).not.toContain('Install Local AI');
  });
});

test('a screen reader says the same words as the start button', async () => {
  for (const [rewords, mode, label] of [
    [true, 'demo', 'Try Offline Demo'],
    [false, 'prefer-offline', 'Start Chatting'],
  ] as const) {
    mockGetMode.mockReturnValue(mode);
    mockRewords.mockReturnValue(rewords);
    let tree: ReturnType<typeof create>;
    await act(async () => {
      tree = create(<OnboardingScreen {...({navigation: {replace: jest.fn()}} as any)} />);
    });
    expect(tree!.root.findAllByProps({accessibilityLabel: label}).length).toBeGreaterThan(0);
  }
  mockRewords.mockReturnValue(true);
});

test('the page scrolls below the status bar, not under it', async () => {
  mockGetMode.mockReturnValue('demo');
  mockInsets.top = 40;
  let tree: ReturnType<typeof create>;
  await act(async () => {
    tree = create(<OnboardingScreen {...({navigation: {replace: jest.fn()}} as any)} />);
  });
  mockInsets.top = 0;
  const scroll = tree!.root.findByType(ScrollView);
  const [bar] = scroll.parent!.parent!.findAllByProps({testID: 'status-bar-space'});
  expect(StyleSheet.flatten(bar.props.style)).toMatchObject({height: 40});
  const order = tree!.root.findAll(node => node === bar || node === scroll);
  expect(order).toEqual([bar, scroll]);
  const inside = StyleSheet.flatten(scroll.props.contentContainerStyle) as {paddingTop: number};
  expect(inside.paddingTop).toBeLessThan(40);
});

describe('path cards', () => {
  const original = config.llm;
  afterEach(() => {
    config.llm = original;
  });

  test('carry no numbered eyebrow and use plain service copy', async () => {
    mockGetMode.mockReturnValue('prefer-offline');
    config.llm = {...original, cloud: {enabled: true}};
    const text = await render();
    expect(text).not.toMatch(/PATH \d/);
    expect(text).not.toContain('access-token');
    expect(text).toContain("Uses your organization's online service when connected.");
  });
});
