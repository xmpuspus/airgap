import {useState, useCallback, useEffect} from 'react';
import {modelManager, type ModelManager} from '../services/modelManager';
import {getMode} from '../services/llmRouter';

const DEFAULT_SIZE_MB = 2445;

/** Download state of one model file. Null means that the app has no such model. */
export function useModelDownload(manager: ModelManager | null = modelManager) {
  // Demo mode has no model, so it never reports one as downloaded.
  const model = getMode() === 'demo' ? null : manager;
  const configuredSizeMB = manager?.file.sizeMB ?? DEFAULT_SIZE_MB;
  const [isDownloaded, setDownloaded] = useState(false);
  const [isDownloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [modelSizeMB, setModelSizeMB] = useState<number>(configuredSizeMB);

  const startDownload = useCallback(async () => {
    if (!model) return;
    setDownloading(true);
    setProgress(0);

    try {
      await model.downloadModel(p => {
        setProgress(p);
      });
      setDownloaded(true);

      const size = await model.getModelSizeMB();
      setModelSizeMB(Math.round(size));
    } finally {
      setDownloading(false);
    }
  }, [model]);

  useEffect(() => {
    if (!model) return;
    // Another screen can have started the download. That screen shows its error.
    if (model.isDownloading()) {
      startDownload().catch(() => undefined);
      return;
    }

    let mounted = true;

    async function checkStatus(current: ModelManager) {
      const downloaded = await current.isModelDownloaded();
      if (!mounted) {
        return;
      }
      setDownloaded(downloaded);

      if (downloaded) {
        const size = await current.getModelSizeMB();
        if (mounted) {
          setModelSizeMB(Math.round(size));
        }
      }
    }

    checkStatus(model);

    return () => {
      mounted = false;
    };
  }, [model, startDownload]);

  const deleteModel = useCallback(async () => {
    await manager?.deleteModel();
    setDownloaded(false);
    setProgress(0);
    setModelSizeMB(configuredSizeMB);
  }, [manager, configuredSizeMB]);

  return {
    isDownloaded,
    isDownloading,
    progress,
    startDownload,
    deleteModel,
    modelSizeMB,
  };
}
