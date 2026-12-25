/**
 * Servicio de CSV: exportar movimientos e importar desde un CSV cualquiera
 * (p. ej. el extracto de un banco) con mapeo de columnas y vista previa.
 * CONTRATO: firmas estables; ver docs/CONTRATO.md.
 *
 * Seguridad — inyección de fórmulas: al EXPORTAR, toda celda de texto cuyo
 * primer carácter sea `=`, `+`, `-`, `@`, tabulador o retorno de carro se
 * antepone con un apóstrofo `'` para que una hoja de cálculo no la ejecute.
 * Las columnas numéricas (importes) se emiten como número plano y no se
 * tocan. Además, toda celda con comillas, delimitador o saltos de línea va
 * entrecomillada con `"` y las comillas internas duplicadas (RFC 4180).
 */
import { db } from '@/db/db';
import {
  MAX_TAG_LENGTH,
  MAX_TAGS,
  foldText,
  normalizeNote,
  normalizeTagList,
} from '@/domain/calc/text';
import { FALLBACK_CATEGORY_ICON, PALETTE } from '@/domain/constants';
import { newId, nowIso, type Account, type Category, type Transaction } from '@/domain/types';
import { isValidISODate } from '@/lib/dates';
import { minorToDecimalString, parseMoney } from '@/lib/money';
import { fail } from './_shared';
import { listTransactions } from './transactions';
import type { TransactionFilters } from './transactions';
import type { ID, ISODate, Minor, TransactionType } from '@/domain/types';

export type CsvDelimiter = ',' | ';' | '\t';

/** Columnas del CSV exportado, en este orden. Los títulos van en español. */
export const CSV_EXPORT_COLUMNS = [
  'Fecha',
  'Tipo',
  'Importe',
  'Moneda',
  'Cuenta',
  'Cuenta destino',
  'Importe destino',
  'Moneda destino',
  'Categoría',
  'Nota',
  'Etiquetas',
] as const;

export interface CsvExportOptions {
  /** Por defecto `','`. */
  delimiter?: CsvDelimiter;
  /** Antepone BOM UTF-8 para que Excel detecte la codificación. Por defecto `true`. */
  bom?: boolean;
}

export interface ParsedCsv {
  delimiter: CsvDelimiter;
  /** Primera fila, recortada. Cabeceras vacías se nombran «Columna N». */
  headers: string[];
  /** Filas de datos (sin la cabecera ni líneas totalmente vacías); cada fila se rellena hasta `headers.length`. */
  rows: string[][];
  /** Línea física del archivo de cada fila de `rows` (para señalar errores). Lo rellena `parseCsv`. */
  lineNumbers?: number[];
}

export type CsvDateFormat = 'yyyy-MM-dd' | 'dd/MM/yyyy' | 'MM/dd/yyyy' | 'dd-MM-yyyy' | 'dd.MM.yyyy';

/** De dónde sale el importe y su signo. Los índices de columna empiezan en 0. */
export type CsvAmountMapping =
  /** Una columna con signo: positivo = ingreso, negativo = gasto (`invert` lo intercambia). */
  | { mode: 'signed'; column: number; invert?: boolean }
  /** Una columna de importe sin signo y otra que dice el tipo (texto que contiene «ingreso»/«gasto», «income»/«expense», «abono»/«cargo»). */
  | { mode: 'typed'; column: number; typeColumn: number }
  /** Dos columnas separadas (típico de bancos): abonos y cargos. */
  | { mode: 'split'; incomeColumn: number; expenseColumn: number };

export interface CsvMapping {
  /** Cuenta a la que se importan TODOS los movimientos; su moneda fija los decimales al leer importes. */
  accountId: ID;
  dateColumn: number;
  dateFormat: CsvDateFormat;
  amount: CsvAmountMapping;
  noteColumn?: number;
  /** Nombre de categoría; se empareja sin distinguir mayúsculas ni tildes con las del `kind` del movimiento. */
  categoryColumn?: number;
  /** Etiquetas separadas por coma o punto y coma dentro de la celda. */
  tagsColumn?: number;
  /** Qué hacer si el nombre de categoría no existe: crearla (color e icono por defecto) o dejar el movimiento sin categoría. Por defecto `'ignore'`. */
  unknownCategories?: 'create' | 'ignore';
}

