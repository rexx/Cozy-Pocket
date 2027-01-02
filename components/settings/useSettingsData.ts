import { useEffect, useRef, useState } from 'react';
import { channel, staging, preview, mockConfig, testSheetConfig } from '../../channel';
import type { SyncOutcome } from '../../types';
import { sameCredentials, SyncConfigChanged, readCredentials, saveCredentials, type Credentials } from '../../services/syncCredentialsService';
import { protocolError } from '../../services/syncProtocol';
import { isOffline } from '../../services/networkService';
import { db } from '../../db';
import { GEMINI_API_KEY_SETTING_KEY, getGeminiApiKey } from '../../preferences';

// Drafts survive section navigation until the settings page closes.
export const useSettingsData = (onDataChange: () => void, onNotify: (message: string) => void,
  onTriggerSync: (label: string) => Promise<SyncOutcome>) => {
  const savedCredentials = useRef<Credentials | null>(null);
  const [draft, setDraft] = useState({ geminiApiKeyInput: '', syncApiUrl: '', syncToken: '' });
  const { geminiApiKeyInput, syncApiUrl, syncToken } = draft;
  const [hasGeminiApiKey, setHasGeminiApiKey] = useState(false);
  const [testSheetEnabled, setTestSheetEnabled] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // A slow initial read must not overwrite edits made while it was pending.
  const edits = useRef<Partial<typeof draft>>({});
  const edit = (changes: Partial<typeof draft>) => {
    Object.assign(edits.current, changes);
    setDraft(current => ({ ...current, ...changes }));
  };

  useEffect(() => {
    let active = true;
    const load = async () => {
      const [key, credentials] = await Promise.all([
        channel ? undefined : db.settings.get(GEMINI_API_KEY_SETTING_KEY),
        readCredentials(),
      ]);
      if (!active) return;
      savedCredentials.current = credentials;
      const mock = channel && credentials.apiUrl === mockConfig.apiUrl;
      const savedKey = getGeminiApiKey(key?.value);
      setDraft({
        geminiApiKeyInput: savedKey,
        syncApiUrl: mock ? '' : credentials.apiUrl,
        syncToken: mock ? '' : credentials.token,
        ...edits.current,
      });
      setTestSheetEnabled(staging && !mock);
      setHasGeminiApiKey(savedKey.length > 0);
      setLoaded(true);
    };
    void load().catch(() => {
      if (active) onNotify('設定讀取失敗，請重新開啟設定頁');
    });
    return () => { active = false; };
  }, [onNotify]);

  const requireLoaded = () => {
    if (!loaded) throw new Error('設定尚未載入，請稍後重試或重新開啟設定頁');
  };

  const saveGeminiApiKey = async (): Promise<void> => {
    requireLoaded();
    const trimmedApiKey = geminiApiKeyInput.trim();
    if (trimmedApiKey) {
      await db.settings.put({ key: GEMINI_API_KEY_SETTING_KEY, value: trimmedApiKey });
    } else {
      await db.settings.delete(GEMINI_API_KEY_SETTING_KEY);
    }
    setDraft(current => current.geminiApiKeyInput === geminiApiKeyInput
      ? { ...current, geminiApiKeyInput: trimmedApiKey } : current);
    setHasGeminiApiKey(trimmedApiKey.length > 0);
    onDataChange();
  };

  const saveSyncConfig = async (enableTestSheet: boolean): Promise<SyncOutcome> => {
    requireLoaded();
    if (preview) throw new Error('PR 預覽僅使用 mock');
    const next = staging
      ? (enableTestSheet ? testSheetConfig(syncApiUrl.trim(), syncToken) : { apiUrl: '', token: '' })
      : { apiUrl: syncApiUrl.trim(), token: syncToken.trim() };
    savedCredentials.current = await saveCredentials(savedCredentials.current, next);
    if (staging) {
      setTestSheetEnabled(enableTestSheet);
      if (!enableTestSheet) {
        edit({ syncApiUrl: '', syncToken: '' });
      }
    }
    onDataChange();
    if (!staging && (!next.apiUrl || !next.token)) {
      return { total: 0, failed: 0, skippedOffline: false };
    }
    if (!isOffline()) {
      const saved = savedCredentials.current;
      const error = await protocolError(saved);
      if (!sameCredentials(saved, await readCredentials())) throw new SyncConfigChanged();
      if (error) throw Error('設定已儲存，' + error);
    }
    return onTriggerSync('同步設定後立即同步');
  };

  return {
    ...draft,
    hasGeminiApiKey, testSheetEnabled,
    setGeminiApiKeyInput: (value: string) => edit({ geminiApiKeyInput: value }),
    setSyncApiUrl: (value: string) => edit({ syncApiUrl: value }),
    setSyncToken: (value: string) => edit({ syncToken: value }),
    saveGeminiApiKey, saveSyncConfig,
  };
};
