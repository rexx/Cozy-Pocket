import { readCredentials, sameCredentials, SyncConfigChanged, type Credentials as SyncConfig } from './syncCredentialsService';
import { storageKey } from '../channel';
import { db } from '../db';
import {
  PullReport,
  PullReportEntry,
  PullReportEntryReason,
  PullReportSummary,
  SyncPayloadItem,
  Transaction,
} from '../types';
import { formatReadableDateTime, toEpochMillis, toEpochSeconds } from '../time';
import { protocolError, protocolVersion, upgradeMessage } from './syncProtocol';
import { isOffline } from './networkService';

type ResultStatus = 'success' | 'skipped' | 'error';
type PullApiItem = Record<string, unknown>;

export interface SyncResultItem {
  id: string;
  status: ResultStatus;
  blocked?: boolean;
  message?: string;
}

export interface SyncProgress {
  processed: number;
  total: number;
  failed: number;
}

export interface PullTransactionsResult {
  report: PullReport;
}

type SyncProgressCallback = (progress: SyncProgress) => void;

interface SyncApiResponse {
  protocolVersion?: number;
  status: 'success' | 'error' | 'unauthorized';
  message?: string;
  results?: SyncResultItem[];
}

interface PullApiResponse {
  protocolVersion?: number;
  status: 'success' | 'error' | 'unauthorized';
  message?: string;
  year?: string;
  items?: PullApiItem[];
}

const BATCH_SIZE = 50;
const MOCK_SYNC_API_URL = 'mock://cloud-sync';
const MOCK_SYNC_STORAGE_KEY = storageKey('cozy-pocket.mock-cloud-sync.v1');
const MOCK_DEMO_ID_PREFIX = 'mock-demo';

const normalizeErrorMessage = (value: unknown, fallback: string): string => {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || fallback;
  }
  if (value instanceof Error) {
    return value.message || fallback;
  }
  if (value && typeof value === 'object') {
    try {
      const json = JSON.stringify(value);
      return json === '{}' ? fallback : json;
    } catch {
      return fallback;
    }
  }
  if (value == null) return fallback;
  return String(value);
};

const buildHttpErrorMessage = (
  res: Response,
  payloadMessage?: unknown,
  rawText?: string
): string => {
  const parts = [`HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`];
  const detail = normalizeErrorMessage(
    payloadMessage ?? rawText,
    ''
  );
  if (detail) {
    parts.push(detail);
  }
  return parts.join(' | ');
};

const buildFetchDiagnosticMessage = (apiUrl: string, error: unknown): string => {
  const message = normalizeErrorMessage(error, 'Network error');
  const details: string[] = [message];

  try {
    const parsedUrl = new URL(apiUrl);
    details.push(`url=${parsedUrl.origin}${parsedUrl.pathname}`);
  } catch {
    details.push(`url=${apiUrl || '(empty)'}`);
    details.push('同步網址格式可能不正確');
  }

  if (typeof window !== 'undefined' && window.location?.origin) {
    details.push(`origin=${window.location.origin}`);
  }

  if (typeof navigator !== 'undefined') {
    details.push(`online=${navigator.onLine ? 'true' : 'false'}`);
  }

  if (/Failed to fetch/i.test(message)) {
    details.push('可能原因: GAS 網址錯誤、Web App 尚未部署/未開放權限、CORS 被擋、網路無法連線');
  }

  return details.join(' | ');
};

const createEmptyPullSummary = (): PullReportSummary => ({
  fetched: 0,
  insertedFromCloud: 0,
  updatedFromCloud: 0,
  pushedLocalUpdateToCloud: 0,
  insertedLocalOnlyToCloud: 0,
  unchanged: 0,
  failed: 0,
});

const cloneTransactionSnapshot = (tx: Transaction): Transaction => ({
  id: tx.id,
  ...(tx.deleted && { deleted: tx.deleted }),
  type: tx.type,
  amount: tx.amount,
  currency: tx.currency,
  categoryId: tx.categoryId,
  subCategoryId: tx.subCategoryId,
  name: tx.name,
  note: tx.note,
  timestamp: toEpochSeconds(tx.timestamp),
  readableDateTime: tx.readableDateTime || formatReadableDateTime(tx.timestamp),
  paymentMethod: tx.paymentMethod,
  merchant: tx.merchant,
  tags: tx.tags,
  updatedAt: tx.updatedAt,
  version: tx.version,
  syncStatus: tx.syncStatus,
  lastSyncError: tx.lastSyncError,
});

const updateUploadStatus = async (
  sent: Transaction,
  syncStatus: Transaction['syncStatus'],
  lastSyncError?: string,
  skipSynced = false
): Promise<boolean> => {
  // Dexie modify counts matching keys even when the callback skips the write.
  let applied = false;
  await db.transactions.where('id').equals(sent.id).modify((current) => {
    if (current.version !== sent.version || current.updatedAt !== sent.updatedAt ||
        !hasSamePersistedPayload(current, sent)) return false;
    if (current.syncStatus === 'synced' && (skipSynced || syncStatus === 'error')) return false;
    current.syncStatus = syncStatus;
    current.lastSyncError = lastSyncError;
    applied = true;
  });
  return applied;
};

const getSyncConfig = async (): Promise<SyncConfig | null> => {
  const config = await readCredentials();
  return config.apiUrl && config.token ? config : null;
};

// Never hold a transaction across network I/O. Serialize each local commit
// with credential changes, including the generation check and all row writes.
const withCurrentConfig = <T>(config: SyncConfig, commit: () => Promise<T>) =>
  db.transaction('rw', [db.settings, db.transactions, db.pullReports], async () => {
    if (!sameCredentials(config, await getSyncConfig())) throw new SyncConfigChanged();
    return commit();
  });

const staleResults = (items: Transaction[], error: unknown): SyncResultItem[] => {
  if (!(error instanceof SyncConfigChanged)) throw error;
  return items.map(({ id }) => ({ id, status: 'error', message: error.message }));
};

