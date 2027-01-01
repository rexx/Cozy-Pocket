// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import AddTransactionModal from '../components/AddTransactionModal';

vi.mock('../db', () => ({ db: { settings: {
  get: async key => key === 'enabledCurrencies' ? { value: ['JPY', 'USD'] } : undefined,
} } }));
const live = Object.freeze({
  id: 'fixture', type: '支出', categoryId: 'food', subCategoryId: 'other_food', amount: -12.34,
  currency: 'JPY', name: 'Tea', merchant: 'Latest', timestamp: 1735722019, tags: 'z  a',
  paymentMethod: '現金', version: 9,
});
const old = Object.freeze({
  ...live, type: '收入', categoryId: 'salary', subCategoryId: undefined, amount: 999,
  currency: 'USD', merchant: '7-11', paymentMethod: '信用卡', timestamp: 1735722001,
  tags: 'y  b', note: 'old', version: 1, lastSyncError: 'discard',
});
let root;
const update = vi.fn(async () => true);
const close = vi.fn();
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
async function open(before, after = live) {
  await act(async () => root.render(<AddTransactionModal editingTransaction={live} reportHistory={before && { before, after }}
    initialDate={new Date()} suggestions={{ merchants: [], names: [], tags: [] }}
    onClose={close} onUpdate={update} />));
}
const button = field => document.querySelector('[aria-label="套用 Before 的' + field + '"]');
const click = async element => act(async () => element.click());
const save = () => click(document.querySelector('svg.lucide-check').closest('button'));

test('one choice preserves all unrelated values including seconds and raw tags', async () => {
  await open(old);
  expect(button('名稱')).toBeNull();
  expect(document.querySelector('[placeholder=商家]').value).toBe('Latest');
  await click(button('幣別'));
  expect(update).not.toHaveBeenCalled();
  await save();
  expect(update).toHaveBeenCalledTimes(1);
  const { version, ...current } = live;
  expect(update.mock.calls[0][0]).toMatchObject({ ...current, currency: 'USD' });
  expect(update.mock.calls[0][0]).not.toHaveProperty('version');
});

test('related classification, amount, payment, tags and seconds apply together only on save', async () => {
  await open(old);
  for (const field of ['收支與類別','金額','付款方式','Tag','日期時間']) await click(button(field));
  expect(update).not.toHaveBeenCalled();
  await save();
  expect(update.mock.calls[0][0]).toMatchObject({
    id: live.id, merchant: live.merchant, amount: 999, currency: 'JPY', type: '收入',
    categoryId: 'salary', subCategoryId: undefined, paymentMethod: '信用卡', tags: 'y  b', timestamp: old.timestamp,
  });
  expect(update.mock.calls[0][0]).not.toHaveProperty('lastSyncError');
});

test('disabled or unknown options are not offered, cancel discards the draft', async () => {
  await open({ ...old, currency: 'TWD', paymentMethod: 'unknown', subCategoryId: 'other_food' });
  for (const field of ['收支與類別','付款方式','幣別']) expect(button(field)).toBeNull();
  await click(button('商家'));
  await click(document.querySelector('svg.lucide-x').closest('button'));
  expect(close).toHaveBeenCalledOnce();
  expect(update).not.toHaveBeenCalled();
});
test.each([undefined, { ...old, id: 'wrong' }])('ordinary editor without a matching snapshot (%#)', async before => {
  await open(before);
  expect(document.body.textContent).not.toContain('Before');
});

test('after applying the complete tag set, a chip can be removed before saving', async () => {
  await open(old);
  await click(button('Tag'));
  await click(Array.from(document.querySelectorAll('span')).find(s => s.textContent === '#y').querySelector('button'));
  expect(update).not.toHaveBeenCalled();
  await save();
  expect(update.mock.calls[0][0].tags).toBe('b');
});

test('an empty Before clears only explicitly chosen fields in the draft', async () => {
  await open({ ...old, name: '', merchant: undefined, tags: '' });
  for (const field of ['商家', '名稱', 'Tag']) {
    expect(button(field).textContent).toContain('未填');
    await click(button(field));
  }
  expect(update).not.toHaveBeenCalled();
  await save();
  expect(update.mock.calls[0][0]).toMatchObject({ name: '', merchant: '', tags: '', timestamp: live.timestamp });
});

