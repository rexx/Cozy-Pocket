import type { SettingsSectionPage } from './components/SettingsPage';

export type AppView =
  | 'home'
  | 'search'
  | 'stats'
  | 'settings'
  | 'settings-preferences'
  | 'settings-ai'
  | 'settings-sync'
  | 'settings-sync-connection'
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
  ai: 'settings-ai',
  sync: 'settings-sync',
  'sync-connection': 'settings-sync-connection',
  tags: 'settings-tags',
  merchant: 'settings-merchant',
  'import-export': 'settings-import-export',
  danger: 'settings-danger',
};

const SETTINGS_VIEW_SECTION_MAP: Partial<Record<AppView, SettingsSectionPage>> = {
  'settings-preferences': 'preferences',
  'settings-ai': 'ai',
  'settings-sync': 'sync',
  'settings-sync-connection': 'sync-connection',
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
