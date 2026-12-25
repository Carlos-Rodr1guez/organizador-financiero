import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  acknowledgeOfflineReady,
  activateUpdate,
  dismissUpdate,
  useServiceWorkerUpdate,
} from '@/pwa/register';
import { Button, useToast } from '@/ui';

/**
 * Avisos del service worker (el REGISTRO se hace al arrancar, en `main.tsx`):
 * - «Lista para usar sin conexión» (aviso breve, una vez, al terminar el precache);
 * - «Hay una versión nueva» (franja persistente con el botón de actualizar).
 */
export function PwaNotices() {
  const toast = useToast();
  const { needRefresh, offlineReady } = useServiceWorkerUpdate();
  const [updating, setUpdating] = useState(false);
  const [updateFailed, setUpdateFailed] = useState(false);

  useEffect(() => {
    if (!offlineReady) return;
    toast.success('Lista para usar sin conexión', {
      description: 'La aplicación ya está guardada en este dispositivo.',
    });
    acknowledgeOfflineReady();
  }, [offlineReady, toast]);

  if (!needRefresh) return null;

  const update = async () => {
    setUpdating(true);
    setUpdateFailed(false);
    try {
      // Activa la versión nueva y recarga la página.
      await activateUpdate();
    } catch {
      setUpdateFailed(true);
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="app-notice app-notice--update" role="status">
      <RefreshCw className="app-notice__icon" aria-hidden="true" />
      <p className="app-notice__text">
        <strong>Hay una versión nueva.</strong>{' '}
        {updateFailed
          ? 'No se pudo actualizar; inténtalo de nuevo.'
          : 'Actualiza para usarla; tus datos no cambian.'}
      </p>
      <div className="app-notice__actions">
        <Button variant="ghost" onClick={dismissUpdate} disabled={updating}>
          Ahora no
        </Button>
        <Button variant="primary" onClick={() => void update()} loading={updating}>
          Actualizar
        </Button>
      </div>
    </div>
  );
}
