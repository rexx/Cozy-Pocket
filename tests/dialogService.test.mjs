import { expect, test, vi } from 'vitest';
import { confirmAction } from '../services/dialogService';

const fire = vi.hoisted(() => vi.fn());
vi.mock('sweetalert2', () => ({ default: { fire } }));

test('leaving while the dialog module loads prevents opening it', async () => {
  let active = true;
  const pending = confirmAction({ title: 'Reset', isActive: () => active });
  active = false;
  expect(await pending).toBe(false);
  expect(fire).not.toHaveBeenCalled();
});

test('active and unguarded dialogs retain confirmation and cancellation', async () => {
  fire.mockResolvedValueOnce({ isConfirmed: true }).mockResolvedValueOnce({ isConfirmed: false });
  expect(await confirmAction({ title: 'Reset', isActive: () => true })).toBe(true);
  expect(await confirmAction({ title: 'Sample' })).toBe(false);
  expect(fire).toHaveBeenCalledTimes(2);
});
