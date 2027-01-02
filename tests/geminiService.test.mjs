import { beforeEach, expect, test, vi } from 'vitest';
import { parseTransactionWithAI } from '../services/geminiService';

const { generateContent } = vi.hoisted(() => ({ generateContent: vi.fn() }));
vi.mock('@google/genai', async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    GoogleGenAI: class {
      models = { generateContent };
    },
  };
});

beforeEach(() => generateContent.mockReset());

test('uses stable Flash-Lite with minimal thinking and structured transaction output', async () => {
  generateContent.mockResolvedValue({
    text: JSON.stringify({
      amount: 100, currency: 'TWD', type: '支出', name: '午餐',
      categoryId: 'food', subCategoryId: 'lunch', paymentMethod: '現金',
    }),
  });
  await expect(parseTransactionWithAI('吃午餐 100', 'synthetic-key')).resolves.toMatchObject({
    amount: 100, currency: 'TWD', type: '支出', categoryId: 'food', subCategoryId: 'lunch',
  });
  expect(generateContent).toHaveBeenCalledOnce();
  const request = generateContent.mock.calls[0][0];
  expect(request.model).toBe('gemini-3.5-flash-lite');
  expect(request.config.thinkingConfig.thinkingLevel.toLowerCase()).toBe('minimal');
  expect(request.config.responseMimeType).toBe('application/json');
  expect(request.config.responseSchema.required).toEqual(['amount', 'type', 'categoryId', 'paymentMethod', 'currency']);
});

test('preserves parsed foreign currency and merchant for manual confirmation', async () => {
  generateContent.mockResolvedValue({ text: '{"amount":1500,"currency":"jpy","name":"拉麵","merchant":"測試店","paymentMethod":"現金"}' });
  await expect(parseTransactionWithAI('拉麵 1500 日圓 現金', 'synthetic-key')).resolves.toMatchObject({
    currency: 'JPY', amount: 1500, merchant: '測試店',
  });
});

test('invalid model response fails safely and does not return a transaction', async () => {
  generateContent.mockResolvedValue({ text: 'not JSON' });
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await expect(parseTransactionWithAI('測試', 'synthetic-key')).rejects.toThrow('AI 回傳格式不正確');
  } finally {
    spy.mockRestore();
  }
});
