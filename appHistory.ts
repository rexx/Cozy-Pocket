import type { AppView } from './settingsRoutes';

export type SyncReturnView = 'home' | 'settings' | 'settings-sync' | 'settings-sync-connection';

export interface AppHistoryState {
  view: AppView;
  previousAppEntry?: string | true;
  syncReturnView?: SyncReturnView;
}

export function readAppHistory(state: AppHistoryState | null): Required<Pick<AppHistoryState, 'view' | 'syncReturnView'>> {
  return {
    view: state?.view ?? 'home',
    syncReturnView: state?.view && (state.syncReturnView === 'settings' || state.syncReturnView === 'settings-sync' || state.syncReturnView === 'settings-sync-connection') ? state.syncReturnView : 'home',
  };
}

// Older browsers expose only history.length, which also counts forward entries.
interface NavigationEntries {
  currentEntry: { key: string; index: number } | null;
  entries(): { key: string }[];
}

export function browserNavigation() {
  return (window as Window & { navigation?: NavigationEntries }).navigation;
}

export function canGoBackInApp(
  state: AppHistoryState | null,
  length: number,
  navigation?: NavigationEntries,
): boolean {
  const previous = state?.previousAppEntry;
  if (!previous || length < 2) return false;
  if (!navigation) return true;
  const index = navigation.currentEntry?.index ?? -1;
  return index > 0 && navigation.entries()[index - 1]?.key === previous;
}
