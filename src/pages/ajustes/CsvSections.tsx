import { useState } from 'react';
import { Download, FileSpreadsheet, Wallet } from 'lucide-react';
import type { Account, ISODate } from '@/domain/types';
import { useAccounts, useTransactionCount } from '@/hooks/queries';
import { todayISO } from '@/lib/dates';
import { ROUTES } from '@/routes';
import { exportTransactionsCsv, type CsvDelimiter, type CsvImportResult } from '@/services/csv';
import type { TransactionFilters } from '@/services/transactions';
import {
  Button,
  DateInput,
  EmptyState,
  Field,
  LinkButton,
  LoadingBlock,
  Select,
  useFormat,
  useToast,
} from '@/ui';
import { CsvImportWizard } from './CsvImportWizard';
import { downloadTextFile } from './shared/files';
import { errorMessage, formatCount } from './shared/format';
import { SettingsSection } from './shared/SettingsSection';

export function CsvImportSection() {
  const toast = useToast();
  const { locale } = useFormat();
  const accounts = useAccounts();
  const [wizardOpen, setWizardOpen] = useState(false);

  const onImported = (result: CsvImportResult, account: Account) => {
    const parts: string[] = [];
    if (result.skippedDuplicates > 0) {
      parts.push(`${formatCount(result.skippedDuplicates, locale)} duplicadas omitidas`);
    }
    if (result.skippedInvalid > 0) {
      parts.push(`${formatCount(result.skippedInvalid, locale)} con errores omitidas`);
    }
    if (result.createdCategories > 0) {
      parts.push(
        result.createdCategories === 1
          ? '1 categoría creada'
          : `${formatCount(result.createdCategories, locale)} categorías creadas`,
      );
    }
    toast.success(
      result.imported === 1
        ? `1 movimiento importado en ${account.name}`
        : `${formatCount(result.imported, locale)} movimientos importados en ${account.name}`,
      parts.length > 0 ? { description: `${parts.join(' · ')}.` } : undefined,
    );
  };

  return (
    <SettingsSection
      title="Importar movimientos"
      description="Trae ingresos y gastos desde el CSV de tu banco o de una hoja de cálculo. Antes de importar verás cada fila, sus errores y los posibles duplicados."
    >
      {accounts === undefined ? (
        <LoadingBlock shape="text" rows={2} label="Cargando las cuentas…" />
      ) : accounts.length === 0 ? (
        <EmptyState
          size="sm"
          headingLevel={3}
          icon={Wallet}
          title="Primero necesitas una cuenta"
          description="Los movimientos importados entran en una de tus cuentas activas."
          action={
            <LinkButton to={ROUTES.cuentas} variant="primary">
              Ir a Cuentas
            </LinkButton>
          }
        />
      ) : (
        <div className="cluster">
          <Button iconLeft={<FileSpreadsheet aria-hidden="true" />} onClick={() => setWizardOpen(true)}>
            Importar desde un CSV…
          </Button>
        </div>
      )}
      <CsvImportWizard
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        accounts={accounts ?? []}
        onImported={onImported}
      />
    </SettingsSection>
  );
}

type DelimiterChoice = 'comma' | 'semicolon';

const DELIMITERS: Record<DelimiterChoice, CsvDelimiter> = { comma: ',', semicolon: ';' };

const DELIMITER_OPTIONS: ReadonlyArray<{ value: DelimiterChoice; label: string }> = [
  { value: 'comma', label: 'Coma (,)' },
  { value: 'semicolon', label: 'Punto y coma (;) · Excel en español' },
];

export function CsvExportSection() {
  const toast = useToast();
  const { locale } = useFormat();
  const accounts = useAccounts({ includeArchived: true });
  const [from, setFrom] = useState<ISODate | ''>('');
  const [to, setTo] = useState<ISODate | ''>('');
  const [accountId, setAccountId] = useState('');
  const [delimiter, setDelimiter] = useState<DelimiterChoice>('comma');
  const [exporting, setExporting] = useState(false);

  const rangeError = from !== '' && to !== '' && from > to ? 'Debe ser igual o posterior a «Desde».' : null;

  const filters: TransactionFilters = {};
  if (from !== '') filters.from = from;
  if (to !== '') filters.to = to;
  if (accountId !== '') filters.accountIds = [accountId];
  // Con un rango inválido no se consulta nada con esos límites.
  const count = useTransactionCount(rangeError ? {} : filters);

  const exportCsv = async () => {
    if (rangeError) return;
    setExporting(true);
    try {
      const content = await exportTransactionsCsv(filters, { delimiter: DELIMITERS[delimiter] });
      const filename = `movimientos-${todayISO()}.csv`;
      downloadTextFile(filename, content, 'text/csv;charset=utf-8');
      toast.success('Movimientos exportados', { description: filename });
    } catch (cause) {
      toast.error(errorMessage(cause, 'No se pudieron exportar los movimientos.'));
    } finally {
      setExporting(false);
    }
  };

  const nothingToExport = !rangeError && count === 0;
  const filtered = from !== '' || to !== '' || accountId !== '';

  return (
    <SettingsSection
      title="Exportar movimientos"
      description="Descarga tus movimientos en CSV para abrirlos en una hoja de cálculo. Para guardar todos tus datos usa mejor una copia de seguridad."
    >
      <form
        className="stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void exportCsv();
        }}
      >
        <div className="form-grid">
          <Field label="Desde" optional>
            <DateInput value={from} onChange={setFrom} />
          </Field>
          <Field label="Hasta" optional error={rangeError}>
            <DateInput value={to} onChange={setTo} />
          </Field>
          <Field label="Cuenta">
            <Select
              placeholder="Todas las cuentas"
              options={(accounts ?? []).map((account) => ({
                value: account.id,
                label: account.archived ? `${account.name} (archivada)` : account.name,
              }))}
              value={accountId}
              onChange={(event) => setAccountId(event.currentTarget.value)}
            />
          </Field>
          <Field label="Separador">
            <Select
              options={DELIMITER_OPTIONS}
              value={delimiter}
              onChange={(event) => {
                const option = DELIMITER_OPTIONS.find((item) => item.value === event.currentTarget.value);
                if (option) setDelimiter(option.value);
              }}
            />
          </Field>
        </div>
        <div className="cluster">
          <Button
            type="submit"
            iconLeft={<Download aria-hidden="true" />}
            loading={exporting}
            disabled={rangeError !== null || count === undefined || nothingToExport}
          >
            Exportar CSV
          </Button>
          <p className="muted text-sm" role="status">
            {rangeError
              ? 'Corrige las fechas para exportar.'
              : count === undefined
                ? 'Contando movimientos…'
                : count === 0
                  ? filtered
                    ? 'Ningún movimiento cumple estos filtros.'
                    : 'Aún no hay movimientos que exportar.'
                  : count === 1
                    ? 'Se exportará 1 movimiento.'
                    : `Se exportarán ${formatCount(count, locale)} movimientos.`}
          </p>
        </div>
      </form>
    </SettingsSection>
  );
}
