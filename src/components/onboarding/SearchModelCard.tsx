import React from 'react';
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
  if (!searchModelManager) return null;

  const download = async () => {
    await model.startDownload();
    // Works in the background. Search by words answers until it is ready.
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
      <DownloadProgress
        progress={model.progress}
        isDownloading={model.isDownloading}
        isDownloaded={model.isDownloaded}
        modelSizeMB={model.modelSizeMB}
        startDownload={download}
        downloadLabel={`${t('searchModel.download', 'Download')} (${formatMegabytes(
          model.modelSizeMB,
        )})`}
        readyLabel={t('searchModel.ready', 'Search model ready')}
      />
      {canDelete && model.isDownloaded && (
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
  remove: {minHeight: 44, alignItems: 'center', justifyContent: 'center'},
  removeText: {...TYPOGRAPHY.body, color: COLORS.error, fontWeight: '600'},
});
