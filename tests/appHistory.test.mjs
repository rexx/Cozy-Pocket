import { afterEach, describe, expect, it, vi } from 'vitest';
import { canGoBackInApp, readAppHistory, watchLegacyBack } from '../appHistory';

it.each(['settings-danger', 'settings-sync', 'settings-merchant-detail'])(
  'restores %s even without a sync return target',
  (view) => expect(readAppHistory({ view })).toEqual({ view, syncReturnView: 'home' }),
);

it('keeps the settings return target on sync reload', () => {
  const state = { view: 'sync', syncReturnView: 'settings' };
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

describe('legacy settings Back with only forward entries', () => {
  afterEach(() => vi.useRealTimers());

  it('falls back once when Back silently leaves the child in place', () => {
    vi.useFakeTimers();
    const fallback = vi.fn();
    watchLegacyBack({ state: child }, fallback);
    expect(fallback).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it('does not override a popstate or a newer entry with the same view', () => {
    vi.useFakeTimers();
    const fallback = vi.fn();
    const history = { state: child };
    const cancel = watchLegacyBack(history, fallback);
    cancel();
    vi.runAllTimers();
    expect(fallback).not.toHaveBeenCalled();
    watchLegacyBack(history, fallback);
    history.state = { ...child };
    vi.runAllTimers();
    expect(fallback).not.toHaveBeenCalled();
  });
});