test('historical After stays independent of a newer live baseline across repeated selections', async () => {
  const after = Object.freeze({ ...live, merchant: 'Cloud', name: '', timestamp: 1735722007, tags: 'Cloud Tag' });
  await open(old, after);
  const chooseAfter = field => click(document.querySelector('[aria-label="套用 After 的' + field + '"]'));
  const merchant = document.querySelector('[placeholder=商家]');
  expect(merchant.value).toBe('Latest');
  for (let i = 0; i < 2; i++) {
    await click(button('商家'));
    expect(merchant.value).toBe('7-11');
    await chooseAfter('商家');
    expect(merchant.value).toBe('Cloud');
  }
  await chooseAfter('名稱');
  await chooseAfter('日期時間');
  await click(button('Tag'));
  await click(button('付款方式'));
  expect(update).not.toHaveBeenCalled();
  await save();
  expect(update).toHaveBeenCalledOnce();
  expect(update.mock.calls[0][0]).toMatchObject({ merchant: 'Cloud', name: '', timestamp: after.timestamp,
    tags: old.tags, paymentMethod: old.paymentMethod, id: live.id });
});

async function openSingle(tx = live) {
  await act(async () => root.render(<AddTransactionModal editingTransaction={tx} isReportEdit
    initialDate={new Date()} suggestions={{ merchants: [], names: [], tags: [] }}
    onClose={close} onUpdate={update} />));
}
const byText = text => Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes(text));

test('a report without a pair preserves exact time and untouched raw tags on a merchant edit', async () => {
  await openSingle();
  expect(button('商家')).toBeNull();
  const input = document.querySelector('[placeholder=商家]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Only edit');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await save();
  expect(update.mock.calls[0][0]).toMatchObject({ merchant: 'Only edit', timestamp: 1735722019, tags: 'z  a' });
});

test('switching type from a single report row requires a new category', async () => {
  await openSingle();
  await click(byText('其他飲食'));
  await click(byText('收入'));
  await save();
  expect(update).not.toHaveBeenCalled();
  await click(byText('薪資'));
  await save();
  expect(update.mock.calls[0][0]).toMatchObject({ type: '收入', categoryId: 'salary', subCategoryId: undefined });
});

test.each([{ categoryId: 'salary' }, { subCategoryId: 'taxi' },
  { type: '收入', categoryId: 'salary', subCategoryId: 'lunch' }])('invalid report classification %j cannot save', async patch => {
  await openSingle({ ...live, ...patch });
  await save();
  expect(update).not.toHaveBeenCalled();
});

test('a currency-only pair offers only currency choices, with no conversion or opening copy', async () => {
  const after = { ...live, amount: -185, currency: 'USD' };
  const before = { ...after, currency: 'TWD' };
  await act(async () => root.render(<AddTransactionModal editingTransaction={after} reportHistory={{before, after}}
    initialDate={new Date()} suggestions={{ merchants: [], names: [], tags: [] }}
    onClose={close} onUpdate={update} />));
  expect(button('金額')).toBeNull();
  expect(document.body.textContent).not.toContain('開啟時');
  expect(document.querySelectorAll('[aria-label^="套用"]').length).toBe(1); // TWD disabled in this profile
  await save();
  expect(update.mock.calls[0][0]).toMatchObject({ amount: -185, currency: 'USD' });
});

test('dragging a long history chip does not apply it, but keyboard activation still works', async () => {
  const merchant = 'Long shop '.repeat(24);
  await open({ ...old, merchant });
  const chip = button('商家');
  const input = document.querySelector('[placeholder=商家]');
  for (const [type, clientX] of [['pointerdown', 90], ['pointermove', 10], ['click', 10]]) {
    await act(async () => chip.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, detail: 1 })));
  }
  expect(input.value).toBe(live.merchant);
  await click(chip);
  expect(input.value).toBe(merchant);
  expect(document.body.textContent).not.toContain('開啟時');
});

test('single-line previews distinguish line breaks and apply raw notes', async () => {
  const note = 'A\nB  C';
  await open({ ...old, note });
  expect(button('備註').textContent).toContain('A↵B  C');
  await click(button('備註'));
  await save();
  expect(update.mock.calls[0][0].note).toBe(note);
});

test('Before and After remain ordinary repeatable actions even when the draft matches', async () => {
  await open(old);
  const before = button('商家');
  const after = document.querySelector('[aria-label="套用 After 的商家"]');
  for (const [action, value] of [[after, live.merchant], [before, old.merchant], [before, old.merchant], [after, live.merchant]]) {
    await click(action);
    expect(document.querySelector('[placeholder=商家]').value).toBe(value);
    for (const chip of [before, after]) {
      expect(chip.disabled).toBe(false);
      expect(chip.hasAttribute('aria-pressed')).toBe(false);
      expect(chip.textContent).not.toContain('✓');
    }
    expect(before.className).toBe(after.className);
  }
  expect(update).not.toHaveBeenCalled();
});
