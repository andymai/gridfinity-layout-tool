import { useEffect, useSyncExternalStore } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '@/core/store';
import { useShownAppearance } from './appearancePreview';

const MQ = '(prefers-color-scheme: light)';

function subscribeToColorScheme(callback: () => void): () => void {
  const mq = window.matchMedia(MQ);
  mq.addEventListener('change', callback);
  return () => mq.removeEventListener('change', callback);
}

function getSystemTheme(): 'light' | 'dark' {
  return window.matchMedia(MQ).matches ? 'light' : 'dark';
}

/**
 * Returns the resolved theme ('light' | 'dark'), accounting for 'system' preference.
 * Use this in components that need to react to theme changes (e.g. Three.js scenes).
 */
export function useResolvedTheme(): 'light' | 'dark' {
  const theme = useShownAppearance('theme');
  const systemTheme = useSyncExternalStore(
    subscribeToColorScheme,
    getSystemTheme,
    () => 'dark' as const
  );
  if (theme === 'system') return systemTheme;
  if (theme === 'light') return 'light';
  return 'dark';
}

/**
 * Syncs appearance settings (theme, accent, density, reduce-motion,
 * high-contrast) to data attributes on `<html>`. Mounted once at the app root.
 */
export function useThemeEffect(): void {
  const accentColor = useShownAppearance('accentColor');
  const { uiDensity, reduceMotion, highContrast } = useSettingsStore(
    useShallow((state) => ({
      uiDensity: state.settings.uiDensity,
      reduceMotion: state.settings.reduceMotion,
      highContrast: state.settings.highContrast,
    }))
  );

  const resolved = useResolvedTheme();

  // Apply data attributes to <html>
  useEffect(() => {
    const html = document.documentElement;
    html.dataset.theme = resolved;
    html.dataset.accent = accentColor;
    html.dataset.density = uiDensity;
    html.dataset.reduceMotion = String(reduceMotion);
    html.dataset.highContrast = String(highContrast);
  }, [resolved, accentColor, uiDensity, reduceMotion, highContrast]);
}
