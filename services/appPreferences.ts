import { db } from '../db';
import { SUPPORTED_CURRENCIES, getEnabledCurrencies, getPreferredCurrency } from '../constants';
import type { PaymentMethodDisplayMode } from '../types';
import {
  PAYMENT_METHOD_DISPLAY_MODE_SETTING_KEY, HOME_NAV_ARROWS_VISIBLE_SETTING_KEY,
  ERROR_BANNER_VISIBLE_SETTING_KEY, getPaymentMethodDisplayMode, getHomeNavArrowsVisible,
  getErrorBannerVisible,
} from '../preferences';

export interface AppPreferences {
  enabledCurrencies: string[];
  defaultCurrency: string;
  paymentMethodDisplayMode: PaymentMethodDisplayMode;
  homeNavArrowsVisible: boolean;
  errorBannerVisible: boolean;
}

export const initialPreferences: AppPreferences = {
  enabledCurrencies: [...SUPPORTED_CURRENCIES], defaultCurrency: 'TWD',
  paymentMethodDisplayMode: 'text', homeNavArrowsVisible: true, errorBannerVisible: false,
};

const keys = {
  enabledCurrencies: 'enabledCurrencies',
  defaultCurrency: 'defaultCurrency',
  paymentMethodDisplayMode: PAYMENT_METHOD_DISPLAY_MODE_SETTING_KEY,
  homeNavArrowsVisible: HOME_NAV_ARROWS_VISIBLE_SETTING_KEY,
  errorBannerVisible: ERROR_BANNER_VISIBLE_SETTING_KEY,
};

async function loadPreferences() {
  const [enabled, currency, payment, arrows, banner] = await db.settings.bulkGet([
    keys.enabledCurrencies, keys.defaultCurrency, keys.paymentMethodDisplayMode,
    keys.homeNavArrowsVisible, keys.errorBannerVisible,
  ]);
  const enabledCurrencies = getEnabledCurrencies(enabled?.value);
  const snapshot: AppPreferences = {
    enabledCurrencies,
    defaultCurrency: getPreferredCurrency(currency?.value, enabledCurrencies),
    paymentMethodDisplayMode: getPaymentMethodDisplayMode(payment?.value),
    homeNavArrowsVisible: getHomeNavArrowsVisible(arrows?.value),
    errorBannerVisible: getErrorBannerVisible(banner?.value),
  };
  const stored = {
    enabledCurrencies: enabled?.value,
    defaultCurrency: currency?.value,
    paymentMethodDisplayMode: payment?.value,
    homeNavArrowsVisible: arrows?.value,
    errorBannerVisible: banner?.value,
  };
  return { snapshot, stored };
}

export async function readPreferences(): Promise<AppPreferences> {
  return (await loadPreferences()).snapshot;
}

// A startup repair must never replay an earlier snapshot over another tab's edits.
export function initializePreferences() {
  return db.transaction('rw', db.settings, async () => {
    const { stored, snapshot } = await loadPreferences();
    const names = Object.keys(keys) as (keyof AppPreferences)[];
    const repairs = names.filter(name => {
      const value = snapshot[name];
      const raw = stored[name];
      if (!Array.isArray(value)) return raw !== value;
      return !Array.isArray(raw) || raw.length !== value.length || value.some((item, i) => raw[i] !== item);
    });
    if (repairs.length) {
      await db.settings.bulkPut(repairs.map(name => ({ key: keys[name], value: snapshot[name] })));
    }
  });
}

export async function writePreferences(changes: Partial<AppPreferences>) {
  const names = Object.keys(changes) as (keyof AppPreferences)[];
  await db.transaction('rw', db.settings, async () => {
    await db.settings.bulkPut(names.map(name => ({ key: keys[name], value: changes[name] })));
  });
}

// Apply the checkbox intent to the latest values, even if another tab changed them.
export function setCurrencyEnabled(currency: string, enabled: boolean) {
  return db.transaction('rw', db.settings, async () => {
    const [list, preferred] = await db.settings.bulkGet([keys.enabledCurrencies, keys.defaultCurrency]);
    const current = getEnabledCurrencies(list?.value);
    const previous = getPreferredCurrency(preferred?.value, current);
    const next = SUPPORTED_CURRENCIES.filter(item =>
      item === currency ? enabled : current.includes(item)
    );
    if (!next.length || current.includes(currency) === enabled) {
      return { blocked: !next.length, enabledCurrencies: current, defaultCurrency: previous };
    }
    const defaultCurrency = getPreferredCurrency(previous, next);
    await db.settings.bulkPut([
      { key: keys.enabledCurrencies, value: next },
      ...(preferred?.value !== defaultCurrency ? [{ key: keys.defaultCurrency, value: defaultCurrency }] : []),
    ]);
    return { blocked: false, enabledCurrencies: next, defaultCurrency };
  });
}

// A different tab may have disabled an option still visible in this tab.
export function selectDefaultCurrency(currency: string) {
  return db.transaction('rw', db.settings, async () => {
    const [list, preferred] = await db.settings.bulkGet([keys.enabledCurrencies, keys.defaultCurrency]);
    const enabledCurrencies = getEnabledCurrencies(list?.value);
    if (!enabledCurrencies.includes(currency)) {
      const defaultCurrency = getPreferredCurrency(preferred?.value, enabledCurrencies);
      return { blocked: true, enabledCurrencies, defaultCurrency };
    }
    await db.settings.bulkPut([{ key: keys.defaultCurrency, value: currency }]);
    return { blocked: false, enabledCurrencies, defaultCurrency: currency };
  });
}