export const toPayloadItem = (tx: Transaction): SyncPayloadItem => ({
  id: tx.id,
  ...(tx.deleted && { deleted: tx.deleted }),
  type: tx.type,
  amount: tx.amount,
  currency: tx.currency,
  categoryId: tx.categoryId,
  subCategoryId: tx.subCategoryId || '',
  name: tx.name || '',
  merchant: tx.merchant || '',
  note: tx.note || '',
  timestamp: toEpochSeconds(tx.timestamp),
  readableDateTime: tx.readableDateTime || formatReadableDateTime(tx.timestamp),
  paymentMethod: tx.paymentMethod,
  tags: tx.tags || '',
  updatedAt: Number(tx.updatedAt || toEpochMillis(tx.timestamp) || Date.now()),
  version: Number(tx.version || 1),
});

// readableDateTime is a display-only field derived from timestamp. It is
// timezone-dependent and the Sheets backend coerces it into a different string
// on round-trip, so comparing it would flag unchanged records as conflicting.
// Conflict detection stays driven by timestamp, which already encodes the datetime.
const toComparablePayload = (tx: Transaction): Omit<SyncPayloadItem, 'readableDateTime'> => {
  const { readableDateTime, ...rest } = toPayloadItem(tx);
  return rest;
};

const hasSamePersistedPayload = (local: Transaction, cloud: Transaction): boolean => {
  return JSON.stringify(toComparablePayload(local)) === JSON.stringify(toComparablePayload(cloud));
};

interface MockCloudState {
  seededDemoIds?: string[];
  items: Record<string, SyncPayloadItem>;
}

const isMockSyncConfig = (config: SyncConfig) => config.apiUrl === MOCK_SYNC_API_URL;

const getItemYear = (item: Pick<SyncPayloadItem, 'timestamp'>): string => {
  return String(new Date(toEpochMillis(Number(item.timestamp))).getFullYear());
};

const isMockDemoTransactionId = (id: string, year?: string) => {
  const prefix = year ? `${MOCK_DEMO_ID_PREFIX}-${year}-` : `${MOCK_DEMO_ID_PREFIX}-`;
  return id.startsWith(prefix);
};

const shouldSimulateMockLocalWriteFailure = (config: SyncConfig, transactionId: string): boolean => {
  return isMockSyncConfig(config) && transactionId.includes('local-write-fail');
};

const buildMockTransaction = (
  year: string,
  idSuffix: string,
  overrides: Partial<Transaction>
): Transaction => {
  const baseTimestamp = toEpochSeconds(new Date(Number(year), 0, 12, 12, 30).getTime());
  const timestamp = toEpochSeconds(Number(overrides.timestamp || baseTimestamp));

  return {
    id: `${MOCK_DEMO_ID_PREFIX}-${year}-${idSuffix}`,
    type: '支出',
    amount: -120,
    currency: 'TWD',
    categoryId: 'food',
    subCategoryId: 'lunch',
    name: `Mock ${idSuffix}`,
    merchant: 'Mock Shop',
    note: 'Mock year sync fixture',
    timestamp,
    readableDateTime: formatReadableDateTime(timestamp),
    paymentMethod: '現金',
    tags: 'mock sync',
    updatedAt: toEpochMillis(timestamp),
    version: 1,
    syncStatus: 'synced',
    ...overrides,
  };
};

const buildMockSeedItems = (): SyncPayloadItem[] => {
  const now = Date.now();
  const currentYear = new Date(now).getFullYear();
  const baseTimestamp = toEpochSeconds(new Date(currentYear, 0, 8, 10, 30).getTime());
  const seedTransactions: Transaction[] = [
    {
      id: `mock-cloud-${currentYear}-coffee`,
      type: '支出',
      amount: -95,
      currency: 'TWD',
      categoryId: 'food',
      subCategoryId: 'drink',
      name: 'Mock cloud coffee',
      merchant: 'Cloud Cafe',
      note: 'Seeded from mock API',
      timestamp: baseTimestamp,
      readableDateTime: formatReadableDateTime(baseTimestamp),
      paymentMethod: '電子支付',
      tags: 'mock cloud',
      updatedAt: now - 2_000,
      version: 1,
      syncStatus: 'synced',
    },
    {
      id: `mock-cloud-${currentYear}-train`,
      type: '支出',
      amount: -42,
      currency: 'TWD',
      categoryId: 'transport',
      subCategoryId: 'mrt',
      name: 'Mock cloud transit',
      merchant: 'Metro',
      timestamp: baseTimestamp + 3600,
      readableDateTime: formatReadableDateTime(baseTimestamp + 3600),
      paymentMethod: '電子支付',
      tags: 'mock transit',
      updatedAt: now - 1_000,
      version: 1,
      syncStatus: 'synced',
    },
  ];

  return seedTransactions.map(toPayloadItem);
};

const readMockCloudState = (): MockCloudState => {
  if (typeof localStorage === 'undefined') {
    return { items: {} };
  }

  const raw = localStorage.getItem(MOCK_SYNC_STORAGE_KEY);
  if (!raw) {
    const seeded = buildMockSeedItems();
    const state = {
      items: Object.fromEntries(seeded.map((item) => [item.id, item])),
    };
    localStorage.setItem(MOCK_SYNC_STORAGE_KEY, JSON.stringify(state));
    return state;
  }

  try {
    const parsed = JSON.parse(raw) as MockCloudState;
    return parsed && parsed.items && typeof parsed.items === 'object'
      ? parsed
      : { items: {} };
  } catch {
    return { items: {} };
  }
};

const writeMockCloudState = (state: MockCloudState) => {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(MOCK_SYNC_STORAGE_KEY, JSON.stringify(state));
};

const resolveMockSyncDecision = (
  existing: SyncPayloadItem,
  incoming: SyncPayloadItem
): 'update' | 'conflict' | 'skip' => {
  if (incoming.version > existing.version) return 'update';
  if (incoming.version < existing.version) return 'conflict';
  if (incoming.updatedAt > existing.updatedAt) return 'update';
  if (incoming.updatedAt < existing.updatedAt) return 'conflict';
  return 'skip';
};

