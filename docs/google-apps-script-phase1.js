/**
 * Cozy Pocket - Google Apps Script (Phase 1)
 * - action: "recurringV1" (single-writer rule snapshots)
 * - action: "create" (upsert by id)
 * - action: "get" (fetch by year for manual year sync)
 * - payload: { token, action, items?: Transaction[], year?: string }
 * - response: 200-wrapping JSON with per-item results or fetched items
 *
 * Setup:
 * 1) Open your Google Sheet -> Extensions -> Apps Script
 * 2) Paste this file content
 * 3) Set Script Property: SYNC_TOKEN = <your token>
 * 4) Deploy Web App (Execute as: Me, Who has access: Anyone)
 */

const TOKEN_PROPERTY_KEY = 'SYNC_TOKEN';
const SHEET_HEADERS = [
  'id',
  'type',
  'amount',
  'currency',
  'categoryId',
  'subCategoryId',
  'name',
  'merchant',
  'note',
  'timestamp',
  'readableDateTime',
  'paymentMethod',
  'tags',
  'updatedAt',
  'version',
];

const SHEET_COLUMN = SHEET_HEADERS.reduce((columns, name, index) => {
  columns[name] = index;
  return columns;
}, {});

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return json({ status: 'error', message: 'Missing request body' });
    }

    const body = parseRequestBody(e);
    const token = String(body.token || '').trim();
    const expectedToken = String(PropertiesService.getScriptProperties().getProperty(TOKEN_PROPERTY_KEY) || '').trim();

    if (!expectedToken || !token || token !== expectedToken) {
      return json({ status: 'unauthorized' });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (body.action === 'recurringV1') {
      return json(withSheetLock(() => recurringExchange(ss, body)));
    }
    if (body.action === 'create') {
      const items = Array.isArray(body.items) ? body.items : [];
      if (items.length === 0) {
        return json({ status: 'error', message: 'items is required and must be a non-empty array' });
      }

      const results = withSheetLock(() => processCreateItems(ss, items));
      return json({ status: 'success', results: results });
    }

    if (body.action === 'get') {
      const year = String(body.year || '').trim();
      if (!year) {
        return json({ status: 'error', message: 'year is required for action=get' });
      }

      return json({ status: 'success', year: year, items: processGetItems(ss, year) });
    }

    return json({ status: 'error', message: 'Invalid action. Supported actions: create, get, recurringV1.' });
  } catch (err) {
    return json({ status: 'error', message: String(err && err.message ? err.message : err) });
  }
}

function parseRequestBody(e) {
  const raw = String((e && e.postData && e.postData.contents) || '').trim();
  if (!raw) return {};

  // Supports both:
  // 1) application/json raw body
  // 2) application/x-www-form-urlencoded with payload=<json>
  const formPayload = e && e.parameter && typeof e.parameter.payload === 'string'
    ? e.parameter.payload
    : '';

  if (formPayload) {
    return JSON.parse(formPayload);
  }

  return JSON.parse(raw);
}

