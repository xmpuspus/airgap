import React from 'react';
import {Text, TouchableOpacity} from 'react-native';
import {act, create, type ReactTestRenderer} from 'react-test-renderer';

// Animation timers must not fire after the test environment is torn down.
jest.useFakeTimers();
jest.mock('react-native-mmkv', () => require('../helpers/rn-mocks').rnMmkv());
jest.mock('../../src/services/llmRouter', () => ({getMode: () => 'prefer-offline'}));

const mockManager = {
  file: {sizeMB: 176},
  isModelDownloaded: jest.fn(async () => false),
  isDownloading: jest.fn(() => false),
  getModelSizeMB: jest.fn(async () => 176),
  downloadModel: jest.fn(async (_onProgress: (progress: number) => void) => undefined),
  deleteModel: jest.fn(async () => undefined),
};
jest.mock('../../src/services/modelManager', () => ({
  get searchModelManager() {
    return mockManager;
  },
  get modelManager() {
    return mockManager;
  },
}));
const mockPrepare = jest.fn(async () => true);
jest.mock('../../src/services/meaningSearch', () => ({
  meaningSearch: {prepare: () => mockPrepare(), release: jest.fn(async () => undefined)},
}));

import {SearchModelCard} from '../../src/components/onboarding/SearchModelCard';

async function render(): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer;
  await act(async () => {
    tree = create(<SearchModelCard canDelete />);
  });
  return tree!;
}

const textOf = (tree: ReactTestRenderer) =>
  tree.root
    .findAllByType(Text)
    .map(node => React.Children.toArray(node.props.children).join(''))
    .join('\n');

beforeEach(() => {
  jest.clearAllMocks();
  mockManager.isModelDownloaded.mockResolvedValue(false);
  mockManager.isDownloading.mockReturnValue(false);
  mockPrepare.mockResolvedValue(true);
});

test('says ready only after the model has read the records', async () => {
  let finish: (ready: boolean) => void = () => undefined;
  mockPrepare.mockReturnValue(new Promise(resolve => (finish = resolve)));
  const tree = await render();
  await act(async () => {
    await tree.root.findByType(TouchableOpacity).props.onPress();
  });
  expect(textOf(tree)).toContain('Getting the search model ready');
  expect(textOf(tree)).not.toContain('Search model ready');

  await act(async () => finish(true));
  expect(textOf(tree)).toContain('Search model ready');
});

test('says that search by words continues when the model does not start', async () => {
  mockManager.isModelDownloaded.mockResolvedValue(true);
  mockPrepare.mockResolvedValue(false);
  const tree = await render();
  expect(textOf(tree)).not.toContain('Search model ready');
  expect(textOf(tree)).toContain('The search model did not start');
  expect(textOf(tree)).toContain('Delete search model');
});

test('the model starts when the download ends after the person left the screen', async () => {
  let finish: () => void = () => undefined;
  mockManager.downloadModel.mockReturnValue(
    new Promise(resolve => (finish = () => resolve(undefined))),
  );
  const tree = await render();
  await act(async () => {
    tree.root.findByType(TouchableOpacity).props.onPress();
  });
  await act(async () => tree.unmount());
  expect(mockPrepare).not.toHaveBeenCalled();
  await act(async () => finish());
  expect(mockPrepare).toHaveBeenCalledTimes(1);
});

test('shows a download that another screen started', async () => {
  mockManager.isDownloading.mockReturnValue(true);
  mockManager.downloadModel.mockImplementation(async onProgress => {
    onProgress(0.5);
    await new Promise(() => undefined);
  });
  const tree = await render();
  expect(textOf(tree)).toContain('50%');
});
