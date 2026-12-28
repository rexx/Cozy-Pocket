import { expect, test, vi } from 'vitest';
import { checkResetWarning } from '../services/resetWarning';

const active = () => true;

test.each([0, 4])('stable count %i requires explicit confirmation', async (count) => {
  const read = vi.fn(async () => count);
  const confirm = vi.fn(async () => true);
  expect(await checkResetWarning(read, confirm, active)).toBe('confirmed');
  expect(read).toHaveBeenCalledTimes(2);
  const [message] = confirm.mock.calls[0];
  expect(message).toContain('網址與權杖');
  expect(message.includes('尚未同步')).toBe(count > 0);
  if (count) expect(message).toContain(`${count} 筆`);
});

test.each([[0, 1], [3, 2]])('count change from %i to %i stops reset', async (before, after) => {
  const read = vi.fn().mockResolvedValueOnce(before).mockResolvedValueOnce(after);
  expect(await checkResetWarning(read, async () => true, active)).toBe('changed');
});

test('cancel skips the second read', async () => {
  const read = vi.fn(async () => 1);
  expect(await checkResetWarning(read, async () => false, active)).toBe('cancelled');
  expect(read).toHaveBeenCalledTimes(1);
});

test.each([1, 2])('read failure on attempt %i propagates', async (attempt) => {
  const read = vi.fn();
  if (attempt === 2) read.mockResolvedValueOnce(0);
  read.mockRejectedValueOnce(new Error('read failed'));
  const confirm = vi.fn(async () => true);
  await expect(checkResetWarning(read, confirm, active)).rejects.toThrow('read failed');
  expect(confirm).toHaveBeenCalledTimes(attempt - 1);
});

test.each([1, 2, 3])('leaving during async step %i cancels reset', async (step) => {
  let current = 0;
  const read = vi.fn(async () => { current++; return 1; });
  const confirm = vi.fn(async () => { current++; return true; });
  expect(await checkResetWarning(read, confirm, () => current < step)).toBe('cancelled');
  expect(current).toBe(step);
});
