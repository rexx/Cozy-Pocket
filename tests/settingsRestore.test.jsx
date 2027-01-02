// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import ImportExportSection from '../components/settings/ImportExportSection';
import PullReportsPage from '../components/PullReportsPage';
import { confirmAction } from '../services/dialogService';
import { db } from '../db';

vi.mock('../services/dialogService', () => ({ confirmAction: vi.fn() }));
vi.mock('../db', () => ({ db: {
  transaction: (_mode, _tables, run) => run(),
  settings: { bulkGet: async () => [], bulkPut: vi.fn() },
} }));

let root, input;
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root.render(<ImportExportSection />));
  input = document.querySelector('input[accept*="json"]');
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const data = key => JSON.stringify({ schemaVersion: 1, settings: [{ key, value: 'fixture' }] });
const choose = (name, text) => act(async () => {
  Object.defineProperty(input, 'files', { configurable: true, value: name ? [{ name, text }] : [] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
});
const restore = () => act(async () => {
  [...document.querySelectorAll('button')].find(b => b.textContent.includes('還原設定')).click();
});

test.each([true, false])('late A completion (success=%s) cannot replace B or unlock confirmation', async success => {
  const a = Promise.withResolvers();
  await choose('A.json', () => a.promise);
  await choose('B.json', async () => data('B'));
  await act(async () => success ? a.resolve(data('geminiApiKey')) : a.reject(new Error('late')));
  expect(document.body.textContent).toContain('B.json');
  expect(document.body.textContent).not.toContain('late');
  expect(document.body.textContent).toContain('Gemini API key：未包含');
  const confirm = Promise.withResolvers();
  confirmAction.mockReturnValueOnce(confirm.promise).mockResolvedValueOnce(false);
  await restore();
  expect(input.disabled).toBe(true);
  await choose('C.json', async () => data('C'));
  await act(async () => confirm.resolve(true));
  expect(db.settings.bulkPut).toHaveBeenCalledWith([{ key: 'B', value: 'fixture' }]);
});

test('a failed latest read or cleared selection never shows an older preview', async () => {
  for (const name of ['broken.json', '']) {
    const a = Promise.withResolvers();
    await choose('A.json', () => a.promise);
    await choose(name, async () => { throw new Error('read failed'); });
    await act(async () => a.resolve(data('A')));
    expect(document.body.textContent).not.toContain('設定項目：');
    if (name) expect(document.body.textContent).toContain('read failed');
  }
});

test('leaving the page cancels an outstanding confirmation', async () => {
  const confirm = Promise.withResolvers();
  confirmAction.mockReturnValueOnce(confirm.promise);
  await choose('A.json', async () => data('A'));
  await restore();
  await act(async () => root.render(<PullReportsPage transactions={[]} reports={[{ id: 'demo', createdAt: 12345 }]} pullYearOptions={[]} />));
  expect(document.body.textContent).toContain('略過 1 筆');
  await act(async () => confirm.resolve(true));
  expect(db.settings.bulkPut).not.toHaveBeenCalled();
});

test('a stale finally cannot hide the newer read in progress', async () => {
  const a = Promise.withResolvers();
  const b = Promise.withResolvers();
  await choose('A.json', () => a.promise);
  await choose('B.json', () => b.promise);
  await act(async () => a.resolve(data('A')));
  expect(document.body.textContent).toContain('解析檔案中');
  expect(document.body.textContent).not.toContain('設定項目：');
  await act(async () => b.resolve(data('B')));
  expect(document.body.textContent).toContain('還原預覽');
});
