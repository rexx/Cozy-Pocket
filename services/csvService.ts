// CSV handling shared by the import and export paths: row splitting, the
// row <-> Transaction mapping, and the export download.
// No db access lives here; matching ids against the stored table stays with
// the caller.

import { Transaction } from '../types';
import { formatReadableDateTime, toEpochSeconds } from '../time';

export const CSV_HEADERS = ["id", "type", "amount", "currency", "categoryId", "subCategoryId", "name", "merchant", "note", "timestamp", "readableDateTime", "paymentMethod", "tags", "updatedAt", "version", "deleted"];

// What the import flow shows the user before committing. Everything except
// the local snapshot and duplicate count comes straight out of parseTransactionsFromCSV.
export interface ImportPreview {
  transactions: Transaction[];
  totalRows: number;
  validRows: number;
  invalidRows: number;
  rejected: { rowNumber: number; reason: string }[];
  duplicateWithExistingCount: number;
  snapshot: ReadonlyMap<string, Transaction>;
  duplicateInFileCount: number;
}

export interface ParsedTransactionsCSV {
  transactions: Transaction[];
  totalRows: number;
  validRows: number;
  invalidRows: number;
  rejected: { rowNumber: number; reason: string }[];
  duplicateInFileCount: number;
  // Every id in the file, collapsed to one entry each, for the caller's
  // lookup against the stored table.
  uniqueIds: string[];
}

// Splits on newlines that sit outside a quoted cell, so a cell may contain
// its own line breaks. Blank rows are dropped.
const scanRows = (text: string) => {
  const rows: { text: string; rowNumber: number }[] = [];
  let rowNumber = 1;
  let physicalLine = 1;
  let currentRow = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];
    if (char === '\r' || (char === '\n' && text[i - 1] !== '\r')) physicalLine++;
    if (char === '"') {
      if (inQuotes && nextChar === '"') { currentRow += '""'; i++; }
      else { inQuotes = !inQuotes; currentRow += '"'; }
    } else if (!inQuotes && (char === '\n' || char === '\r')) {
      if (currentRow.trim().length > 0) rows.push({ text: currentRow, rowNumber });
      rowNumber = physicalLine;
      currentRow = '';
      if (char === '\r' && nextChar === '\n') i++;
    } else { currentRow += char; }
  }
  if (currentRow.trim().length > 0) rows.push({ text: currentRow, rowNumber });
  if (inQuotes) throw new Error('第 ' + rowNumber + ' 行引號未閉合，請修正檔案');
  return rows;
};

export const splitCSVIntoRows = (text: string) => scanRows(text).map(row => row.text);

// Splits one row into cells, unescaping doubled quotes and stripping the
// surrounding quotes.
export const parseCSVLine = (line: string) => {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
      else { inQuotes = !inQuotes; }
    } else if (char === ',' && !inQuotes) { result.push(cur); cur = ''; }
    else { cur += char; }
  }
  result.push(cur);
  return result;
};

const validRow = /^(?:"(?:[^"]|"")*"|[^",]*)(?:,(?:"(?:[^"]|"")*"|[^",]*))*$/;

const optionalCounter = (value?: string) => {
  const n = Number(value);
  return value?.trim() && Number.isSafeInteger(n) && n >= 0 ? n : undefined;
};

