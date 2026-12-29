import { useEffect, useState } from 'react';
import { liveQuery } from 'dexie';
import { db } from '../db';
import { BOOK, accessError, type Book } from '../services/recurringService';
import { dayInZone } from '../services/recurringSnapshot';
import { localDay, pending } from '../services/recurrence';

export function useRecurringBook() {
  const [data, setData] = useState<{ book?: Book; today: string; error: string; count: number }>();
  useEffect(() => {
    let current: Book | undefined;
    let loaded = false;
    const refresh = () => {
      try {
        if (!loaded) return;
        const today = current?.link?.reader ? dayInZone(current.zone) : localDay();
        const error = current?.link?.reader || current?.retired ? '' : accessError(current);
        const count = error || current?.retired ? 0 : current?.rules.reduce((n, r) => n + pending(r, current!.receipts, today).length, 0) ?? 0;
        setData({ book: current, today, error, count });
      } catch {
        setData({ today: '', error: '無法驗證本機紀錄，請重新載入', count: 0 });
      }
    };
    let timer: number | undefined;
    const sub = liveQuery(() => db.settings.get(BOOK)).subscribe({
      next(row) {
        current = row?.value;
        loaded = true;
        window.clearInterval(timer);
        if (current && !current.retired) timer = window.setInterval(refresh, 60000);
        refresh();
      },
      error() { loaded = false; setData({ today: '', error: '讀取失敗，請重新載入', count: 0 }); },
    });
    window.addEventListener('storage', refresh);
    window.addEventListener('cozy:check-owner', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      sub.unsubscribe();
      window.clearInterval(timer);
      window.removeEventListener('storage', refresh);
      window.removeEventListener('cozy:check-owner', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return data;
}
