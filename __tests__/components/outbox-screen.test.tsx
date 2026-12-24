jest.mock('../../src/services/offlineQueue', () => ({
  offlineQueue: {
    getQueue: () => [],
    subscribe: () => () => {},
    retry: jest.fn(),
    remove: jest.fn(),
    processQueue: jest.fn(),
  },
}));

const mockInsets = {top: 24, bottom: 48, left: 0, right: 0};
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => mockInsets}));

import React from 'react';
import {FlatList, StyleSheet} from 'react-native';
import {act, create} from 'react-test-renderer';
import {getOutboxView, OutboxScreen} from '../../src/screens/OutboxScreen';

test('the system buttons do not cover the last request', () => {
  let tree: ReturnType<typeof create>;
  act(() => {
    tree = create(<OutboxScreen />);
  });
  const list = StyleSheet.flatten(tree!.root.findByType(FlatList).props.contentContainerStyle);
  expect(list.paddingBottom).toBe(list.padding + 48);
  act(() => tree.unmount());
});

test('keeps failed and pending actions visible', () => {
  const view = getOutboxView([
    {
      id: 'done',
      type: 'tool_call',
      query: 'Done',
      createdAt: 1,
      completedAt: 2,
      status: 'completed',
      retryCount: 0,
      chatMessageId: 'chat-1',
    },
    {
      id: 'failed',
      type: 'tool_call',
      query: 'Failed',
      createdAt: 3,
      status: 'failed',
      retryCount: 1,
      chatMessageId: 'chat-2',
    },
  ]);

  expect(view.title).toBe('Outbox');
  expect(view.records.map(record => record.id)).toEqual(['failed', 'done']);
});