export const parseTransactionsFromCSV = (text: string): ParsedTransactionsCSV => {
  if (!text) throw new Error('檔案內容為空');
  const lines = scanRows(text);
  if (lines.length < 2) throw new Error('檔案格式不正確或無資料');
  const header = lines[0].text.replace(/^\uFEFF/, '');
  if (!validRow.test(header)) throw new Error('CSV 標題引號位置錯誤');
  const headers = parseCSVLine(header).map(h => h.trim());
  if (new Set(headers).size !== headers.length) throw new Error('CSV 欄位名稱重複');
  if (headers.some(h => !h)) throw new Error('CSV 欄位名稱不可空白');
  const dataRows = lines.slice(1);
  const transactions: Transaction[] = [];
  const rejected: ParsedTransactionsCSV['rejected'] = [];
  for (const { text: line, rowNumber } of dataRows) {
    const values = parseCSVLine(line);
    const raw: Record<string, string> = Object.fromEntries(headers.map((key, i) => [key, values[i] ?? '']));
    const amount = Number(raw.amount);
    const timestamp = raw.timestamp?.trim()
      ? toEpochSeconds(Number(raw.timestamp))
      : Math.floor(Date.parse(raw.readableDateTime || '') / 1000);
    const reasons: string[] = [];
    if (values.length !== headers.length) reasons.push('欄位數量不符');
    if (!validRow.test(line)) reasons.push('引號位置錯誤');
    if (!raw.id?.trim()) reasons.push('缺少 ID');
    else if (raw.id !== raw.id.trim()) reasons.push('ID 首尾不可含空白');
    if (raw.type !== '支出' && raw.type !== '收入') reasons.push('交易類型錯誤');
    if (!raw.categoryId?.trim()) reasons.push('缺少類別');
    if (!raw.paymentMethod?.trim()) reasons.push('缺少付款方式');
    if (!raw.amount?.trim() || !Number.isFinite(amount)) reasons.push('金額錯誤');
    if (timestamp <= 0 || !Number.isFinite(new Date(timestamp * 1000).getTime())) reasons.push('交易時間錯誤');
    if (raw.deleted && (raw.deleted !== 'DELETE' || !optionalCounter(raw.version) ||
        (optionalCounter(raw.updatedAt) || 0) < 1e12)) reasons.push('刪除標記錯誤');
    if (reasons.length) {
      rejected.push({ rowNumber, reason: reasons.join('、') });
      continue;
    }
    transactions.push({
      ...(raw.deleted && { deleted: 'DELETE' as const, syncStatus: 'pending' as const }),
      id: raw.id, type: raw.type as Transaction['type'], amount, timestamp,
      currency: raw.currency || 'TWD', categoryId: raw.categoryId,
      subCategoryId: raw.subCategoryId, paymentMethod: raw.paymentMethod,
      name: raw.name || '', merchant: raw.merchant, tags: raw.tags, note: raw.note,
      readableDateTime: raw.readableDateTime || formatReadableDateTime(timestamp),
      updatedAt: optionalCounter(raw.updatedAt), version: optionalCounter(raw.version),
    });
  }

  const idCountMap = new Map<string, number>();
  for (const tx of transactions) {
    const count = idCountMap.get(tx.id) || 0;
    idCountMap.set(tx.id, count + 1);
  }

  return {
    transactions,
    totalRows: dataRows.length,
    validRows: transactions.length,
    invalidRows: rejected.length,
    rejected,
    duplicateInFileCount: Array.from(idCountMap.values()).filter((count) => count > 1).length,
    uniqueIds: Array.from(idCountMap.keys()),
  };
};

// Quotes every cell so embedded commas, quotes and line breaks survive the
// round trip back through splitCSVIntoRows / parseCSVLine.
export const buildTransactionsCSV = (transactions: Transaction[]): string => [
  CSV_HEADERS.join(','),
  ...transactions.map(t => [
    t.id,
    t.type,
    t.amount,
    t.currency || 'TWD',
    t.categoryId,
    t.subCategoryId || '',
    t.name || '',
    t.merchant || '',
    t.note || '',
    t.timestamp,
    t.readableDateTime || formatReadableDateTime(t.timestamp),
    t.paymentMethod,
    t.tags || '',
    t.updatedAt || '',
    t.version || '',
    t.deleted || ''
  ].map(val => `"${val.toString().replace(/"/g, '""')}"`).join(','))
].join('\n');

// The BOM keeps Excel from reading the UTF-8 bytes as the local codepage.
export const downloadCSV = (csvContent: string, fileName: string): void => {
  const blob = new Blob([`\ufeff${csvContent}`], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.setAttribute('href', url);
  link.setAttribute('download', fileName);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};