function processCreateItems(ss, items) {
  const results = [];
  const yearState = {};

  for (let i = 0; i < items.length; i++) {
    const item = items[i] || {};
    const id = String(item.id || '').trim();
    if (!id) {
      results.push({ id: '', status: 'error', message: 'Missing id' });
      continue;
    }

    try {
      const year = deriveYear(item);
      if (!yearState[year]) {
        const sheet = getOrCreateYearSheet(ss, year);
        yearState[year] = {
          sheet: sheet,
          recordMap: loadRecordMap(sheet),
          rowsToAppend: [],
          rowsToUpdate: [],
          appendItemIds: [],
          updateItemIds: [],
        };
      }

      const state = yearState[year];
      const incomingTimestamp = normalizeEpochSeconds(item.timestamp);
      const incomingUpdatedAt = toNumber(item.updatedAt, incomingTimestamp > 0 ? incomingTimestamp * 1000 : Date.now());
      const incomingVersion = toNumber(item.version, 1);
      const incomingReadableDateTime = String(item.readableDateTime || formatReadableDateTime(incomingTimestamp));

      const row = [
        id,
        String(item.type || ''),
        Number(item.amount || 0),
        String(item.currency || ''),
        String(item.categoryId || ''),
        String(item.subCategoryId || ''),
        String(item.name || ''),
        String(item.merchant || ''),
        String(item.note || ''),
        incomingTimestamp,
        incomingReadableDateTime,
        String(item.paymentMethod || ''),
        String(item.tags || ''),
        incomingUpdatedAt,
        incomingVersion,
      ];

      const existing = state.recordMap[id];
      if (!existing) {
        state.rowsToAppend.push(row);
        state.appendItemIds.push(id);
        state.recordMap[id] = {
          row: -1,
          appendIndex: state.rowsToAppend.length - 1,
          version: incomingVersion,
          updatedAt: incomingUpdatedAt,
        };
        results.push({ id: id, status: 'success', message: 'Inserted' });
        continue;
      }

      const decision = resolveSyncDecision(existing, incomingVersion, incomingUpdatedAt);

      if (decision === 'update') {
        if (existing.row > 1) {
          state.rowsToUpdate.push({ row: existing.row, values: row });
          state.updateItemIds.push(id);
        } else if (typeof existing.appendIndex === 'number') {
          state.rowsToAppend[existing.appendIndex] = row;
        }
        state.recordMap[id] = {
          row: existing.row,
          appendIndex: existing.appendIndex,
          version: incomingVersion,
          updatedAt: incomingUpdatedAt,
        };
        results.push({ id: id, status: 'success', message: 'Updated' });
      } else if (decision === 'conflict') {
        results.push({ id: id, status: 'error', message: 'Conflict: stale version' });
      } else {
        results.push({ id: id, status: 'skipped', message: 'Already up-to-date' });
      }
    } catch (err) {
      results.push({
        id: id,
        status: 'error',
        message: String(err && err.message ? err.message : err),
      });
    }
  }

  // Bulk append per year tab to reduce API calls.
  Object.keys(yearState).forEach(function (year) {
    const state = yearState[year];

    try {
      state.rowsToUpdate.forEach(function (entry) {
        state.sheet.getRange(entry.row, 1, 1, SHEET_HEADERS.length).setValues([entry.values]);
      });
    } catch (err) {
      markBatchFailure(results, state.updateItemIds, 'Update failed', year, err);
    }

    if (!state.rowsToAppend.length) return;

    try {
      const startRow = state.sheet.getLastRow() + 1;
      const range = state.sheet.getRange(startRow, 1, state.rowsToAppend.length, SHEET_HEADERS.length);
      range.setValues(state.rowsToAppend);
    } catch (err) {
      markBatchFailure(results, state.appendItemIds, 'Append failed', year, err);
    }
  });

  return results;
}

function markBatchFailure(results, ids, action, year, err) {
  const errMessage = String(err && err.message ? err.message : err);
  const message = action + ' for sheet ' + year + ': ' + errMessage;

  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    for (let j = results.length - 1; j >= 0; j--) {
      if (results[j].id === id) {
        results[j] = { id: id, status: 'error', message: message };
        break;
      }
    }
  }
}

function deriveYear(item) {
  const ts = normalizeEpochSeconds(item.timestamp);
  if (ts > 0 && isFinite(ts)) {
    return String(new Date(ts * 1000).getFullYear());
  }
  return String(new Date().getFullYear());
}

function getOrCreateYearSheet(ss, year) {
  let sheet = ss.getSheetByName(year);
  if (!sheet) {
    sheet = ss.insertSheet(year);
    sheet.getRange(1, 1, 1, SHEET_HEADERS.length).setValues([SHEET_HEADERS]);
  } else if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, SHEET_HEADERS.length).setValues([SHEET_HEADERS]);
  } else {
    const headerValues = sheet.getRange(1, 1, 1, SHEET_HEADERS.length).getValues()[0];
    for (let i = 0; i < SHEET_HEADERS.length; i++) {
      if (String(headerValues[i] || '').trim() !== SHEET_HEADERS[i]) {
        sheet.getRange(1, i + 1).setValue(SHEET_HEADERS[i]);
      }
    }
  }
  return sheet;
}

function loadRecordMap(sheet) {
  const map = {};
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return map;

  const values = sheet.getRange(2, 1, lastRow - 1, SHEET_HEADERS.length).getValues();
  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const id = String(row[SHEET_COLUMN.id] || '').trim();
    if (!id) continue;
    map[id] = {
      row: i + 2,
      appendIndex: -1,
      updatedAt: toNumber(row[SHEET_COLUMN.updatedAt], 0),
      version: toNumber(row[SHEET_COLUMN.version], 0),
    };
  }
  return map;
}

