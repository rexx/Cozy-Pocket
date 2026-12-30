import React, { useState } from 'react';
import { SUPPORTED_CURRENCIES } from '../../constants';
import { dates, pending, type Template, type Rule } from '../../services/recurrence';
import { capacity } from '../../services/recurringSnapshot';
import { syncRules } from '../../services/recurringCloud';
import { applyAction, categories, type Book } from '../../services/recurringService';
import { confirmAction } from '../../services/dialogService';
import { useRecurringBook } from '../useRecurringBook';
import { sectionPanelClassName as panel, sectionInputClassName as field } from './SettingsSection';

const button = 'rounded-xl border border-white/10 px-3 py-3 text-sm font-bold text-cyan-200 bg-cyan-500/10 disabled:opacity-40';
const actions = 'flex flex-wrap gap-2 mt-3';
const label = (r: Template) => r.name + ' · ' + r.type + ' ' + r.currency + ' ' + r.amount;
type Props = {
  currency: string;
  onDataChange: () => void;
  onSync: () => Promise<unknown>;
  offline: boolean;
};

export default function RecurringSection({ currency, onDataChange, onSync, offline }: Props) {
  const data = useRecurringBook();
  const [draft, setDraft] = useState<{ template: Template; id?: string; revision: number }>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState(20);
  if (!data) return <p>讀取中…</p>;
  if (data.error) return <p role="alert" className={panel}>{data.error}</p>;
  const { book, today } = data;
  const reader = !!book?.link?.reader;
  const used = book ? capacity(book) : 0;
  async function sync(claim = false, mode?: 'release' | 'cancel') {
    try { setMessage(await syncRules(claim, mode && book ? { mode, book } : undefined)); }
    catch { setMessage('同步未完成，請核對原雲端設定、GAS 版本與交易。交接前須補送並拉取相關年度，確認版本無衝突後重試。'); }
  }

  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try { await task(); }
    catch (error) {
      if (error instanceof Error && error.message === 'Recurring capacity') {
        setMessage('容量不足，未寫入。請暫停新增與入帳，備份並聯絡維護者擴充儲存。');
        return;
      }
      window.dispatchEvent(new Event('cozy:check-owner'));
      setMessage('未能完成，請核對最新清單後重試。');
    }
    finally { setBusy(false); }
  }
  function act(snapshot: Book, action: Parameters<typeof applyAction>[1], title?: string, text?: string) {
    void run(async () => {
      if (title && !await confirmAction({ title, text, tone: action.kind === 'delete' ? 'danger' : 'default' })) return;
      const result = await applyAction(snapshot, action);
      if (action.kind === 'save') setDraft(undefined);
      if (result === 'posted') {
        onDataChange();
        setMessage(offline ? '已入帳，離線待同步' : '已入帳，同步結果請見同步狀態');
        try { await onSync(); } catch { setMessage('已入帳，同步失敗，請至同步狀態重試'); }
      } else setMessage(result === 'processed' ? '此期已處理，未重複入帳' : '已更新');
      if (snapshot.link && !offline) {
        try { await syncRules(); }
        catch { setMessage('已保存在本機，規則同步未完成，請重試。'); }
      }
    });
  }

  const status = message && <p role="status" className="rounded-xl bg-cyan-500/10 p-3 text-sm text-cyan-100">{message}</p>;
  const controls = <div className={panel}>
    <p className="text-sm leading-relaxed text-slate-300">
      {book?.releasing ? '交接結果待確認，本機暫停執行。同步規則可核對或重試釋出。取消須連線核對，若已釋出便無法恢復。'
        : book?.legacy ? '舊版規則暫停執行。請同步核對原雲端紀錄，版本不符時請保留資料並聯絡維護者。'
        : book?.retired ? '本機已永久停止執行。請到新機核對。'
        : reader ? '唯讀副本 · 同步後更新。若舊機遺失或尚未停止，不可接手。'
        : book?.link ? '本機執行 · ' + book.zone : '請先設定同步網址與權杖，並使用支援規則的 GAS。舊版規則請先從原機同步。舊機遺失時請勿指定新裝置。'}
    </p>
    <p className="mt-2 text-xs text-amber-200">{offline ? '離線 · 顯示本機資料，無法交接' :
      book?.link && book.revision !== book.link.revision ? '本機變更待同步' : '交易與規則分開同步。收到入帳紀錄後，請另拉取該年度交易。唯讀副本可能落後。'}</p>
    <div className={actions}>
      <button disabled={busy || offline} className={button} onClick={() => void run(() => sync())}>同步規則</button>
      {book?.releasing && <button disabled={busy || offline} className={button}
        onClick={() => void run(() => sync(false, 'cancel'))}>核對並取消交接</button>}
      {(!book || (reader && (book.link?.released || book.link?.retryClaim))) &&
        <button className={button} disabled={busy || offline} onClick={() => void run(async () => {
          if (await confirmAction({ title: '指定此裝置？', text: '請確認舊機已停止且同步完成。不得在不同雲端另建相同規則。' })) await sync(true);
        })}>{book ? '核對並接手' : '指定此裝置'}</button>}
    </div>
    {book && <p className="mt-2 text-xs text-slate-300">規則庫約 {used} / 45,000 字元</p>}
    {used >= 38000 && <p role="alert" className="text-sm text-amber-200">容量將滿。請先同步、備份交易和設定，暫停新增與入帳，請維護者擴充容量。勿清除歷史。</p>}
    {status}
  </div>;
  if (!book || book.retired || book.releasing || book.legacy) return controls;

  if (draft) {
    const t = draft.template;
    const change = (patch: Partial<Template>) => setDraft({ ...draft, template: { ...t, ...patch } });
    const preview = dates(t, draft.id ? today : t.start, '9999-12-31', 3);
    const stale = draft.revision !== book.revision;
    return <form className={panel + ' grid gap-4 text-sm'} onSubmit={e => {
      e.preventDefault();
      if (!stale && preview.length) act(book, { kind: 'save', id: draft.id, template: t });
    }}>
      <h3 className="font-bold">{draft.id ? '編輯規則' : '新增規則'}</h3>
      <label>名稱<input className={field} required maxLength={100} value={t.name} onChange={e => change({ name: e.target.value })}/></label>
      <label>金額<input type="number" inputMode="decimal" min="0.01" step="any" className={field} required value={t.amount || ''} onChange={e => change({ amount: Number(e.target.value) })}/></label>
      <label>收支<select className={field} value={t.type} onChange={e => {
        const type = e.target.value === '收入' ? '收入' : '支出';
        change({ type, categoryId: categories(type)[0].id });
      }}><option>支出</option><option>收入</option></select></label>
      <label>類別<select className={field} value={t.categoryId} onChange={e => change({ categoryId: e.target.value })}>{categories(t.type).map(c => <option value={c.id} key={c.id}>{c.name}</option>)}</select></label>
      <label>幣別<select className={field} value={t.currency} onChange={e => change({ currency: e.target.value })}>{SUPPORTED_CURRENCIES.map(c => <option key={c}>{c}</option>)}</select></label>
      <label>付款方式<select className={field} value={t.paymentMethod} onChange={e => change({ paymentMethod: e.target.value })}>{['現金','信用卡','電子支付','轉帳'].map(m => <option key={m}>{m}</option>)}</select></label>
      <label>起始日期<input className={field} type="date" required min="1970-01-02" max="9999-12-31" value={t.start} onChange={e => change({ start: e.target.value })}/></label>
      <label>結束日期（可留空）<input className={field} type="date" min={t.start} max="9999-12-31" value={t.end} onChange={e => change({ end: e.target.value })}/></label>
      <label>每隔<input className={field} type="number" required min={1} max={120} value={t.interval || ''} onChange={e => change({ interval: Number(e.target.value) })}/></label>
      <label>週期<select className={field} value={t.frequency} onChange={e => change({ frequency: e.target.value === 'week' ? 'week' : 'month' })}><option value="month">月</option><option value="week">週</option></select></label>
      <p>排程預覽 · {preview.join('、') || '請檢查起訖日期與間隔'}</p>
      <p className="text-slate-400">以 {book.zone} 當日零時入帳。月底不足時取最後一天。編輯自今天起生效，已處理日期不重複。</p>
      {stale && <p>清單已更新，請取消並重新開啟。</p>}{status}
      <div className={actions}><button type="button" className={button} onClick={() => setDraft(undefined)}>取消</button>
        <button className={button} disabled={busy || stale || !preview.length || !t.name.trim()}>儲存規則</button></div>
    </form>;
  }

  const list = book.rules.map(rule => {
    const due = pending(rule, book.receipts, today);
    const next = due[0] || dates(rule, today, '9999-12-31', 2)
      .find(day => !Object.hasOwn(book.receipts, rule.id + '/' + day));
    return { rule, due, next };
  }).sort((a, b) => Number(b.rule.enabled) - Number(a.rule.enabled) || (a.next || 'z').localeCompare(b.next || 'z'));
  const queue = list.flatMap(({ rule, due }) => due.map(day => ({ rule, day }))).sort((a,b) => a.day.localeCompare(b.day));
  const edit = (rule?: Rule) => {
    setMessage('');
    setDraft({ id: rule?.id, revision: book.revision, template: rule || {
      name: '', type: '支出', categoryId: categories('支出')[0].id, currency, amount: 0, paymentMethod: '現金',
      start: today, end: '', interval: 1, frequency: 'month',
    } });
  };
  return <div className="space-y-4">
    {controls}
    {!reader && <button disabled={busy} className={button} onClick={() => edit()}>新增規則</button>}
    <details className="text-sm text-slate-300"><summary>已處理 {book.receiptCount} 期</summary>
      {Object.entries(book.receipts).sort().reverse().map(([key,value]) =>
        <p key={key} className="break-words py-1">{key.slice(-10)} · {book.rules.find(r => r.id === key.split('/')[0])?.name || '已刪除規則'} · {value === 'skip' ? '已略過' : '已入帳 ' + value}</p>)}
    </details>
    <h3 className="font-bold">待確認 {queue.length} 期</h3>
    {queue.slice(0,limit).map(({ rule, day }) => <div className={panel} key={rule.id + day}>
      <p className="text-sm text-cyan-200">{day}</p><p className="break-words font-bold">{label(rule)}</p>
      {!reader && <div className={actions}>
        <button className={button} disabled={busy} onClick={() => act(book,{ kind:'post', id:rule.id, day },'確認入帳？',day + ' · ' + label(rule) + ' · ' + rule.paymentMethod)}>入帳</button>
        <button className={button} disabled={busy} onClick={() => act(book,{ kind:'skip', id:rule.id, day },'略過此期？',day + ' · ' + rule.name + '，略過後不再提醒。')}>略過</button>
      </div>}
    </div>)}
    {queue.length > limit && <button className={button} onClick={() => setLimit(limit+20)}>顯示更多</button>}
    <h3 className="font-bold">規則清單</h3>
    {!list.length && <p>尚無規則，新增後會在首頁提醒。</p>}
    {list.map(({ rule, due, next }) => <div key={rule.id} className={panel}>
      <p className="break-words font-bold">{label(rule)}</p>
      <p className="mt-1 text-sm text-slate-300">每 {rule.interval} {rule.frequency === 'week' ? '週' : '月'} · {rule.enabled ? next ? '下次 ' + next : '已結束' : '已停用'}</p>
      {!reader && !!due.length && <p className="text-xs text-amber-200">請先處理到期項目再編輯</p>}
      {!reader && <div className={actions}>
        <button className={button} disabled={busy || !!due.length} onClick={() => edit(rule)}>編輯</button>
        <button className={button} disabled={busy} onClick={() => act(book,{ kind:'toggle', id:rule.id },rule.enabled ? '停用規則？' : '重新啟用？','重新啟用從當天起算，不補登先前待處理或停用期間的項目。')}>{rule.enabled ? '停用' : '啟用'}</button>
        <button className={button} disabled={busy} onClick={() => act(book,{ kind:'delete', id:rule.id },'刪除規則？','待確認項目將移除，已入帳交易會保留。')}>刪除</button>
      </div>}
    </div>)}
    {!reader && <button className="py-4 text-sm text-rose-300" disabled={busy || offline || !book.link} onClick={() => void run(async () => {
      if (await confirmAction({ title: '永久停止此裝置？', tone: 'danger',
        text: '將先核對本機和雲端交易。核對失敗不會停止。送出後若未收到回覆，本機將暫停至連線核對。' })) {
        await sync(false, 'release');
      }
    })}>換機前永久停止執行</button>}
  </div>;
}