/** Movimiento que resultaría de una fila válida. */
export interface CsvDraft {
  date: ISODate;
  type: Exclude<TransactionType, 'transfer'>;
  amount: Minor;
  note: string;
  tags: string[];
  /** Categoría existente emparejada. */
  categoryId?: ID;
  /** Nombre de la categoría que se crearía (solo con `unknownCategories: 'create'`). */
  newCategoryName?: string;
}

export interface CsvPreviewRow {
  /** Número de línea en el archivo original (la cabecera es la 1). */
  line: number;
  /** Celdas originales. */
  raw: string[];
  /** Mensajes de error en español; vacío si la fila es válida. */
  errors: string[];
  /** Presente solo si la fila es válida. */
  draft?: CsvDraft;
  /** `true` si ya existe en la cuenta un movimiento con la misma fecha, tipo, importe y nota. */
  duplicate: boolean;
}

export interface CsvPreview {
  rows: CsvPreviewRow[];
  validCount: number;
  errorCount: number;
  duplicateCount: number;
  /** Nombres de categorías que se crearían al importar, sin repetir. */
  newCategories: string[];
}

export interface CsvImportOptions {
  /** Omitir las filas marcadas como duplicadas. Por defecto `true`. */
  skipDuplicates?: boolean;
}

export interface CsvImportResult {
  imported: number;
  /** Filas no importadas por tener errores. */
  skippedInvalid: number;
  /** Filas no importadas por duplicadas. */
  skippedDuplicates: number;
  createdCategories: number;
}

/** Máximo de filas (incluida la cabecera) que acepta `parseCsv`. */
export const CSV_MAX_ROWS = 50_000;

const DELIMITERS: readonly CsvDelimiter[] = [',', ';', '\t'];
const TYPE_LABELS: Record<TransactionType, string> = {
  income: 'Ingreso',
  expense: 'Gasto',
  transfer: 'Transferencia',
};

/** Celda que una hoja de cálculo trataría como fórmula, con los apóstrofos que ya lleve delante. */
const FORMULA_LIKE = /^'*[=+\-@\t\r]/;
/** Celda protegida por `escapeCsvCell`: al menos un apóstrofo y después un inicio de fórmula. */
const FORMULA_PROTECTED = /^'+[=+\-@\t\r]/;

/**
 * Protege una celda de texto para CSV: neutraliza fórmulas (prefijo `'`) y
 * entrecomilla si hace falta. Función pura. `unprotectCsvText` es su inversa
 * exacta: por eso también se antepone el apóstrofo a un texto que ya empiece
 * por `'=` (si no, al releerlo perdería su propio apóstrofo).
 */
export function escapeCsvCell(value: string, delimiter?: CsvDelimiter): string {
  const separator = delimiter ?? ',';
  let cell = String(value ?? '');
  if (FORMULA_LIKE.test(cell)) cell = `'${cell}`;
  if (cell.includes('"') || cell.includes(separator) || /[\r\n]/.test(cell)) {
    cell = `"${cell.replace(/"/g, '""')}"`;
  }
  return cell;
}

/**
 * Quita el apóstrofo que `escapeCsvCell` antepone a los textos que parecen
 * fórmulas (`'=SUMA(A1)` → `=SUMA(A1)`, `'-10% dto.` → `-10% dto.`). Sin esto,
 * reimportar una exportación cambiaría las notas y no las reconocería como
 * duplicadas. Función pura.
 */
export function unprotectCsvText(cell: string): string {
  return FORMULA_PROTECTED.test(cell) ? cell.slice(1) : cell;
}

