import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { matchesReviewedPreview, type ManagementPreview } from '../../services/managementFilters';
import { idleStatus, type SettingsStatus } from './settingsStatus';

type Intent = 'replacement' | 'removal' | 'confirm';

// App memoizes both summary lists by the full transactions array. A new
// snapshot invalidates even a same-count preview (the affected IDs may differ).
export function useManagementPreview<T extends ManagementPreview>(
  summaries: readonly unknown[],
  submitting: boolean,
  selection: string,
  input: string,
  setStatus: (status: SettingsStatus) => void,
) {
  const [preview, setPreview] = useState<T | null>(null);
  const [loading, setLoading] = useState<Intent | null>(null);
  const generation = useRef(0);

  const clear = useCallback(() => {
    generation.current++;
    setPreview(null);
    setLoading(null);
  }, []);

  useLayoutEffect(() => {
    // Keep the disabled progress button while an accepted write syncs.
    setLoading(null);
    if (!submitting) setPreview(null);
    return () => { generation.current++; };
  }, [summaries, selection, input, submitting]);

  const run = async (intent: Intent, read: () => Promise<T>, commit?: (reviewed: T) => Promise<void>) => {
    const request = ++generation.current;
    setLoading(intent);
    setStatus(idleStatus);
    if (intent !== 'confirm') setPreview(null);
    try {
      const next = await read();
      if (request !== generation.current) return;
      if (intent === 'confirm') {
        if (!commit || !preview || !matchesReviewedPreview(preview, next)) {
          setPreview(null);
          setStatus({ type: 'warning', message: '交易已變更，請重新預覽。' });
          return;
        }
        // Recheck the displayed terms, but keep the original snapshot for
        // the atomic IndexedDB comparison, even if counts still match.
        await commit(preview);
      } else if (next.affectedCount === 0) {
        setStatus({ type: 'warning', message: '預覽結果為 0 筆，無法執行' });
      } else {
        setPreview(next);
      }
    } catch (err) {
      if (request !== generation.current) return;
      setPreview(null);
      setStatus({ type: 'error', message: err instanceof Error ? err.message : '預覽失敗，請重試。' });
    } finally {
      if (request === generation.current) setLoading(null);
    }
  };

  return { preview, loading, run, clear };
}
