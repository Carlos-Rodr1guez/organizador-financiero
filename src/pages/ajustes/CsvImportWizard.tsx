import { useState } from 'react';
import { Info, TriangleAlert } from 'lucide-react';
import type { Account } from '@/domain/types';
import { useCategories } from '@/hooks/queries';
import { formatDate } from '@/lib/dates';
import {
  importCsv,
  parseCsv,
  previewCsvImport,
  suggestCsvMapping,
  type CsvAmountMapping,
  type CsvDateFormat,
  type CsvDelimiter,
  type CsvImportResult,
  type CsvMapping,
  type CsvPreview,
  type CsvPreviewRow,
  type ParsedCsv,
} from '@/services/csv';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  Field,
  Money,
  SegmentedControl,
  Select,
  Stat,
  StatGroup,
  Table,
  useFormat,
  type SelectOption,
  type TableColumn,
} from '@/ui';
import { FilePicker } from './shared/FilePicker';
import { MAX_CSV_FILE_BYTES, readTextFile } from './shared/files';
import { errorMessage, formatCount } from './shared/format';
import './shared/shared.css';

interface CsvImportWizardProps {
  open: boolean;
  onClose: () => void;
  /** Cuentas activas entre las que elegir el destino. */
  accounts: readonly Account[];
  /** Se llama cuando la importación terminó bien (el diálogo se cierra solo). */
  onImported: (result: CsvImportResult, account: Account) => void;
}

type Step = 'file' | 'mapping' | 'preview';
type AmountMode = CsvAmountMapping['mode'];
type DelimiterChoice = 'auto' | 'comma' | 'semicolon' | 'tab';
type RowFilter = 'all' | 'errors' | 'duplicates';

interface MappingForm {
  accountId: string;
  dateColumn: string;
  dateFormat: CsvDateFormat;
  amountMode: AmountMode;
  amountColumn: string;
  typeColumn: string;
  incomeColumn: string;
  expenseColumn: string;
  invert: boolean;
  noteColumn: string;
  categoryColumn: string;
  tagsColumn: string;
  createCategories: boolean;
}

type MappingField =
  | 'accountId'
  | 'dateColumn'
  | 'amountColumn'
  | 'typeColumn'
  | 'incomeColumn'
  | 'expenseColumn';
type MappingErrors = Partial<Record<MappingField, string>>;

const STEP_LABELS: Record<Step, string> = {
  file: 'Paso 1 de 3 · Archivo',
  mapping: 'Paso 2 de 3 · Columnas y cuenta',
  preview: 'Paso 3 de 3 · Vista previa',
};

const DELIMITER_BY_CHOICE: Record<Exclude<DelimiterChoice, 'auto'>, CsvDelimiter> = {
  comma: ',',
  semicolon: ';',
  tab: '\t',
};

const DELIMITER_NAMES: Record<CsvDelimiter, string> = {
  ',': 'coma',
  ';': 'punto y coma',
  '\t': 'tabulador',
};

const DELIMITER_OPTIONS: ReadonlyArray<{ value: DelimiterChoice; label: string }> = [
  { value: 'auto', label: 'Detectar automáticamente' },
  { value: 'comma', label: 'Coma (,)' },
  { value: 'semicolon', label: 'Punto y coma (;)' },
  { value: 'tab', label: 'Tabulador' },
];

const DATE_FORMAT_OPTIONS: ReadonlyArray<{ value: CsvDateFormat; label: string }> = [
  { value: 'dd/MM/yyyy', label: 'DD/MM/AAAA' },
  { value: 'yyyy-MM-dd', label: 'AAAA-MM-DD' },
  { value: 'MM/dd/yyyy', label: 'MM/DD/AAAA' },
  { value: 'dd-MM-yyyy', label: 'DD-MM-AAAA' },
  { value: 'dd.MM.yyyy', label: 'DD.MM.AAAA' },
];

const AMOUNT_MODE_OPTIONS: ReadonlyArray<{ value: AmountMode; label: string }> = [
  { value: 'signed', label: 'Una columna con signo' },
  { value: 'typed', label: 'Importe y tipo' },
  { value: 'split', label: 'Abonos y cargos' },
];