/**
 * Exporta a CSV los movimientos que cumplen los filtros (todos si se omiten),
 * del más antiguo al más reciente, con las columnas de `CSV_EXPORT_COLUMNS`.
 * Fecha en `YYYY-MM-DD`; importes como decimal con punto (`minorToDecimalString`);
 * tipo como «Ingreso» / «Gasto» / «Transferencia»; etiquetas unidas con `;`.
 * Líneas terminadas en CRLF.
 */
export async function exportTransactionsCsv(
  filters?: TransactionFilters,
  options?: CsvExportOptions,
): Promise<string> {
  const delimiter = options?.delimiter ?? ',';
  if (!DELIMITERS.includes(delimiter)) {
    fail('VALIDATION', 'El separador del CSV no es válido.', { field: 'delimiter' });
  }
  const [transactions, accounts, categories] = await Promise.all([
    listTransactions(filters, { order: 'date_asc' }),
    db.accounts.toArray(),
    db.categories.toArray(),
  ]);
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const text = (value: string): string => escapeCsvCell(value, delimiter);

  const lines = [CSV_EXPORT_COLUMNS.map(text).join(delimiter)];
  for (const tx of transactions) {
    const account = accountById.get(tx.accountId);
    const target = tx.toAccountId === undefined ? undefined : accountById.get(tx.toAccountId);
    const currency = account?.currency ?? '';
    const isTransfer = tx.type === 'transfer';
    lines.push(
      [
        tx.date,
        TYPE_LABELS[tx.type],
        // Importes: número plano y siempre positivo (el signo lo da «Tipo»), sin escapar.
        minorToDecimalString(tx.amount, currency || undefined),
        text(currency),
        text(account?.name ?? ''),
        text(isTransfer ? (target?.name ?? '') : ''),
        isTransfer && target ? minorToDecimalString(tx.toAmount ?? tx.amount, target.currency) : '',
        text(isTransfer ? (target?.currency ?? '') : ''),
        text(tx.categoryId === undefined ? '' : (categoryById.get(tx.categoryId)?.name ?? '')),
        text(tx.note),
        text(tx.tags.join(';')),
      ].join(delimiter),
    );
  }
  const body = `${lines.join('\r\n')}\r\n`;
  return options?.bom === false ? body : `\uFEFF${body}`;
}

function csvError(message: string): never {
  fail('CSV_PARSE', message);
}

/** Detecta el delimitador contando candidatos fuera de comillas en la primera línea. */
function detectDelimiter(text: string): CsvDelimiter {
  const counts = new Map<CsvDelimiter, number>(DELIMITERS.map((delimiter) => [delimiter, 0]));
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === '\n' || char === '\r')) break;
    else if (!quoted && (char === ',' || char === ';' || char === '\t')) {
      counts.set(char, (counts.get(char) ?? 0) + 1);
    }
  }
  let best: CsvDelimiter = ',';
  for (const delimiter of DELIMITERS) {
    if ((counts.get(delimiter) ?? 0) > (counts.get(best) ?? 0)) best = delimiter;
  }
  return best;
}

/** Análisis léxico RFC 4180: devuelve cada registro con la línea física donde empieza. */
function tokenize(text: string, delimiter: CsvDelimiter): Array<{ line: number; cells: string[] }> {
  const records: Array<{ line: number; cells: string[] }> = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let wasQuoted = false;
  let line = 1;
  let recordLine = 1;
  const endCell = (): void => {
    cells.push(wasQuoted ? cell : cell.trim());
    cell = '';
    wasQuoted = false;
  };
  const endRecord = (): void => {
    endCell();
    records.push({ line: recordLine, cells });
    cells = [];
    if (records.length > CSV_MAX_ROWS) {
      csvError(`El archivo tiene demasiadas filas (máximo ${CSV_MAX_ROWS.toLocaleString('es')}).`);
    }
  };
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        if (char === '\n') line += 1;
        cell += char;
      }
      continue;
    }
    if (char === '"' && cell.trim() === '') {
      quoted = true;
      wasQuoted = true;
      cell = '';
    } else if (char === delimiter) {
      endCell();
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      endRecord();
      line += 1;
      recordLine = line;
    } else if (wasQuoted && (char === ' ' || char === '\t')) {
      // Espacios entre las comillas de cierre y el separador: no son parte de la celda.
    } else {
      cell += char;
    }
  }
  if (quoted) {
    csvError(`Hay unas comillas sin cerrar en la fila que empieza en la línea ${recordLine}.`);
  }
  if (cell !== '' || cells.length > 0 || wasQuoted) endRecord();
  return records;
}

