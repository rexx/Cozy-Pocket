import { db } from '../db';

export const cleanCredential = (value: unknown) => typeof value === 'string' ? value.trim() : '';

// One IndexedDB snapshot, including when another tab restores a backup.
export const readCredentials = async () => {
  const [url, token] = await db.settings.bulkGet(['syncApiUrl', 'syncToken']);
  return { apiUrl: cleanCredential(url?.value), token: cleanCredential(token?.value) };
};

export type Credentials = Awaited<ReturnType<typeof readCredentials>>;

export const sameCredentials = (a: Credentials, b: Credentials | null) =>
  a.apiUrl === b?.apiUrl && a.token === b.token;