const syncCreateItemsToMock = (items: Transaction[]): SyncResultItem[] => {
  const state = readMockCloudState();
  const results = items.map((item) => {
    const incoming = toPayloadItem(item);
    if (incoming.id.includes('push-fail')) {
      return {
        id: incoming.id,
        status: 'error' as const,
        message: 'Mock push back failed for UI preview',
      };
    }
    const existing = state.items[incoming.id];

    if (!existing) {
      state.items[incoming.id] = incoming;
      return { id: incoming.id, status: 'success' as const, message: 'Mock inserted' };
    }

    if (existing.deleted) return { id: incoming.id, status: incoming.deleted ? 'success' as const : 'error' as const, message: 'Deleted' };
    if (incoming.deleted) {
      state.items[incoming.id] = { ...existing, deleted: 'DELETE',
        version: Math.max(incoming.version, existing.version + 1),
        updatedAt: Math.max(incoming.updatedAt, existing.updatedAt + 1) };
      return { id: incoming.id, status: 'success' as const };
    }
    const decision = resolveMockSyncDecision(existing, incoming);
    if (decision === 'update') {
      state.items[incoming.id] = incoming;
      return { id: incoming.id, status: 'success' as const, message: 'Mock updated' };
    }
    if (decision === 'skip') {
      return { id: incoming.id, status: 'skipped' as const, message: 'Mock already up-to-date' };
    }
    return { id: incoming.id, status: 'error' as const, message: 'Mock conflict: stale version' };
  });
  writeMockCloudState(state);
  return results;
};

