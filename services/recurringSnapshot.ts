import type { Transaction } from '../types';
import type { Book } from './recurringService';
import { validDay, validSchedule, type Rule } from './recurrence';

export type Snapshot = Pick<Book, 'zone' | 'rules' | 'revision' | 'receipts' | 'receiptCount'> & {
  removed: string[];
  proofs: Record<string, string>;
};

export interface Link {
  id: string;
  epoch: number;
  overhead?: number;
  released: boolean;
  retryClaim?: boolean;
  revision: number;
  endpoint: string;
  reader: boolean;
}

// Match the 15-column contract except the derived display time.
export function proof(t: Transaction) {
  return JSON.stringify([t.id, t.type, t.amount, t.currency, t.categoryId, t.subCategoryId || '',
    t.name, t.merchant || '', t.note || '', t.timestamp, t.paymentMethod, t.tags || '', t.updatedAt, t.version]);
}

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
function cleanRule(r: Rule): Rule {
  const { id, enabled, since, name, type, amount, categoryId, currency, paymentMethod, start, end, frequency, interval } = r;
  if (typeof id !== 'string' || !uuid.test(id) || !validDay(since) || typeof end !== 'string' || !validSchedule(r) || typeof enabled !== 'boolean' ||
      ![since,name,categoryId,currency,paymentMethod].every(s => typeof s === 'string' && !!s.trim()) ||
      !Number.isFinite(amount) || amount <= 0 || !['支出','收入'].includes(type)) throw Error('Invalid rule');
  return { id, enabled, since, name, type, amount, categoryId, currency, paymentMethod, start, end, frequency, interval };
}

// Always project known fields. Never spread a local book into a network or backup payload.
export function snapshot(b: Book | Snapshot): Snapshot {
  const { zone, revision, receiptCount } = b;
  const rules = b.rules.map(cleanRule);
  if ((b.removed !== undefined && !Array.isArray(b.removed)) || Array.isArray(b.receipts) ||
      (b.proofs !== undefined && (!b.proofs || typeof b.proofs !== 'object' || Array.isArray(b.proofs)))) {
    throw Error('Malformed history');
  }
  const removed = [...(b.removed || [])];
  const ids = new Set([...removed, ...rules.map(r => r.id)]);
  if (typeof zone !== 'string' || !zone || !Number.isSafeInteger(revision) || revision < 1 ||
      removed.some(id => typeof id !== 'string' || !uuid.test(id)) || ids.size !== rules.length + removed.length ||
      !b.receipts || typeof b.receipts !== 'object' || receiptCount !== Object.keys(b.receipts).length) throw Error('Invalid snapshot');
  new Intl.DateTimeFormat('en', { timeZone: zone });
  const receipts: Record<string,string> = {};
  const proofs: Record<string,string> = {};
  const used = new Set<string>();
  for (const [key, value] of Object.entries(b.receipts)) {
    const [id, date] = key.split('/');
    if (!uuid.test(id) || !validDay(date) || key !== id + '/' + date ||
        typeof value !== 'string' || (value !== 'skip' && (!/^\d{13}$/.test(value) || used.has(value)))) throw Error('Invalid receipt');
    receipts[key] = value;
    if (value !== 'skip') {
      used.add(value);
      if (typeof b.proofs?.[key] === 'string') proofs[key] = b.proofs[key];
    }
  }
  return { zone, revision, rules, receipts, receiptCount, removed, proofs };
}

// Include the server envelope and retired writers. Reserve space for handoff.
export function capacity(book: Book) {
  return JSON.stringify(snapshot(book)).length + (book.link?.overhead ?? 256);
}

export function follows(old: Snapshot, next: Snapshot) {
  return old.zone === next.zone && next.revision >= old.revision &&
    (next.revision !== old.revision || JSON.stringify(old) === JSON.stringify(next)) &&
    Object.keys(old.receipts).every(k => old.receipts[k] === next.receipts[k] && old.proofs[k] === next.proofs[k]) &&
    old.removed.every(id => next.removed.includes(id)) &&
    old.rules.every(r => next.removed.includes(r.id) || next.rules.some(n => n.id === r.id));
}

export function dayInZone(zone: string) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(new Date());
}
