// Standalone Node guardrails run without Vite defines.
export const channel = typeof __CHANNEL__ === 'undefined' ? '' : __CHANNEL__;
export const databaseName = channel ? 'CozyPocketDB:' + channel : 'CozyPocketDB';
export const storageKey = (key: string) => channel ? channel + ':' + key : key;

export function clearLocalKeys() {
  for (const key of ['cozy.recurring.owner', 'statsExcludedSubCategoryKeys', 'home-calendar-view-mode', 'cozy-pocket.mock-cloud-sync.v1']) {
    localStorage.removeItem(storageKey(key));
  }
  const prefix = storageKey('cozy.recurring.writer.');
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(prefix)) localStorage.removeItem(key);
  }
}

export const staging = channel === 'staging';
export const preview = channel.startsWith('pr-');
export const testSheetKey = 'stagingTestSheet';
export const mockConfig = { apiUrl: 'mock://cloud-sync', token: 'mock' };

// Deliberately narrower than URL parsing: reject credentials, ports, redirects,
// query strings and normalized paths. The owner must verify the deployment.
export function testSheetConfig(apiUrl: string, token: string) {
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(apiUrl)
    || !token.trim()) throw new Error('請輸入測試專用 GAS /exec 網址與權杖');
  return { apiUrl, token: token.trim() };
}

export function readTestSheet(value: unknown) {
  if (staging && value && typeof value === 'object' && 'apiUrl' in value && 'token' in value
    && typeof value.apiUrl === 'string' && typeof value.token === 'string') {
    try { return testSheetConfig(value.apiUrl, value.token); } catch { return mockConfig; }
  }
  return mockConfig;
}
