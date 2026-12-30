import { test, expect } from 'vitest';
import { snapshot, follows, proof } from '../services/recurringSnapshot';
import { compareLocalAndCloud, toPayloadItem } from '../services/cloudSyncService';
import { parseTransactionsFromCSV, buildTransactionsCSV } from '../services/csvService';
import { parseSettingsBackup } from '../services/settingsBackupService';
import { pending } from '../services/recurrence';

const id = 'a7c63393-9bfa-44e6-8ee0-f5caf03c0000';
const rule = { id, name: 'Demo', type: '支出', amount: 12, categoryId:'food', currency:'TWD',
  paymentMethod:'cash', start:'2024-01-31', since:'2024-01-31', frequency:'month', interval:1,
  end:'', enabled:true, owner:'hidden' };
const key = id + '/2024-01-31';
const original = { owner:'hidden', link:{endpoint:'hidden'}, revision:3, zone:'Asia/Taipei',
  rules:[rule], removed:[], receiptCount:1, receipts:{[key]:'skip'} };
const data = snapshot(original);
const tx = {id:'rule-abc/2024-02-29',name:'Demo',type:'支出',amount:-12,categoryId:'food',
  currency:'TWD',paymentMethod:'cash',timestamp:1709164800,version:1,updatedAt:10};

test('backup projection excludes control fields even inside rules',()=>{
  const {backup}=parseSettingsBackup({schemaVersion:1,settings:[],recurring:original});
  expect(JSON.stringify(backup)).not.toContain('hidden');
  expect(backup.recurring).toEqual(data);
});
test('stale, divergent and overwritten receipts rejected',()=>{
  for(const update of [{revision:1},{rules:[]},{revision:4,receipts:{}},{revision:4,receipts:{[key]:'1700000000000'}}])
    expect(follows(data,{...data,...update})).toBe(false);
});
test('tombstones cannot disappear or overlap rules',()=>{
  const deleted={...data,revision:4,removed:[id],rules:[]};
  expect(follows(data,deleted)).toBe(true);
  expect(follows(deleted,{...data,revision:5})).toBe(false);
  expect(()=>snapshot({...data,removed:[id]})).toThrow();
});
test('receipt before transaction suppresses the occurrence',()=>{
  expect(pending(rule,{[key]:'1700000000000'},'2024-02-29')).toEqual(['2024-02-29']);
  expect(()=>snapshot({...original,receiptCount:2,receipts:{[key]:'1700000000000',[id+'/2024-02-29']:'1700000000000'}})).toThrow();
});
test('conflicting transaction content cannot certify a handoff',()=>{
  expect(proof(tx)).not.toBe(proof({...tx,name:'other'}));
  expect(proof(tx)).toBe(proof({...tx,readableDateTime:'other',syncStatus:'error'}));
});
test('hypothetical deterministic ID survives CSV and upload, ties still prefer cloud on pull',()=>{
  expect(parseTransactionsFromCSV(buildTransactionsCSV([tx])).transactions[0].id).toBe(tx.id);
  expect(toPayloadItem(tx).id).toBe(tx.id);
  expect(compareLocalAndCloud(tx,{...tx,amount:-14})).toBe('cloud');
  expect(compareLocalAndCloud({...tx,version:2},tx)).toBe('local');
});

test('reject malformed history and invalid calendar dates', () => {
  for (const patch of [
    { removed: null }, { receipts: [], receiptCount: 0 }, { proofs: [] },
    { rules: [{ ...rule, since: '2024-02-30' }] },
    { receipts: { [id + '/2024-02-30']: 'skip' } },
  ]) expect(() => snapshot({ ...original, ...patch })).toThrow();
});
