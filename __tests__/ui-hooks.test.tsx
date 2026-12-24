import React from 'react';
import {act, create} from 'react-test-renderer';

const mockGetMode = jest.fn();
const mockGetProviderMode = jest.fn();
const mockSelectEntries = jest.fn((..._args: unknown[]) => []);
const mockReadCapabilities = jest.fn();
jest.mock('../src/services/modelManager', () => ({
  modelManager: {
    file: {sizeMB: 1},
    isModelDownloaded: jest.fn(async () => true),
    isDownloading: () => false,
    getModelSizeMB: jest.fn(async () => 1),
  },
}));
jest.mock('../src/services/llmRouter', () => ({
  getMode: () => mockGetMode(),
  getProviderMode: () => mockGetProviderMode(),
  getInferenceProviders: () => [],
}));
jest.mock('../src/services/inference/providerReadiness', () => ({
  readConfiguredProviderCapabilities: (...args: unknown[]) => mockReadCapabilities(...args),
  selectProviderEntriesForMode: (...args: unknown[]) => mockSelectEntries(...args),
}));

import type {ModelManager} from '../src/services/modelManager';
import {useModelDownload} from '../src/hooks/useModelDownload';
import {useInferenceProviders} from '../src/hooks/useInferenceProviders';
import {logger} from '../src/services/logger';

function renderHook<T>(useHook: () => T) {
  const result = {} as {current: T};
  function Probe() {
    result.current = useHook();
    return null;
  }
  act(() => {
    create(<Probe />);
  });
  return result;
}

describe('useModelDownload', () => {
  test('reports no downloaded model in demo mode', async () => {
    mockGetMode.mockReturnValue('demo');
    const hook = renderHook(useModelDownload);
    await act(async () => undefined);
    expect(hook.current.isDownloaded).toBe(false);
  });

  test('reads the stored model outside demo mode', async () => {
    mockGetMode.mockReturnValue('prefer-offline');
    const hook = renderHook(useModelDownload);
    await act(async () => undefined);
    expect(hook.current.isDownloaded).toBe(true);
  });
});

describe('useModelDownload with another model', () => {
  const other = {
    file: {sizeMB: 176},
    isModelDownloaded: jest.fn(async () => true),
    isDownloading: () => false,
    getModelSizeMB: jest.fn(async () => 175.7),
    downloadModel: jest.fn(async () => undefined),
    deleteModel: jest.fn(async () => undefined),
  } as unknown as ModelManager;

  test('shows and deletes that model, and then its configured size', async () => {
    mockGetMode.mockReturnValue('prefer-offline');
    const hook = renderHook(() => useModelDownload(other));
    await act(async () => undefined);
    expect(hook.current.modelSizeMB).toBe(176);

    (other.getModelSizeMB as jest.Mock).mockResolvedValue(3);
    await act(async () => hook.current.startDownload());
    expect(other.downloadModel).toHaveBeenCalledTimes(1);
    expect(hook.current.modelSizeMB).toBe(3);
    await act(async () => hook.current.deleteModel());
    expect(other.deleteModel).toHaveBeenCalledTimes(1);
    expect(hook.current.isDownloaded).toBe(false);
    expect(hook.current.modelSizeMB).toBe(176);
  });
});

describe('useInferenceProviders', () => {
  test('reads the providers of the answer style, not of the saved mode', async () => {
    // Records as written need only the document provider, also outside demo mode.
    mockGetMode.mockReturnValue('prefer-offline');
    mockGetProviderMode.mockReturnValue('demo');
    mockReadCapabilities.mockResolvedValue([]);
    renderHook(useInferenceProviders);
    await act(async () => undefined);
    expect(mockSelectEntries).toHaveBeenCalledWith('demo', expect.anything());
    mockGetProviderMode.mockReset();
  });

  test('stops loading and logs when a refresh throws', async () => {
    mockGetMode.mockReturnValue('prefer-offline');
    mockReadCapabilities.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('bridge down'));
    const error = jest.spyOn(logger, 'error').mockImplementation(() => undefined);
    const hook = renderHook(useInferenceProviders);
    await act(async () => undefined);
    expect(hook.current.loading).toBe(false);

    await act(async () => {
      await expect(hook.current.refresh()).resolves.toBeUndefined();
    });

    expect(hook.current.loading).toBe(false);
    expect(hook.current.error).toBe('Provider status could not be refreshed.');
    expect(error).toHaveBeenCalledWith(
      'useInferenceProviders',
      expect.any(String),
      expect.anything(),
    );
    error.mockRestore();
  });
});