/**
 * Analiza texto CSV (RFC 4180: comillas, comillas dobles escapadas, saltos de
 * línea dentro de celdas, CRLF o LF, BOM inicial). Si no se indica
 * delimitador se detecta entre `,` `;` y tabulador por la primera línea.
 * Función pura y síncrona. Si alguna fila trae más celdas que la cabecera,
 * se añaden cabeceras «Columna N» para no perderlas.
 * @throws DomainError `CSV_PARSE` (vacío, sin filas de datos, comillas sin
 *   cerrar o más de 50 000 filas).
 */
export function parseCsv(text: string, delimiter?: CsvDelimiter): ParsedCsv {
  if (typeof text !== 'string') csvError('El archivo no contiene texto.');
  const content = text.replace(/^\uFEFF/, '');
  if (content.trim() === '') csvError('El archivo está vacío.');
  const resolved = delimiter ?? detectDelimiter(content);
  if (!DELIMITERS.includes(resolved)) csvError('El separador del CSV no es válido.');

  const records = tokenize(content, resolved).filter((record) =>
    record.cells.some((value) => value.trim() !== ''),
  );
  const [header, ...data] = records;
  if (!header) csvError('El archivo está vacío.');
  if (data.length === 0) csvError('El archivo solo tiene la fila de títulos: no hay movimientos que importar.');

  const width = Math.max(header.cells.length, ...data.map((record) => record.cells.length));
  const headers = Array.from({ length: width }, (_, index) => {
    const title = (header.cells[index] ?? '').trim();
    return title === '' ? `Columna ${index + 1}` : title;
  });
  const rows = data.map((record) =>
    Array.from({ length: width }, (_, index) => record.cells[index] ?? ''),
  );
  const result: ParsedCsv = {
    delimiter: resolved,
    headers,
    rows,
    lineNumbers: data.map((record) => record.line),
  };
  return result;
}

const DATE_PATTERNS: Record<CsvDateFormat, { regex: RegExp; order: readonly ['y' | 'm' | 'd', 'y' | 'm' | 'd', 'y' | 'm' | 'd'] }> = {
  'yyyy-MM-dd': { regex: /^(\d{4})-(\d{1,2})-(\d{1,2})$/, order: ['y', 'm', 'd'] },
  'dd/MM/yyyy': { regex: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, order: ['d', 'm', 'y'] },
  'MM/dd/yyyy': { regex: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, order: ['m', 'd', 'y'] },
  'dd-MM-yyyy': { regex: /^(\d{1,2})-(\d{1,2})-(\d{4})$/, order: ['d', 'm', 'y'] },
  'dd.MM.yyyy': { regex: /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/, order: ['d', 'm', 'y'] },
};
const DATE_FORMATS = Object.keys(DATE_PATTERNS) as CsvDateFormat[];

/** Convierte una celda de fecha al formato `YYYY-MM-DD`; `null` si no encaja o no es una fecha real. */
export function parseCsvDate(cell: string, format: CsvDateFormat): ISODate | null {
  const pattern = DATE_PATTERNS[format];
  if (!pattern) return null;
  // Se tolera una hora detrás de la fecha («05/03/2026 14:30», «2026-03-05T14:30»).
  const datePart = cell.trim().split(/[\sT]/)[0] ?? '';
  const match = pattern.regex.exec(datePart);
  if (!match) return null;
  const parts: Record<'y' | 'm' | 'd', string> = { y: '', m: '', d: '' };
  pattern.order.forEach((key, index) => {
    parts[key] = match[index + 1] ?? '';
  });
  const iso = `${parts.y}-${parts.m.padStart(2, '0')}-${parts.d.padStart(2, '0')}`;
  return isValidISODate(iso) ? iso : null;
}

