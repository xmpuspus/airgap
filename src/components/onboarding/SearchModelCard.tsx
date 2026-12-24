import React, {useEffect, useState} from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {COLORS, RADIUS, SPACING, TYPOGRAPHY} from '../../constants/theme';
import {useModelDownload} from '../../hooks/useModelDownload';
import {meaningSearch} from '../../services/meaningSearch';
import {searchModelManager} from '../../services/modelManager';
import {formatMegabytes} from '../../utils/appChrome';
import {t} from '../../utils/i18n';
import {DownloadProgress} from './DownloadProgress';

/** Download, state and removal of the small model that finds records by meaning. */
export function SearchModelCard({canDelete = false}: {canDelete?: boolean}) {
  const model = useModelDownload(searchModelManager);
  const [started, setStarted] = useState<'starting' | 'ready' | 'failed'>('starting');
  const {isDownloaded} = model;

  // The model first reads each record. Search by words answers until then.
  useEffect(() => {
    if (!isDownloaded) return;
    let mounted = true;
    setStarted('starting');
    meaningSearch.prepare().then(ready => {
      if (mounted) setStarted(ready ? 'ready' : 'failed');
    });
    return () => {
      mounted = false;
    };
  }, [isDownloaded]);

  if (!searchModelManager) return null;

  // The person can leave this screen before the download ends.
  const download = async () => {
    await model.startDownload();
    meaningSearch.prepare();
  };

  const remove = async () => {
    await meaningSearch.release();
    await model.deleteModel();
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t('searchModel.title', 'Ask in your own words')}</Text>
      <Text style={styles.detail}>
        {t(
          'searchModel.detail',
          'A small search model finds the right record when your words differ from it. It does not write answers.',
        )}
      </Text>
      {isDownloaded && started !== 'ready' ? (
        <Text style={styles.state} accessibilityLiveRegion="polite">
          {started === 'starting'
            ? t(
                'searchModel.starting',
                'Getting the search model ready. You can ask questions now.',
              )
            : t(
                'searchModel.failed',
                'The search model did not start. The app still searches by the words of your question.',
              )}
        </Text>
      ) : (
        <DownloadProgress
          progress={model.progress}
          isDownloading={model.isDownloading}
          isDownloaded={isDownloaded}
          modelSizeMB={model.modelSizeMB}
          startDownload={download}
          downloadLabel={`${t('searchModel.download', 'Download')} (${formatMegabytes(
            model.modelSizeMB,
          )})`}
          readyLabel={t('searchModel.ready', 'Search model ready')}
        />
      )}
      {canDelete && isDownloaded && (
        <TouchableOpacity
          style={styles.remove}
          onPress={remove}
          accessibilityRole="button"
          accessibilityLabel={t('searchModel.delete', 'Delete search model')}>
          <Text style={styles.removeText}>{t('searchModel.delete', 'Delete search model')}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    padding: SPACING.lg,
    marginBottom: SPACING.md,
  },
  title: {...TYPOGRAPHY.title, color: COLORS.text, marginTop: SPACING.xs},
  detail: {...TYPOGRAPHY.bodySmall, color: COLORS.textSecondary, marginTop: SPACING.xs},
  state: {...TYPOGRAPHY.bodySmall, color: COLORS.text, marginVertical: SPACING.lg},
  remove: {minHeight: 44, alignItems: 'center', justifyContent: 'center'},
  removeText: {...TYPOGRAPHY.body, color: COLORS.error, fontWeight: '600'},
});