const prepareMockPullFixture = async (year: string, initialIds: Set<string>): Promise<PullApiItem[]> => {
  const timestamp = toEpochSeconds(new Date(Number(year), 0, 12, 12, 30).getTime());
  const updatedAtBase = toEpochMillis(timestamp);

  const cloudOnlyItems = [
    buildMockTransaction(year, 'cloud-only-lunch', {
      name: 'Mock cloud only lunch',
      merchant: 'Cloud Bistro',
      amount: -180,
      timestamp,
      updatedAt: updatedAtBase + 1_000,
      version: 1,
    }),
    buildMockTransaction(year, 'cloud-only-drink', {
      name: 'Mock cloud only drink',
      merchant: 'Cloud Tea',
      amount: -75,
      timestamp: timestamp + 600,
      updatedAt: updatedAtBase + 2_000,
      version: 1,
    }),
    buildMockTransaction(year, 'cloud-only-local-write-fail', {
      name: 'Mock cloud only local write fail',
      merchant: 'Cloud Write Fail',
      amount: -45,
      timestamp: timestamp + 900,
      updatedAt: updatedAtBase + 3_000,
      version: 1,
    }),
  ];
  // Named, deterministic pairs for the report editor. Only the local mock creates these.
  const empty = { name: '', merchant: '', tags: '', note: '' };
  const filled = { name: '野餐便當', merchant: '公園小舖', tags: '午餐 野餐', note: '一起野餐' };
  const currencyOnly = { name: '僅幣別・午餐', amount: -185 };
  const reportPairs = [
    {
      local: buildMockTransaction(year, 'report-currency-only', { ...currencyOnly, currency: 'TWD' }),
      cloud: buildMockTransaction(year, 'report-currency-only', { ...currencyOnly, currency: 'USD', version: 2 }),
    },
    {
      local: buildMockTransaction(year, 'report-all-fields', {
        name: '全欄位・午餐', merchant: '街角便當店', tags: '午餐 外帶', note: '原始支出',
        timestamp: timestamp + 1, amount: -185,
      }),
      cloud: buildMockTransaction(year, 'report-all-fields', {
        type: '收入', categoryId: 'salary', subCategoryId: undefined,
        name: '全欄位・薪資', merchant: '星光工作室', tags: '工作 薪資', note: '雲端收入',
        timestamp: timestamp + 86419, amount: 3200.75, currency: 'USD', paymentMethod: '轉帳', version: 2,
      }),
    },
    ...['report-empty-before', 'report-empty-after'].map((id, i) => ({
      local: buildMockTransaction(year, id, i ? filled : empty),
      cloud: buildMockTransaction(year, id, { ...(i ? empty : filled), version: 2 }),
    })),
  ];
  const cloudNewerPairs = [
    ...reportPairs,
    {
      cloud: buildMockTransaction(year, 'cloud-newer-market', {
        name: 'Mock cloud newer market',
        merchant: 'Cloud Market',
        amount: -260,
        timestamp: timestamp + 1_200,
        updatedAt: updatedAtBase + 20_000,
        version: 3,
      }),
      local: buildMockTransaction(year, 'cloud-newer-market', {
        name: 'Mock local stale market',
        merchant: 'Local Market',
        amount: -200,
        timestamp: timestamp + 1_200,
        updatedAt: updatedAtBase + 10_000,
        version: 1,
        syncStatus: 'synced',
      }),
    },
    {
      cloud: buildMockTransaction(year, 'cloud-newer-taxi', {
        name: 'Mock cloud newer taxi',
        merchant: 'Cloud Taxi',
        amount: -320,
        categoryId: 'transport',
        subCategoryId: 'taxi',
        timestamp: timestamp + 1_800,
        updatedAt: updatedAtBase + 22_000,
        version: 4,
      }),
      local: buildMockTransaction(year, 'cloud-newer-taxi', {
        name: 'Mock local stale taxi',
        merchant: 'Local Taxi',
        amount: -280,
        categoryId: 'transport',
        subCategoryId: 'taxi',
        timestamp: timestamp + 1_800,
        updatedAt: updatedAtBase + 12_000,
        version: 2,
        syncStatus: 'synced',
      }),
    },
    {
      cloud: buildMockTransaction(year, 'cloud-updatedAt-newer-pharmacy', {
        name: 'Mock cloud updatedAt newer pharmacy',
        merchant: 'Cloud Pharmacy',
        amount: -390,
        timestamp: timestamp + 2_100,
        updatedAt: updatedAtBase + 24_000,
        version: 2,
      }),
      local: buildMockTransaction(year, 'cloud-updatedAt-newer-pharmacy', {
        name: 'Mock local stale pharmacy',
        merchant: 'Local Pharmacy',
        amount: -350,
        timestamp: timestamp + 2_100,
        updatedAt: updatedAtBase + 14_000,
        version: 2,
        syncStatus: 'synced',
      }),
    },
    {
      cloud: buildMockTransaction(year, 'cloud-newer-local-write-fail', {
        name: 'Mock cloud newer local write fail',
        merchant: 'Cloud Update Fail',
        amount: -610,
        timestamp: timestamp + 2_250,
        updatedAt: updatedAtBase + 25_000,
        version: 3,
      }),
      local: buildMockTransaction(year, 'cloud-newer-local-write-fail', {
        name: 'Mock local write fail target',
        merchant: 'Local Update Fail',
        amount: -560,
        timestamp: timestamp + 2_250,
        updatedAt: updatedAtBase + 15_000,
        version: 1,
        syncStatus: 'synced',
      }),
    },
  ];
  const localNewerPairs = [
    {
      cloud: buildMockTransaction(year, 'local-newer-shop', {
        name: 'Mock cloud older shop',
        merchant: 'Old Cloud Shop',
        amount: -88,
        timestamp: timestamp + 2_400,
        updatedAt: updatedAtBase + 30_000,
        version: 1,
      }),
      local: buildMockTransaction(year, 'local-newer-shop', {
        name: 'Mock local newer shop',
        merchant: 'Fresh Local Shop',
        amount: -168,
        timestamp: timestamp + 2_400,
        updatedAt: updatedAtBase + 40_000,
        version: 4,
        syncStatus: 'synced',
      }),
    },
    {
      cloud: buildMockTransaction(year, 'local-newer-dinner', {
        name: 'Mock cloud older dinner',
        merchant: 'Old Dinner',
        amount: -420,
        subCategoryId: 'dinner',
        timestamp: timestamp + 3_000,
        updatedAt: updatedAtBase + 31_000,
        version: 2,
      }),
      local: buildMockTransaction(year, 'local-newer-dinner', {
        name: 'Mock local newer dinner',
        merchant: 'Fresh Dinner',
        amount: -520,
        subCategoryId: 'dinner',
        timestamp: timestamp + 3_000,
        updatedAt: updatedAtBase + 41_000,
        version: 5,
        syncStatus: 'synced',
      }),
    },
    {
      cloud: buildMockTransaction(year, 'local-updatedAt-newer-cinema', {
        name: 'Mock cloud stale cinema',
        merchant: 'Old Cinema',
        amount: -260,
        categoryId: 'entertainment',
        subCategoryId: 'other_entertainment',
        timestamp: timestamp + 3_150,
        updatedAt: updatedAtBase + 31_500,
        version: 3,
      }),
      local: buildMockTransaction(year, 'local-updatedAt-newer-cinema', {
        name: 'Mock local updatedAt newer cinema',
        merchant: 'Fresh Cinema',
        amount: -360,
        categoryId: 'entertainment',
        subCategoryId: 'other_entertainment',
        timestamp: timestamp + 3_150,
        updatedAt: updatedAtBase + 41_500,
        version: 3,
        syncStatus: 'synced',
      }),
    },
    {
      cloud: buildMockTransaction(year, 'local-newer-push-fail', {
        name: 'Mock cloud older push fail',
        merchant: 'Old Cloud Fail',
        amount: -210,
        timestamp: timestamp + 3_300,
        updatedAt: updatedAtBase + 32_000,
        version: 1,
      }),
      local: buildMockTransaction(year, 'local-newer-push-fail', {
        name: 'Mock local newer push fail',
        merchant: 'Fresh Local Fail',
        amount: -310,
        timestamp: timestamp + 3_300,
        updatedAt: updatedAtBase + 42_000,
        version: 4,
        syncStatus: 'synced',
      }),
    },
  ];
  const unchangedItems = [
    buildMockTransaction(year, 'unchanged-lunch', {
      name: 'Mock unchanged lunch',
      merchant: 'Same Store',
      amount: -99,
      timestamp: timestamp + 3_600,
      updatedAt: updatedAtBase + 50_000,
      version: 2,
    }),
    buildMockTransaction(year, 'unchanged-snack', {
      name: 'Mock unchanged snack',
      merchant: 'Same Snack',
      amount: -65,
      subCategoryId: 'snack',
      timestamp: timestamp + 4_200,
      updatedAt: updatedAtBase + 51_000,
      version: 3,
    }),
  ];
  const sameRevisionMismatchPairs = [
    {
      cloud: buildMockTransaction(year, 'same-revision-cloud-source', {
        name: 'Mock cloud source amount',
        merchant: 'Cloud Source Store',
        amount: -480,
        timestamp: timestamp + 4_500,
        updatedAt: updatedAtBase + 55_000,
        version: 2,
      }),
      local: buildMockTransaction(year, 'same-revision-cloud-source', {
        name: 'Mock local cache drift amount',
        merchant: 'Local Cache Store',
        amount: -999,
        timestamp: timestamp + 4_500,
        updatedAt: updatedAtBase + 55_000,
        version: 2,
        syncStatus: 'synced',
      }),
    },
  ];
  const localOnlyItems = [
    buildMockTransaction(year, 'local-only-breakfast', {
      name: 'Mock local only breakfast',
      merchant: 'Local Only Cafe',
      amount: -150,
      subCategoryId: 'breakfast',
      timestamp: timestamp + 4_800,
      updatedAt: updatedAtBase + 60_000,
      version: 2,
      syncStatus: 'synced',
    }),
    buildMockTransaction(year, 'local-only-parking', {
      name: 'Mock local only parking',
      merchant: 'Local Parking',
      amount: -80,
      categoryId: 'transport',
      subCategoryId: 'parking_fee',
      timestamp: timestamp + 5_400,
      updatedAt: updatedAtBase + 61_000,
      version: 1,
      syncStatus: 'synced',
    }),
    buildMockTransaction(year, 'local-only-push-fail', {
      name: 'Mock local only push fail',
      merchant: 'Local Fail Store',
      amount: -115,
      timestamp: timestamp + 6_000,
      updatedAt: updatedAtBase + 62_000,
      version: 1,
      syncStatus: 'synced',
    }),
  ];
  const invalidItems: PullApiItem[] = [
    {
      id: `${MOCK_DEMO_ID_PREFIX}-${year}-invalid-missing-category`,
      type: '支出',
      amount: -1,
      currency: 'TWD',
      categoryId: '',
      name: 'Mock invalid missing category',
      timestamp,
      paymentMethod: '現金',
      updatedAt: updatedAtBase + 70_000,
      version: 1,
    },
    {
      id: `${MOCK_DEMO_ID_PREFIX}-${year}-invalid-missing-payment`,
      type: '支出',
      amount: -2,
      currency: 'TWD',
      categoryId: 'food',
      name: 'Mock invalid missing payment',
      timestamp: timestamp + 600,
      paymentMethod: '',
      updatedAt: updatedAtBase + 71_000,
      version: 1,
    },
  ];

  // Seed each example once. An ordinary pull must never reset either side
  // of a conflict or manufacture a deletion by removing an imported row.
  const pairs = [...cloudNewerPairs, ...localNewerPairs, ...sameRevisionMismatchPairs];
  const localSeeds = [...pairs.map(p => p.local), ...unchangedItems, ...localOnlyItems];
  const cloudSeeds = [...cloudOnlyItems, ...pairs.map(p => p.cloud), ...unchangedItems];
  const localIds = new Set(await db.transactions.toCollection().primaryKeys());
  const state = readMockCloudState();
  // On upgrade, a legacy remote fixture may have been deliberately removed locally.
  const seeded = new Set(state.seededDemoIds ?? Object.keys(state.items).filter(id => isMockDemoTransactionId(id)));
  const fresh = (id: string) => !seeded.has(id) && !initialIds.has(id) &&
    !localIds.has(id) && !state.items[id];
  const additions = localSeeds.filter(tx => fresh(tx.id));
  for (const tx of cloudSeeds) {
    if (fresh(tx.id)) state.items[tx.id] = toPayloadItem(tx);
  }

  // Previously seeded rows missing locally were deleted. Keep the remote
  // copy intact, but do not reintroduce them on the next demo run.
  const items = Object.values(state.items).filter(item =>
    (item.deleted && isMockDemoTransactionId(item.id)) || isMockDemoTransactionId(item.id, year) && getItemYear(item) === year &&
    (!seeded.has(item.id) || localIds.has(item.id) || initialIds.has(item.id)));
  for (const tx of [...cloudSeeds, ...localSeeds]) seeded.add(tx.id);
  state.seededDemoIds = [...seeded];
  writeMockCloudState(state);
  if (additions.length) {
    await db.transactions.bulkAdd(additions);
    // The merge runs in a later transaction. A racing delete must also win
    // for the local side of a pair that was just created by this pull.
    for (const tx of additions) initialIds.add(tx.id);
  }
  return [...items.map(item => ({ ...item })), ...invalidItems];
};

