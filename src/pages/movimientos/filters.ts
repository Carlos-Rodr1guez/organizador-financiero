/**
 * Filtros del libro de movimientos y su reflejo en la URL
 * (`/movimientos?periodo=…&cuentas=…&categorias=…&tipos=…&q=…&etiquetas=…`).
 * Otras páginas pueden enlazar aquí con `ledgerPath`.
 */
import type { ID, ISODate, TransactionType } from '@/domain/types';
import {
  PERIOD_PRESETS,
  PERIOD_PRESET_LABELS,
  isValidISODate,
  periodRange,
  type PeriodPreset,
} from '@/lib/dates';
import type { TransactionFilters } from '@/services/transactions';

export type PeriodKey = PeriodPreset | 'all' | 'custom';

/** Valor especial dentro de `categorias` para «sin categoría». */
export const UNCATEGORIZED = 'sin-categoria';
export const DEFAULT_PERIOD: PeriodKey = 'this_month';

const PERIOD_SLUGS: Record<Exclude<PeriodKey, 'custom'>, string> = {
  this_month: 'este-mes',
  last_month: 'mes-pasado',
  last_3_months: '3-meses',
  last_6_months: '6-meses',
  last_12_months: '12-meses',
  this_year: 'este-anio',
  last_year: 'anio-pasado',
  last_30_days: '30-dias',
  all: 'todo',
};

const TYPE_SLUGS: Record<TransactionType, string> = {
  expense: 'gasto',
  income: 'ingreso',
  transfer: 'transferencia',
};

export const PERIOD_OPTIONS: ReadonlyArray<{ value: PeriodKey; label: string }> = [
  ...PERIOD_PRESETS.map((preset) => ({ value: preset as PeriodKey, label: PERIOD_PRESET_LABELS[preset] })),
  { value: 'all', label: 'Todo el historial' },
  { value: 'custom', label: 'Fechas a medida' },
];

export interface LedgerQuery {
  period: PeriodKey;
  /** Solo con `period === 'custom'`; `''` = sin límite por ese lado. */
  from: ISODate | '';
  to: ISODate | '';
  accountIds: ID[];
  categoryIds: ID[];
  uncategorized: boolean;
  types: TransactionType[];
  text: string;
  tags: string[];
}

export const EMPTY_QUERY: LedgerQuery = {
  period: DEFAULT_PERIOD,
  from: '',
  to: '',
  accountIds: [],
  categoryIds: [],
  uncategorized: false,
  types: [],
  text: '',
  tags: [],
};

function list(params: URLSearchParams, key: string): string[] {
  const raw = params.get(key);
  if (!raw) return [];
  return [...new Set(raw.split(',').map((item) => item.trim()).filter((item) => item !== ''))];
}

function validDate(value: string | null): ISODate | '' {
  return value !== null && isValidISODate(value) ? value : '';
}

export function parseQuery(params: URLSearchParams): LedgerQuery {
  const from = validDate(params.get('desde'));
  const to = validDate(params.get('hasta'));
  let period: PeriodKey = DEFAULT_PERIOD;
  if (from !== '' || to !== '' || params.get('periodo') === 'rango') {
    period = 'custom';
  } else {
    const slug = params.get('periodo');
    const match = (Object.keys(PERIOD_SLUGS) as Array<Exclude<PeriodKey, 'custom'>>).find(
      (key) => PERIOD_SLUGS[key] === slug,
    );
    if (match) period = match;
  }
  const categories = list(params, 'categorias');
  const types = list(params, 'tipos')
    .map((slug) => (Object.keys(TYPE_SLUGS) as TransactionType[]).find((type) => TYPE_SLUGS[type] === slug))
    .filter((type): type is TransactionType => type !== undefined);
  return {
    period,
    from: period === 'custom' ? from : '',
    to: period === 'custom' ? to : '',
    accountIds: list(params, 'cuentas'),
    categoryIds: categories.filter((id) => id !== UNCATEGORIZED),
    uncategorized: categories.includes(UNCATEGORIZED),
    types,
    text: params.get('q') ?? '',
    tags: list(params, 'etiquetas').map((tag) => tag.toLowerCase()),
  };
}

const FILTER_KEYS = ['periodo', 'desde', 'hasta', 'cuentas', 'categorias', 'tipos', 'q', 'etiquetas'] as const;

/** Copia de `params` con los filtros de `query`; conserva el resto de parámetros (vista, nuevo…). */
export function writeQuery(params: URLSearchParams, query: LedgerQuery): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of FILTER_KEYS) next.delete(key);
  if (query.period === 'custom') {
    if (query.from !== '') next.set('desde', query.from);
    if (query.to !== '') next.set('hasta', query.to);
    if (query.from === '' && query.to === '') next.set('periodo', 'rango');
  } else if (query.period !== DEFAULT_PERIOD) {
    next.set('periodo', PERIOD_SLUGS[query.period]);
  }
  if (query.accountIds.length > 0) next.set('cuentas', query.accountIds.join(','));
  const categories = [...query.categoryIds, ...(query.uncategorized ? [UNCATEGORIZED] : [])];
  if (categories.length > 0) next.set('categorias', categories.join(','));
  if (query.types.length > 0) next.set('tipos', query.types.map((type) => TYPE_SLUGS[type]).join(','));
  if (query.text.trim() !== '') next.set('q', query.text);
  if (query.tags.length > 0) next.set('etiquetas', query.tags.join(','));
  return next;
}

/** Filtros para el servicio. Un rango a medida invertido se ordena en lugar de fallar. */
export function toFilters(query: LedgerQuery, today: ISODate): TransactionFilters {
  const filters: TransactionFilters = {};
  if (query.period === 'custom') {
    let { from, to } = query;
    if (from !== '' && to !== '' && from > to) [from, to] = [to, from];
    if (from !== '') filters.from = from;
    if (to !== '') filters.to = to;
  } else if (query.period !== 'all') {
    const range = periodRange(query.period, today);
    filters.from = range.from;
    filters.to = range.to;
  }
  if (query.accountIds.length > 0) filters.accountIds = query.accountIds;
  if (query.categoryIds.length > 0) filters.categoryIds = query.categoryIds;
  if (query.uncategorized) filters.uncategorized = true;
  if (query.types.length > 0) filters.types = query.types;
  if (query.text.trim() !== '') filters.text = query.text.trim();
  if (query.tags.length > 0) filters.tags = query.tags;
  return filters;
}

/** Número de filtros activos además del periodo y el texto (los que viven en el panel). */
export function countPanelFilters(query: LedgerQuery): number {
  return (
    query.accountIds.length +
    query.categoryIds.length +
    (query.uncategorized ? 1 : 0) +
    query.types.length +
    query.tags.length
  );
}

export function hasAnyFilter(query: LedgerQuery): boolean {
  return countPanelFilters(query) > 0 || query.text.trim() !== '' || query.period !== DEFAULT_PERIOD;
}

/** Ruta al libro con filtros ya aplicados (para enlazar desde otras páginas). */
export function ledgerPath(query: Partial<LedgerQuery> = {}): string {
  const search = writeQuery(new URLSearchParams(), { ...EMPTY_QUERY, ...query }).toString();
  return search === '' ? '/movimientos' : `/movimientos?${search}`;
}
