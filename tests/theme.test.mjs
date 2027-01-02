import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { JSDOM } from 'jsdom';

// Read the actual media rule. jsdom does not evaluate system preferences.
const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const dom = new JSDOM('<style>' + css.slice(css.indexOf(':root {')) + '</style>');
const rules = Array.from(dom.window.document.styleSheets[0].cssRules);
const light = rules.find(rule => rule.conditionText === '(prefers-color-scheme: light)');
const root = light.cssRules[0].style;

test('system light repaints the canvas, dialogs, gradient pages and chart together', () => {
  expect(root.getPropertyValue('--color-canvas')).toBe('#f2f5fa');
  expect(root.getPropertyValue('--color-dialog')).toBe('#fff');
  for (const key of ['--body-text', '--page-gradient', '--summary-gradient', '--chart-grid',
    '--chart-axis', '--chart-selected', '--chart-label']) {
    expect(root.getPropertyValue(key)).toBeTruthy();
    expect(root.getPropertyValue(key)).not.toBe(rules[0].style.getPropertyValue(key));
  }
});

test('environment header colors stay independent of the system scheme', () => {
  const header = selector => rules.find(rule => rule.selectorText === selector).style;
  expect(header('.calendar-header').getPropertyValue('--header-bg')).toBe('#1a1c2c');
  expect(header('.channel-header').getPropertyValue('--header-bg')).toBe('#42336b');
  expect(header('.channel-header[data-channel="staging"]').getPropertyValue('--header-bg')).toBe('#51391d');
});
