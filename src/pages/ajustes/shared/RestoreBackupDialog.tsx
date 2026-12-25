import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { isDomainError } from '@/domain/errors';
import {
  countBackupRows,
  importBackup,
  isEncryptedBackup,
  parseBackup,
  type BackupFile,
  type BackupTableName,
  type ImportMode,
  type ImportSummary,
} from '@/services/backup';
import { Button, Dialog, Field, Input, SegmentedControl, Table, useFormat } from '@/ui';
import { FilePicker } from './FilePicker';
import { MAX_BACKUP_FILE_BYTES, readTextFile } from './files';
import { errorMessage, formatCount, formatDateTime } from './format';

interface RestoreBackupDialogProps {
  open: boolean;
  onClose: () => void;
  /** Se llama cuando la copia ya está restaurada (el diálogo se cierra solo). */
  onRestored: (summary: ImportSummary) => void;
  /**
   * `settings`: deja elegir entre reemplazar y fusionar y pide confirmación.
   * `onboarding`: primer uso, sin datos que perder; siempre reemplaza.
   */
  context: 'settings' | 'onboarding';
}

type Step = 'file' | 'password' | 'preview' | 'confirm';

const TABLE_LABELS: ReadonlyArray<{ table: BackupTableName; label: string }> = [
  { table: 'accounts', label: 'Cuentas' },
  { table: 'categories', label: 'Categorías' },
  { table: 'transactions', label: 'Movimientos' },
  { table: 'budgets', label: 'Presupuestos' },
  { table: 'goals', label: 'Metas' },
  { table: 'goalContributions', label: 'Aportes a metas' },
  { table: 'debts', label: 'Deudas y préstamos' },
  { table: 'recurringRules', label: 'Movimientos recurrentes' },
];

const MODE_OPTIONS: ReadonlyArray<{ value: ImportMode; label: string }> = [
  { value: 'replace', label: 'Reemplazar todo' },
  { value: 'merge', label: 'Fusionar' },
];

interface CountRow {
  table: BackupTableName;
  label: string;
  count: number;
}

/**
 * Restaurar una copia de seguridad: elegir archivo, contraseña si está
 * cifrada, vista previa con el recuento por tipo de dato, modo y confirmación.
 * La contraseña solo vive en el estado del diálogo y se descarta al cerrarlo.
 */
