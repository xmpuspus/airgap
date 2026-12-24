import React from 'react';
import {act, create, type ReactTestRenderer} from 'react-test-renderer';
import {ActionReceipt, getActionReceiptView} from '../../src/components/chat/ActionReceipt';
import type {QueueRecord} from '../../src/services/actionQueueTypes';

const waiting: QueueRecord = {
  id: 'queue-9',
  type: 'tool_call',
  toolName: 'createTicket',
  query: 'Create a ticket',
  createdAt: 1,
  status: 'pending',
  retryCount: 0,
  chatMessageId: 'chat-9',
};

function buttons(props: React.ComponentProps<typeof ActionReceipt>) {
  let tree: ReactTestRenderer;
  act(() => {
    tree = create(<ActionReceipt {...props} />);
  });
  const found = tree!.root.findAll(node => typeof node.props.onPress === 'function');
  return new Map(found.map(node => [node.props.accessibilityLabel, node.props.onPress]));
}

test('a person can remove a request that still waits', () => {
  const onRemove = jest.fn();
  const shown = buttons({record: waiting, onRemove});
  expect([...shown.keys()]).toEqual(['Remove action']);
  shown.get('Remove action')();
  expect(onRemove).toHaveBeenCalledWith('queue-9');
  // A failed request also offers a second try.
  const failed = buttons({record: {...waiting, status: 'failed'}, onRemove});
  expect([...failed.keys()]).toEqual(['Retry action', 'Remove action']);
});

test('a request that is on its way has no button', () => {
  expect(buttons({record: {...waiting, status: 'processing'}, onRemove: jest.fn()}).size).toBe(0);
});

test('shows a failed action with retry and remove controls', () => {
  expect(
    getActionReceiptView({
      id: 'queue-1',
      type: 'tool_call',
      toolName: 'create_ticket',
      query: 'Create a ticket',
      createdAt: 1,
      status: 'failed',
      retryCount: 1,
      errorCode: 'backend_error',
      chatMessageId: 'chat-1',
    }),
  ).toEqual({
    title: 'Create ticket',
    statusLabel: 'Failed',
    detail: 'The service did not accept this action.',
    actions: ['Retry', 'Remove'],
  });
});

test('says that an unconfirmed request of an older version was not sent', () => {
  const record: QueueRecord = {...waiting, status: 'failed', errorCode: 'not_confirmed'};
  expect(getActionReceiptView(record)).toEqual({
    title: 'Open a support ticket',
    statusLabel: 'Not sent',
    detail: 'An earlier version of the app saved this request. Tap Retry to send it.',
    actions: ['Retry', 'Remove'],
  });
});

test('titles a configured tool with its label', () => {
  expect(
    getActionReceiptView({
      id: 'queue-2',
      type: 'tool_call',
      toolName: 'createTicket',
      query: 'Create a ticket',
      createdAt: 1,
      status: 'pending',
      retryCount: 0,
      chatMessageId: 'chat-2',
    }).title,
  ).toBe('Open a support ticket');
});

test('titles a configured action with its label', () => {
  expect(
    getActionReceiptView({
      id: 'queue-3',
      type: 'balance_check',
      query: 'What is my balance',
      createdAt: 1,
      status: 'pending',
      retryCount: 0,
      chatMessageId: 'chat-3',
    }).title,
  ).toBe('Check account balance');
});

test('turns an unknown camelCase id into words', () => {
  expect(
    getActionReceiptView({
      id: 'queue-4',
      type: 'tool_call',
      toolName: 'lookupParcelStatus',
      query: 'Where is my parcel',
      createdAt: 1,
      status: 'pending',
      retryCount: 0,
      chatMessageId: 'chat-4',
    }).title,
  ).toBe('Lookup parcel status');
});
