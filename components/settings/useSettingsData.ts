import { useEffect, useRef, useState } from 'react';
import { channel, staging, preview, testSheetKey, readTestSheet, mockConfig, testSheetConfig } from '../../channel';
import { db } from '../../db';
import { GEMINI_API_KEY_SETTING_KEY, getGeminiApiKey } from '../../preferences';

// Drafts survive section navigation until the settings page closes.
export const useSettingsData = (onDataChange: () => void, onNotify: (message: string) => void) => {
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
      if (channel) {
        const sheet = staging ? await db.settings.get(testSheetKey) : undefined;
        if (!active) return;
        const config = readTestSheet(sheet?.value);
        if (config !== mockConfig) {
          setTestSheetEnabled(true);
          setDraft({ geminiApiKeyInput: '', syncApiUrl: config.apiUrl, syncToken: config.token, ...edits.current });
        }
      } else {
        const [key, url, token] = await db.settings.bulkGet([GEMINI_API_KEY_SETTING_KEY, 'syncApiUrl', 'syncToken']);
        if (!active) return;
        const savedKey = getGeminiApiKey(key?.value);
        setDraft({
          geminiApiKeyInput: savedKey,
          syncApiUrl: url?.value || '',
          syncToken: token?.value || '',
          ...edits.current,
        });
        setHasGeminiApiKey(savedKey.length > 0);
      }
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

  const saveSyncConfig = async (enableTestSheet: boolean): Promise<void> => {
    requireLoaded();
    if (preview) throw new Error('PR 預覽僅使用 mock');
    if (staging) {
      if (enableTestSheet) {
        const value = testSheetConfig(syncApiUrl.trim(), syncToken);
        await db.settings.put({ key: testSheetKey, value });
      } else {
        await db.settings.delete(testSheetKey);
        edit({ syncApiUrl: '', syncToken: '' });
      }
      setTestSheetEnabled(enableTestSheet);
      onDataChange();
      return;
    }
    await db.transaction('rw', db.settings, () => db.settings.bulkPut([
      { key: 'syncApiUrl', value: syncApiUrl.trim() },
      { key: 'syncToken', value: syncToken.trim() }
    ]));
    onDataChange();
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
