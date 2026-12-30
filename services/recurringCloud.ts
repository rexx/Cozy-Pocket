import { sameCredentials, SyncConfigChanged } from './syncCredentialsService';
import { db } from '../db';
import { BOOK, bookKey, books, readBook, DEVICE, recurringConfig, writerSlot, accessError, type Book } from './recurringService';
import { follows, proof, snapshot, type Snapshot } from './recurringSnapshot';

interface Remote {
  id: string;
  epoch: number;
  overhead?: number;
  verified?: number;
  mine: boolean;
  released: boolean;
  data: Snapshot;
}

export async function syncRules(claim = false, handoff?: { mode: 'release' | 'cancel'; book: Book }): Promise<string> {
  if (!navigator.onLine || !navigator.locks) throw Error('Online secure context required');
  const config = await recurringConfig();
  async function checkConfig() {
    if (!sameCredentials(config, await recurringConfig())) throw new SyncConfigChanged();
  }
  return navigator.locks.request('cozy-recurring-sync', async () => {
    let local = await readBook();
    if (handoff && (!local?.link || local.link.reader || local.retired || local.legacy ||
        JSON.stringify(local) !== JSON.stringify(handoff.book))) throw Error('Stale handoff');
    const { apiUrl: endpoint, token } = config;
    const link = local?.link;
    const reader = !!link?.reader;
    const marker = localStorage.getItem(DEVICE);
    if (!token || !endpoint?.startsWith('https://') || (link?.endpoint && link.endpoint !== endpoint)) {
      throw Error('Check original cloud configuration');
    }
    if (local && !reader && (!marker || marker !== local.owner || (!local.retired && accessError(local)))) throw Error('Device locked');
    if (!local && marker) throw Error('Missing book');

    // Only the local browser retains this separate, endpoint-scoped writer credential.
    const slot = writerSlot(endpoint);
    let writer = localStorage.getItem(slot);
    if (!writer && (claim || (local && !reader && !link))) {
      writer = crypto.randomUUID();
      localStorage.setItem(slot, writer);
    }
    async function call(op: string, extra: object = {}): Promise<Remote | null> {
      const payload = JSON.stringify({ token, action: 'recurringV1', op, writer, ...extra });
      await checkConfig();
      const res = await fetch(endpoint, { method: 'POST', body: new URLSearchParams({ payload }),
        signal: AbortSignal.timeout(25000) });
      const result = await res.json();
      await checkConfig();
      if (!res.ok || result.status !== 'success' || result.protocol !== 1) throw Error('Unsupported or rejected');
      if (op === 'preflight' && (result.ready !== true || !Number.isSafeInteger(result.book?.verified))) {
        throw Error('Missing release history support');
      }
      const r = result.book;
      if (r && r.overhead !== undefined && (!Number.isSafeInteger(r.overhead) || r.overhead < 0)) throw Error('Invalid capacity');
      if (r === null && op === 'read') return null;
      if (typeof r?.id !== 'string' || !r.id || !Number.isSafeInteger(r.epoch) || r.epoch < 1
          || !Array.isArray(r.data?.removed) || !r.data.proofs || typeof r.mine !== 'boolean' ||
          typeof r.released !== 'boolean' || (r.released && r.mine)) throw Error('Invalid response');
      return { ...r, data: snapshot(r.data) };
    }

    // Send only differences from the immutable original proofs. The server
    // checks them under the same lock as the ownership transition.
    let evidence: Record<string, string> = {};
    // A stale or partial success response must never replace unsent local changes.
    async function write(op: 'init' | 'put' | 'claim' | 'release' | 'fence', data: Snapshot, prior?: Remote) {
      const cas = prior ? { id: prior.id, epoch: prior.epoch, base: prior.data.revision } : {};
      const reply = await call(op, op === 'claim' ? { ...cas, evidence } : { ...cas, data, evidence });
      const epoch = prior ? prior.epoch + Number(op !== 'put') : 1;
      if (!reply || (prior && prior.id !== reply.id) || reply.epoch !== epoch ||
          reply.released !== (op === 'release') || reply.mine !== (op !== 'release') ||
          JSON.stringify(reply.data) !== JSON.stringify(snapshot(data))) throw Error('Unconfirmed write');
      return reply;
    }

    let remote = await call('read');
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    let enable = false;
    let retired = !!local?.retired;
    if (handoff && !remote) throw Error('Missing cloud');
    // A string-keyed legacy backup can have been rolled back. Never turn it
    // into a writer without matching the existing authority and history.
    if (local?.legacy && !reader && (!link || !remote?.mine || remote.epoch !== link.epoch ||
        JSON.stringify(snapshot(local)) !== JSON.stringify(remote.data))) throw Error('Unverified legacy history');
    if (!remote) {
      if (link || local?.retired) throw Error('Missing remote history');
      if (!claim && !local) return '雲端尚無規則，確認舊裝置未執行後才能指定。';
      const data = local ? snapshot(local) : {
        zone, revision: 1, rules: [], removed: [], receipts: {}, proofs: {}, receiptCount: 0,
      };
      remote = await write('init', data);
      enable = !local;
    } else {
      if (link && ((link.id && link.id !== remote.id) || link.epoch > remote.epoch)) throw Error('Cloud mismatch');
      if (local && !reader) {
        if (local.retired) return '此裝置已停止執行。';
        const data = snapshot(local);
        if (local.releasing && link && remote.epoch > link.epoch) {
          if (!follows(data, remote.data)) throw Error('Divergent handoff');
          // An acknowledged fence can also be recovered after a lost response.
          retired = !remote.mine;
        } else {
          if (!remote.mine || (link && link.epoch !== remote.epoch) || !follows(remote.data, data)) {
            throw Error('Writer conflict');
          }
          if (local.releasing && handoff?.mode === 'cancel') {
            remote = await write('fence', data, remote);
          } else if (local.releasing || handoff?.mode === 'release') {
            evidence = await verifyLocal(data, remote.verified);
            if (!local.releasing) {
              remote = await write('put', data, remote);
              await call('preflight', { id: remote.id, epoch: remote.epoch, base: data.revision, data, evidence });
              const pending = { ...local, releasing: true };
              await db.transaction('rw', db.settings, db.transactions, async () => {
                await checkCurrent();
                await recheckLocal(data, evidence);
                await books().put({ key: bookKey(), value: pending });
              });
              local = pending;
            }
            remote = await write('release', data, remote);
            retired = true;
          } else {
            remote = await write('put', data, remote);
          }
        }
      } else {
        if (local && !follows(snapshot(local), remote.data)) throw Error('History conflict');
        if (claim && (remote.released || remote.mine)) {
          if (zone !== remote.data.zone || marker) throw Error('Zone or owner mismatch');
          evidence = await verifyLocal(remote.data, remote.verified);
          if (remote.released) remote = await write('claim', remote.data, remote);
          else if (remote.verified) {
            // The previous claim may have committed before its reply was lost.
            const checked = await call('verifyClaim', {
              id: remote.id, epoch: remote.epoch, base: remote.data.revision, evidence,
            });
            if (!checked?.mine || checked.id !== remote.id || checked.epoch !== remote.epoch ||
                JSON.stringify(checked.data) !== JSON.stringify(remote.data)) throw Error('Stale claim');
          }
          enable = true;
        }
      }
    }
    if (!remote || (enable && (!remote.mine || !writer))) throw Error('Unconfirmed');
    const result = remote;
    const readOnly = !enable && (!local || reader);
    const owner = enable ? crypto.randomUUID() : local?.owner || '';
    const next: Book = {
      ...result.data, owner, retired,
      link: { overhead: result.overhead, id: result.id, epoch: result.epoch, revision: result.data.revision,
        endpoint, released: result.released, reader: readOnly, retryClaim: readOnly && result.mine },
    };
    async function checkCurrent() {
      await checkConfig();
      if (JSON.stringify(await readBook()) !== JSON.stringify(local) || localStorage.getItem(DEVICE) !== marker ||
          localStorage.getItem(slot) !== writer) throw Error('Local state changed');
    }
    try {
      await db.transaction('rw', db.settings, db.transactions, async () => {
        await checkCurrent();
        if (enable) {
          await recheckLocal(result.data, evidence);
          localStorage.setItem(DEVICE, owner);
        }
        await books().put({ key: bookKey(), value: next });
        if (local?.legacy) await db.settings.delete(BOOK);
      });
    } catch (e) {
      if (enable && localStorage.getItem(DEVICE) === owner) localStorage.removeItem(DEVICE);
      throw e;
    }
    return next.retired ? '已停止並同步，可在新裝置核對後接手。'
      : readOnly ? '已更新唯讀副本。' : '規則與處理紀錄已同步。';
  });
}

async function verifyLocal(data: Snapshot, verified = 0) {
  if (!Number.isSafeInteger(verified) || verified < 0 || verified > data.receiptCount) throw Error('Invalid prefix');
  const evidence: Record<string, string> = {};
  for (const [index, [key, id]] of Object.entries(data.receipts).entries()) {
    if (id === 'skip') continue;
    const tx = await db.transactions.get(id);
    if (!tx || tx.syncStatus !== 'synced' || !data.proofs[key]) throw Error('Transaction not reconciled');
    const actual = proof(tx);
    if (actual !== data.proofs[key]) {
      if (index >= verified) throw Error('Transaction not reconciled');
      evidence[key] = actual;
    }
  }
  return evidence;
}

async function recheckLocal(data: Snapshot, evidence: Record<string, string>) {
  const current = await verifyLocal(data, data.receiptCount);
  if (JSON.stringify(current) !== JSON.stringify(evidence)) throw Error('Transaction changed');
}