function processGetItems(ss, year) {
  const sheet = ss.getSheetByName(year);
  if (!sheet || sheet.getLastRow() <= 1) {
    return [];
  }

  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, SHEET_HEADERS.length).getValues();
  return values.map(function (row) {
    return {
      id: String(row[SHEET_COLUMN.id] || '').trim(),
      type: String(row[SHEET_COLUMN.type] || ''),
      amount: Number(row[SHEET_COLUMN.amount] || 0),
      currency: String(row[SHEET_COLUMN.currency] || ''),
      categoryId: String(row[SHEET_COLUMN.categoryId] || ''),
      subCategoryId: String(row[SHEET_COLUMN.subCategoryId] || ''),
      name: String(row[SHEET_COLUMN.name] || ''),
      merchant: String(row[SHEET_COLUMN.merchant] || ''),
      note: String(row[SHEET_COLUMN.note] || ''),
      timestamp: toNumber(row[SHEET_COLUMN.timestamp], 0),
      readableDateTime: String(row[SHEET_COLUMN.readableDateTime] || ''),
      paymentMethod: String(row[SHEET_COLUMN.paymentMethod] || ''),
      tags: String(row[SHEET_COLUMN.tags] || ''),
      updatedAt: toNumber(row[SHEET_COLUMN.updatedAt], 0),
      version: toNumber(row[SHEET_COLUMN.version], 1),
    };
  }).filter(function (item) {
    return item.id;
  });
}

function resolveSyncDecision(existing, incomingVersion, incomingUpdatedAt) {
  if (incomingVersion > existing.version) return 'update';
  if (incomingVersion < existing.version) return 'conflict';

  if (incomingUpdatedAt > existing.updatedAt) return 'update';
  if (incomingUpdatedAt < existing.updatedAt) return 'conflict';
  return 'skip';
}

function toNumber(value, fallback) {
  const num = Number(value);
  return isFinite(num) ? num : fallback;
}

function normalizeEpochSeconds(value) {
  const num = Number(value || 0);
  if (!isFinite(num) || num <= 0) return 0;
  return num >= 1000000000000 ? Math.floor(num / 1000) : Math.floor(num);
}

function formatReadableDateTime(epochSeconds) {
  if (!epochSeconds) return '';
  const d = new Date(epochSeconds * 1000);
  return [
    d.getFullYear(),
    '-',
    pad2(d.getMonth() + 1),
    '-',
    pad2(d.getDate()),
    ' ',
    pad2(d.getHours()),
    ':',
    pad2(d.getMinutes()),
  ].join('');
}

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

function json(obj) {
  // 200-wrapping: always return HTTP 200 with status in JSON body.
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// One bound script per spreadsheet. The writer verifier is never returned.
function withSheetLock(task) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const result = task();
    SpreadsheetApp.flush();
    return result;
  } finally { lock.releaseLock(); }
}

// Receipt insertion order is append-only. Only release advances this prefix.
// The original proof stays immutable even when the transaction is edited.
function verifyRecurringRows(ss, data, verified = 0, evidence = {}) {
  const targets = Object.entries(data.receipts).filter(pair => pair[1] !== 'skip');
  if (!targets.length) return;
  const byId = new Map();
  for (const sheet of ss.getSheets()) {
    if (!/^\d{4}$/.test(sheet.getName())) continue;
    for (const row of processGetItems(ss, sheet.getName())) {
      byId.set(row.id, byId.has(row.id) ? null : JSON.stringify(SHEET_HEADERS
        .filter(k => k !== 'readableDateTime').map(k => row[k])));
    }
  }
  const sealed = new Set(Object.keys(data.receipts).slice(0, verified));
  for (const [key,id] of targets) {
    const current = byId.get(id);
    const original = data.proofs[key];
    const observed = Object.prototype.hasOwnProperty.call(evidence, key) ? evidence[key] : original;
    if (!original || !current || observed !== current) throw Error('Unverified transaction');
    if (original === current) continue;
    const prior = JSON.parse(original);
    const row = JSON.parse(current);
    // The occurrence key and transaction ID are immutable. Transaction time
    // is editable. Only a successor accepted by the normal GAS writer can
    // differ from the sealed proof; a tie would skip, not replace, the row.
    if (!sealed.has(key) || !Array.isArray(prior) || prior.length !== 14 ||
        prior[0] !== id || row[0] !== id || !Number.isFinite(row[9]) || row[9] <= 0 ||
        !Number.isSafeInteger(prior[13]) || prior[13] < 1 || !Number.isSafeInteger(prior[12]) ||
        !Number.isSafeInteger(row[13]) || !Number.isSafeInteger(row[12]) ||
        resolveSyncDecision({ version: prior[13], updatedAt: prior[12] }, row[13], row[12]) !== 'update' ||
        !['支出','收入'].includes(row[1]) || !Number.isFinite(row[2]) ||
        !row[3] || !row[4] || !row[10]) throw Error('Unverified transaction');
  }
}

