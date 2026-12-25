import { useState } from 'react';
import { MonitorDown } from 'lucide-react';
import { useOnlineStatus } from '@/app/useOnlineStatus';
import {
  APP_VERSION,
  promptInstall,
  useInstallState,
  useServiceWorkerStatus,
  type ServiceWorkerStatus,
} from '@/pwa';
import { BACKUP_FORMAT_VERSION } from '@/services/backup';
import { Badge, Button, useToast, type BadgeTone } from '@/ui';
import { SettingRow, SettingsSection } from './shared/SettingsSection';

const OFFLINE_STATUS: Record<
  ServiceWorkerStatus,
  { badge: string; tone: BadgeTone; description: string }
> = {
  checking: {
    badge: 'Comprobando…',
    tone: 'neutral',
    description: 'Consultando si la aplicación ya está guardada en este dispositivo.',
  },
  unsupported: {
    badge: 'No disponible',
    tone: 'warning',
    description:
      'Este navegador no permite guardar la aplicación para abrirla sin conexión. Tus datos sí se guardan en el dispositivo.',
  },
  unregistered: {
    badge: 'Sin preparar',
    tone: 'warning',
    description:
      'La aplicación todavía no está guardada en este dispositivo: necesitas conexión para abrirla. Tus datos sí están en el dispositivo.',
  },
  installing: {
    badge: 'Preparando…',
    tone: 'neutral',
    description: 'Se está guardando la aplicación en este dispositivo para poder abrirla sin conexión.',
  },
  ready: {
    badge: 'Lista sin conexión',
    tone: 'positive',
    description: 'La aplicación está guardada en este dispositivo y se abre aunque no haya internet.',
  },
  'update-waiting': {
    badge: 'Actualización pendiente',
    tone: 'accent',
    description:
      'Funciona sin conexión y hay una versión nueva descargada: se activará cuando pulses «Actualizar» en el aviso o cierres todas las pestañas de la aplicación.',
  },
};

export function AppSection() {
  const toast = useToast();
  const install = useInstallState();
  const serviceWorker = useServiceWorkerStatus();
  const online = useOnlineStatus();
  const [installing, setInstalling] = useState(false);

  const installApp = async () => {
    setInstalling(true);
    try {
      const outcome = await promptInstall();
      if (outcome === 'accepted') toast.success('Aplicación instalada');
      else if (outcome === 'unavailable') {
        toast.info('El navegador ya no ofrece la instalación', {
          description: 'Prueba desde el menú del navegador: «Instalar aplicación» o «Añadir a pantalla de inicio».',
        });
      }
    } finally {
      setInstalling(false);
    }
  };

  const offline = OFFLINE_STATUS[serviceWorker];

  return (
    <SettingsSection title="Aplicación">
      <SettingRow
        label="Instalación"
        description={
          install.installed
            ? 'La estás usando como aplicación instalada, en su propia ventana.'
            : install.canInstall
              ? 'Instálala para abrirla desde tu pantalla de inicio o escritorio, como una aplicación más.'
              : 'Tu navegador no ofrece ahora la instalación directa. Si lo permite, la encontrarás en su menú como «Instalar aplicación» o «Añadir a pantalla de inicio».'
        }
      >
        {install.installed ? (
          <Badge tone="positive">Instalada</Badge>
        ) : install.canInstall ? (
          <Button
            iconLeft={<MonitorDown aria-hidden="true" />}
            onClick={() => void installApp()}
            loading={installing}
          >
            Instalar
          </Button>
        ) : (
          <Badge>En el navegador</Badge>
        )}
      </SettingRow>

      <SettingRow label="Uso sin conexión" description={offline.description}>
        <Badge tone={offline.tone}>{offline.badge}</Badge>
      </SettingRow>

      <SettingRow
        label="Conexión"
        description="La aplicación no envía ni descarga datos tuyos: la conexión solo hace falta para recibir versiones nuevas."
      >
        <Badge tone={online ? 'neutral' : 'warning'}>{online ? 'Con conexión' : 'Sin conexión'}</Badge>
      </SettingRow>

      <SettingRow
        label="Versión"
        description={`Formato de copia de seguridad: ${BACKUP_FORMAT_VERSION}.`}
      >
        <p className="ajustes-value num">{APP_VERSION ?? 'No disponible'}</p>
      </SettingRow>
    </SettingsSection>
  );
}