const normalizeResults = (
  items: Transaction[],
  resultsFromApi: SyncResultItem[] | undefined
): SyncResultItem[] => {
  if (!Array.isArray(resultsFromApi)) {
    return items.map((item) => ({
      id: item.id,
      status: 'error',
      message: 'Missing results array in sync response',
    }));
  }

  const resultMap = new Map<string, SyncResultItem | undefined>();
  for (const result of resultsFromApi) {
    if (result?.id) resultMap.set(result.id, resultMap.has(result.id) ? undefined : result);
  }
  return items.map((item) => {
    const found = resultMap.get(item.id);
    if (!found || !['success', 'skipped', 'error'].includes(found.status)) {
      return {
        id: item.id,
        status: 'error',
        message: 'Missing or invalid item result in sync response',
      };
    }
    return found;
  });
};

const applyResultsToLocal = async (items: Transaction[], results: SyncResultItem[]) => {
  // normalizeResults and the mock both return results in request order.
  for (const [index, item] of items.entries()) {
    const result = results[index];
    if (result?.id !== item.id) continue;
    const isSynced = result.status === 'success' || result.status === 'skipped';
    await updateUploadStatus(item, isSynced ? 'synced' : 'error',
      isSynced ? undefined : (result.message || 'Sync failed'));
  }
};

const syncCreateItemsWithConfig = async (
  config: SyncConfig,
  items: Transaction[]
): Promise<SyncResultItem[]> => {
  if (items.length === 0) return [];
  // Dispatch immediately after prepareUploadBatch checked credentials and rows
  // together. Another asynchronous read here would reopen the deletion race.
  if (isMockSyncConfig(config)) {
    return syncCreateItemsToMock(items);
  }
  if (isOffline()) {
    return items.map((item) => ({
      id: item.id,
      status: 'error',
      message: 'Device offline',
    }));
  }

  try {
    const payload = JSON.stringify({
      token: config.token,
      action: 'createV2', protocolVersion,
      items: items.map(toPayloadItem),
    });

    const res = await fetch(config.apiUrl, {
      method: 'POST',
      body: new URLSearchParams({ payload }),
    });

    const responseText = await res.text();
    let json: SyncApiResponse | null = null;
    try {
      json = responseText ? JSON.parse(responseText) as SyncApiResponse : null;
    } catch {
      return items.map((item) => ({
        id: item.id,
        status: 'error',
        message: buildHttpErrorMessage(res, undefined, responseText || 'Invalid JSON response'),
      }));
    }

    if (!res.ok) {
      const message = buildHttpErrorMessage(res, json?.message, responseText);
      return items.map((item) => ({
        id: item.id,
        status: 'error',
        message,
      }));
    }

    if (!json || json.status !== 'success') {
      const message = json?.status === 'unauthorized'
        ? normalizeErrorMessage(json?.message, 'Unauthorized')
        : normalizeErrorMessage(json?.message, 'Sync failed');
      return items.map((item) => ({
        id: item.id,
        status: 'error',
        message,
      }));
    }

    if (json.protocolVersion !== protocolVersion) return blocked(items, upgradeMessage);
    return normalizeResults(items, json.results);
  } catch (error: unknown) {
    const message = buildFetchDiagnosticMessage(config.apiUrl, error);
    return items.map((item) => ({
      id: item.id,
      status: 'error',
      message,
    }));
  }
};

