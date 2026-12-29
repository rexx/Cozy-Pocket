import type { SettingsSectionPage } from './components/SettingsPage';

export type AppView =
  | 'home'
  | 'search'
  | 'stats'
  | 'settings'
  | 'settings-preferences'
  | 'settings-recurring'
  | 'settings-ai'
  | 'settings-sync'
  | 'settings-tags'
  | 'settings-tag-detail'
  | 'settings-merchant'
  | 'settings-merchant-detail'
  | 'settings-import-export'
  | 'settings-danger'
  | 'sync'
  | 'pull-reports';

const SETTINGS_SECTION_VIEW_MAP: Record<SettingsSectionPage, AppView> = {
  preferences: 'settings-preferences',
  recurring: 'settings-recurring',
  ai: 'settings-ai',
  sync: 'settings-sync',
  tags: 'settings-tags',
  merchant: 'settings-merchant',
  'import-export': 'settings-import-export',
  danger: 'settings-danger',
};

const SETTINGS_VIEW_SECTION_MAP: Partial<Record<AppView, SettingsSectionPage>> = {
  'settings-preferences': 'preferences',
  'settings-recurring': 'recurring',
  'settings-ai': 'ai',
  'settings-sync': 'sync',
  'settings-tags': 'tags',
  'settings-tag-detail': 'tags',
  'settings-merchant': 'merchant',
  'settings-merchant-detail': 'merchant',
  'settings-import-export': 'import-export',
  'settings-danger': 'danger',
};

export const getSettingsView = (section: SettingsSectionPage): AppView =>
  SETTINGS_SECTION_VIEW_MAP[section];

export const getSettingsSection = (view: AppView): SettingsSectionPage | null =>
  SETTINGS_VIEW_SECTION_MAP[view] ?? null;
