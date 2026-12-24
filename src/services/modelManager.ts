import RNFS from 'react-native-fs';
import {modelConfig, config, type ModelSection} from '../config/loader';
import {logger} from './logger';
import {getSecureStore} from './secureStorage';
import {connectivityService} from './connectivityService';
import {getBackendConnector, type RemoteModelManifest} from './backendConnector';

const modelStorage = () => getSecureStore('model-manager');
const KEY_LAST_UPDATE_CHECK = 'last_model_update_check';

export interface ModelUpdateResult {
  checked: boolean;
  reason?:
    | 'no_backend'
    | 'offline'
    | 'not_wifi'
    | 'not_yet_due'
    | 'already_current'
    | 'fetch_failed';
  manifest?: RemoteModelManifest;
  hasUpdate?: boolean;
}

type ModelFile = Pick<ModelSection, 'url' | 'filename' | 'sha256' | 'sizeBytes' | 'sizeMB'>;

const DOWNLOAD_STOPPED = 'Model download stopped';

interface Download {
  /** Null until the native download starts. */
  jobId: number | null;
  progress: number;
  listeners: Set<(progress: number) => void>;
  stopped: boolean;
  stop: () => void;
  /** A step that can move or remove a file, so a delete waits for it. */
  fileStep?: Promise<void>;
  done: Promise<void>;
}

export class ModelManager {
  private modelsDir = `${RNFS.DocumentDirectoryPath}/models`;
  private download: Download | null = null;
  private deleting: Promise<void> = Promise.resolve();

  constructor(readonly file: ModelFile, private downloadedKey: string) {}

  getModelPath(): string {
    return `${this.modelsDir}/${this.file.filename}`;
  }

  private getPartialPath(): string {
    return `${this.getModelPath()}.partial`;
  }

  async isModelDownloaded(): Promise<boolean> {
    const exists = await RNFS.exists(this.getModelPath());
    if (!exists) {
      modelStorage().set(this.downloadedKey, false);
      return false;
    }
    try {
      await this.verifyChecksum(this.getModelPath());
      modelStorage().set(this.downloadedKey, true);
      return true;
    } catch {
      modelStorage().set(this.downloadedKey, false);
      return false;
    }
  }

  private async verifyChecksum(filePath: string): Promise<boolean> {
    // Size check first: it catches truncation without re-hashing gigabytes.
    if (this.file.sizeBytes) {
      const stat = await RNFS.stat(filePath);
      const actualSize = Number(stat.size);
      if (actualSize !== this.file.sizeBytes) {
        await RNFS.unlink(filePath);
        throw new Error(
          `Model size mismatch: expected ${this.file.sizeBytes} bytes, got ${actualSize}`,
        );
      }
    }

    const expected = this.file.sha256;
    if (!expected) {
      logger.warn(
        'ModelManager',
        'model.sha256 is empty, skipping checksum verification (not recommended for production)',
      );
      return true;
    }

    logger.info('ModelManager', 'Verifying model checksum...');
    const actual = await RNFS.hash(filePath, 'sha256');

    if (actual !== expected) {
      logger.error('ModelManager', 'Checksum mismatch', {
        expected,
        actual,
      });
      await RNFS.unlink(filePath);
      throw new Error(`Model checksum mismatch: expected ${expected}, got ${actual}`);
    }

    logger.info('ModelManager', 'Checksum verified');
    return true;
  }

  isDownloading(): boolean {
    return this.download !== null;
  }

  /** Downloads the file once. A second caller joins the download that runs. */
  downloadModel(onProgress: (progress: number) => void): Promise<void> {
    if (this.download) {
      onProgress(this.download.progress);
      this.download.listeners.add(onProgress);
      return this.download.done;
    }
    const download: Download = {
      jobId: null,
      progress: 0,
      listeners: new Set([onProgress]),
      stopped: false,
      stop: () => undefined,
      done: Promise.resolve(),
    };
    this.download = download;
    // iOS does not report the end of a stopped download, so a delete ends it here.
    const stopped = new Promise<never>((_resolve, reject) => {
      download.stop = () => {
        download.stopped = true;
        reject(new Error(DOWNLOAD_STOPPED));
      };
    });
    download.done = Promise.race([this.fetchFile(download), stopped]).finally(() => {
      if (this.download === download) this.download = null;
    });
    return download.done;
  }

