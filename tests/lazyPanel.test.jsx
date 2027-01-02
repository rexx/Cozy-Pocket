// @vitest-environment jsdom
import React, { act, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import LazyPanel from '../components/LazyPanel';

let root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

test.each([false, true])('pending panel renders accessible spinner and original close callback (overlay=%s)', async (overlay) => {
  const Waiting = lazy(() => new Promise(() => {}));
  const onClose = vi.fn();
  await act(async () => root.render(<LazyPanel overlay={overlay} onClose={onClose}><Waiting /></LazyPanel>));
  const status = document.querySelector('[role="status"]');
  expect(status.textContent).toBe('載入中…');
  expect(status.querySelector('svg').getAttribute('width')).toBe('96');
  expect(status.querySelector('svg').getAttribute('stroke-width')).toBe('1');
  expect(status.querySelector('svg').classList.contains('motion-safe:animate-spin')).toBe(true);
  const button = document.querySelector('button[aria-label="返回"]');
  expect(button.textContent).toBe('');
  await act(async () => button.click());
  expect(onClose).toHaveBeenCalledOnce();
});

test('search keeps its existing header and dismisses fallback when chunk becomes ready', async () => {
  let resolve;
  const Waiting = lazy(() => new Promise(r => { resolve = r; }));
  await act(async () => root.render(<LazyPanel onClose={vi.fn()} showBack={false}><Waiting /></LazyPanel>));
  expect(document.querySelector('button')).toBeNull();
  expect(document.querySelector('[role="status"]')).not.toBeNull();
  await act(async () => resolve({ default: () => <p>搜尋結果</p> }));
  expect(document.querySelector('[role="status"]')).toBeNull();
  expect(document.body.textContent).toBe('搜尋結果');
});

test('load failure preserves error and back action, not spinner', async () => {
  const onClose = vi.fn();
  const Failed = lazy(() => Promise.reject(new Error('chunk missing')));
  const silence = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await act(async () => root.render(<LazyPanel onClose={onClose}><Failed /></LazyPanel>));
    expect(document.querySelector('[role="alert"]').textContent).toContain('無法載入畫面');
    expect(document.querySelector('[role="status"]')).toBeNull();
    await act(async () => document.querySelector('button[aria-label="返回"]').click());
    expect(onClose).toHaveBeenCalledOnce();
  } finally {
    silence.mockRestore();
  }
});
