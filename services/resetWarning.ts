// Counts are snapshots. This check neither locks writes nor verifies a cloud backup.
export const checkResetWarning = async (
  count: () => Promise<number>,
  confirm: (message: string) => Promise<boolean>,
  isActive: () => boolean,
): Promise<'confirmed' | 'cancelled' | 'changed'> => {
  const before = await count();
  if (!isActive()) return 'cancelled';

  const warning = before > 0 ? `其中 ${before} 筆交易尚未同步，清除後將永久遺失。` : '';
  const confirmed = await confirm(
    `這會清除所有本機資料，且無法復原。${warning}同步設定（網址與權杖）也會清除，需重新設定才能從雲端還原。`,
  );
  if (!confirmed || !isActive()) return 'cancelled';

  const after = await count();
  if (!isActive()) return 'cancelled';
  return after === before ? 'confirmed' : 'changed';
};