const AMOUNT_MODE_HINTS: Record<AmountMode, string> = {
  signed: 'Los importes positivos son ingresos y los negativos, gastos.',
  typed: 'Una columna trae el importe y otra dice si es ingreso o gasto (o abono/cargo).',
  split: 'El archivo trae los ingresos y los gastos en dos columnas separadas.',
};

const FILTER_OPTIONS: ReadonlyArray<{ value: RowFilter; label: string }> = [
  { value: 'all', label: 'Todas' },
  { value: 'errors', label: 'Con errores' },
  { value: 'duplicates', label: 'Duplicadas' },
];

/** Filas que se pintan como máximo en la vista previa (el recuento es siempre del archivo entero). */
const MAX_PREVIEW_ROWS = 200;

const EMPTY_FORM: MappingForm = {
  accountId: '',
  dateColumn: '',
  dateFormat: 'dd/MM/yyyy',
  amountMode: 'signed',
  amountColumn: '',
  typeColumn: '',
  incomeColumn: '',
  expenseColumn: '',
  invert: false,
  noteColumn: '',
  categoryColumn: '',
  tagsColumn: '',
  createCategories: false,
};

function columnValue(index: number | undefined): string {
  return index === undefined ? '' : String(index);
}

function columnIndex(value: string): number | undefined {
  if (value === '') return undefined;
  const index = Number.parseInt(value, 10);
  return Number.isInteger(index) && index >= 0 ? index : undefined;
}

/** Formulario inicial a partir de lo que el servicio deduce de los títulos del archivo. */
function suggestForm(parsed: ParsedCsv, accountId: string): MappingForm {
  const suggestion = suggestCsvMapping(parsed);
  const form: MappingForm = { ...EMPTY_FORM, accountId };
  form.dateColumn = columnValue(suggestion.dateColumn);
  if (suggestion.dateFormat) form.dateFormat = suggestion.dateFormat;
  const amount = suggestion.amount;
  if (amount) {
    form.amountMode = amount.mode;
    if (amount.mode === 'signed') {
      form.amountColumn = columnValue(amount.column);
      form.invert = amount.invert === true;
    } else if (amount.mode === 'typed') {
      form.amountColumn = columnValue(amount.column);
      form.typeColumn = columnValue(amount.typeColumn);
    } else {
      form.incomeColumn = columnValue(amount.incomeColumn);
      form.expenseColumn = columnValue(amount.expenseColumn);
    }
  }
  form.noteColumn = columnValue(suggestion.noteColumn);
  form.categoryColumn = columnValue(suggestion.categoryColumn);
  form.tagsColumn = columnValue(suggestion.tagsColumn);
  return form;
}

/** Valida el formulario y lo convierte en el mapeo del servicio. */
function buildMapping(form: MappingForm): { mapping: CsvMapping | null; errors: MappingErrors } {
  const errors: MappingErrors = {};
  if (form.accountId === '') errors.accountId = 'Elige la cuenta donde entrarán los movimientos.';
  const dateColumn = columnIndex(form.dateColumn);
  if (dateColumn === undefined) errors.dateColumn = 'Elige la columna de la fecha.';

  let amount: CsvAmountMapping | null = null;
  if (form.amountMode === 'signed') {
    const column = columnIndex(form.amountColumn);
    if (column === undefined) errors.amountColumn = 'Elige la columna del importe.';
    else amount = form.invert ? { mode: 'signed', column, invert: true } : { mode: 'signed', column };
  } else if (form.amountMode === 'typed') {
    const column = columnIndex(form.amountColumn);
    const typeColumn = columnIndex(form.typeColumn);
    if (column === undefined) errors.amountColumn = 'Elige la columna del importe.';
    if (typeColumn === undefined) errors.typeColumn = 'Elige la columna que dice si es ingreso o gasto.';
    else if (typeColumn === column) errors.typeColumn = 'Debe ser una columna distinta de la del importe.';
    if (column !== undefined && typeColumn !== undefined && typeColumn !== column) {
      amount = { mode: 'typed', column, typeColumn };
    }
  } else {
    const incomeColumn = columnIndex(form.incomeColumn);
    const expenseColumn = columnIndex(form.expenseColumn);
    if (incomeColumn === undefined) errors.incomeColumn = 'Elige la columna de los ingresos.';
    if (expenseColumn === undefined) errors.expenseColumn = 'Elige la columna de los gastos.';
    else if (expenseColumn === incomeColumn) {
      errors.expenseColumn = 'Los ingresos y los gastos deben estar en columnas distintas.';
    }
    if (incomeColumn !== undefined && expenseColumn !== undefined && incomeColumn !== expenseColumn) {
      amount = { mode: 'split', incomeColumn, expenseColumn };
    }
  }

  if (Object.keys(errors).length > 0 || dateColumn === undefined || amount === null) {
    return { mapping: null, errors };
  }
  const mapping: CsvMapping = {
    accountId: form.accountId,
    dateColumn,
    dateFormat: form.dateFormat,
    amount,
    unknownCategories: form.createCategories ? 'create' : 'ignore',
  };
  const noteColumn = columnIndex(form.noteColumn);
  const categoryColumn = columnIndex(form.categoryColumn);
  const tagsColumn = columnIndex(form.tagsColumn);
  if (noteColumn !== undefined) mapping.noteColumn = noteColumn;
  if (categoryColumn !== undefined) mapping.categoryColumn = categoryColumn;
  if (tagsColumn !== undefined) mapping.tagsColumn = tagsColumn;
  return { mapping, errors };
}

