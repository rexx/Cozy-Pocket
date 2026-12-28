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

export async function readPreferences(): Promise<AppPreferences> {
  const [enabled, currency, payment, arrows, banner] = await db.settings.bulkGet([
    keys.enabledCurrencies, keys.defaultCurrency, keys.paymentMethodDisplayMode,
    keys.homeNavArrowsVisible, keys.errorBannerVisible,
  ]);
  const enabledCurrencies = getEnabledCurrencies(enabled?.value);
  return {
    enabledCurrencies,
    defaultCurrency: getPreferredCurrency(currency?.value, enabledCurrencies),
    paymentMethodDisplayMode: getPaymentMethodDisplayMode(payment?.value),
    homeNavArrowsVisible: getHomeNavArrowsVisible(arrows?.value),
    errorBannerVisible: getErrorBannerVisible(banner?.value),
  };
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
      ...(defaultCurrency === previous ? [] : [{ key: keys.defaultCurrency, value: defaultCurrency }]),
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
