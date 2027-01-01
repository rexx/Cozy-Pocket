import { db } from '../db';
import { mockConfig, preview, readTestSheet, staging, testSheetKey } from '../channel';

export const cleanCredential = (value: unknown) => typeof value === 'string' ? value.trim() : '';
export const generationKey = 'syncConfigGeneration';

export interface Credentials {
  apiUrl: string;
  token: string;
  generation?: string;
}

// Read the pair and its device-local generation from one IndexedDB snapshot.
export const readCredentials = async (): Promise<Credentials> => {
  if (preview) return mockConfig;
  const [url, token, revision] = await db.settings.bulkGet([
    staging ? testSheetKey : 'syncApiUrl', 'syncToken', generationKey,
  ]);
  const pair = staging ? readTestSheet(url?.value)
    : { apiUrl: cleanCredential(url?.value), token: cleanCredential(token?.value) };
  return { ...pair, generation: revision?.value };
};

export const sameCredentials = (a: Credentials, b: Credentials | null) =>
  a.apiUrl === b?.apiUrl && a.token === b.token && a.generation === b.generation;

// Called inside the credential writer's transaction. An A-B-A change must
// invalidate even a request whose URL and token match the final pair.
export const finishCredentialChange = async (before: Credentials): Promise<Credentials> => {
  const after = await readCredentials();
  if (sameCredentials(before, after)) return after;
  const generation = crypto.randomUUID();
  await db.settings.put({ key: generationKey, value: generation });
  await db.transactions.filter(tx => tx.syncStatus === 'syncing').modify({ syncStatus: 'pending' });
  return { ...after, generation };
};

export const saveCredentials = async (expected: Credentials | null, next: Credentials) =>
  db.transaction('rw', db.settings, db.transactions, async () => {
    const current = await readCredentials();
    if (!sameCredentials(current, expected)) throw new Error('同步設定已變更，請重新載入後再設定');
    if (staging) {
      if (next.apiUrl) await db.settings.put({ key: testSheetKey, value: next });
      else await db.settings.delete(testSheetKey);
    } else {
      await db.settings.bulkPut([
        { key: 'syncApiUrl', value: next.apiUrl },
        { key: 'syncToken', value: next.token },
      ]);
    }
    return finishCredentialChange(current);
  });

export class SyncConfigChanged extends Error {
  constructor() { super('同步設定已變更，已停止本次同步，請重新同步'); }
}
