import { useEffect } from 'react';
import type { ThemePreference } from '@/domain/types';
import { resolveTheme } from '@/ui/chartTheme';

/**
 * Clave de `localStorage` con la preferencia de tema. Solo es una caché para
 * que `index.html` aplique el tema antes de que cargue la app (sin parpadeo);
 * la fuente de verdad sigue siendo `Settings.theme`.
 */
export const THEME_STORAGE_KEY = 'organizador-financiero:tema';

/** Color de la barra del navegador por tema: el del papel (`--paper`). */
const BROWSER_BAR_COLOR = { light: '#f4f1ea', dark: '#101614' } as const;

/**
 * Aplica la preferencia de tema de los ajustes: fija `data-theme` en `<html>`
 * (`system` lo quita y manda `prefers-color-scheme`), la recuerda para el
 * siguiente arranque y ajusta el color de la barra del navegador.
 */
export function useApplyTheme(theme: ThemePreference | undefined): void {
  useEffect(() => {
    if (theme === undefined) return;
    const root = document.documentElement;
    if (theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = theme;

    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Almacenamiento no disponible (modo privado estricto): el tema se aplica igual.
    }

    const syncBrowserBar = () => {
      const color = BROWSER_BAR_COLOR[resolveTheme()];
      document
        .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
        .forEach((meta) => meta.setAttribute('content', color));
    };
    syncBrowserBar();

    if (theme !== 'system' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', syncBrowserBar);
    return () => media.removeEventListener('change', syncBrowserBar);
  }, [theme]);
}
