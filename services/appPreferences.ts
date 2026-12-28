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