  private async fetchFile(download: Download): Promise<void> {
    const onProgress = (progress: number) => {
      if (download.stopped) return;
      download.progress = progress;
      for (const listener of download.listeners) listener(progress);
    };
    const checkNotStopped = () => {
      if (download.stopped) throw new Error(DOWNLOAD_STOPPED);
    };
    // Both use the same two paths, so a download waits for a delete to end.
    await this.deleting;
    const dirExists = await RNFS.exists(this.modelsDir);
    if (!dirExists) {
      await RNFS.mkdir(this.modelsDir);
    }

    const destPath = this.getModelPath();
    const partialPath = this.getPartialPath();

    const alreadyExists = await RNFS.exists(destPath);
    checkNotStopped();
    if (alreadyExists) {
      const check = this.isModelDownloaded();
      download.fileStep = check.then(
        () => undefined,
        () => undefined,
      );
      if (await check) {
        onProgress(1);
        return;
      }
    }

    // A partial file has no trusted server resume contract. Restart it.
    const partialExists = await RNFS.exists(partialPath);
    checkNotStopped();
    if (partialExists) await RNFS.unlink(partialPath);

    checkNotStopped();
    const {jobId, promise} = RNFS.downloadFile({
      fromUrl: this.file.url,
      toFile: partialPath,
      progressDivider: 2,
      begin: () => onProgress(0),
      progress: res => {
        const fraction = res.contentLength > 0 ? res.bytesWritten / res.contentLength : 0;
        const clamped = Math.max(0, Math.min(1, fraction));
        onProgress(clamped);
      },
    });

    download.jobId = jobId;
    const result = await promise;
    checkNotStopped();

    if (result.statusCode !== 200) {
      await RNFS.unlink(partialPath).catch(() => undefined);
      throw new Error(`Model download failed with status ${result.statusCode}`);
    }

    download.fileStep = (async () => {
      await this.verifyChecksum(partialPath);
      checkNotStopped();
      await RNFS.moveFile(partialPath, destPath);
    })();
    await download.fileStep;
    checkNotStopped();
    logger.info('ModelManager', 'Model download complete', {path: destPath});

    modelStorage().set(this.downloadedKey, true);
    onProgress(1);
  }

  deleteModel(): Promise<void> {
    const {download} = this;
    if (download) {
      if (download.jobId !== null) RNFS.stopDownload(download.jobId);
      download.stop();
      this.download = null;
    }
    const removed = this.deleting.then(() => this.removeFiles(download?.fileStep));
    this.deleting = removed.catch(() => undefined);
    return removed;
  }

  private async removeFiles(fileStep?: Promise<void>): Promise<void> {
    // A move that runs would put the model back after the delete, and a late
    // check could remove the file of the next download.
    await fileStep?.catch(() => undefined);
    const path = this.getModelPath();
    const partialPath = this.getPartialPath();

    const exists = await RNFS.exists(path);
    if (exists) {
      await RNFS.unlink(path);
    }

    const partialExists = await RNFS.exists(partialPath);
    if (partialExists) {
      await RNFS.unlink(partialPath);
    }

    modelStorage().set(this.downloadedKey, false);
    logger.info('ModelManager', 'Model deleted');
  }

  async getModelSizeMB(): Promise<number> {
    const path = this.getModelPath();
    const exists = await RNFS.exists(path);
    if (!exists) {
      return 0;
    }
    const stat = await RNFS.stat(path);
    // The configuration and the download button count in millions of bytes too.
    return Number(stat.size) / 1_000_000;
  }

  /**
   * Poll the BFF for a newer model. Gated on connectivity and Wi-Fi,
   * so a user's cellular data is never spent on a 2 GB download.
   * Returns a structured result the caller can act on, for example
   * an "Update available" prompt in Settings. It does not download the model.
   */
  async checkForUpdate(options?: {force?: boolean}): Promise<ModelUpdateResult> {
    const backend = (config as unknown as {backend?: {baseUrl?: string}}).backend;
    const baseUrl = backend?.baseUrl?.replace(/\/+$/, '');
    if (!baseUrl) {
      return {checked: false, reason: 'no_backend'};
    }
    if (!connectivityService.isOnline()) {
      return {checked: false, reason: 'offline'};
    }
    if (!options?.force) {
      const onWifi = await connectivityService.isOnWiFi();
      if (!onWifi) {
        return {checked: false, reason: 'not_wifi'};
      }
      // Throttle: don't poll more than once per 6 hours unless forced.
      const last = modelStorage().getNumber(KEY_LAST_UPDATE_CHECK) ?? 0;
      const SIX_HOURS = 6 * 60 * 60 * 1000;
      if (last && Date.now() - last < SIX_HOURS) {
        return {checked: false, reason: 'not_yet_due'};
      }
    }

    try {
      const connector = getBackendConnector();
      if (!connector.fetchModelManifest) {
        return {checked: false, reason: 'fetch_failed'};
      }
      const manifest = await connector.fetchModelManifest();
      modelStorage().set(KEY_LAST_UPDATE_CHECK, Date.now());

      const localSha = this.file.sha256;
      const remoteSha = manifest.sha256;
      const hasUpdate = !!remoteSha && !!localSha && remoteSha !== localSha;

      logger.info('ModelManager', 'Model update check complete', {
        localSha: localSha?.substring(0, 12),
        remoteSha: remoteSha?.substring(0, 12),
        hasUpdate,
      });

      if (!hasUpdate) {
        return {checked: true, manifest, hasUpdate: false, reason: 'already_current'};
      }
      return {checked: true, manifest, hasUpdate: true};
    } catch (err) {
      logger.warn('ModelManager', 'Model update check failed', {err: String(err)});
      return {checked: false, reason: 'fetch_failed'};
    }
  }
}

/** The model that rewords answers. */
export const modelManager = new ModelManager(modelConfig, 'model_downloaded');

const searchModel = config.knowledge?.search?.model;
/** The small model that finds records by meaning. Null when the config sets none. */
export const searchModelManager = searchModel
  ? new ModelManager(searchModel, 'search_model_downloaded')
  : null;
