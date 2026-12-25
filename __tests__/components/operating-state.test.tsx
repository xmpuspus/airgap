import {getOperatingStateView} from '../../src/components/common/OperatingState';

test('reports demo as a local no-network mode', () => {
  expect(getOperatingStateView({mode: 'demo', isOnline: false})).toEqual({
    label: 'Demo',
    detail: 'Answers show the built-in records as written. No network or model download.',
    tone: 'neutral',
  });
});

test('names the date of the last review in a demo that sets one', () => {
  const view = getOperatingStateView({
    mode: 'demo',
    isOnline: false,
    recordsDate: '2026-12-25',
  });
  expect(view.detail).toBe(
    'Answers use records reviewed on 25 December 2026. They can be out of date.',
  );
});

test('says when the on-device model is not loaded yet', () => {
  expect(getOperatingStateView({mode: 'offline-only', isOnline: true, localReady: false})).toEqual({
    label: 'Local',
    detail: 'Local knowledge is ready. The on-device model is not loaded.',
    tone: 'neutral',
  });
  expect(getOperatingStateView({mode: 'offline-only', isOnline: true, localReady: true})).toEqual({
    label: 'Local',
    detail: 'Answers use local knowledge and the on-device model.',
    tone: 'ready',
  });
});

test('says that answers are records when no model rewords them', () => {
  const view = (isOnline: boolean) =>
    getOperatingStateView({
      mode: 'prefer-online',
      isOnline,
      cloudReady: isOnline,
      showsRecords: true,
    });
  expect(view(true)).toEqual({
    label: 'Local',
    detail: 'Answers show the approved records as written.',
    tone: 'ready',
  });
  expect(view(false)).toEqual({
    label: 'Offline',
    detail: 'Answers still work. Online requests wait in Outbox.',
    tone: 'warning',
  });
});

test('names the ready system provider without implying cloud use', () => {
  expect(
    getOperatingStateView({
      mode: 'prefer-offline',
      isOnline: false,
      systemProviderName: 'Apple on-device model',
    }),
  ).toEqual({
    label: 'On device',
    detail: 'Apple on-device model is ready. Answers stay on this device.',
    tone: 'ready',
  });
});
