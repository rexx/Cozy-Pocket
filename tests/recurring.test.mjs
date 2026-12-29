import { test, expect } from 'vitest';
import { dates, pending, localDay, validSchedule } from '../services/recurrence';
import { accessError } from '../services/recurringService';
import { parseSettingsBackup } from '../services/settingsBackupService';
import { vi } from 'vitest';

const rule = { id: 'a', frequency: 'month', interval: 1, start: '2024-01-31', since: '2024-01-31', end: '', enabled: true };
test('leap month restores the original anchor', () => {
  expect(dates(rule, rule.start, '2024-04-30')).toEqual(['2024-01-31','2024-02-29','2024-03-31','2024-04-30']);
});
test('non-leap February and year rollover', () => {
  expect(dates(rule,'2024-12-01','2025-03-31')).toEqual(['2024-12-31','2025-01-31','2025-02-28','2025-03-31']);
});
test('weekly interval, DST boundary, inclusive end', () => {
  expect(dates({...rule, frequency:'week', interval:2, start:'2024-03-03', end:'2024-03-17'},'2024-03-01','2024-04-03')).toEqual(['2024-03-03','2024-03-17']);
});
test('unresolved dates include only missing receipts', () => {
  expect(pending(rule,{'a/2024-02-29':'skip','a/2024-03-31':'123'},'2024-04-30')).toEqual(['2024-01-31','2024-04-30']);
  expect(pending({...rule,enabled:false},{},'2024-04-30')).toEqual([]);
});
test('invalid dates and intervals are rejected', () => {
  for (const patch of [{start:'2023-02-29'},{interval:0},{interval:1.2},{end:'2023-12-12'}]) expect(validSchedule({...rule,...patch})).toBe(false);
});
test('local day follows civil time', () => {
  expect(localDay(new Date(2024,1,29,23,59))).toBe('2024-02-29');
});
test('reject a foreign owner, missing history or changed timezone', () => {
  vi.stubGlobal('localStorage',{getItem:()=> 'device'});
  try {
    const b={owner:'device',zone:Intl.DateTimeFormat().resolvedOptions().timeZone,revision:1,retired:false,receiptCount:0,receipts:{},rules:[]};
    expect(accessError(b)).toBe('');
    for (const patch of [{owner:'other'},{retired:true},{receiptCount:1},{zone:'foreign'}]) expect(accessError({...b,...patch})).toBeTruthy();
    expect(accessError()).toBeTruthy();
  } finally { vi.unstubAllGlobals(); }
});
test('settings restore never claims a recurring book', () => {
  const normal={key:'defaultCurrency',value:'USD'};
  const result=parseSettingsBackup({schemaVersion:1,settings:[normal,{key:'cozy.recurring.v1',value:{}}]});
  expect(result.backup.settings).toEqual([normal]);
});