function findColumn(headers: readonly string[], patterns: readonly RegExp[]): number | undefined {
  for (const pattern of patterns) {
    const index = headers.findIndex((header) => pattern.test(header));
    if (index >= 0) return index;
  }
  return undefined;
}

/**
 * Propone un mapeo a partir de los títulos de columna (fecha/date, importe/
 * monto/amount, cargo/abono, descripción/concepto/nota, categoría…) y del
 * aspecto de las primeras filas (formato de fecha). Los campos que no pueda
 * deducir quedan sin definir. Función pura.
 */
export function suggestCsvMapping(parsed: ParsedCsv): Partial<Omit<CsvMapping, 'accountId'>> {
  const headers = parsed.headers.map(foldText);
  const suggestion: Partial<Omit<CsvMapping, 'accountId'>> = {};

  const dateColumn = findColumn(headers, [/^fecha$/, /^date$/, /fecha/, /date/, /^dia$/]);
  if (dateColumn !== undefined) {
    suggestion.dateColumn = dateColumn;
    const samples = parsed.rows
      .slice(0, 50)
      .map((row) => row[dateColumn] ?? '')
      .filter((value) => value.trim() !== '');
    if (samples.length > 0) {
      // Gana el primer formato que explica TODAS las muestras (dd/MM antes que MM/dd).
      const format = DATE_FORMATS.find((candidate) =>
        samples.every((sample) => parseCsvDate(sample, candidate) !== null),
      );
      if (format) suggestion.dateFormat = format;
    }
  }

  const incomeColumn = findColumn(headers, [/abono/, /haber/, /ingreso/, /deposito/, /credito/, /^credit/]);
  const expenseColumn = findColumn(headers, [/cargo/, /debe/, /retiro/, /egreso/, /debito/, /^debit/, /^gasto/]);
  const amountColumn = findColumn(headers, [/^importe$/, /^monto$/, /^amount$/, /^valor$/, /importe/, /monto/, /amount/]);
  const typeColumn = findColumn(headers, [/^tipo$/, /^type$/, /tipo/]);
  if (amountColumn !== undefined) {
    suggestion.amount =
      typeColumn !== undefined && typeColumn !== amountColumn
        ? { mode: 'typed', column: amountColumn, typeColumn }
        : { mode: 'signed', column: amountColumn };
  } else if (incomeColumn !== undefined && expenseColumn !== undefined && incomeColumn !== expenseColumn) {
    suggestion.amount = { mode: 'split', incomeColumn, expenseColumn };
  }

  const noteColumn = findColumn(headers, [/descripcion/, /concepto/, /^nota/, /detalle/, /glosa/, /description/, /memo/, /referencia/]);
  if (noteColumn !== undefined) suggestion.noteColumn = noteColumn;
  const categoryColumn = findColumn(headers, [/categoria/, /category/]);
  if (categoryColumn !== undefined) suggestion.categoryColumn = categoryColumn;
  const tagsColumn = findColumn(headers, [/etiqueta/, /^tags?$/]);
  if (tagsColumn !== undefined) suggestion.tagsColumn = tagsColumn;
  return suggestion;
}

function typeFromText(cell: string): 'income' | 'expense' | null {
  const text = foldText(cell);
  if (/ingreso|income|abono|deposito|credito|credit|haber/.test(text)) return 'income';
  if (/gasto|expense|cargo|retiro|egreso|debito|debit|debe/.test(text)) return 'expense';
  return null;
}

function requireColumn(index: unknown, width: number, label: string, field: string): number {
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= width) {
    fail('VALIDATION', `La columna elegida para ${label} no existe en el archivo.`, { field });
  }
  return index;
}

