/**
 * Estado del service worker, solo lectura. El REGISTRO se hace al arrancar
 * (`src/pwa/register.ts`, desde `main.tsx`) y el aviso de actualización es del
 * armazón (`src/app/PwaNotices.tsx`): aquí únicamente se observa el registro
 * existente para informar en Ajustes.
 */
import { useEffect, useState } from 'react';

export type ServiceWorkerStatus =
  /** Aún no se sabe. */
  | 'checking'
  /** El navegador no admite service workers (o el contexto no es seguro). */
  | 'unsupported'
  /** No hay ninguno registrado (p. ej. en el servidor de desarrollo). */
  | 'unregistered'
  /** Se está descargando la app para usarla sin conexión. */
  | 'installing'
  /** La app está guardada en el dispositivo y funciona sin conexión. */
  | 'ready'
  /** Funciona sin conexión y además hay una versión nueva esperando. */
  | 'update-waiting';

function statusOf(registration: ServiceWorkerRegistration | undefined): ServiceWorkerStatus {
  if (!registration) return 'unregistered';
  if (registration.active) return registration.waiting ? 'update-waiting' : 'ready';
  if (registration.installing || registration.waiting) return 'installing';
  return 'unregistered';
}

/** Estado del service worker de esta app; se actualiza cuando cambia. */
export function useServiceWorkerStatus(): ServiceWorkerStatus {
  const supported = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  const [status, setStatus] = useState<ServiceWorkerStatus>(supported ? 'checking' : 'unsupported');

  useEffect(() => {
    if (!supported) return;
    const container = navigator.serviceWorker;
    let cancelled = false;
    const cleanups: Array<() => void> = [];

    const watchWorker = (worker: ServiceWorker | null, check: () => void) => {
      if (!worker) return;
      worker.addEventListener('statechange', check);
      cleanups.push(() => worker.removeEventListener('statechange', check));
    };

    const check = async () => {
      try {
        const registration = await container.getRegistration();
        if (cancelled) return;
        setStatus(statusOf(registration));
        if (registration) {
          const onUpdateFound = () => {
            watchWorker(registration.installing, () => void check());
            void check();
          };
          registration.addEventListener('updatefound', onUpdateFound);
          cleanups.push(() => registration.removeEventListener('updatefound', onUpdateFound));
          watchWorker(registration.installing, () => void check());
          watchWorker(registration.waiting, () => void check());
        }
      } catch {
        if (!cancelled) setStatus('unregistered');
      }
    };

    const onControllerChange = () => void check();
    container.addEventListener('controllerchange', onControllerChange);
    void check();
    // El registro es asíncrono: se vuelve a mirar cuando ya está listo.
    void container.ready.then(() => {
      if (!cancelled) void check();
    });

    return () => {
      cancelled = true;
      container.removeEventListener('controllerchange', onControllerChange);
      cleanups.forEach((cleanup) => cleanup());
    };
  }, [supported]);

  return status;
}
