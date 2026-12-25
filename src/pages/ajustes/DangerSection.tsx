import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import { ROUTES } from '@/routes';
import { wipeAllData } from '@/services/settings';
import { Button, ConfirmDialog, Field, Input } from '@/ui';
import { SettingRow, SettingsSection } from './shared/SettingsSection';

/** Palabra que hay que escribir para confirmar el borrado total. */
const CONFIRM_WORD = 'BORRAR';

export function DangerSection() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');

  const matches = typed.trim().toUpperCase() === CONFIRM_WORD;

  const close = () => {
    setOpen(false);
    setTyped('');
  };

  return (
    <SettingsSection title="Zona de peligro" danger>
      <SettingRow
        label="Borrar todos los datos"
        description="Elimina de este dispositivo cuentas, movimientos, categorías, presupuestos, metas, deudas, recurrentes y ajustes. La aplicación queda como recién instalada."
      >
        <Button variant="danger" iconLeft={<Trash2 aria-hidden="true" />} onClick={() => setOpen(true)}>
          Borrar todos los datos…
        </Button>
      </SettingRow>

      <ConfirmDialog
        open={open}
        onClose={close}
        onConfirm={async () => {
          if (!matches) return;
          await wipeAllData();
          // Sin datos, la aplicación vuelve al primer uso.
          navigate(ROUTES.bienvenida, { replace: true });
        }}
        title="¿Borrar todos los datos de este dispositivo?"
        description="Se eliminará todo lo que has registrado y los ajustes volverán a sus valores iniciales. No se puede deshacer: si quieres conservar algo, exporta antes una copia de seguridad."
        confirmLabel="Borrar todo"
        confirmDisabled={!matches}
      >
        <Field
          label={
            <>
              Escribe <strong>{CONFIRM_WORD}</strong> para confirmar
            </>
          }
        >
          <Input
            value={typed}
            onChange={(event) => setTyped(event.currentTarget.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
          />
        </Field>
      </ConfirmDialog>
    </SettingsSection>
  );
}
