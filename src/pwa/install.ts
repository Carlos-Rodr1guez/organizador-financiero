/**
 * Instalación de la PWA: captura el evento `beforeinstallprompt` (Chromium) y
 * expone si la app ya está instalada.
 *
 * El navegador emite `beforeinstallprompt` una sola vez, poco después de
 * cargar. Por eso la escucha se registra al evaluar este módulo: cuanto antes
 * se importe, antes queda disponible el botón «Instalar».
 */
import { useSyncExternalStore } from 'react';

/** Evento no estándar de Chromium (no está en `lib.dom.d.ts`). */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

export interface InstallState {
  /** La app se está ejecutando instalada (ventana propia). */
  installed: boolean;
  /** El navegador ofrece instalarla ahora mismo (hay un aviso guardado). */
  canInstall: boolean;
}

const STANDALONE_QUERIES = ['(display-mode: standalone)', '(display-mode: window-controls-overlay)'];

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedNow = false;
let snapshot: InstallState = { installed: false, canInstall: false };
const listeners = new Set<() => void>();

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const matches =
    typeof window.matchMedia === 'function' &&
    STANDALONE_QUERIES.some((query) => window.matchMedia(query).matches);
  // Safari en iOS no usa `display-mode`: marca `navigator.standalone`.
  const iosStandalone = 'standalone' in navigator && navigator.standalone === true;
  return matches || iosStandalone;
}

function refresh(): void {
  const next: InstallState = {
    installed: installedNow || isStandalone(),
    canInstall: deferredPrompt !== null,
  };
  if (next.installed === snapshot.installed && next.canInstall === snapshot.canInstall) return;
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function isInstallPromptEvent(event: Event): event is BeforeInstallPromptEvent {
  return 'prompt' in event && typeof event.prompt === 'function';
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    if (!isInstallPromptEvent(event)) return;
    // Evita la minibarra del navegador: la instalación se ofrece desde Ajustes.
    event.preventDefault();
    deferredPrompt = event;
    refresh();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installedNow = true;
    refresh();
  });
  if (typeof window.matchMedia === 'function') {
    for (const query of STANDALONE_QUERIES) {
      window.matchMedia(query).addEventListener('change', refresh);
    }
  }
  refresh();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const SERVER_STATE: InstallState = { installed: false, canInstall: false };

/** Estado de instalación, reactivo. */
export function useInstallState(): InstallState {
  return useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => SERVER_STATE,
  );
}

/**
 * Muestra el diálogo de instalación del navegador. Debe llamarse desde un
 * gesto del usuario (un clic). El aviso guardado solo sirve una vez.
 * @returns `accepted`, `dismissed`, o `unavailable` si no había aviso que mostrar.
 */
export async function promptInstall(): Promise<InstallOutcome> {
  const event = deferredPrompt;
  if (!event) return 'unavailable';
  deferredPrompt = null;
  try {
    await event.prompt();
    const choice = await event.userChoice;
    return choice.outcome;
  } catch {
    return 'unavailable';
  } finally {
    refresh();
  }
}