function checkMapping(parsed: ParsedCsv, mapping: CsvMapping): void {
  const width = parsed.headers.length;
  requireColumn(mapping.dateColumn, width, 'la fecha', 'dateColumn');
  if (!DATE_FORMATS.includes(mapping.dateFormat)) {
    fail('VALIDATION', 'El formato de fecha no es válido.', { field: 'dateFormat' });
  }
  const amount = mapping.amount;
  if (amount?.mode === 'signed') {
    requireColumn(amount.column, width, 'el importe', 'amount');
  } else if (amount?.mode === 'typed') {
    requireColumn(amount.column, width, 'el importe', 'amount');
    requireColumn(amount.typeColumn, width, 'el tipo', 'amount');
  } else if (amount?.mode === 'split') {
    requireColumn(amount.incomeColumn, width, 'los ingresos', 'amount');
    requireColumn(amount.expenseColumn, width, 'los gastos', 'amount');
    if (amount.incomeColumn === amount.expenseColumn) {
      fail('VALIDATION', 'Los ingresos y los gastos deben estar en columnas distintas.', { field: 'amount' });
    }
  } else {
    fail('VALIDATION', 'Indica de qué columna sale el importe.', { field: 'amount' });
  }
  if (mapping.noteColumn !== undefined) requireColumn(mapping.noteColumn, width, 'la nota', 'noteColumn');
  if (mapping.categoryColumn !== undefined) {
    requireColumn(mapping.categoryColumn, width, 'la categoría', 'categoryColumn');
  }
  if (mapping.tagsColumn !== undefined) requireColumn(mapping.tagsColumn, width, 'las etiquetas', 'tagsColumn');
  if (
    mapping.unknownCategories !== undefined &&
    mapping.unknownCategories !== 'create' &&
    mapping.unknownCategories !== 'ignore'
  ) {
    fail('VALIDATION', 'La opción para categorías desconocidas no es válida.', { field: 'unknownCategories' });
  }
}

/** Lee importe y tipo de una fila según el mapeo; devuelve un mensaje de error si no se puede. */
function readAmount(
  row: readonly string[],
  mapping: CsvAmountMapping,
  currency: string,
): { type: 'income' | 'expense'; amount: Minor } | string {
  const parse = (cell: string): Minor | null => parseMoney(cell, currency);
  if (mapping.mode === 'signed') {
    const cell = row[mapping.column] ?? '';
    if (cell.trim() === '') return 'Falta el importe.';
    const value = parse(cell);
    if (value === null) return `No se entiende el importe «${cell}».`;
    if (value === 0) return 'El importe es cero.';
    const positive = mapping.invert === true ? value < 0 : value > 0;
    return { type: positive ? 'income' : 'expense', amount: Math.abs(value) };
  }
  if (mapping.mode === 'typed') {
    const cell = row[mapping.column] ?? '';
    if (cell.trim() === '') return 'Falta el importe.';
    const value = parse(cell);
    if (value === null) return `No se entiende el importe «${cell}».`;
    if (value === 0) return 'El importe es cero.';
    const typeCell = row[mapping.typeColumn] ?? '';
    const type = typeFromText(typeCell);
    if (type === null) return `No se reconoce si «${typeCell}» es un ingreso o un gasto.`;
    return { type, amount: Math.abs(value) };
  }
  const incomeCell = row[mapping.incomeColumn] ?? '';
  const expenseCell = row[mapping.expenseColumn] ?? '';
  const income = incomeCell.trim() === '' ? 0 : parse(incomeCell);
  const expense = expenseCell.trim() === '' ? 0 : parse(expenseCell);
  if (income === null) return `No se entiende el importe «${incomeCell}».`;
  if (expense === null) return `No se entiende el importe «${expenseCell}».`;
  if (income !== 0 && expense !== 0) return 'La fila tiene importe de ingreso y de gasto a la vez.';
  if (income !== 0) return { type: 'income', amount: Math.abs(income) };
  if (expense !== 0) return { type: 'expense', amount: Math.abs(expense) };
  return 'La fila no tiene importe.';
}

