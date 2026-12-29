// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useManagementPreview } from '../components/settings/useManagementPreview';

const reviewed = amount => ({
  oldMerchant: 'Multi', newMerchant: 'New', affectedCount: 1,
  snapshot: new Map([['id', { amount }]]),
});

let root, controls;
function Harness({ summaries }) {
  controls = useManagementPreview(summaries, false, 'Multi', 'New', () => {});
  return null;
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Harness summaries={[]} />));
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

it('passes the original snapshot to the atomic guard when displayed terms are unchanged', async () => {
  const original = reviewed(10);
  const commit = vi.fn();
  await act(() => controls.run('replacement', async () => original));
  await act(() => controls.run('confirm', async () => reviewed(999), commit));
  expect(commit.mock.calls[0][0]).toBe(original);
});

it('ignores a pending confirmation after a transaction refresh', async () => {
  const original = reviewed(10);
  const commit = vi.fn();
  await act(() => controls.run('replacement', async () => original));
  const deferred = Promise.withResolvers();
  let confirmation;
  act(() => { confirmation = controls.run('confirm', () => deferred.promise, commit); });
  await act(async () => root.render(<Harness summaries={[]} />));
  await act(async () => {
    deferred.resolve(original);
    await confirmation;
  });
  expect(commit).not.toHaveBeenCalled();
  expect(controls.preview).toBeNull();
});