const fetchPullItemsWithConfig = async (
  config: SyncConfig,
  year: string,
  initialIds: Set<string>
): Promise<{ year: string; items?: PullApiItem[]; error?: string }> => {
  if (!sameCredentials(config, await getSyncConfig())) return { year, error: 'Sync settings changed' };
  if (isMockSyncConfig(config)) {
    return withCurrentConfig(config, async () => ({ year, items: await prepareMockPullFixture(year, initialIds) }));
  }

  try {
    const payload = JSON.stringify({
      token: config.token,
      action: 'getV2', protocolVersion,
      year,
    });

    const res = await fetch(config.apiUrl, {
      method: 'POST',
      body: new URLSearchParams({ payload }),
    });

    const responseText = await res.text();
    let json: PullApiResponse | null = null;

    try {
      json = responseText ? JSON.parse(responseText) as PullApiResponse : null;
    } catch {
      return {
        year,
        error: buildHttpErrorMessage(res, undefined, responseText || 'Invalid JSON response'),
      };
    }

    if (!res.ok) {
      return {
        year,
        error: buildHttpErrorMessage(res, json?.message, responseText),
      };
    }

    if (!json || json.status !== 'success') {
      return {
        year,
        error: json?.status === 'unauthorized'
          ? normalizeErrorMessage(json?.message, 'Unauthorized')
          : normalizeErrorMessage(json?.message, 'Year sync fetch failed'),
      };
    }

    if (json.protocolVersion !== protocolVersion) return { year, error: upgradeMessage };
    if (json.year !== undefined && json.year !== year) return { year, error: 'Unexpected sync year' };
    if (!Array.isArray(json.items)) {
      return {
        year,
        error: 'Missing items array in sync response',
      };
    }

    return {
      year: String(json.year || year),
      items: json.items,
    };
  } catch (error: unknown) {
    return {
      year,
      error: buildFetchDiagnosticMessage(config.apiUrl, error),
    };
  }
};

const normalizePullItem = (item: PullApiItem): Transaction => {
  const id = typeof item.id === 'string' ? item.id.trim() : String(item.id || '').trim();
  if (!id) {
    throw new Error('Missing id');
  }

  const type = item.type === '收入' ? '收入' : item.type === '支出' ? '支出' : null;
  if (!type) {
    throw new Error('Invalid type');
  }

  const amount = Number(item.amount);
  const timestamp = toEpochSeconds(Number(item.timestamp));
  const paymentMethod = typeof item.paymentMethod === 'string' ? item.paymentMethod.trim() : '';
  const currency = typeof item.currency === 'string' && item.currency.trim() ? item.currency.trim() : 'TWD';
  const categoryId = typeof item.categoryId === 'string' ? item.categoryId.trim() : '';
  const name = typeof item.name === 'string' ? item.name : '';

  if (!Number.isFinite(amount)) {
    throw new Error('Invalid amount');
  }
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    throw new Error('Invalid timestamp');
  }
  if (!paymentMethod) {
    throw new Error('Missing paymentMethod');
  }
  if (!categoryId) {
    throw new Error('Missing categoryId');
  }

  const updatedAtRaw = Number(item.updatedAt);
  const versionRaw = Number(item.version);
  if (item.deleted !== undefined && item.deleted !== '' &&
      (item.deleted !== 'DELETE' || !Number.isSafeInteger(item.version) || versionRaw < 1 ||
       !Number.isSafeInteger(item.updatedAt) || updatedAtRaw < 1e12)) throw Error('Invalid deletion');

  return {
    id,
    ...(item.deleted === 'DELETE' && { deleted: 'DELETE' }),
    type,
    amount,
    currency,
    categoryId,
    subCategoryId: typeof item.subCategoryId === 'string' && item.subCategoryId.trim() ? item.subCategoryId.trim() : undefined,
    name,
    merchant: typeof item.merchant === 'string' && item.merchant.trim() ? item.merchant : undefined,
    note: typeof item.note === 'string' && item.note.trim() ? item.note : undefined,
    timestamp,
    // Always re-derive from timestamp; the cloud value is coerced by Sheets into
    // a non-canonical date string and must not be persisted locally.
    readableDateTime: formatReadableDateTime(timestamp),
    paymentMethod,
    tags: typeof item.tags === 'string' && item.tags.trim() ? item.tags : undefined,
    updatedAt: Number.isFinite(updatedAtRaw) ? updatedAtRaw : toEpochMillis(timestamp),
    version: Number.isFinite(versionRaw) ? versionRaw : 1,
    syncStatus: 'synced',
    lastSyncError: undefined,
  };
};

const getTransactionYear = (tx: Transaction): string => {
  return String(new Date(toEpochMillis(tx.timestamp)).getFullYear());
};

export const compareLocalAndCloud = (local: Transaction, cloud: Transaction): 'cloud' | 'local' | 'same' => {
  if (local.deleted) return cloud.deleted ? 'same' : 'local';
  if (cloud.deleted) return 'cloud';
  const localVersion = Number(local.version || 0);
  const cloudVersion = Number(cloud.version || 0);
  if (localVersion !== cloudVersion) {
    return localVersion > cloudVersion ? 'local' : 'cloud';
  }

  const localUpdatedAt = Number(local.updatedAt || 0);
  const cloudUpdatedAt = Number(cloud.updatedAt || 0);
  if (localUpdatedAt !== cloudUpdatedAt) {
    return localUpdatedAt > cloudUpdatedAt ? 'local' : 'cloud';
  }

  return hasSamePersistedPayload(local, cloud) ? 'same' : 'cloud';
};

