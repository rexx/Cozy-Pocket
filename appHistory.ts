import type { AppView } from './settingsRoutes';

export interface AppHistoryState {
  view: AppView;
  syncReturnView?: 'home' | 'settings';
}

export function readAppHistory(state: AppHistoryState | null): Required<AppHistoryState> {
  return {
    view: state?.view ?? 'home',
    syncReturnView: state?.view && state.syncReturnView === 'settings' ? 'settings' : 'home',
  };
}
