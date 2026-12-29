import { storageKey, staging, preview, readTestSheet, testSheetKey } from '../channel';
import { capacity, proof, type Link } from './recurringSnapshot';
import type { Transaction } from '../types';
import { db } from '../db';
import { formatReadableDateTime } from '../time';
import { localDay, occurrence, pending, validSchedule, type Rule, type Template, type Receipts } from './recurrence';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, SUPPORTED_CURRENCIES } from '../constants';

export const BOOK = 'cozy.recurring.v1';
// Old JSON restores accept only string keys. An array key is distinct in
// IndexedDB and shares the existing settings + transactions atomic commit.
export const bookKey = () => [BOOK];
export const books = () => db.table<{ key: string[]; value: Book }, string[]>('settings');
export async function readBook() {
  const row = await books().get(bookKey());
  if (row) return row.value;
  const legacy = await db.settings.get(BOOK);
  return legacy ? { ...legacy.value, legacy: true } as Book : undefined;
}
export const DEVICE = storageKey('cozy.recurring.owner');
export const writerSlot = (endpoint: string) => storageKey('cozy.recurring.writer.' + endpoint);

export async function recurringConfig() {
  if (preview) throw Error('Preview only supports mock transactions');
  if (staging) return readTestSheet((await db.settings.get(testSheetKey))?.value);
  const [url, auth] = await db.settings.bulkGet(['syncApiUrl', 'syncToken']);
  return { apiUrl: url?.value?.trim(), token: auth?.value?.trim() };
}
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export interface Book {
  owner: string;
  zone: string;
  revision: number;
  retired: boolean;
  releasing?: boolean;
  legacy?: boolean;
  rules: Rule[];
  receipts: Receipts;
  receiptCount: number;
  removed?: string[];
  proofs?: Record<string,string>;
  link?: Link;
}

export const categories = (type: Template['type']) => type === '支出' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;

export function accessError(book?: Book) {
  if (book?.link?.reader) return '此裝置僅供檢視';
  const marker = localStorage.getItem(DEVICE);
  if (book?.retired) return '此裝置已永久停止執行，請勿在此重建規則。';
  if (!book && !marker) return '';
  if (!book || !marker || marker !== book.owner || !book.receipts
    || !Number.isSafeInteger(book.revision) || typeof book.retired !== 'boolean'
    || book.receiptCount !== Object.keys(book.receipts).length || !Array.isArray(book.rules)) {
    return '執行裝置或紀錄無法驗證，已鎖定。請回原裝置核對，勿重建規則。';
  }
  if (book.link && !localStorage.getItem(writerSlot(book.link.endpoint))) return '缺少本機執行憑證，已鎖定。';
  if (!book.zone || book.zone !== zone()) return '時區已變更，請切回原時區 ' + book.zone + ' 再執行。';
  return '';
}

type Action =
  | { kind: 'save'; template: Template; id?: string }
  | { kind: 'toggle' | 'delete'; id: string }
  | { kind: 'post' | 'skip'; id: string; day: string };

function checkTemplate(t: Template) {
  if (!validSchedule(t) || !t.name.trim() || !Number.isFinite(t.amount) || t.amount <= 0
    || !['收入', '支出'].includes(t.type) || !t.paymentMethod.trim()
    || !categories(t.type).some(c => c.id === t.categoryId)
    || !SUPPORTED_CURRENCIES.some(c => c === t.currency)) throw Error('Invalid template');
}

// The read, ownership/version checks, insert and receipt share one writer lock.
export async function applyAction(snapshot: Book, action: Action) {
  return db.transaction('rw', db.settings, db.transactions, async () => {
    const book = (await books().get(bookKey()))?.value;
    if (!book || book.releasing || book.owner !== snapshot.owner || accessError(book)) throw Error('Owner mismatch');
    const endpoint = (await recurringConfig()).apiUrl;
    if ((endpoint && !book.link) || (book.link && endpoint !== book.link.endpoint)) throw Error('Endpoint changed');
    const today = localDay();
    const key = 'day' in action ? occurrence(action.id, action.day) : '';
    if (key && Object.hasOwn(book.receipts, key)) return 'processed';
    if (book.revision !== snapshot.revision) throw Error('Stale selection');
    const rule = 'id' in action && book.rules.find(r => r.id === action.id);
    if (action.kind === 'save') {
      const t = action.template;
      checkTemplate(t);
      if (action.id) {
        if (!rule || pending(rule, book.receipts, today).length) throw Error('Resolve outstanding dates first');
        Object.assign(rule, t, { id: rule.id, enabled: rule.enabled, since: today });
      } else {
        book.rules.push({ ...t, id: crypto.randomUUID(), enabled: true, since: t.start });
      }
    } else {
      if (!rule) throw Error('Missing rule');
      if (action.kind === 'delete') {
        (book.removed ??= []).push(rule.id);
        book.rules = book.rules.filter(r => r.id !== rule.id);
      }
      else if (action.kind === 'toggle') {
        if (!rule.enabled) rule.since = today;
        rule.enabled = !rule.enabled;
      } else if ('day' in action) {
        checkTemplate(rule);
        if (!pending(rule, book.receipts, today).includes(action.day)) throw Error('Not due');
        book.receiptCount++;
        if (action.kind === 'skip') book.receipts[key] = 'skip';
        else {
          const instant = new Date(action.day + 'T00:00:00');
          if (localDay(instant) !== action.day) throw Error('Invalid local date');
          const timestamp = Math.floor(instant.getTime() / 60000) * 60;
          const now = Date.now();
          const id = String(now);
          if (Object.values(book.receipts).includes(id)) throw Error('Transaction ID already used');
          const tx: Transaction = {
            id, name: rule.name.trim(), type: rule.type,
            amount: rule.type === '支出' ? -rule.amount : rule.amount,
            currency: rule.currency, categoryId: rule.categoryId, paymentMethod: rule.paymentMethod,
            timestamp, readableDateTime: formatReadableDateTime(timestamp),
            version: 1, updatedAt: now, syncStatus: 'pending',
          };
          await db.transactions.add(tx);
          (book.proofs ??= {})[key] = proof(tx);
          book.receipts[key] = id;
        }
      }
    }
    if (accessError(book) && !book.retired) throw Error('Assignment changed');
    book.revision++;
    if (capacity(book) > 44900) throw Error('Recurring capacity');
    await books().put({ key: bookKey(), value: book });
    return action.kind === 'post' ? 'posted' : 'saved';
  });
}