function duplicateKey(date: ISODate, type: string, amount: Minor, note: string): string {
  return `${date}|${type}|${amount}|${note}`;
}

async function requireImportAccount(accountId: ID): Promise<Account> {
  const account = typeof accountId === 'string' ? await db.accounts.get(accountId) : undefined;
  if (!account) fail('NOT_FOUND', 'No se encontró la cuenta de destino.', { field: 'accountId' });
  if (account.archived) {
    fail('ARCHIVED', `La cuenta «${account.name}» está archivada. Reactívala para importar en ella.`, {
      field: 'accountId',
    });
  }
  return account;
}

async function buildPreview(parsed: ParsedCsv, mapping: CsvMapping): Promise<CsvPreview> {
  const account = await requireImportAccount(mapping.accountId);
  checkMapping(parsed, mapping);
  const [categories, existing] = await Promise.all([
    db.categories.toArray(),
    db.transactions.where('accountId').equals(account.id).toArray(),
  ]);
  const categoryByKey = new Map<string, Category>();
  for (const category of categories) {
    const key = `${category.kind}|${foldText(category.name)}`;
    const current = categoryByKey.get(key);
    // Ante nombres repetidos se prefiere la categoría activa.
    if (!current || (current.archived && !category.archived)) categoryByKey.set(key, category);
  }
  const existingKeys = new Set(
    existing
      .filter((tx) => tx.type !== 'transfer')
      .map((tx) => duplicateKey(tx.date, tx.type, tx.amount, tx.note)),
  );
  const lineNumbers = parsed.lineNumbers;
  const createUnknown = mapping.unknownCategories === 'create';
  const newCategories = new Map<string, string>();

  const rows: CsvPreviewRow[] = parsed.rows.map((raw, index) => {
    const errors: string[] = [];
    const dateCell = raw[mapping.dateColumn] ?? '';
    const date = parseCsvDate(dateCell, mapping.dateFormat);
    if (date === null) {
      errors.push(
        dateCell.trim() === '' ? 'Falta la fecha.' : `No se entiende la fecha «${dateCell}» con el formato elegido.`,
      );
    }
    const money = readAmount(raw, mapping.amount, account.currency);
    if (typeof money === 'string') errors.push(money);

    const note = normalizeNote(
      mapping.noteColumn === undefined ? '' : unprotectCsvText(raw[mapping.noteColumn] ?? ''),
    );
    const tags =
      mapping.tagsColumn === undefined
        ? []
        : normalizeTagList(unprotectCsvText(raw[mapping.tagsColumn] ?? '').split(/[,;]/));
    if (tags.length > MAX_TAGS) errors.push(`La fila tiene más de ${MAX_TAGS} etiquetas.`);
    if (tags.some((tag) => tag.length > MAX_TAG_LENGTH)) {
      errors.push(`Alguna etiqueta supera los ${MAX_TAG_LENGTH} caracteres.`);
    }

    let categoryId: ID | undefined;
    let newCategoryName: string | undefined;
    const categoryName =
      mapping.categoryColumn === undefined
        ? ''
        : unprotectCsvText(raw[mapping.categoryColumn] ?? '').trim().replace(/\s+/g, ' ');
    if (categoryName !== '' && typeof money !== 'string') {
      const key = `${money.type}|${foldText(categoryName)}`;
      const match = categoryByKey.get(key);
      if (match) categoryId = match.id;
      else if (createUnknown) {
        if (categoryName.length > 40) errors.push(`El nombre de categoría «${categoryName}» supera los 40 caracteres.`);
        else newCategoryName = newCategories.get(key) ?? categoryName;
      }
    }

    const line = lineNumbers?.[index] ?? index + 2;
    if (errors.length > 0 || date === null || typeof money === 'string') {
      return { line, raw, errors, duplicate: false };
    }
    if (newCategoryName !== undefined) {
      newCategories.set(`${money.type}|${foldText(newCategoryName)}`, newCategoryName);
    }
    const draft: CsvDraft = { date, type: money.type, amount: money.amount, note, tags };
    if (categoryId !== undefined) draft.categoryId = categoryId;
    if (newCategoryName !== undefined) draft.newCategoryName = newCategoryName;
    return {
      line,
      raw,
      errors,
      draft,
      duplicate: existingKeys.has(duplicateKey(date, money.type, money.amount, note)),
    };
  });

  const validCount = rows.filter((row) => row.draft !== undefined).length;
  return {
    rows,
    validCount,
    errorCount: rows.length - validCount,
    duplicateCount: rows.filter((row) => row.duplicate).length,
    newCategories: [...new Set(newCategories.values())],
  };
}

