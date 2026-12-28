import { test, expect } from 'vitest';
import { testSheetConfig } from '../channel';

test('only canonical test GAS exec URLs with a token are accepted', () => {
  const url = 'https://script.google.com/macros/s/Synthetic_id-12/exec';
  expect(testSheetConfig(url, ' dummy ')).toEqual({ apiUrl: url, token: 'dummy' });
  expect(() => testSheetConfig(url, ' ')).toThrow();
  for (const bad of [
    url.replace('https:', 'http:'), url.replace('script.', 'user@script.'),
    url.replace('.com', '.com:443'), url.replace('.com', '.com.invalid'),
    url.replace('exec', 'dev'), url.replace('/s/', '/s/../s/'),
    url + '?redirect=1', url + '#fragment', url + '/', url.replace('_', '%2F'),
  ]) expect(() => testSheetConfig(bad, 'fixture')).toThrow();
});
