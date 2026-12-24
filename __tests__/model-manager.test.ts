const mockExists = jest.fn();
const mockStat = jest.fn();
const mockHash = jest.fn();
const mockUnlink = jest.fn(async (_path: string) => undefined);
const mockMoveFile = jest.fn(async (_from: string, _to: string) => undefined);
const mockDownloadFile = jest.fn();
const mockStopDownload = jest.fn();

jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/tmp/airgap-model-test',
  exists: (...args: unknown[]) => mockExists(...args),
  stat: (...args: unknown[]) => mockStat(...args),
  hash: (...args: unknown[]) => mockHash(...args),
  unlink: (path: string) => mockUnlink(path),
  moveFile: (from: string, to: string) => mockMoveFile(from, to),
  mkdir: jest.fn(async () => undefined),
  downloadFile: (...args: unknown[]) => mockDownloadFile(...args),
  stopDownload: (id: number) => mockStopDownload(id),
}));
jest.mock('react-native-mmkv', () => require('./helpers/rn-mocks').rnMmkv());
jest.mock('../src/services/secureStorage', () => require('./helpers/rn-mocks').secureStorage());
jest.mock('../src/services/connectivityService', () => ({
  connectivityService: {
    isOnline: jest.fn(() => true),
    isOnWiFi: jest.fn(async () => true),
  },
}));
jest.mock('../src/config/loader', () => ({
  modelConfig: {
    filename: 'model.gguf',
    url: 'https://models.example/model.gguf',
    sizeBytes: 100,
    sizeMB: 1,
    sha256: 'expected-sha',
  },
  config: {
    backend: {},
    knowledge: {
      search: {
        model: {
          filename: 'search.gguf',
          url: 'https://models.example/search.gguf',
          sizeBytes: 50,
          sha256: 'search-sha',
        },
      },
    },
  },
}));

import {ModelManager, modelManager, searchModelManager} from '../src/services/modelManager';
import {getSecureStore} from '../src/services/secureStorage';

describe('the search model', () => {
  const PATH = '/tmp/airgap-model-test/models/search.gguf';
  const flags = () =>
    ['model_downloaded', 'search_model_downloaded'].map(key =>
      getSecureStore('model-manager').getBoolean(key),
    );

  beforeEach(() => {
    jest.clearAllMocks();
    getSecureStore('model-manager').clearAll();
    mockExists.mockImplementation(async (path: string) => path === PATH);
    mockStat.mockResolvedValue({size: 50});
    mockHash.mockResolvedValue('search-sha');
  });

  test('has its own file, size, checksum and state', async () => {
    await expect(searchModelManager!.isModelDownloaded()).resolves.toBe(true);
    expect(mockHash).toHaveBeenCalledWith(PATH, 'sha256');
    expect(flags()).toEqual([undefined, true]);

    mockExists.mockResolvedValue(false);
    await expect(searchModelManager!.isModelDownloaded()).resolves.toBe(false);
    expect(flags()).toEqual([undefined, false]);
  });

  test('is not used when the checksum of the file is wrong', async () => {
    mockHash.mockResolvedValue('expected-sha');
    await expect(searchModelManager!.isModelDownloaded()).resolves.toBe(false);
    expect(flags()).toEqual([undefined, false]);
    expect(mockUnlink).toHaveBeenCalledWith(PATH);
  });

  test('names its own size when a download is too short', async () => {
    mockExists.mockResolvedValue(false);
    mockStat.mockResolvedValue({size: 100});
    mockDownloadFile.mockReturnValueOnce({jobId: 1, promise: Promise.resolve({statusCode: 200})});
    await expect(searchModelManager!.downloadModel(() => undefined)).rejects.toThrow(
      'expected 50 bytes, got 100',
    );
  });

  test('a model without a size in the configuration needs only its checksum', async () => {
    const manager = new ModelManager(
      {...searchModelManager!.file, sizeBytes: undefined},
      'search_model_downloaded',
    );
    mockStat.mockResolvedValue({size: 7});
    await expect(manager.isModelDownloaded()).resolves.toBe(true);
  });
});

