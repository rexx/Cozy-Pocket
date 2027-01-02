import { expect, it } from 'vitest';
import { canGoBackInApp, readAppHistory } from '../appHistory';

it.each(['settings-danger', 'settings-sync', 'settings-sync-connection', 'settings-merchant-detail'])(
  'restores %s even without a sync return target',
  (view) => expect(readAppHistory({ view })).toEqual({ view, syncReturnView: 'home' }),
);

it.each(['settings', 'settings-sync', 'settings-sync-connection'])('keeps the %s return target on sync reload', syncReturnView => {
  const state = { view: 'sync', syncReturnView };
  expect(readAppHistory(state)).toEqual(state);
});

it('starts at home without a history entry', () => {
  expect(readAppHistory(null)).toEqual({ view: 'home', syncReturnView: 'home' });
});

const child = { view: 'settings-danger', previousAppEntry: 'overview' };
const navigation = (index) => ({
  currentEntry: { index, key: 'child' },
  entries: () => [{ key: 'overview' }, { key: 'child' }],
});

it('only traverses to the recorded app parent', () => {
  expect(canGoBackInApp(child, 2, navigation(1))).toBe(true);
  expect(canGoBackInApp({ view: child.view }, 2, navigation(1))).toBe(false);
  expect(canGoBackInApp({ ...child, previousAppEntry: 'other' }, 2, navigation(1))).toBe(false);
});

it('falls back after a history reset or with only forward entries', () => {
  expect(canGoBackInApp(child, 1, navigation(1))).toBe(false);
  expect(canGoBackInApp(child, 2, navigation(0))).toBe(false);
});

it('requires an app marker and another entry without the Navigation API', () => {
  expect(canGoBackInApp({ view: child.view }, 2)).toBe(false);
  expect(canGoBackInApp({ ...child, previousAppEntry: true }, 2)).toBe(true);
  expect(canGoBackInApp(child, 1)).toBe(false);
});