function validateRecurring(old, next) {
  if (!next || !Array.isArray(next.rules) || !Array.isArray(next.removed) ||
      !next.receipts || typeof next.receipts !== 'object' || Array.isArray(next.receipts) ||
      typeof next.proofs !== 'object' || Array.isArray(next.proofs) || !Number.isSafeInteger(next.revision) || next.revision < 1 ||
      !next.zone || !next.proofs || Object.keys(next.receipts).length !== next.receiptCount ||
      Object.keys(next).some(k => !['rules','zone','revision','receipts','receiptCount','removed','proofs'].includes(k))) throw Error('Invalid snapshot');
  const ids = next.rules.map(r => r.id).concat(next.removed);
  const posted = Object.values(next.receipts).filter(id => id !== 'skip');
  if (new Set(ids).size !== ids.length || new Set(posted).size !== posted.length ||
      posted.some(id => !/^\d{13}$/.test(id))) throw Error('Repeated identity');
  if (!old) return;
  const keys = Object.keys(next.receipts);
  if (Object.keys(old.receipts).some((key, index) => key !== keys[index])) throw Error('Reordered receipts');
  if (old.zone !== next.zone || old.revision > next.revision ||
      (old.revision === next.revision && JSON.stringify(old) !== JSON.stringify(next)) ||
      old.removed.some(id => !next.removed.includes(id)) ||
      old.rules.some(r => !ids.includes(r.id)) ||
      Object.keys(old.receipts).some(k => old.receipts[k] !== next.receipts[k] ||
        old.proofs[k] !== next.proofs[k])) throw Error('Stale or divergent history');
}

function recurringExchange(ss, req) {
  const name = '_CozyRecurringV1';
  let sheet = ss.getSheetByName(name);
  let state = sheet ? JSON.parse(sheet.getRange(1, 1).getValue()) : null;
  if (sheet) {
    if (!state || !state.id || !Number.isSafeInteger(state.epoch) || state.epoch < 1 ||
        !Array.isArray(state.retired) || typeof state.holder !== 'string' ||
        (!state.holder && !state.retired.length)) throw Error('Incomplete recurring state');
    validateRecurring(null, state.data);
    if (state.verified !== undefined && (!Number.isSafeInteger(state.verified) ||
        state.verified < 0 || state.verified > state.data.receiptCount ||
        (state.verified && !state.retired.length))) throw Error('Invalid release history');
  }
  const key = typeof req.writer === 'string' && req.writer.length === 36
    ? Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, req.writer)) : '';
  const reply = () => ({ status: 'success', protocol: 1, book: state ? {
    verified: state.verified || 0,
    overhead: JSON.stringify(state).length - JSON.stringify(state.data).length,
    id: state.id, epoch: state.epoch, released: !state.holder, data: state.data,
    mine: !!key && state.holder === key,
  } : null });
  if (req.op === 'read') return reply();
  if (!key) throw Error('Writer required');
  if (req.op === 'init') {
    if (sheet) throw Error('Already initialized');
    validateRecurring(null, req.data);
    state = { id: Utilities.getUuid(), epoch: 1, holder: key, retired: [], data: req.data };
  } else {
    if (!state || state.id !== req.id || state.epoch !== req.epoch ||
        state.data.revision !== req.base) throw Error('Refresh required');
    if (req.op === 'verifyClaim') {
      if (state.holder !== key) throw Error('Not writer');
      verifyRecurringRows(ss, state.data, state.verified, req.evidence);
      return reply();
    }
    if (req.op === 'preflight') {
      if (state.holder !== key) throw Error('Not writer');
      validateRecurring(state.data, req.data);
      verifyRecurringRows(ss, req.data, state.verified, req.evidence);
      const released = { ...state, verified: req.data.receiptCount, data: req.data, epoch: state.epoch + 1,
        holder: '', retired: state.retired.concat(key) };
      if (JSON.stringify({ ...released, holder: key, epoch: released.epoch + 1 }).length > 45000) throw Error('Recurring capacity exceeded');
      return { ...reply(), ready: true };
    }
    if (req.op === 'fence') {
      // Invalidate even a delayed release before permitting local writes again.
      if (state.holder !== key) throw Error('Not writer');
      state.epoch++;
    } else if (req.op === 'claim') {
      if (state.holder || state.retired.includes(key)) throw Error('Not released');
      verifyRecurringRows(ss, state.data, state.verified, req.evidence);
      state.holder = key;
      state.epoch++;
    } else {
      if (state.holder !== key || !['put','release'].includes(req.op)) throw Error('Not writer');
      validateRecurring(state.data, req.data);
      state.data = req.data;
      if (req.op === 'release') {
        verifyRecurringRows(ss, state.data, state.verified, req.evidence);
        state.verified = state.data.receiptCount;
        state.retired.push(state.holder);
        state.holder = '';
        state.epoch++;
      }
    }
  }
  const encoded = JSON.stringify(state);
  if (encoded.length > 45000) throw Error('Recurring capacity exceeded');
  if (!sheet) sheet = ss.insertSheet(name);
  sheet.getRange(1, 1).setValue(encoded);
  return reply();
}
