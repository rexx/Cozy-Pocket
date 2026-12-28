// Standalone Node guardrails run without Vite defines.
const channel = typeof __CHANNEL__ === 'undefined' ? '' : __CHANNEL__;
export const databaseName = channel ? 'CozyPocketDB:' + channel : 'CozyPocketDB';
export const storageKey = (key: string) => channel ? channel + ':' + key : key;

export function clearLocalKeys() {
  for (const key of ['statsExcludedSubCategoryKeys', 'home-calendar-view-mode', 'cozy-pocket.mock-cloud-sync.v1']) {
    localStorage.removeItem(storageKey(key));
  }
}
