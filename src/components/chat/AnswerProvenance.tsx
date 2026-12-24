import React from 'react';
import {View, Text, StyleSheet} from 'react-native';
import {SPACING, RADIUS, TYPOGRAPHY} from '../../constants/theme';
import {getProvenanceView, type ProvenanceInput} from './provenanceView';

export {getProvenanceView} from './provenanceView';

export function AnswerProvenance(props: ProvenanceInput) {
  const view = getProvenanceView(props);
  return (
    <View style={styles.rail} accessibilityLabel="Answer source">
      <View style={styles.marker} />
      <View style={styles.content}>
        <Text style={styles.source}>{view.sourceLabel}</Text>
        {view.factLabel && <Text style={styles.fact}>{view.factLabel}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rail: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginTop: SPACING.sm,
    backgroundColor: '#E8F4F7',
    borderRadius: RADIUS.sm,
    overflow: 'hidden',
  },
  marker: {width: 4, backgroundColor: '#0E7490'},
  content: {flexShrink: 1, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm},
  source: {...TYPOGRAPHY.caption, color: '#0B1F33', fontWeight: '700'},
  fact: {...TYPOGRAPHY.micro, color: '#0B1F33', marginTop: 2},
});
