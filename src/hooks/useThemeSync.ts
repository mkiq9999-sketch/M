import { useEffect, useRef, useState } from 'react';
import type { ThemeSyncStatus } from '../components/ThemeCustomizerView';
import {
  applyCustomThemeToDocument,
  DEFAULT_THEME_CONFIG,
  loadCustomTheme,
  resetCustomThemeStorage,
  sanitizeThemeConfig,
  saveCustomTheme,
} from '../lib/theme';
import type { AuthStatus, CustomThemeConfig } from '../types';

export function useThemeSync({
  userKey,
  authStatus,
  sessionToken,
  authHeaders,
}: {
  userKey: string;
  authStatus: AuthStatus | null;
  sessionToken: string | null;
  authHeaders: (withJson?: boolean) => Record<string, string>;
}) {
  const [themeConfig, setThemeConfig] = useState<CustomThemeConfig>(() =>
    loadCustomTheme(),
  );
  const [themeSyncStatus, setThemeSyncStatus] = useState<ThemeSyncStatus>('local');
  const themeSyncTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (themeSyncTimerRef.current !== null) {
        window.clearTimeout(themeSyncTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    applyCustomThemeToDocument(themeConfig);
    saveCustomTheme(themeConfig, userKey);
  }, [themeConfig, userKey]);

  useEffect(() => {
    setThemeConfig(loadCustomTheme(userKey));
    setThemeSyncStatus('local');
  }, [userKey]);

  function persistThemeToServer(next: CustomThemeConfig) {
    if (!authStatus?.authenticated || !sessionToken) {
      setThemeSyncStatus('local');
      return;
    }
    setThemeSyncStatus('saving');
    if (themeSyncTimerRef.current !== null) {
      window.clearTimeout(themeSyncTimerRef.current);
    }
    themeSyncTimerRef.current = window.setTimeout(async () => {
      themeSyncTimerRef.current = null;
      try {
        const res = await fetch('/api/preferences', {
          method: 'PUT',
          headers: authHeaders(true),
          body: JSON.stringify({ themeConfig: next }),
        });
        setThemeSyncStatus(res.ok ? 'saved' : 'error');
      } catch {
        setThemeSyncStatus('error');
      }
    }, 450);
  }

  async function handleSaveThemeNow(next: CustomThemeConfig) {
    const clean = sanitizeThemeConfig(next);
    setThemeConfig(clean);
    saveCustomTheme(clean, userKey);
    if (themeSyncTimerRef.current !== null) {
      window.clearTimeout(themeSyncTimerRef.current);
      themeSyncTimerRef.current = null;
    }
    if (!authStatus?.authenticated || !sessionToken) {
      setThemeSyncStatus('local');
      return;
    }
    setThemeSyncStatus('saving');
    try {
      const res = await fetch('/api/preferences', {
        method: 'PUT',
        headers: authHeaders(true),
        body: JSON.stringify({ themeConfig: clean }),
      });
      setThemeSyncStatus(res.ok ? 'saved' : 'error');
    } catch {
      setThemeSyncStatus('error');
    }
  }

  function handleChangeTheme(next: CustomThemeConfig) {
    const clean = sanitizeThemeConfig(next);
    setThemeConfig(clean);
    persistThemeToServer(clean);
  }

  function handleToggleDarkMode() {
    const next: CustomThemeConfig = {
      ...themeConfig,
      isDark: !themeConfig.isDark,
      bgColor: '',
      textColor: '',
      fieldBgColor: '',
      fieldBorderColor: '',
      presetId: undefined,
    };
    setThemeConfig(next);
    persistThemeToServer(next);
  }

  function handleResetThemeDefaults() {
    resetCustomThemeStorage(userKey);
    const next = { ...DEFAULT_THEME_CONFIG };
    setThemeConfig(next);
    persistThemeToServer(next);
  }

  function applyServerTheme(rawTheme: unknown, activeUserId: string) {
    const clean = sanitizeThemeConfig(rawTheme);
    setThemeConfig(clean);
    saveCustomTheme(clean, activeUserId);
    setThemeSyncStatus('saved');
  }

  return {
    themeConfig,
    themeSyncStatus,
    applyServerTheme,
    handleChangeTheme,
    handleSaveThemeNow,
    handleToggleDarkMode,
    handleResetThemeDefaults,
  };
}
