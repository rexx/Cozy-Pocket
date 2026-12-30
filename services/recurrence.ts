import type { TransactionType } from '../types';

export interface Template {
  name: string;
  type: TransactionType;
  amount: number;
  categoryId: string;
  currency: string;
  paymentMethod: string;
  start: string;
  end: string;
  frequency: 'week' | 'month';
  interval: number;
}

export interface Rule extends Template {
  id: string;
  enabled: boolean;
  since: string;
}

export type Receipts = Record<string, string>;
export const occurrence = (id: string, day: string) => id + '/' + day;
export const localDay = (date = new Date()) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(x => String(x).padStart(2, '0')).join('-');

export const validDay = (day: string) => {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day < '1970-01-02') return false;
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(day);
};

export function validSchedule(t: Template) {
  return validDay(t.start) && (!t.end || (validDay(t.end) && t.end >= t.start))
    && ['week', 'month'].includes(t.frequency)
    && Number.isInteger(t.interval) && t.interval > 0 && t.interval <= 120;
}

// UTC arithmetic on calendar labels only. Always clamp from the original day.
export function dates(t: Template, from: string, through: string, limit = Infinity) {
  const result: string[] = [];
  if (!validSchedule(t) || !validDay(from) || !validDay(through)) return result;
  const [year, month, day] = t.start.split('-').map(Number);
  const [fy, fm] = from.split('-').map(Number);
  const weeks = t.frequency === 'week';
  const span = weeks ? (Date.parse(from) - Date.parse(t.start)) / 604800000
    : (fy - year) * 12 + fm - month;
  for (let i = Math.max(0, Math.floor(span / t.interval)); result.length < limit; i++) {
    const offset = i * t.interval;
    const m = month - 1 + (weeks ? 0 : offset);
    const d = weeks ? day + 7 * offset : Math.min(day, new Date(Date.UTC(year, m + 1, 0)).getUTCDate());
    const date = new Date(Date.UTC(year, m, d));
    if (date.getUTCFullYear() > 9999) break;
    const key = date.toISOString().slice(0, 10);
    if (key > through || (t.end && key > t.end)) break;
    if (key >= from) result.push(key);
  }
  return result;
}

export function pending(rule: Rule, receipts: Receipts, today: string) {
  if (!rule.enabled) return [];
  return dates(rule, rule.since, today).filter(day => !Object.hasOwn(receipts, occurrence(rule.id, day)));
}
