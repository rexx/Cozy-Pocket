import { toEpochMillis } from '../time';
import type { PullReport } from '../types';

const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown) => typeof v === 'string' && !!v.trim();
const optionalText = (v: unknown) => v === undefined || typeof v === 'string';
const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const actions = ['insertedFromCloud', 'updatedFromCloud', 'pushedLocalUpdateToCloud',
  'insertedLocalOnlyToCloud', 'pushedBackToCloud', 'unchanged', 'failed'];
const reasons = ['cloud_only', 'cloud_newer_version', 'cloud_newer_updatedAt', 'local_only',
  'local_newer_version', 'local_newer_updatedAt', 'identical', 'content_mismatch',
  'tombstone', 'deleted_during_pull', 'year_conflict', 'invalid_cloud_item', 'local_write_failed', 'push_back_failed'];

const validSnapshot = (v: unknown) => v === undefined || (record(v) &&
  (v.deleted === undefined || v.deleted === 'DELETE') && text(v.id) && (v.type === '收入' || v.type === '支出') &&
  Number.isFinite(v.amount) && typeof v.timestamp === 'number' && Number.isFinite(v.timestamp) &&
  Number.isFinite(new Date(toEpochMillis(v.timestamp)).getTime()) &&
  (v.syncStatus === undefined || ['pending', 'syncing', 'synced', 'error'].some(status => status === v.syncStatus)) &&
  ['currency', 'categoryId', 'name', 'paymentMethod'].every(key => typeof v[key] === 'string') &&
  ['subCategoryId', 'note', 'readableDateTime', 'merchant', 'tags', 'lastSyncError']
    .every(key => optionalText(v[key])) &&
  ['updatedAt', 'version'].every(key => v[key] === undefined || Number.isFinite(v[key])));

export const isPullReport = (v: unknown): v is PullReport => {
  if (!record(v) || !text(v.id) || !count(v.createdAt) || !text(v.year) ||
      !['success', 'partial', 'failed'].some(status => status === v.status) ||
      !optionalText(v.runError) || !Array.isArray(v.entries)) return false;
  const s = v.summary;
  if (!record(s) || !['fetched', 'insertedFromCloud', 'updatedFromCloud', 'unchanged', 'failed']
    .every(key => count(s[key]))) return false;
  // Older reports only have the combined push count.
  const split = [s.pushedLocalUpdateToCloud, s.insertedLocalOnlyToCloud];
  if (!split.every(count) && !(split.every(value => value === undefined) && count(s.pushedBackToCloud))) return false;
  if (s.pushedBackToCloud !== undefined && !count(s.pushedBackToCloud)) return false;
  return v.entries.every(e => record(e) && text(e.transactionId) &&
    actions.some(action => action === e.action) && reasons.some(reason => reason === e.reason) &&
    optionalText(e.errorMessage) && validSnapshot(e.before) && validSnapshot(e.after));
};
