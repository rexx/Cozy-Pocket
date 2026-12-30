import { liveQuery } from 'dexie';
import { db } from '../db';
import type { PaymentMethod } from '../types';
import { normalizeTag } from './tagService';

export interface StatsFilter {
  tags: string[];
  categories: string[];
  payment: PaymentMethod | '';
}

export interface SavedFilter extends StatsFilter {
  id: string;
  name: string;
}

const key = 'statsSavedFilters';
const payments: StatsFilter['payment'][] = ['', '現金', '信用卡', '電子支付', '轉帳'];

export const hasConditions = (filter: StatsFilter) =>
  Boolean(filter.tags.length || filter.categories.length || filter.payment);

export const available = (filter: StatsFilter, tags: string[], categories: string[], methods: PaymentMethod[]) =>
  filter.tags.every(tag => tags.includes(tag))
  && filter.categories.every(id => categories.includes(id))
  && (!filter.payment || methods.includes(filter.payment));

const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && new Set(value).size === value.length
  && Array.from(value).every(item => typeof item === 'string');

function valid(value: unknown): value is SavedFilter {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<SavedFilter>;
  return Object.keys(row).length === 5
    && typeof row.id === 'string' && Boolean(row.id.trim())
    && typeof row.name === 'string' && Boolean(row.name.trim())
    && strings(row.tags) && row.tags.every(tag => tag && normalizeTag(tag) === tag && !/\s/.test(tag))
    && strings(row.categories) && typeof row.payment === 'string' && payments.includes(row.payment)
    && hasConditions({ tags: row.tags, categories: row.categories, payment: row.payment });
}

// Never repair a broken combination by dropping individual conditions.
export function parseFilters(raw: unknown): SavedFilter[] {
  const seen = new Set<string>();
  if (!Array.isArray(raw)) return [];
  return raw.filter(valid).filter(row => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
}

const read = async () => parseFilters((await db.settings.get(key))?.value);
export const savedFilters = liveQuery(read);

export function updateFilters(change: (rows: SavedFilter[]) => SavedFilter[]) {
  return db.transaction('rw', db.settings, async () => {
    const rows = change(await read());
    if (parseFilters(rows).length !== rows.length) throw new Error('Invalid stats filter');
    await db.settings.put({ key, value: rows });
  });
}
