/**
 * Registro del service worker. Se llama UNA vez al arrancar (`main.tsx`),
 * antes de pintar nada y fuera de la puerta de primer uso: así la app queda
 * guardada para funcionar sin conexión también mientras se está en la
 * bienvenida. El armazón solo muestra los avisos (`src/app/PwaNotices.tsx`)
 * leyendo el estado que se publica aquí.
 */
import { useSyncExternalStore } from 'react';
import { registerSW } from 'virtual:pwa-register';

export interface ServiceWorkerUpdateState {
  /** Hay una versión nueva descargada, esperando a activarse. */
  needRefresh: boolean;
  /** El precache terminó: la app ya funciona sin conexión (aviso de una sola vez). */
  offlineReady: boolean;
  /** El registro falló (almacenamiento bloqueado, contexto no seguro…). */
  registerFailed: boolean;
}

let state: ServiceWorkerUpdateState = { needRefresh: false, offlineReady: false, registerFailed: false };
const listeners = new Set<() => void>();
let applyUpdate: ((reloadPage?: boolean) => Promise<void>) | null = null;

function setState(patch: Partial<ServiceWorkerUpdateState>): void {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

/** Registra el service worker si el navegador lo admite. Idempotente; nunca lanza. */
export function registerServiceWorker(): void {
  if (applyUpdate !== null) return;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    applyUpdate = registerSW({
      immediate: true,
      onNeedRefresh: () => setState({ needRefresh: true }),
      onOfflineReady: () => setState({ offlineReady: true }),
      onRegisterError: () => setState({ registerFailed: true }),
    });
  } catch {
    setState({ registerFailed: true });
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Estado de actualización del service worker registrado al arrancar. */
export function useServiceWorkerUpdate(): ServiceWorkerUpdateState {
  return useSyncExternalStore(subscribe, () => state);
}

/** Oculta el aviso de versión nueva hasta la próxima vez que se detecte. */
export function dismissUpdate(): void {
  setState({ needRefresh: false });
}

/** Marca como ya mostrado el aviso de «lista para usar sin conexión». */
export function acknowledgeOfflineReady(): void {
  setState({ offlineReady: false });
}

/** Activa la versión nueva y recarga la página. @throws si no hay service worker registrado. */
export async function activateUpdate(): Promise<void> {
  if (applyUpdate === null) throw new Error('No hay service worker registrado.');
  await applyUpdate(true);
}
