// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useTransactionModal } from '../useTransactionModal';

const item = Object.freeze({ id: 'fixture', name: 'Tea', amount: -25, syncStatus: 'pending', version: 2 });
let root, modal;

function Probe({ rows }) {
  modal = useTransactionModal(rows);
  return null;
}

function render(rows) {
  act(() => root.render(<Probe rows={rows} />));
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  root = createRoot(document.createElement('div'));
  render([item]);
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('reopens only the last copy after its own 30 ms delay without identity or sync fields', () => {
  act(() => modal.handleDuplicateItem(item));
  act(() => vi.advanceTimersByTime(15));
  act(() => modal.handleDuplicateItem({ ...item, name: 'Coffee' }));
  act(() => vi.advanceTimersByTime(29));
  expect(modal.isModalOpen).toBe(false);
  act(() => vi.advanceTimersByTime(1));
  expect(modal.isModalOpen).toBe(true);
  expect(modal.modalInstanceKey).toBe(1);
  expect(modal.prefilledTransaction).toMatchObject({ name: 'Coffee', amount: -25 });
  for (const key of ['id', 'syncStatus', 'version']) {
    expect(modal.prefilledTransaction).not.toHaveProperty(key);
  }
  act(() => modal.closeTransactionModal());
  expect(modal.isModalOpen).toBe(false);
  expect(modal.prefilledTransaction).toBeNull();
});

it('lets add and edit supersede a pending copy and clears the timer on unmount', () => {
  for (const editing of [false, true]) {
    act(() => modal.handleDuplicateItem(item));
    act(() => editing ? modal.handleEditItem(item) : modal.openNewTransactionModal());
    act(() => vi.advanceTimersByTime(30));
    expect(modal.prefilledTransaction).toBeNull();
    expect(modal.editingTransaction).toBe(editing ? item : null);
  }
  const count = vi.getTimerCount();
  act(() => modal.handleDuplicateItem(item));
  expect(vi.getTimerCount()).toBe(count + 1);
  act(() => root.render(null));
  expect(vi.getTimerCount()).toBe(count);
});

it('refreshes sync metadata without replacing the edit snapshot', () => {
  act(() => modal.handleEditItem(item));
  render([{ ...item, syncStatus: 'error', lastSyncError: 'offline' }]);
  expect(modal.editingTransactionSyncInfo).toMatchObject({ exists: true, syncStatus: 'error', lastSyncError: 'offline' });
  expect(modal.editingTransaction).toBe(item);
  render([]);
  expect(modal.editingTransactionSyncInfo.exists).toBe(false);
  act(() => modal.closeTransactionModal());
  expect(modal.editingTransactionSyncInfo).toBeNull();
});