/**
 * Aplica el mapeo a cada fila SIN escribir nada y devuelve la vista previa
 * con los errores por fila (fecha ilegible, importe ilegible o cero, columna
 * inexistente…) y los posibles duplicados. Las notas de más de
 * 280 caracteres se recortan.
 * @throws DomainError `NOT_FOUND` (cuenta) · `ARCHIVED` (cuenta archivada) ·
 *   `VALIDATION` (mapeo con índices de columna fuera de rango).
 */
export async function previewCsvImport(parsed: ParsedCsv, mapping: CsvMapping): Promise<CsvPreview> {
  return buildPreview(parsed, mapping);
}

/**
 * Importa las filas válidas como ingresos/gastos de la cuenta indicada.
 * Recalcula la vista previa dentro de la misma transacción `rw`
 * (transactions + categories), así que es atómico: o entran todas las filas
 * válidas (y las categorías nuevas) o ninguna.
 * @throws DomainError `NOT_FOUND` · `ARCHIVED` · `VALIDATION`.
 */
export async function importCsv(
  parsed: ParsedCsv,
  mapping: CsvMapping,
  options?: CsvImportOptions,
): Promise<CsvImportResult> {
  const skipDuplicates = options?.skipDuplicates !== false;
  return db.transaction('rw', [db.transactions, db.categories, db.accounts], async () => {
    const preview = await buildPreview(parsed, mapping);
    const createdCategoryIds = new Map<string, ID>();
    const existingCategories = await db.categories.count();
    const transactions: Transaction[] = [];
    let skippedDuplicates = 0;
    const now = nowIso();
    for (const row of preview.rows) {
      const draft = row.draft;
      if (!draft) continue;
      if (row.duplicate && skipDuplicates) {
        skippedDuplicates += 1;
        continue;
      }
      let categoryId = draft.categoryId;
      if (categoryId === undefined && draft.newCategoryName !== undefined) {
        const key = `${draft.type}|${foldText(draft.newCategoryName)}`;
        categoryId = createdCategoryIds.get(key);
        if (categoryId === undefined) {
          const category: Category = {
            id: newId(),
            name: draft.newCategoryName,
            kind: draft.type,
            color: PALETTE[(existingCategories + createdCategoryIds.size) % PALETTE.length] ?? '#5f6b7a',
            icon: FALLBACK_CATEGORY_ICON,
            archived: false,
          };
          await db.categories.add(category);
          createdCategoryIds.set(key, category.id);
          categoryId = category.id;
        }
      }
      const transaction: Transaction = {
        id: newId(),
        date: draft.date,
        type: draft.type,
        amount: draft.amount,
        accountId: mapping.accountId,
        note: draft.note,
        tags: draft.tags,
        createdAt: now,
        updatedAt: now,
      };
      if (categoryId !== undefined) transaction.categoryId = categoryId;
      transactions.push(transaction);
    }
    await db.transactions.bulkAdd(transactions);
    return {
      imported: transactions.length,
      skippedInvalid: preview.errorCount,
      skippedDuplicates,
      createdCategories: createdCategoryIds.size,
    };
  });
}