const createPullReportRecord = (
  year: string,
  summary: PullReportSummary,
  entries: PullReportEntry[],
  runError?: string
): PullReport => {
  const failedEntries = entries.filter((entry) => entry.action === 'failed').length;
  const status = runError
    ? 'failed'
    : failedEntries > 0
      ? 'partial'
      : 'success';

  return {
    id: `pull-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now(),
    year,
    status,
    summary,
    runError,
    entries,
  };
};

const persistPullReport = async (report: PullReport): Promise<PullReport> => {
  await db.pullReports.put(report);
  return report;
};

const markFailedEntry = (
  entries: PullReportEntry[],
  summary: PullReportSummary,
  transactionId: string,
  reason: PullReportEntryReason,
  errorMessage: string,
  before?: Transaction,
  after?: Transaction
) => {
  entries.push({
    transactionId,
    action: 'failed',
    reason,
    before: before ? cloneTransactionSnapshot(before) : undefined,
    after: after ? cloneTransactionSnapshot(after) : undefined,
    errorMessage,
  });
  summary.failed += 1;
};

// Select and mark a single consistent batch before dispatch. Never keep the
// IndexedDB lock over the network request. ACKs recheck each sent revision.
const prepareUploadBatch = (config: SyncConfig, candidates: Transaction[]) =>
  withCurrentConfig(config, async () => {
    const batch: Transaction[] = [];
    for (const item of candidates) {
      // Annual mock fixtures live in the same IndexedDB after an endpoint switch.
      if (!isMockSyncConfig(config) && isMockDemoTransactionId(item.id)) continue;
      if (await updateUploadStatus(item, 'syncing', undefined, true)) batch.push(item);
    }
    return batch;
  });

const blocked = (items: Transaction[], message: string): SyncResultItem[] =>
  items.map(({ id }) => ({ id, status: 'error', message, blocked: true }));

async function upload(config: SyncConfig, candidates: Transaction[]) {
  if (!sameCredentials(config, await getSyncConfig())) throw new SyncConfigChanged();
  const error = await protocolError(config);
  if (error) return blocked(candidates, error);
  const batch = await prepareUploadBatch(config, candidates);
  const results = await syncCreateItemsWithConfig(config, batch);
  await withCurrentConfig(config, () => applyResultsToLocal(batch, results));
  return results;
}

export const syncCreateItems = async (
  transactions: Transaction[],
  onProgress?: SyncProgressCallback,
  expectedConfig?: SyncConfig
): Promise<SyncResultItem[]> => {
  const items = transactions.map((tx) => ({ ...tx }));
  const config = await getSyncConfig();
  const total = items.length;
  if (expectedConfig && !sameCredentials(expectedConfig, config)) return staleResults(items, new SyncConfigChanged());

  onProgress?.({
    processed: 0,
    total,
    failed: 0,
  });

  if (!config) {
    const failedResults: SyncResultItem[] = items.map((item) => ({
      id: item.id,
      status: 'error',
      message: 'Sync config missing',
    }));
    onProgress?.({
      processed: total,
      total,
      failed: failedResults.length,
    });
    return failedResults;
  }
  if (isOffline()) {
    const offlineResults: SyncResultItem[] = items.map((item) => ({
      id: item.id,
      status: 'error',
      message: 'Device offline',
    }));
    onProgress?.({
      processed: total,
      total,
      failed: offlineResults.length,
    });
    return offlineResults;
  }

  let results: SyncResultItem[];
  try {
    results = await upload(config, items);
  } catch (error) {
    return staleResults(items, error);
  }
  onProgress?.({
    processed: results.length,
    total: results.length,
    failed: results.filter((result) => result.status === 'error').length,
  });
  return results;
};

export const syncPendingTransactions = async (
  onProgress?: SyncProgressCallback
): Promise<SyncResultItem[]> => {
  const config = await getSyncConfig();
  if (!config) return [];
  if (isOffline()) return [];

  const pending = (await db.transactions.toArray()).filter((tx) => tx.syncStatus !== 'synced');
  if (pending.length === 0) return [];

  onProgress?.({
    processed: 0,
    total: pending.length,
    failed: 0,
  });

  const allResults: SyncResultItem[] = [];
  let processed = 0;
  let failed = 0;

  for (let i = 0; i < pending.length; i += BATCH_SIZE) {
    const candidates = pending.slice(i, i + BATCH_SIZE);
    let batchResults: SyncResultItem[];
    try {
      batchResults = await upload(config, candidates);
      const failure = batchResults[0];
      if (failure?.blocked && failure.message) return allResults.concat(blocked(pending.slice(i), failure.message));
    } catch (error) {
      return allResults.concat(staleResults(pending.slice(i), error));
    }
    allResults.push(...batchResults);
    processed += candidates.length;
    failed += batchResults.filter((result) => result.status === 'error').length;
    onProgress?.({
      processed,
      total: pending.length,
      failed,
    });
  }

  return allResults;
};

export const pullTransactionsFromCloud = async (year: string): Promise<PullTransactionsResult> => {
  const normalizedYear = year.trim();
  const summary = createEmptyPullSummary();
  const entries: PullReportEntry[] = [];

  if (!normalizedYear) {
    return {
      report: await persistPullReport(
        createPullReportRecord(year, summary, entries, 'Sync year is required')
      ),
    };
  }

  const config = await getSyncConfig();
  if (!config) {
    return {
      report: await persistPullReport(
        createPullReportRecord(normalizedYear, summary, entries, 'Sync config missing')
      ),
    };
  }

  if (isOffline()) {
    return {
      report: await withCurrentConfig(config, () => persistPullReport(
        createPullReportRecord(normalizedYear, summary, entries, 'Device offline')
      )),
    };
  }

  // Request-local only. A missing ID at apply time may be a concurrent delete.
  const initialIds = new Set(await db.transactions.toCollection().primaryKeys());
  const error = await protocolError(config);
  const pullResponse = error ? { error, items: [] } : await fetchPullItemsWithConfig(config, normalizedYear, initialIds);
  if (pullResponse.error) {
    return {
      report: await withCurrentConfig(config, () => persistPullReport(
        createPullReportRecord(normalizedYear, summary, entries, pullResponse.error)
      )),
    };
  }

  const pushBackItems = await withCurrentConfig(config, () =>
    mergePullItems(config, normalizedYear, initialIds, pullResponse.items ?? [], summary, entries)
  );

  if (pushBackItems.length > 0) {
    const uniquePushBackItems = Array.from(new Map(pushBackItems.map((item) => [item.id, item])).values());
    const pushResults = await upload(config, uniquePushBackItems);

    const pushResultMap = new Map(pushResults.map((result) => [result.id, result]));
    for (const entry of entries) {
      if (entry.action !== 'pushedLocalUpdateToCloud' && entry.action !== 'insertedLocalOnlyToCloud') continue;
      const result = pushResultMap.get(entry.transactionId);
      if (!result || result.status === 'error') {
        if (entry.action === 'pushedLocalUpdateToCloud') {
          summary.pushedLocalUpdateToCloud -= 1;
        } else {
          summary.insertedLocalOnlyToCloud -= 1;
        }
        entry.action = 'failed';
        entry.errorMessage = result?.message || 'Push back failed';
        entry.reason = 'push_back_failed';
        summary.failed += 1;
      } else if (entry.after) {
        entry.after = {
          ...entry.after,
          syncStatus: 'synced',
          lastSyncError: undefined,
        };
      }
    }
  }

  const report = createPullReportRecord(normalizedYear, summary, entries);
  return {
    report: await withCurrentConfig(config, () => persistPullReport(report)),
  };
};

const mergePullItems = async (
  config: SyncConfig,
  normalizedYear: string,
  initialIds: ReadonlySet<string>,
  items: PullApiItem[],
  summary: PullReportSummary,
  entries: PullReportEntry[]
): Promise<Transaction[]> => {
  // IDs are global. Only the push-back candidates are scoped to this year.
  const all = await db.transactions.toArray();
  const localById = new Map(all.map(tx => [tx.id, tx]));
  const localTransactions = all.filter(tx => getTransactionYear(tx) === normalizedYear &&
    (isMockSyncConfig(config) ? isMockDemoTransactionId(tx.id, normalizedYear) : !isMockDemoTransactionId(tx.id)));
  const cloudById = new Map<string, Transaction>();
  const pushBackItems: Transaction[] = [];

  for (const rawItem of items) {
    summary.fetched += 1;

    try {
      const cloudTx = normalizePullItem(rawItem);
      if (!cloudById.get(cloudTx.id)?.deleted) cloudById.set(cloudTx.id, cloudTx);
    } catch (error: unknown) {
      const transactionId = String(rawItem?.id || '');
      markFailedEntry(
        entries,
        summary,
        transactionId || '(unknown)',
        'invalid_cloud_item',
        normalizeErrorMessage(error, 'Invalid cloud item')
      );
    }
  }

  for (const [transactionId, cloudTx] of cloudById.entries()) {
    const localTx = localById.get(transactionId);

    if (!localTx && initialIds.has(transactionId)) {
      markFailedEntry(entries, summary, transactionId, 'deleted_during_pull',
        '拉取期間本機已刪除，本次未重新匯入。', undefined, cloudTx);
      continue;
    }
    if (!localTx) {
      const nextTx: Transaction = {
        ...cloudTx,
        syncStatus: 'synced',
        lastSyncError: undefined,
      };
      try {
        if (shouldSimulateMockLocalWriteFailure(config, transactionId)) {
          throw new Error('Mock local write failure');
        }
        await db.transactions.put(nextTx);
        entries.push({
          transactionId,
          action: 'insertedFromCloud',
          reason: 'cloud_only',
          after: cloneTransactionSnapshot(nextTx),
        });
        summary.insertedFromCloud += 1;
      } catch (error: unknown) {
        markFailedEntry(
          entries,
          summary,
          transactionId,
          'local_write_failed',
          normalizeErrorMessage(error, 'Failed to write cloud transaction'),
          undefined,
          nextTx
        );
      }
      continue;
    }

    const comparison = compareLocalAndCloud(localTx, cloudTx);
    if (comparison === 'same') {
      entries.push({
        transactionId,
        action: 'unchanged',
        reason: 'identical',
      });
      summary.unchanged += 1;
      continue;
    }

    if (comparison === 'cloud') {
      const reason = cloudTx.deleted ? 'tombstone' : Number(localTx.version || 0) !== Number(cloudTx.version || 0)
        ? 'cloud_newer_version'
        : Number(localTx.updatedAt || 0) !== Number(cloudTx.updatedAt || 0)
          ? 'cloud_newer_updatedAt'
          : 'content_mismatch';
      const nextTx: Transaction = {
        ...(cloudTx.deleted ? { ...localTx, deleted: cloudTx.deleted, updatedAt: cloudTx.updatedAt, version: cloudTx.version } : cloudTx),
        syncStatus: 'synced',
        lastSyncError: undefined,
      };
      try {
        if (shouldSimulateMockLocalWriteFailure(config, transactionId)) {
          throw new Error('Mock local write failure');
        }
        await db.transactions.put(nextTx);
        entries.push({
          transactionId,
          action: 'updatedFromCloud',
          reason,
          before: cloneTransactionSnapshot(localTx),
          after: cloneTransactionSnapshot(nextTx),
        });
        summary.updatedFromCloud += 1;
      } catch (error: unknown) {
        markFailedEntry(
          entries,
          summary,
          transactionId,
          'local_write_failed',
          normalizeErrorMessage(error, 'Failed to update local transaction from cloud'),
          localTx,
          nextTx
        );
      }
      continue;
    }

    if (!localTx.deleted && getTransactionYear(localTx) !== normalizedYear) {
      markFailedEntry(entries, summary, transactionId, 'year_conflict',
        '本機較新且已跨年度，保留本機資料，未向原年度回推。', localTx, cloudTx);
      continue;
    }
    const reason = localTx.deleted ? 'tombstone' : Number(localTx.version || 0) !== Number(cloudTx.version || 0)
      ? 'local_newer_version'
      : 'local_newer_updatedAt';
    const pushBackTx: Transaction = {
      ...localTx,
      syncStatus: 'pending',
      lastSyncError: undefined,
    };
    try {
      if (shouldSimulateMockLocalWriteFailure(config, transactionId)) {
        throw new Error('Mock local write failure');
      }
      if (!await updateUploadStatus(pushBackTx, 'pending')) {
        throw new Error('Local transaction changed before push back');
      }
      pushBackItems.push(pushBackTx);
      entries.push({
        transactionId,
        action: 'pushedLocalUpdateToCloud',
        reason,
        before: cloneTransactionSnapshot(cloudTx),
        after: cloneTransactionSnapshot(pushBackTx),
      });
      summary.pushedLocalUpdateToCloud += 1;
    } catch (error: unknown) {
      markFailedEntry(
        entries,
        summary,
        transactionId,
        'local_write_failed',
        normalizeErrorMessage(error, 'Failed to prepare local transaction for push back'),
        cloudTx,
        pushBackTx
      );
    }
  }

  for (const localTx of localTransactions) {
    if (cloudById.has(localTx.id)) continue;
    const pushBackTx: Transaction = {
      ...localTx,
      syncStatus: 'pending',
      lastSyncError: undefined,
    };
    try {
      if (shouldSimulateMockLocalWriteFailure(config, localTx.id)) {
        throw new Error('Mock local write failure');
      }
      if (!await updateUploadStatus(pushBackTx, 'pending')) {
        throw new Error('Local transaction changed before push back');
      }
      pushBackItems.push(pushBackTx);
      entries.push({
        transactionId: localTx.id,
        action: 'insertedLocalOnlyToCloud',
        reason: 'local_only',
        after: cloneTransactionSnapshot(pushBackTx),
      });
      summary.insertedLocalOnlyToCloud += 1;
    } catch (error: unknown) {
      markFailedEntry(
        entries,
        summary,
        localTx.id,
        'local_write_failed',
        normalizeErrorMessage(error, 'Failed to prepare local-only transaction for push back'),
        localTx,
        pushBackTx
      );
    }
  }

  return pushBackItems;
};
