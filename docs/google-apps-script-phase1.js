/**
 * Cozy Pocket - Google Apps Script (Phase 1)
 * - action: "createV2" (upsert by id)
 * - action: "getV2" (fetch by year for manual year sync)
 * - payload: { token, protocolVersion: 2, action, items?: Transaction[], year?: string }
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
  'deleted',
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

    if (body.action === 'capabilities') {
      return json({ status: 'success', protocolVersion: 2, softDelete: true });
    }
    if (body.protocolVersion !== 2 || !['createV2', 'getV2'].includes(body.action)) {
      return json({ status: 'error', message: 'Update Cozy Pocket App to protocol v2' });
    }
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      return dispatch(ss, body);
    } finally {
      try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); }
    }
  } catch (err) {
    return json({ status: 'error', message: String(err && err.message ? err.message : err) });
  }
}

function dispatch(ss, body) {
  try {
    if (body.action === 'createV2') {
      const items = Array.isArray(body.items) ? body.items : [];
      if (items.length === 0) {
        return json({ status: 'error', message: 'items is required and must be a non-empty array' });
      }

      const results = processCreateItems(ss, items);
      return json({ status: 'success', protocolVersion: 2, results: results });
    }

    if (body.action === 'getV2') {
      const year = String(body.year || '').trim();
      if (!year) {
        return json({ status: 'error', message: 'year is required for action=get' });
      }

      return json({ status: 'success', protocolVersion: 2, year: year, items: processGetItems(ss, year) });
    }

    return json({ status: 'error', message: 'Invalid action. Supported actions: capabilities, createV2, getV2.' });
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
  const yearState = Object.create(null);
  const copies = new Map();
  const seen = new Set();
  for (const sheet of yearSheets(ss)) {
    const records = loadRecordMap(sheet);
    for (const id of Object.keys(records)) {
      if (!copies.has(id)) copies.set(id, []);
      copies.get(id).push({ sheet, ...records[id] });
    }
  }

  for (let i = 0; i < items.length; i++) {
    const item = items[i] || {};
    const id = String(item.id || '').trim();
    if (!id) {
      results.push({ id: '', status: 'error', message: 'Missing id' });
      continue;
    }

    try {
      if (seen.has(id)) throw Error('Duplicate request ID');
      seen.add(id);
      const deleted = marker(item.deleted, item.version, item.updatedAt);
      const matches = copies.get(id) || [];
      if (deleted && matches.length) {
        // Never rewrite the original values (including literal text) on deletion.
        for (const record of matches) {
          if (record.deleted) continue;
          const updatedAt = Math.max(item.updatedAt, record.updatedAt + 1);
          const version = Math.max(item.version, record.version + 1);
          marker(deleted, version, updatedAt);
          record.sheet.getRange(record.row, SHEET_COLUMN.updatedAt + 1, 1, 3)
            .setValues([[updatedAt, version, deleted]]);
        }
        results.push({ id, status: 'success', message: 'Deleted' });
        continue;
      }
      if (matches.some(record => record.deleted)) throw Error('Deleted ID: pull to reconcile');
      const year = deriveYear(item);
      if (!/^\d{4}$/.test(year)) throw Error('Unsupported year');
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
        deleted,
      ];
      if (id.startsWith('=') || (deleted && row.some(value => typeof value === 'string' && value.startsWith('=')))) {
        throw Error('Unsafe formula in new tombstone');
      }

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
        state.sheet.getRange(entry.row, 1, 1, SHEET_COLUMN.deleted)
          .setValues([entry.values.slice(0, SHEET_COLUMN.deleted)]);
      });
    } catch (err) {
      markBatchFailure(results, state.updateItemIds, 'Update failed', year, err);
    }

    if (!state.rowsToAppend.length) return;

    try {
      const startRow = state.sheet.getLastRow() + 1;
      const range = state.sheet.getRange(startRow, 1, state.rowsToAppend.length, SHEET_HEADERS.length);
      state.sheet.getRange(startRow, 1, state.rowsToAppend.length, 1).setNumberFormat('@');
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
  if (sheet && sheet.getMaxColumns() < SHEET_HEADERS.length) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), SHEET_HEADERS.length - sheet.getMaxColumns());
  }
  if (!sheet) {
    sheet = ss.insertSheet(year);
    sheet.getRange(1, 1, 1, SHEET_HEADERS.length).setValues([SHEET_HEADERS]);
  } else if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, SHEET_HEADERS.length).setValues([SHEET_HEADERS]);
  } else {
    const markerColumn = sheet.getRange(1, SHEET_COLUMN.deleted + 1, sheet.getLastRow(), 1);
    if (markerColumn.getFormulas().some(row => row[0])) throw Error('Deletion marker must be literal');
    const headerValues = sheet.getRange(1, 1, 1, SHEET_HEADERS.length).getValues()[0];
    for (let i = 0; i < SHEET_HEADERS.length; i++) {
      if (String(headerValues[i] || '').trim() !== SHEET_HEADERS[i]) {
        if (i !== SHEET_COLUMN.deleted || headerValues[i] !== '' || (sheet.getLastRow() > 1 &&
            sheet.getRange(2, i + 1, sheet.getLastRow() - 1, 1).getValues().some(row => row[0] !== ''))) {
          throw Error('Unexpected year tab columns');
        }
        sheet.getRange(1, i + 1).setValue(SHEET_HEADERS[i]);
      }
    }
  }
  return sheet;
}

function loadRecordMap(sheet) {
  const map = Object.create(null);
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return map;

  const values = sheet.getRange(2, 1, lastRow - 1, SHEET_HEADERS.length).getValues();
  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const id = String(row[SHEET_COLUMN.id] || '').trim();
    if (!id) continue;
    if (map[id]) throw Error('Duplicate ID on year tab');
    map[id] = {
      deleted: marker(row[SHEET_COLUMN.deleted], row[SHEET_COLUMN.version], row[SHEET_COLUMN.updatedAt]),
      row: i + 2,
      appendIndex: -1,
      updatedAt: toNumber(row[SHEET_COLUMN.updatedAt], 0),
      version: toNumber(row[SHEET_COLUMN.version], 0),
    };
  }
  return map;
}

function marker(value, version, updatedAt) {
  if (value === '' || value === undefined) return '';
  if (value !== 'DELETE' || !Number.isSafeInteger(version) || version < 1 ||
      !Number.isSafeInteger(updatedAt) || updatedAt < 1e12) throw Error('Invalid deletion marker or revision');
  return value;
}

function yearSheets(ss) {
  return ss.getSheets().filter(sheet => /^\d{4}$/.test(sheet.getName()) && sheet.getLastRow())
    .map(sheet => getOrCreateYearSheet(ss, sheet.getName()));
}

// A moved transaction can have a different year on another device.
function processGetItems(ss, year) {
  const items = new Map();
  for (const sheet of yearSheets(ss)) {
    for (const item of readItems(sheet)) {
      if (item.deleted || (sheet.getName() === year && !items.get(item.id)?.deleted)) items.set(item.id, item);
    }
  }
  return Array.from(items.values());
}

function readItems(sheet) {
  if (!sheet || sheet.getLastRow() <= 1) {
    return [];
  }

  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, SHEET_HEADERS.length).getValues();
  return values.map(function (row) {
    return {
      deleted: marker(row[SHEET_COLUMN.deleted], row[SHEET_COLUMN.version], row[SHEET_COLUMN.updatedAt]),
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