/**
 * Asistente para importar movimientos desde un CSV: archivo → columnas y
 * cuenta → vista previa (errores por fila y duplicados) → importar.
 * Nada se escribe hasta pulsar «Importar».
 */
export function CsvImportWizard({ open, onClose, accounts, onImported }: CsvImportWizardProps) {
  const { locale } = useFormat();
  const categories = useCategories({ includeArchived: true });

  const [step, setStep] = useState<Step>('file');
  const [fileName, setFileName] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [delimiterChoice, setDelimiterChoice] = useState<DelimiterChoice>('auto');
  const [parsed, setParsed] = useState<ParsedCsv | null>(null);
  const [form, setForm] = useState<MappingForm>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<MappingErrors>({});
  const [mapping, setMapping] = useState<CsvMapping | null>(null);
  const [preview, setPreview] = useState<CsvPreview | null>(null);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [rowFilter, setRowFilter] = useState<RowFilter>('all');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);

  if (open !== wasOpen) {
    setWasOpen(open);
    setStep('file');
    setFileName(null);
    setText(null);
    setDelimiterChoice('auto');
    setParsed(null);
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setMapping(null);
    setPreview(null);
    setSkipDuplicates(true);
    setRowFilter('all');
    setError(null);
    setBusy(false);
  }

  const defaultAccountId = accounts.length === 1 ? (accounts[0]?.id ?? '') : '';

  const parseText = (content: string, choice: DelimiterChoice) => {
    try {
      const result = parseCsv(content, choice === 'auto' ? undefined : DELIMITER_BY_CHOICE[choice]);
      setParsed(result);
      setForm(suggestForm(result, form.accountId || defaultAccountId));
      setFieldErrors({});
      setError(null);
    } catch (cause) {
      setParsed(null);
      setError(errorMessage(cause, 'No se pudo leer el archivo como CSV.'));
    }
  };

  const chooseFile = async (file: File) => {
    setBusy(true);
    setError(null);
    setParsed(null);
    setPreview(null);
    setMapping(null);
    setFileName(file.name);
    try {
      const content = await readTextFile(file, MAX_CSV_FILE_BYTES);
      setText(content);
      parseText(content, delimiterChoice);
    } catch (cause) {
      setText(null);
      setError(errorMessage(cause, 'No se pudo leer el archivo.'));
    } finally {
      setBusy(false);
    }
  };

  const changeDelimiter = (choice: DelimiterChoice) => {
    setDelimiterChoice(choice);
    if (text !== null) parseText(text, choice);
  };

  const patchForm = (patch: Partial<MappingForm>, cleared: readonly MappingField[] = []) => {
    setForm((current) => ({ ...current, ...patch }));
    if (cleared.length > 0) {
      setFieldErrors((current) => {
        const next = { ...current };
        for (const field of cleared) delete next[field];
        return next;
      });
    }
    setError(null);
  };

  const buildPreview = async () => {
    if (!parsed) return;
    const result = buildMapping(form);
    setFieldErrors(result.errors);
    if (!result.mapping) {
      setError('Revisa los campos marcados.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const nextPreview = await previewCsvImport(parsed, result.mapping);
      setMapping(result.mapping);
      setPreview(nextPreview);
      setRowFilter('all');
      setStep('preview');
    } catch (cause) {
      setError(errorMessage(cause, 'No se pudo preparar la vista previa.'));
    } finally {
      setBusy(false);
    }
  };

  const account = accounts.find((candidate) => candidate.id === (mapping?.accountId ?? form.accountId));
  const importCount = preview
    ? preview.validCount - (skipDuplicates ? preview.duplicateCount : 0)
    : 0;

  const runImport = async () => {
    if (!parsed || !mapping || !account || importCount <= 0) return;
    setBusy(true);
    setError(null);
    try {
      const result = await importCsv(parsed, mapping, { skipDuplicates });
      onImported(result, account);
      onClose();
    } catch (cause) {
      setError(errorMessage(cause, 'No se pudo importar. No se ha añadido ningún movimiento.'));
      setBusy(false);
    }
  };

  const submit = () => {
    if (busy) return;
    if (step === 'file') {
      if (parsed) {
        setError(null);
        setStep('mapping');
      }
    } else if (step === 'mapping') void buildPreview();
    else void runImport();
  };

  const columnOptions: SelectOption[] = (parsed?.headers ?? []).map((header, index) => ({
    value: String(index),
    label: `${index + 1}. ${header}`,
  }));
  const firstRow = parsed?.rows[0];
  const sampleHint = (value: string): string | undefined => {
    const index = columnIndex(value);
    if (index === undefined || !firstRow) return undefined;
    const cell = (firstRow[index] ?? '').trim();
    return cell === '' ? 'En la primera fila está vacía.' : `En la primera fila: «${cell}»`;
  };

  const categoryNames = new Map((categories ?? []).map((category) => [category.id, category.name]));
  const visibleRows = (preview?.rows ?? []).filter((row) =>
    rowFilter === 'errors' ? row.errors.length > 0 : rowFilter === 'duplicates' ? row.duplicate : true,
  );
  const shownRows = visibleRows.slice(0, MAX_PREVIEW_ROWS);

  const previewColumns: ReadonlyArray<TableColumn<CsvPreviewRow>> = [
    { id: 'line', header: 'Línea', numeric: true, width: '4.5rem', hideOnMobile: true, cell: (row) => row.line },
    {
      id: 'date',
      header: 'Fecha',
      cell: (row) =>
        row.draft ? (
          <span className="num">{formatDate(row.draft.date, locale, 'short')}</span>
        ) : (
          <span className="muted">{mapping ? (row.raw[mapping.dateColumn] ?? '') || '—' : '—'}</span>
        ),
    },
    {
      id: 'detail',
      header: 'Detalle',
      cell: (row) => {
        if (!row.draft) {
          return (
            <span className="ajustes-csv__detail">
              <Badge tone="negative">Error · línea {row.line}</Badge>
              <ul className="ajustes-csv__errors">
                {row.errors.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            </span>
          );
        }
        const { draft } = row;
        const category =
          draft.categoryId !== undefined
            ? (categoryNames.get(draft.categoryId) ?? null)
            : draft.newCategoryName !== undefined
              ? `${draft.newCategoryName} (nueva)`
              : null;
        const meta = [category, draft.tags.length > 0 ? draft.tags.join(', ') : null].filter(Boolean);
        return (
          <span className="ajustes-csv__detail">
            {row.duplicate && <Badge tone="warning">Duplicada</Badge>}
            <span>{draft.note === '' ? <span className="muted">Sin nota</span> : draft.note}</span>
            {meta.length > 0 && <span className="muted text-sm">{meta.join(' · ')}</span>}
          </span>
        );
      },
    },
    {
      id: 'amount',
      header: 'Importe',
      numeric: true,
      cell: (row) =>
        row.draft && account ? (
          <>
            <span className="sr-only">{row.draft.type === 'income' ? 'Ingreso: ' : 'Gasto: '}</span>
            <Money
              amount={row.draft.type === 'expense' ? -row.draft.amount : row.draft.amount}
              currency={account.currency}
              tone="auto"
              signDisplay="always"
            />
          </>
        ) : (
          <span className="muted">—</span>
        ),
    },
  ];

  let footer;
  if (step === 'file') {
    footer = (
      <>
        <Button onClick={onClose} disabled={busy}>
          Cancelar
        </Button>
        <Button type="submit" variant="primary" disabled={!parsed || busy}>
          Continuar
        </Button>
      </>
    );
  } else if (step === 'mapping') {
    footer = (
      <>
        <Button
          onClick={() => {
            setError(null);
            setStep('file');
          }}
          disabled={busy}
        >
          Atrás
        </Button>
        <Button type="submit" variant="primary" loading={busy}>
          Ver vista previa
        </Button>
      </>
    );
  } else {
    footer = (
      <>
        <Button
          onClick={() => {
            setError(null);
            setStep('mapping');
          }}
          disabled={busy}
        >
          Atrás
        </Button>
        <Button type="submit" variant="primary" loading={busy} disabled={importCount <= 0}>
          {importCount === 1
            ? 'Importar 1 movimiento'
            : `Importar ${formatCount(Math.max(importCount, 0), locale)} movimientos`}
        </Button>
      </>
    );
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Importar movimientos desde CSV"
      description={STEP_LABELS[step]}
      size="lg"
      dismissible={!busy}
      // Con un archivo ya cargado (y quizá las columnas asignadas) cerrar pide confirmar.
      dirty={text !== null}
      onSubmit={submit}
      footer={footer}
    >
      {step === 'file' && (
        <div className="stack">
          <p>
            Sirve el CSV que exporta tu banco o cualquier hoja de cálculo. La primera fila debe traer los
            títulos de las columnas. El archivo se lee en este dispositivo.
          </p>
          <FilePicker
            label="Elegir archivo CSV…"
            accept=".csv,.tsv,.txt,text/csv,text/plain"
            onFile={(file) => void chooseFile(file)}
            fileName={fileName}
            loading={busy}
            autoFocus
          />
          {text !== null && (
            <Field
              label="Separador de columnas"
              hint={
                parsed
                  ? `${formatCount(parsed.rows.length, locale)} ${parsed.rows.length === 1 ? 'fila' : 'filas'} · ${parsed.headers.length} ${parsed.headers.length === 1 ? 'columna' : 'columnas'} · separador: ${DELIMITER_NAMES[parsed.delimiter]}`
                  : undefined
              }
            >
              <Select
                options={DELIMITER_OPTIONS}
                value={delimiterChoice}
                onChange={(event) => {
                  const choice = DELIMITER_OPTIONS.find((option) => option.value === event.currentTarget.value);
                  if (choice) changeDelimiter(choice.value);
                }}
              />
            </Field>
          )}
          {parsed && parsed.headers.length === 1 && (
            <div className="notice" role="status">
              <TriangleAlert aria-hidden="true" />
              <p>
                Solo se ha detectado una columna. Si el archivo tiene varias, prueba con otro separador.
              </p>
            </div>
          )}
        </div>
      )}

      {step === 'mapping' && parsed && (
        <div className="stack">
          <Field
            label="Cuenta de destino"
            required
            hint="Todos los movimientos del archivo entrarán en esta cuenta, en su moneda."
            error={fieldErrors.accountId}
          >
            <Select
              placeholder="Elige una cuenta"
              placeholderDisabled
              options={accounts.map((item) => ({ value: item.id, label: `${item.name} · ${item.currency}` }))}
              value={form.accountId}
              onChange={(event) => patchForm({ accountId: event.currentTarget.value }, ['accountId'])}
              data-autofocus=""
            />
          </Field>

          <div className="form-grid">
            <Field label="Columna de la fecha" required hint={sampleHint(form.dateColumn)} error={fieldErrors.dateColumn}>
              <Select
                placeholder="Elige una columna"
                placeholderDisabled
                options={columnOptions}
                value={form.dateColumn}
                onChange={(event) => patchForm({ dateColumn: event.currentTarget.value }, ['dateColumn'])}
              />
            </Field>
            <Field label="Formato de la fecha" required>
              <Select
                options={DATE_FORMAT_OPTIONS}
                value={form.dateFormat}
                onChange={(event) => {
                  const option = DATE_FORMAT_OPTIONS.find((item) => item.value === event.currentTarget.value);
                  if (option) patchForm({ dateFormat: option.value });
                }}
              />
            </Field>
          </div>

          <fieldset className="ajustes-fieldset">
            <legend className="ajustes-fieldset__legend">Importe</legend>
            <Field label="Cómo viene el importe" required hint={AMOUNT_MODE_HINTS[form.amountMode]}>
              <Select
                options={AMOUNT_MODE_OPTIONS}
                value={form.amountMode}
                onChange={(event) => {
                  const option = AMOUNT_MODE_OPTIONS.find((item) => item.value === event.currentTarget.value);
                  if (option) {
                    patchForm({ amountMode: option.value }, [
                      'amountColumn',
                      'typeColumn',
                      'incomeColumn',
                      'expenseColumn',
                    ]);
                  }
                }}
              />
            </Field>
            {form.amountMode === 'split' ? (
              <div className="form-grid">
                <Field
                  label="Columna de ingresos (abonos)"
                  required
                  hint={sampleHint(form.incomeColumn)}
                  error={fieldErrors.incomeColumn}
                >
                  <Select
                    placeholder="Elige una columna"
                    placeholderDisabled
                    options={columnOptions}
                    value={form.incomeColumn}
                    onChange={(event) => patchForm({ incomeColumn: event.currentTarget.value }, ['incomeColumn', 'expenseColumn'])}
                  />
                </Field>
                <Field
                  label="Columna de gastos (cargos)"
                  required
                  hint={sampleHint(form.expenseColumn)}
                  error={fieldErrors.expenseColumn}
                >
                  <Select
                    placeholder="Elige una columna"
                    placeholderDisabled
                    options={columnOptions}
                    value={form.expenseColumn}
                    onChange={(event) => patchForm({ expenseColumn: event.currentTarget.value }, ['expenseColumn'])}
                  />
                </Field>
              </div>
            ) : (
              <div className="form-grid">
                <Field
                  label="Columna del importe"
                  required
                  hint={sampleHint(form.amountColumn)}
                  error={fieldErrors.amountColumn}
                >
                  <Select
                    placeholder="Elige una columna"
                    placeholderDisabled
                    options={columnOptions}
                    value={form.amountColumn}
                    onChange={(event) => patchForm({ amountColumn: event.currentTarget.value }, ['amountColumn', 'typeColumn'])}
                  />
                </Field>
                {form.amountMode === 'typed' && (
                  <Field
                    label="Columna del tipo"
                    required
                    hint={sampleHint(form.typeColumn)}
                    error={fieldErrors.typeColumn}
                  >
                    <Select
                      placeholder="Elige una columna"
                      placeholderDisabled
                      options={columnOptions}
                      value={form.typeColumn}
                      onChange={(event) => patchForm({ typeColumn: event.currentTarget.value }, ['typeColumn'])}
                    />
                  </Field>
                )}
              </div>
            )}
            {form.amountMode === 'signed' && (
              <Checkbox
                label="Invertir el signo"
                description="Márcalo si en tu archivo los gastos vienen en positivo y los ingresos en negativo (habitual en extractos de tarjeta)."
                checked={form.invert}
                onCheckedChange={(invert) => patchForm({ invert })}
              />
            )}
          </fieldset>

          <fieldset className="ajustes-fieldset">
            <legend className="ajustes-fieldset__legend">Datos opcionales</legend>
            <div className="form-grid">
              <Field label="Columna de la nota" optional hint={sampleHint(form.noteColumn)}>
                <Select
                  placeholder="No importar"
                  options={columnOptions}
                  value={form.noteColumn}
                  onChange={(event) => patchForm({ noteColumn: event.currentTarget.value })}
                />
              </Field>
              <Field label="Columna de la categoría" optional hint={sampleHint(form.categoryColumn)}>
                <Select
                  placeholder="No importar"
                  options={columnOptions}
                  value={form.categoryColumn}
                  onChange={(event) => patchForm({ categoryColumn: event.currentTarget.value })}
                />
              </Field>
              <Field
                label="Columna de las etiquetas"
                optional
                hint={sampleHint(form.tagsColumn) ?? 'Separadas por coma o punto y coma dentro de la celda.'}
              >
                <Select
                  placeholder="No importar"
                  options={columnOptions}
                  value={form.tagsColumn}
                  onChange={(event) => patchForm({ tagsColumn: event.currentTarget.value })}
                />
              </Field>
            </div>
            {form.categoryColumn !== '' && (
              <Checkbox
                label="Crear las categorías que no existan"
                description="Si no lo marcas, los movimientos con una categoría desconocida entran sin categoría."
                checked={form.createCategories}
                onCheckedChange={(createCategories) => patchForm({ createCategories })}
              />
            )}
          </fieldset>
        </div>
      )}

      {step === 'preview' && preview && account && (
        <div className="stack">
          <p>
            <strong className="ajustes-break">{fileName}</strong> → {account.name}{' '}
            <span className="num muted">{account.currency}</span>
          </p>
          <StatGroup label="Resumen del archivo">
            <Stat label="Filas válidas" value={<span className="num">{formatCount(preview.validCount, locale)}</span>} />
            <Stat
              label="Con errores"
              value={<span className="num">{formatCount(preview.errorCount, locale)}</span>}
              hint={preview.errorCount > 0 ? 'No se importarán.' : undefined}
            />
            <Stat
              label="Posibles duplicadas"
              value={<span className="num">{formatCount(preview.duplicateCount, locale)}</span>}
              hint={
                preview.duplicateCount > 0 ? 'Ya hay un movimiento igual en la cuenta.' : undefined
              }
            />
          </StatGroup>

          {preview.duplicateCount > 0 && (
            <Checkbox
              label="Omitir las filas duplicadas"
              description="Se considera duplicada la fila con la misma fecha, tipo, importe y nota que un movimiento que ya está en la cuenta."
              checked={skipDuplicates}
              onCheckedChange={setSkipDuplicates}
              disabled={busy}
            />
          )}

          {preview.newCategories.length > 0 && (
            <div className="notice notice--info" role="status">
              <Info aria-hidden="true" />
              <p>
                {preview.newCategories.length === 1
                  ? 'Se creará 1 categoría nueva: '
                  : `Se crearán ${preview.newCategories.length} categorías nuevas: `}
                {preview.newCategories.join(', ')}.
              </p>
            </div>
          )}

          {preview.validCount === 0 && (
            <div className="notice notice--negative" role="alert">
              <TriangleAlert aria-hidden="true" />
              <p>
                Ninguna fila se puede importar con esta configuración. Vuelve atrás y revisa las columnas
                y el formato de la fecha.
              </p>
            </div>
          )}

          <div className="cluster cluster--between">
            <SegmentedControl
              label="Filas que se muestran"
              options={FILTER_OPTIONS}
              value={rowFilter}
              onChange={setRowFilter}
              size="sm"
            />
            <p className="muted text-sm">
              {visibleRows.length > shownRows.length
                ? `Se muestran las primeras ${formatCount(shownRows.length, locale)} de ${formatCount(visibleRows.length, locale)} filas.`
                : `${formatCount(visibleRows.length, locale)} ${visibleRows.length === 1 ? 'fila' : 'filas'}.`}
            </p>
          </div>

          {shownRows.length === 0 ? (
            <p className="muted">
              {rowFilter === 'errors'
                ? 'No hay filas con errores.'
                : rowFilter === 'duplicates'
                  ? 'No hay filas duplicadas.'
                  : 'El archivo no tiene filas.'}
            </p>
          ) : (
            <Table<CsvPreviewRow>
              caption="Vista previa de las filas del archivo"
              columns={previewColumns}
              rows={shownRows}
              rowKey={(row, index) => `${row.line}-${index}`}
              dense
              className="ajustes-csv__table"
            />
          )}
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
