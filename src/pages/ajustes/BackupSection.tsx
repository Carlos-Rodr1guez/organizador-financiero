import { useState } from 'react';
import { Download, TriangleAlert, Upload } from 'lucide-react';
import type { Settings } from '@/domain/types';
import { diffInDays, formatDate, todayISO } from '@/lib/dates';
import {
  createBackupFile,
  markBackupExported,
  MIN_BACKUP_PASSWORD_LENGTH,
  type BackupTableName,
  type ImportSummary,
} from '@/services/backup';
import { Button, Checkbox, Field, Input, useToast } from '@/ui';
import { downloadTextFile } from './shared/files';
import { errorMessage, formatCount, formatDateTime, localDateOf } from './shared/format';
import { RestoreBackupDialog } from './shared/RestoreBackupDialog';
import { SettingRow, SettingsSection } from './shared/SettingsSection';

/** Días sin copia a partir de los cuales se recuerda hacer una. */
const BACKUP_REMINDER_DAYS = 30;

function sumCounts(counts: Record<BackupTableName, number>): number {
  return Object.values(counts).reduce((total, count) => total + count, 0);
}

export function BackupSection({ settings }: { settings: Settings }) {
  const toast = useToast();
  const { locale, lastBackupAt } = settings;

  const [encrypt, setEncrypt] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmationError, setConfirmationError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);

  const lastBackupDay = lastBackupAt ? localDateOf(lastBackupAt) : null;
  const daysSinceBackup = lastBackupDay ? diffInDays(lastBackupDay, todayISO()) : null;
  const lastBackupText = lastBackupAt ? formatDateTime(lastBackupAt, locale) : null;
  const overdue = daysSinceBackup !== null && daysSinceBackup > BACKUP_REMINDER_DAYS;

  const clearPasswords = () => {
    setPassword('');
    setConfirmation('');
    setPasswordError(null);
    setConfirmationError(null);
  };

  const exportBackup = async () => {
    if (encrypt) {
      let valid = true;
      if (password.length < MIN_BACKUP_PASSWORD_LENGTH) {
        setPasswordError(`La contraseña debe tener al menos ${MIN_BACKUP_PASSWORD_LENGTH} caracteres.`);
        valid = false;
      }
      if (confirmation !== password) {
        setConfirmationError('Las dos contraseñas no coinciden.');
        valid = false;
      }
      if (!valid) return;
    }
    setExporting(true);
    try {
      const file = await createBackupFile(encrypt ? password : undefined);
      downloadTextFile(file.filename, file.content, 'application/json');
      // Solo se anota la exportación cuando la descarga se ha entregado al navegador sin error.
      await markBackupExported(file.exportedAt);
      toast.success('Copia de seguridad exportada', {
        description: encrypt
          ? `${file.filename} · cifrada. Guarda la contraseña: sin ella no se puede abrir. Comprueba que el archivo quedó guardado.`
          : `${file.filename}. Comprueba que el archivo quedó guardado.`,
      });
      clearPasswords();
    } catch (cause) {
      toast.error(errorMessage(cause, 'No se pudo exportar la copia de seguridad.'));
    } finally {
      setExporting(false);
    }
  };

  const onRestored = (summary: ImportSummary) => {
    const added = formatCount(sumCounts(summary.added), locale);
    if (summary.mode === 'replace') {
      toast.success('Copia restaurada', {
        description: `Tus datos se reemplazaron por los ${added} registros de la copia.`,
      });
      return;
    }
    const updated = sumCounts(summary.updated);
    const skipped = sumCounts(summary.skipped);
    const parts = [`${added} registros nuevos`];
    if (updated > 0) parts.push(`${formatCount(updated, locale)} actualizados`);
    if (skipped > 0) parts.push(`${formatCount(skipped, locale)} presupuestos omitidos por estar repetidos`);
    toast.success('Copia fusionada', { description: `${parts.join(' · ')}.` });
  };

  return (
    <SettingsSection
      title="Copias de seguridad"
      description="Tus datos viven solo en este dispositivo. Una copia es un archivo que guardas donde quieras y que puedes restaurar aquí o en otro dispositivo."
    >
      <SettingRow
        label="Última exportación"
        description={
          lastBackupText === null
            ? 'Todavía no has exportado ninguna copia.'
            : daysSinceBackup === null || daysSinceBackup <= 0
              ? 'Hoy.'
              : daysSinceBackup === 1
                ? 'Hace 1 día.'
                : `Hace ${daysSinceBackup} días.`
        }
      >
        <p className="ajustes-value">
          {lastBackupText ?? 'Nunca'}
          {lastBackupDay && <span className="sr-only"> ({formatDate(lastBackupDay, locale, 'long')})</span>}
        </p>
      </SettingRow>

      {(overdue || lastBackupAt === null) && (
        <div className="notice" role="status">
          <TriangleAlert aria-hidden="true" />
          <p>
            {lastBackupAt === null
              ? 'Aún no has exportado ninguna copia. Si se borran los datos del navegador o pierdes el dispositivo, no habrá forma de recuperarlos.'
              : `Han pasado ${daysSinceBackup ?? 0} días desde tu última exportación. Exporta una copia nueva para no perder lo registrado desde entonces.`}
          </p>
        </div>
      )}

      <form
        className="ajustes-block"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void exportBackup();
        }}
      >
        <h3 className="ajustes-block__title">Exportar</h3>
        <p className="muted">
          Descarga un archivo JSON con todo: cuentas, movimientos, categorías, presupuestos, metas,
          deudas, recurrentes y ajustes.
        </p>
        <Checkbox
          label="Cifrar con contraseña"
          description="Recomendable si vas a guardar la copia en la nube o enviarla por correo."
          checked={encrypt}
          disabled={exporting}
          onCheckedChange={(checked) => {
            setEncrypt(checked);
            clearPasswords();
          }}
        />
        {encrypt && (
          <>
            <div className="form-grid">
              <Field
                label="Contraseña"
                required
                hint={`Mínimo ${MIN_BACKUP_PASSWORD_LENGTH} caracteres.`}
                error={passwordError}
              >
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  disabled={exporting}
                  onChange={(event) => {
                    setPassword(event.currentTarget.value);
                    setPasswordError(null);
                    setConfirmationError(null);
                  }}
                />
              </Field>
              <Field label="Repite la contraseña" required error={confirmationError}>
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={confirmation}
                  disabled={exporting}
                  onChange={(event) => {
                    setConfirmation(event.currentTarget.value);
                    setConfirmationError(null);
                  }}
                />
              </Field>
            </div>
            <p className="muted text-sm">
              La contraseña no se guarda en ningún sitio. Si la pierdes, la copia no se puede recuperar.
            </p>
          </>
        )}
        <div className="cluster">
          <Button
            type="submit"
            variant="primary"
            iconLeft={<Download aria-hidden="true" />}
            loading={exporting}
          >
            {encrypt ? 'Exportar copia cifrada' : 'Exportar copia'}
          </Button>
        </div>
      </form>

      <div className="ajustes-block">
        <h3 className="ajustes-block__title">Restaurar</h3>
        <p className="muted">
          Carga una copia exportada antes. Verás qué contiene y podrás elegir entre reemplazar tus datos
          o fusionarla con ellos antes de confirmar.
        </p>
        <div className="cluster">
          <Button iconLeft={<Upload aria-hidden="true" />} onClick={() => setRestoreOpen(true)}>
            Restaurar desde un archivo…
          </Button>
        </div>
      </div>

      <RestoreBackupDialog
        open={restoreOpen}
        onClose={() => setRestoreOpen(false)}
        onRestored={onRestored}
        context="settings"
      />
    </SettingsSection>
  );
}
