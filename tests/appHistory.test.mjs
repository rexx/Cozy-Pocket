import { expect, it } from 'vitest';
import { readAppHistory } from '../appHistory';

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