describe('model manager file checks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockHash.mockResolvedValue('expected-sha');
    mockStat.mockResolvedValue({size: 100});
  });

  test('rejects an existing final file with the wrong length', async () => {
    mockExists.mockResolvedValue(true);
    mockStat.mockResolvedValue({size: 99});

    await expect(modelManager.isModelDownloaded()).resolves.toBe(false);
    expect(mockUnlink).toHaveBeenCalledWith('/tmp/airgap-model-test/models/model.gguf');
  });

  test('gives the size in the unit of the download button', async () => {
    mockExists.mockResolvedValue(true);
    mockStat.mockResolvedValue({size: 175673856});
    expect(Math.round(await modelManager.getModelSizeMB())).toBe(176);
  });

  test('a second download request joins the first one', async () => {
    mockExists.mockResolvedValue(false);
    let finish: (result: {statusCode: number}) => void = () => undefined;
    mockDownloadFile.mockImplementation(options => {
      options.progress({bytesWritten: 40, contentLength: 100});
      return {jobId: 7, promise: new Promise(resolve => (finish = resolve))};
    });
    const first: number[] = [];
    const second: number[] = [];

    const one = modelManager.downloadModel(value => first.push(value));
    await new Promise(resolve => setImmediate(resolve));
    expect(modelManager.isDownloading()).toBe(true);
    const two = modelManager.downloadModel(value => second.push(value));
    // The second screen shows how far the download is.
    expect(second).toEqual([0.4]);
    finish({statusCode: 200});
    await Promise.all([one, two]);

    expect(mockDownloadFile).toHaveBeenCalledTimes(1);
    expect(mockMoveFile).toHaveBeenCalledTimes(1);
    expect(second[second.length - 1]).toBe(1);
    expect(modelManager.isDownloading()).toBe(false);
  });

  test('a delete stops a running download', async () => {
    mockExists.mockResolvedValue(false);
    let stop: (error: Error) => void = () => undefined;
    mockStopDownload.mockImplementation(() => stop(new Error('Download has been aborted')));
    mockDownloadFile.mockImplementation(() => ({
      jobId: 7,
      promise: new Promise((_resolve, reject) => (stop = reject)),
    }));
    const failure = modelManager.downloadModel(() => undefined).catch(String);
    await new Promise(resolve => setImmediate(resolve));
    await modelManager.deleteModel();
    expect(await failure).toMatch(/stopped|aborted/);

    expect(mockStopDownload).toHaveBeenCalledWith(7);
    expect(mockMoveFile).not.toHaveBeenCalled();
  });

  test('a delete ends a download that iOS never reports as stopped', async () => {
    mockExists.mockResolvedValue(false);
    // iOS keeps the data for a resume, and then does not settle the promise.
    mockStopDownload.mockImplementation(() => undefined);
    mockDownloadFile.mockImplementationOnce(() => ({jobId: 7, promise: new Promise(() => {})}));
    const failure = modelManager.downloadModel(() => undefined).catch(String);
    await new Promise(resolve => setImmediate(resolve));
    await modelManager.deleteModel();
    expect(await failure).toContain('stopped');
    expect(modelManager.isDownloading()).toBe(false);

    mockDownloadFile.mockImplementationOnce(() => ({
      jobId: 8,
      promise: Promise.resolve({statusCode: 200}),
    }));
    await modelManager.downloadModel(() => undefined);
    expect(mockMoveFile).toHaveBeenCalledTimes(1);
  });

  test('a delete wins over a download that has not started yet', async () => {
    let answer: (exists: boolean) => void = () => undefined;
    mockExists.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)));
    mockExists.mockResolvedValue(false);
    const failure = modelManager.downloadModel(() => undefined).catch(String);
    await modelManager.deleteModel();
    answer(true);
    expect(await failure).toContain('stopped');
    await new Promise(resolve => setImmediate(resolve));
    expect(mockDownloadFile).not.toHaveBeenCalled();
  });

  test('a check that fails gives one error, and no second one that nobody handles', async () => {
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    mockExists.mockResolvedValueOnce(true).mockResolvedValueOnce(true);
    mockExists.mockRejectedValueOnce(new Error('disk'));
    await expect(modelManager.downloadModel(() => undefined)).rejects.toThrow('disk');
    await new Promise(resolve => setTimeout(resolve, 10));
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  // The files that the mocks below keep, so two operations can meet on one path.
  function keepFiles(...present: string[]) {
    const files = new Set(present);
    mockExists.mockImplementation(
      async (path: string) => path.endsWith('/models') || files.has(path),
    );
    mockUnlink.mockImplementation(async path => {
      files.delete(path);
      return undefined;
    });
    mockMoveFile.mockImplementation(async (from, to) => {
      files.delete(from);
      files.add(to);
    });
    return files;
  }
  const MODEL = '/tmp/airgap-model-test/models/model.gguf';

  test('a delete during the last move leaves no model', async () => {
    const files = keepFiles();
    mockDownloadFile.mockImplementationOnce(() => {
      files.add(`${MODEL}.partial`);
      return {jobId: 9, promise: Promise.resolve({statusCode: 200})};
    });
    let finishMove: () => void = () => undefined;
    mockMoveFile.mockImplementationOnce(async (from, to) => {
      await new Promise<void>(resolve => (finishMove = resolve));
      files.delete(from);
      files.add(to);
    });
    const failure = modelManager.downloadModel(() => undefined).catch(String);
    await new Promise(resolve => setImmediate(resolve));
    expect(mockMoveFile).toHaveBeenCalledTimes(1);
    const deleted = modelManager.deleteModel();
    await new Promise(resolve => setImmediate(resolve));
    finishMove();
    await deleted;
    expect(await failure).toContain('stopped');
    await new Promise(resolve => setImmediate(resolve));
    expect([...files]).toEqual([]);
  });

  test('a stopped download does not start a check of the model that is there', async () => {
    keepFiles(MODEL);
    const exists = mockExists.getMockImplementation()!;
    let answer: (exists: boolean) => void = () => undefined;
    let held = false;
    mockExists.mockImplementation((path: string) => {
      if (path !== MODEL || held) return exists(path);
      held = true;
      return new Promise(resolve => (answer = resolve));
    });
    const failure = modelManager.downloadModel(() => undefined).catch(String);
    await new Promise(resolve => setImmediate(resolve));
    // The delete is slow, so the model is still there when the answer arrives.
    let removed: () => void = () => undefined;
    mockUnlink.mockImplementationOnce(
      () => new Promise(resolve => (removed = () => resolve(undefined))),
    );
    const deleted = modelManager.deleteModel();
    await new Promise(resolve => setImmediate(resolve));
    answer(true);
    expect(await failure).toContain('stopped');
    await new Promise(resolve => setImmediate(resolve));
    expect(mockStat).not.toHaveBeenCalled();
    expect(mockHash).not.toHaveBeenCalled();
    removed();
    await deleted;
  });

  test('a delete while the old partial file goes away starts no download', async () => {
    keepFiles(`${MODEL}.partial`);
    let removed: () => void = () => undefined;
    mockUnlink.mockImplementationOnce(
      () => new Promise(resolve => (removed = () => resolve(undefined))),
    );
    const failure = modelManager.downloadModel(() => undefined).catch(String);
    await new Promise(resolve => setImmediate(resolve));
    const deleted = modelManager.deleteModel();
    removed();
    await deleted;
    expect(await failure).toContain('stopped');
    expect(mockDownloadFile).not.toHaveBeenCalled();
  });

  test('a stopped download does not check or remove the file of the next one', async () => {
    const files = keepFiles();
    let finishFirst: (result: {statusCode: number}) => void = () => undefined;
    mockDownloadFile.mockImplementationOnce(() => ({
      jobId: 13,
      promise: new Promise(resolve => (finishFirst = resolve)),
    }));
    const first = modelManager.downloadModel(() => undefined).catch(String);
    await new Promise(resolve => setImmediate(resolve));
    await modelManager.deleteModel();

    let finishSecond: (result: {statusCode: number}) => void = () => undefined;
    mockDownloadFile.mockImplementationOnce(() => {
      files.add(`${MODEL}.partial`);
      return {jobId: 14, promise: new Promise(resolve => (finishSecond = resolve))};
    });
    const second = modelManager.downloadModel(() => undefined);
    await new Promise(resolve => setImmediate(resolve));
    finishFirst({statusCode: 200});
    await new Promise(resolve => setImmediate(resolve));
    expect(mockHash).not.toHaveBeenCalled();
    finishSecond({statusCode: 200});
    await second;
    expect(await first).toContain('stopped');
    expect([...files]).toEqual([MODEL]);
  });

  test('a stopped download does not remove the partial file of the next one', async () => {
    const files = keepFiles();
    let answer: (exists: boolean) => void = () => undefined;
    const exists = mockExists.getMockImplementation()!;
    let held = false;
    mockExists.mockImplementation((path: string) => {
      if (!path.endsWith('.partial') || held) return exists(path);
      held = true;
      return new Promise(resolve => (answer = resolve));
    });
    const first = modelManager.downloadModel(() => undefined).catch(String);
    await new Promise(resolve => setImmediate(resolve));
    await modelManager.deleteModel();

    let finish: (result: {statusCode: number}) => void = () => undefined;
    mockDownloadFile.mockImplementationOnce(() => {
      files.add(`${MODEL}.partial`);
      return {jobId: 15, promise: new Promise(resolve => (finish = resolve))};
    });
    const second = modelManager.downloadModel(() => undefined);
    await new Promise(resolve => setImmediate(resolve));
    answer(true);
    await new Promise(resolve => setImmediate(resolve));
    expect([...files]).toEqual([`${MODEL}.partial`]);
    finish({statusCode: 200});
    await second;
    expect(await first).toContain('stopped');
  });

  test('a late check of a stopped download does not remove the next file', async () => {
    const files = keepFiles();
    mockDownloadFile.mockImplementation(() => {
      files.add(`${MODEL}.partial`);
      return {jobId: 12, promise: Promise.resolve({statusCode: 200})};
    });
    let answer: (hash: string) => void = () => undefined;
    mockHash.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)));
    const failure = modelManager.downloadModel(() => undefined).catch(String);
    await new Promise(resolve => setImmediate(resolve));
    const deleted = modelManager.deleteModel();
    const next = modelManager.downloadModel(() => undefined);
    await new Promise(resolve => setImmediate(resolve));
    // The next download waits, so the late answer cannot meet its file.
    expect(mockDownloadFile).toHaveBeenCalledTimes(1);
    answer('wrong');
    await Promise.all([deleted, next]);
    expect(await failure).toContain('stopped');
    expect([...files]).toEqual([MODEL]);
  });

  test('a late check of the model that was there does not remove the next one', async () => {
    const files = keepFiles(MODEL);
    mockDownloadFile.mockImplementation(() => {
      files.add(`${MODEL}.partial`);
      return {jobId: 16, promise: Promise.resolve({statusCode: 200})};
    });
    let answer: (hash: string) => void = () => undefined;
    mockHash.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)));
    const failure = modelManager.downloadModel(() => undefined).catch(String);
    await new Promise(resolve => setImmediate(resolve));
    const deleted = modelManager.deleteModel();
    const next = modelManager.downloadModel(() => undefined);
    await new Promise(resolve => setImmediate(resolve));
    expect(mockDownloadFile).not.toHaveBeenCalled();
    answer('wrong');
    await Promise.all([deleted, next]);
    expect(await failure).toContain('stopped');
    expect([...files]).toEqual([MODEL]);
  });

  test('a second delete does not let a download start during the first one', async () => {
    const files = keepFiles(MODEL);
    let goOn: () => void = () => undefined;
    mockUnlink.mockImplementationOnce(async path => {
      await new Promise<void>(resolve => (goOn = resolve));
      files.delete(path);
    });
    const first = modelManager.deleteModel();
    await new Promise(resolve => setImmediate(resolve));
    const second = modelManager.deleteModel();
    mockDownloadFile.mockImplementationOnce(() => {
      files.add(`${MODEL}.partial`);
      return {jobId: 11, promise: Promise.resolve({statusCode: 200})};
    });
    const next = modelManager.downloadModel(() => undefined);
    await new Promise(resolve => setImmediate(resolve));
    goOn();
    await Promise.all([first, second, next]);
    expect([...files]).toEqual([MODEL]);
  });

  test('a delete does not remove the file of the next download', async () => {
    const files = keepFiles(MODEL);
    let goOn: () => void = () => undefined;
    mockUnlink.mockImplementationOnce(async path => {
      await new Promise<void>(resolve => (goOn = resolve));
      files.delete(path);
    });
    const deleted = modelManager.deleteModel();
    await new Promise(resolve => setImmediate(resolve));
    mockDownloadFile.mockImplementationOnce(() => {
      files.add(`${MODEL}.partial`);
      return {jobId: 10, promise: Promise.resolve({statusCode: 200})};
    });
    const next = modelManager.downloadModel(() => undefined);
    await new Promise(resolve => setImmediate(resolve));
    goOn();
    await Promise.all([deleted, next]);
    expect([...files]).toEqual([MODEL]);
  });

  test('restarts a partial download and clamps progress', async () => {
    mockExists.mockImplementation(async (path: string) => {
      if (path.endsWith('/models')) return true;
      if (path.endsWith('/model.gguf.partial')) return true;
      return false;
    });
    mockDownloadFile.mockImplementation(options => {
      options.begin();
      options.progress({bytesWritten: 150, contentLength: 100});
      return {jobId: 1, promise: Promise.resolve({statusCode: 200})};
    });
    const progress: number[] = [];

    await modelManager.downloadModel(value => progress.push(value));

    expect(mockUnlink).toHaveBeenCalledWith('/tmp/airgap-model-test/models/model.gguf.partial');
    expect(mockDownloadFile.mock.calls[0][0]).not.toHaveProperty('headers');
    expect(progress.every(value => value >= 0 && value <= 1)).toBe(true);
    expect(mockMoveFile).toHaveBeenCalledWith(
      '/tmp/airgap-model-test/models/model.gguf.partial',
      '/tmp/airgap-model-test/models/model.gguf',
    );
  });
});
