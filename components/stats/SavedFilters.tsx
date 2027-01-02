import React, { useEffect, useState } from 'react';
import { hasConditions, savedFilters, updateFilters, type SavedFilter, type StatsFilter } from '../../services/savedFilterService';

interface Props {
  current: StatsFilter;
  categoryName: (id: string) => string;
  apply: (filter: StatsFilter) => void;
}

export function SavedFilters({ current, categoryName, apply }: Props) {
  const [rows, setRows] = useState<SavedFilter[]>([]);
  const [editing, setEditing] = useState<SavedFilter | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const subscription = savedFilters.subscribe({
      next: setRows,
      error: () => setError('無法讀取常用篩選'),
    });
    return () => subscription.unsubscribe();
  }, []);

  const edit = (row: SavedFilter | null) => {
    setEditing(row);
    setName(row?.name ?? '');
  };

  const target = editing ?? current;
  const fallback = [target.tags.join(' '), target.categories.map(categoryName).join('、'), target.payment]
    .filter(Boolean).join(' · ');

  async function write(change: (items: SavedFilter[]) => SavedFilter[]) {
    setBusy(true);
    setError('');
    try {
      await updateFilters(change);
      edit(null);
    } catch {
      setError('無法儲存常用篩選，請重試');
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const label = name.trim() || fallback;
    if (editing) {
      void write(items => items.map(item => item.id === editing.id ? { ...item, name: label } : item));
    } else {
      void write(items => [...items, { ...current, id: crypto.randomUUID(), name: label }]);
    }
  }

  return (
    <fieldset disabled={busy} className="min-w-0 space-y-2 text-xs font-bold text-label">
      <legend className="text-caption">常用篩選</legend>
      <div className="flex items-center gap-2">
        <input aria-label="篩選名稱" value={name} onChange={event => setName(event.target.value)}
          className="min-w-0 flex-1 rounded-xl bg-tint/5 px-2 py-1 text-base"
          placeholder={fallback || '名稱（選填）'} />
        <button type="button" className="py-2 text-link disabled:opacity-40"
          disabled={!hasConditions(target)} onClick={save}>{editing ? '確認改名' : '儲存目前'}</button>
        {editing && <button type="button" onClick={() => edit(null)}>取消</button>}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="max-h-36 overflow-y-auto">
        {rows.map(row => (
          <div key={row.id} className="flex items-center gap-3">
            <button type="button" className="min-w-0 flex-1 break-all py-2 text-left text-link"
              onClick={() => apply(row)}>{row.name}</button>
            <button type="button" className="py-2" onClick={() => edit(row)}>改名</button>
            <button type="button" className="py-2 text-rose-300 light:text-negative" onClick={() => {
              if (window.confirm(`刪除常用篩選「${row.name}」？`)) {
                void write(items => items.filter(item => item.id !== row.id));
              }
            }}>刪除</button>
          </div>
        ))}
      </div>
    </fieldset>
  );
}
