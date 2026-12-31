import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { DEFAULT_PREFERENCES, resolveTheme, type Preferences } from '@shared/preferences';
import { loadPreferences, savePreferences } from '@/lib/preferences';
import { getThemeColors, type ThemeColors } from '@/theme/colors';

interface PreferencesContextValue {
  prefs: Preferences;
  loaded: boolean;
  resolvedTheme: 'light' | 'dark';
  colors: ThemeColors;
  updatePrefs: (patch: Partial<Preferences>) => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const [prefs, setPrefs] = useState<Preferences>({ ...DEFAULT_PREFERENCES });
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    loadPreferences().then((stored) => {
      if (!active) return;
      setPrefs(stored);
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const updatePrefs = useCallback((patch: Partial<Preferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      savePreferences(next);
      return next;
    });
  }, []);

  const resolvedTheme = resolveTheme(prefs.themeMode, systemScheme === 'dark');
  const colors = useMemo(() => getThemeColors(resolvedTheme), [resolvedTheme]);

  const value = useMemo<PreferencesContextValue>(
    () => ({ prefs, loaded, resolvedTheme, colors, updatePrefs }),
    [prefs, loaded, resolvedTheme, colors, updatePrefs],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error('usePreferences must be used within PreferencesProvider');
  return ctx;
}
