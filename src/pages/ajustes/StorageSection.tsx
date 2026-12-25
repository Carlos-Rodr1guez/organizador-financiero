import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { getStorageStatus, requestPersistentStorage, type StorageStatus } from '@/services/settings';
import { Badge, Button, LoadingBlock, useFormat, useToast } from '@/ui';
import { formatBytes } from './shared/format';
import { SettingRow, SettingsSection } from './shared/SettingsSection';

export function StorageSection() {
  const toast = useToast();
  const { locale } = useFormat();
  const [status, setStatus] = useState<StorageStatus | null>(null);
  const [requesting, setRequesting] = useState(false);

  const refresh = useCallback(async () => {
    setStatus(await getStorageStatus());
  }, []);

  useEffect(() => {
    let cancelled = false;
    void getStorageStatus().then((next) => {
      if (!cancelled) setStatus(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const request = async () => {
    setRequesting(true);
    try {
      const granted = await requestPersistentStorage();
      await refresh();
      if (granted) {
        toast.success('Almacenamiento persistente concedido', {
          description: 'El navegador no borrará tus datos para liberar espacio.',
        });
      } else {
        toast.warning('El navegador no lo ha concedido', {
          description:
            'Suele concederlo cuando instalas la aplicación o la usas con frecuencia. Mientras tanto, haz copias de seguridad.',
        });
      }
    } finally {
      setRequesting(false);
    }
  };

  return (
    <SettingsSection
      title="Almacenamiento"
      description="Los datos se guardan en la base de datos local del navegador (IndexedDB) de este dispositivo."
    >
      {status === null ? (
        <LoadingBlock shape="text" rows={2} label="Consultando el almacenamiento…" />
      ) : !status.supported ? (
        <p className="muted">
          Este navegador no informa del espacio usado ni permite pedir almacenamiento persistente. Tus
          datos se guardan igualmente; haz copias de seguridad con regularidad.
        </p>
      ) : (
        <>
          <SettingRow
            label="Espacio usado"
            description={
              status.quota !== null
                ? `Estimación del navegador, de ${formatBytes(status.quota, locale)} disponibles para esta aplicación.`
                : 'Estimación del navegador.'
            }
          >
            <p className="ajustes-value num">
              {status.usage !== null ? formatBytes(status.usage, locale) : 'No disponible'}
            </p>
          </SettingRow>
          <SettingRow
            label="Almacenamiento persistente"
            description={
              status.persisted
                ? 'El navegador se compromete a no borrar tus datos aunque falte espacio en el dispositivo.'
                : 'Sin él, el navegador podría borrar los datos de la aplicación si el dispositivo se queda sin espacio.'
            }
          >
            {status.persisted ? (
              <Badge tone="positive" icon={<ShieldCheck aria-hidden="true" />}>
                Concedido
              </Badge>
            ) : (
              <div className="ajustes-row__stack">
                <Badge tone="warning">No concedido</Badge>
                <Button onClick={() => void request()} loading={requesting}>
                  Solicitar almacenamiento persistente
                </Button>
              </div>
            )}
          </SettingRow>
        </>
      )}
    </SettingsSection>
  );
}