export function RestoreBackupDialog({ open, onClose, onRestored, context }: RestoreBackupDialogProps) {
  const { locale } = useFormat();
  const [step, setStep] = useState<Step>('file');
  const [fileName, setFileName] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [backup, setBackup] = useState<BackupFile | null>(null);
  const [mode, setMode] = useState<ImportMode>('replace');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);

  if (open !== wasOpen) {
    setWasOpen(open);
    // Al abrir y al cerrar se descarta todo, contraseña incluida.
    setStep('file');
    setFileName(null);
    setText(null);
    setPassword('');
    setBackup(null);
    setMode('replace');
    setError(null);
    setBusy(false);
  }

  const openBackup = async (content: string, secret?: string) => {
    setBusy(true);
    setError(null);
    try {
      const parsed = await parseBackup(content, secret);
      setBackup(parsed);
      setPassword('');
      setStep('preview');
    } catch (cause) {
      setError(errorMessage(cause, 'No se pudo abrir la copia de seguridad.'));
      if (isDomainError(cause) && cause.code !== 'WRONG_PASSWORD' && cause.code !== 'PASSWORD_REQUIRED') {
        setStep('file');
      }
    } finally {
      setBusy(false);
    }
  };

  const chooseFile = async (file: File) => {
    setBusy(true);
    setError(null);
    setBackup(null);
    setPassword('');
    setFileName(file.name);
    try {
      const content = await readTextFile(file, MAX_BACKUP_FILE_BYTES);
      setText(content);
      if (isEncryptedBackup(content)) {
        setStep('password');
        setBusy(false);
        return;
      }
      await openBackup(content);
    } catch (cause) {
      setText(null);
      setError(errorMessage(cause, 'No se pudo leer el archivo.'));
      setBusy(false);
    }
  };

  const restore = async () => {
    if (!backup) return;
    setBusy(true);
    setError(null);
    try {
      const summary = await importBackup(backup, context === 'onboarding' ? 'replace' : mode);
      onRestored(summary);
      onClose();
    } catch (cause) {
      setError(errorMessage(cause, 'No se pudo restaurar la copia. No se ha cambiado nada.'));
      setBusy(false);
    }
  };

  const submit = () => {
    if (busy) return;
    if (step === 'password') {
      if (text === null) return;
      if (password === '') {
        setError('Escribe la contraseña de la copia.');
        return;
      }
      void openBackup(text, password);
    } else if (step === 'preview') {
      if (context === 'onboarding') void restore();
      else {
        setError(null);
        setStep('confirm');
      }
    } else if (step === 'confirm') {
      void restore();
    }
  };

  const backToFile = () => {
    setStep('file');
    setBackup(null);
    setText(null);
    setFileName(null);
    setPassword('');
    setError(null);
  };

  const counts = backup ? countBackupRows(backup) : null;
  const rows: CountRow[] = counts
    ? TABLE_LABELS.map(({ table, label }) => ({ table, label, count: counts[table] }))
    : [];
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  const exportedAt = backup ? formatDateTime(backup.exportedAt, locale) : null;
  const effectiveMode: ImportMode = context === 'onboarding' ? 'replace' : mode;

  let footer;
  if (step === 'file') {
    footer = <Button onClick={onClose}>Cancelar</Button>;
  } else if (step === 'password') {
    footer = (
      <>
        <Button onClick={backToFile} disabled={busy}>
          Elegir otro archivo
        </Button>
        <Button type="submit" variant="primary" loading={busy}>
          Abrir copia
        </Button>
      </>
    );
  } else if (step === 'preview') {
    footer = (
      <>
        <Button onClick={backToFile} disabled={busy}>
          Elegir otro archivo
        </Button>
        <Button type="submit" variant="primary" loading={busy}>
          {context === 'onboarding' ? 'Restaurar copia' : 'Continuar'}
        </Button>
      </>
    );
  } else {
    footer = (
      <>
        <Button onClick={() => setStep('preview')} disabled={busy} data-autofocus="">
          Atrás
        </Button>
        <Button type="submit" variant={effectiveMode === 'replace' ? 'danger' : 'primary'} loading={busy}>
          {effectiveMode === 'replace' ? 'Reemplazar mis datos' : 'Fusionar con mis datos'}
        </Button>
      </>
    );
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Restaurar una copia de seguridad"
      dismissible={!busy}
      onSubmit={submit}
      footer={footer}
    >
      {step === 'file' && (
        <div className="stack">
          <p>
            Elige el archivo <span className="num">.json</span> que exportaste desde esta aplicación. El
            archivo se lee en este dispositivo y no se envía a ningún sitio.
          </p>
          <FilePicker
            label="Elegir archivo de copia…"
            accept=".json,application/json"
            onFile={(file) => void chooseFile(file)}
            fileName={fileName}
            loading={busy}
            autoFocus
          />
        </div>
      )}

      {step === 'password' && (
        <div className="stack">
          <p>
            <strong className="ajustes-break">{fileName}</strong> está cifrada. Escribe la contraseña
            con la que la exportaste.
          </p>
          <Field label="Contraseña de la copia" required>
            <Input
              type="password"
              autoComplete="off"
              value={password}
              onChange={(event) => {
                setPassword(event.currentTarget.value);
                setError(null);
              }}
              disabled={busy}
              data-autofocus=""
            />
          </Field>
          <p className="muted text-sm">
            Descifrar puede tardar unos segundos. La contraseña no se guarda.
          </p>
        </div>
      )}

      {step === 'preview' && backup && (
        <div className="stack">
          <p>
            <strong className="ajustes-break">{fileName}</strong>
            {exportedAt ? <> · copia del {exportedAt}</> : null} · moneda base{' '}
            <span className="num">{backup.data.settings.baseCurrency}</span>
          </p>
          <Table<CountRow>
            caption="Contenido de la copia"
            columns={[
              { id: 'label', header: 'Contenido', cell: (row) => row.label, rowHeader: true },
              {
                id: 'count',
                header: 'Registros',
                numeric: true,
                cell: (row) => formatCount(row.count, locale),
                footer: formatCount(total, locale),
              },
            ]}
            rows={rows}
            rowKey={(row) => row.table}
            dense
          />
          {context === 'settings' ? (
            <div className="stack stack--tight">
              <SegmentedControl
                label="Cómo restaurar"
                options={MODE_OPTIONS}
                value={mode}
                onChange={setMode}
                fullWidth
                disabled={busy}
              />
              <p className="muted text-sm">
                {mode === 'replace'
                  ? 'Borra todo lo que hay ahora en la aplicación y deja exactamente el contenido de la copia, incluidos sus ajustes (moneda base, tipos de cambio y tema).'
                  : 'Conserva tus datos y ajustes actuales y añade los de la copia. Si un registro existe en los dos lados, se queda la versión de la copia.'}
              </p>
            </div>
          ) : (
            <p className="muted text-sm">
              La aplicación quedará exactamente como estaba al hacer la copia, incluidos sus ajustes.
            </p>
          )}
        </div>
      )}

      {step === 'confirm' && backup && (
        <div className={effectiveMode === 'replace' ? 'notice notice--negative' : 'notice notice--info'}>
          <TriangleAlert aria-hidden="true" />
          <div className="stack stack--tight">
            <p>
              <strong>
                {effectiveMode === 'replace'
                  ? '¿Reemplazar todos tus datos por los de la copia?'
                  : '¿Fusionar la copia con tus datos actuales?'}
              </strong>
            </p>
            <p>
              {effectiveMode === 'replace'
                ? `Se borrarán todas las cuentas, movimientos, presupuestos, metas, deudas y ajustes actuales, y se cargarán los ${formatCount(total, locale)} registros de la copia. No se puede deshacer.`
                : `Se añadirán los ${formatCount(total, locale)} registros de la copia. Los que ya existan se sobrescribirán con la versión de la copia. No se puede deshacer.`}
            </p>
          </div>
        </div>
      )}

      {error && (
        <p className="ui-field__error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
