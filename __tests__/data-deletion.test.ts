const mockConversationClear = jest.fn();
const mockQueueClear = jest.fn();
const mockTelemetryClear = jest.fn();
const mockDeleteModel = jest.fn(async () => undefined);
const mockDeleteSearchModel = jest.fn(async () => undefined);
const mockReleaseSearch = jest.fn(async () => undefined);
const mockClearSecureStore = jest.fn();
const mockClearDownloadedKnowledge = jest.fn(async () => undefined);

// The orchestrator also holds the request that waits for a yes, so the deletion
// goes through it and not straight to the saved conversation.
jest.mock('../src/services/orchestrator', () => ({
  clearConversationHistory: () => mockConversationClear(),
}));
jest.mock('../src/services/offlineQueue', () => ({
  offlineQueue: {clear: () => mockQueueClear()},
}));
jest.mock('../src/services/telemetry', () => ({
  clearBuffer: () => mockTelemetryClear(),
}));
jest.mock('../src/services/modelManager', () => ({
  modelManager: {deleteModel: () => mockDeleteModel()},
  searchModelManager: {deleteModel: () => mockDeleteSearchModel()},
}));
jest.mock('../src/services/meaningSearch', () => ({
  meaningSearch: {release: () => mockReleaseSearch()},
}));
jest.mock('../src/services/secureStorage', () => ({
  clearSecureStore: (id: string) => mockClearSecureStore(id),
}));
jest.mock('../src/services/syncService', () => ({
  clearDownloadedKnowledge: () => mockClearDownloadedKnowledge(),
}));

import {deleteAllUserData} from '../src/services/dataDeletionService';

describe('delete all user data', () => {
  beforeEach(() => jest.clearAllMocks());

  test('runs every registered deletion operation', async () => {
    const results = await deleteAllUserData();

    expect(results.every(result => result.ok)).toBe(true);
    expect(results.map(result => result.id)).toEqual([
      'conversation',
      'offline-queue',
      'telemetry-buffer',
      'knowledge-files',
      'kb-sync',
      'model-files',
      'search-model-files',
      'model-manager',
      'user-prefs',
      'app-state',
    ]);
    // The file is in use until the search releases it.
    expect(mockReleaseSearch.mock.invocationCallOrder[0]).toBeLessThan(
      mockDeleteSearchModel.mock.invocationCallOrder[0],
    );
    expect(mockConversationClear).toHaveBeenCalledTimes(1);
    expect(mockQueueClear).toHaveBeenCalledTimes(1);
    expect(mockTelemetryClear).toHaveBeenCalledTimes(1);
    expect(mockDeleteModel).toHaveBeenCalledTimes(1);
    expect(mockClearDownloadedKnowledge).toHaveBeenCalledTimes(1);
    expect(mockClearSecureStore).toHaveBeenCalledWith('kb-sync');
    expect(mockClearSecureStore).toHaveBeenCalledWith('user-prefs');
    expect(mockClearSecureStore).toHaveBeenCalledWith('app-state');
  });

  test('returns a result for a failed operation and continues', async () => {
    mockDeleteModel.mockRejectedValueOnce(new Error('file locked'));

    const results = await deleteAllUserData();

    expect(results.find(result => result.id === 'model-files')).toEqual({
      id: 'model-files',
      ok: false,
      error: 'file locked',
    });
    expect(mockClearSecureStore).toHaveBeenCalledWith('app-state');
  });
});
