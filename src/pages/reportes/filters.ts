/**
 * Filtros de la página de reportes y su reflejo en la URL.
 *
 *   /reportes?periodo=ultimos-6&cuentas=id1,id2&categorias=id3&sin_categoria=1&comparar=ano
 *   /reportes?periodo=personalizado&desde=2026-01-15&hasta=2026-03-10
 *
 * Los valores por defecto no se escriben, para que la URL quede corta.
 */
import type { DateRange, ID, ISODate, TransactionType } from '@/domain/types';
import {
  isValidISODate,
  periodRange,
  previousPeriod,
  rangeLengthInDays,
  samePeriodLastYear,
  todayISO,
  type Granularity,
  type PeriodPreset,
} from '@/lib/dates';
import { ledgerPath } from '../movimientos/filters';

export const PERIOD_KEYS = [
  'este-mes',
  'mes-pasado',
  'ultimos-3',
  'ultimos-6',
  'ultimos-12',
  'este-ano',
  'ano-pasado',
  'personalizado',
] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];

export const DEFAULT_PERIOD: PeriodKey = 'ultimos-6';

export const PERIOD_LABELS: Record<PeriodKey, string> = {
  'este-mes': 'Este mes',
  'mes-pasado': 'Mes pasado',
  'ultimos-3': 'Últimos 3 meses',
  'ultimos-6': 'Últimos 6 meses',
  'ultimos-12': 'Últimos 12 meses',
  'este-ano': 'Este año',
  'ano-pasado': 'Año pasado',
  personalizado: 'Personalizado',
};

const PRESET_BY_KEY: Record<Exclude<PeriodKey, 'personalizado'>, PeriodPreset> = {
  'este-mes': 'this_month',
  'mes-pasado': 'last_month',
  'ultimos-3': 'last_3_months',
  'ultimos-6': 'last_6_months',
  'ultimos-12': 'last_12_months',
  'este-ano': 'this_year',
  'ano-pasado': 'last_year',
};

export const COMPARE_MODES = ['anterior', 'ano'] as const;
export type CompareMode = (typeof COMPARE_MODES)[number];

export const COMPARE_LABELS: Record<CompareMode, string> = {
  anterior: 'Periodo anterior',
  ano: 'Mismo periodo del año pasado',
};

export interface ReportState {
  period: PeriodKey;
  /** Solo con `personalizado`: texto tal como está en la URL (puede estar vacío o ser inválido). */
  from: string;
  to: string;
  accountIds: ID[];
  categoryIds: ID[];
  uncategorized: boolean;
  compare: CompareMode;
}

export const DEFAULT_STATE: ReportState = {
  period: DEFAULT_PERIOD,
  from: '',
  to: '',
  accountIds: [],
  categoryIds: [],
  uncategorized: false,
  compare: 'anterior',
};

const PARAM = {
  period: 'periodo',
  from: 'desde',
  to: 'hasta',
  accounts: 'cuentas',
  categories: 'categorias',
  uncategorized: 'sin_categoria',
  compare: 'comparar',
} as const;

function isPeriodKey(value: string | null): value is PeriodKey {
  return value !== null && (PERIOD_KEYS as readonly string[]).includes(value);
}

function isCompareMode(value: string | null): value is CompareMode {
  return value !== null && (COMPARE_MODES as readonly string[]).includes(value);
}

function parseIdList(value: string | null): ID[] {
  if (!value) return [];
  return [...new Set(value.split(',').map((id) => id.trim()).filter(Boolean))];
}

/** Lee el estado de los filtros de la URL; lo que no se entiende vuelve a su valor por defecto. */
export function parseReportState(params: URLSearchParams): ReportState {
  const period = params.get(PARAM.period);
  const compare = params.get(PARAM.compare);
  const resolvedPeriod = isPeriodKey(period) ? period : DEFAULT_PERIOD;
  const custom = resolvedPeriod === 'personalizado';
  return {
    period: resolvedPeriod,
    from: custom ? (params.get(PARAM.from) ?? '') : '',
    to: custom ? (params.get(PARAM.to) ?? '') : '',
    accountIds: parseIdList(params.get(PARAM.accounts)),
    categoryIds: parseIdList(params.get(PARAM.categories)),
    uncategorized: params.get(PARAM.uncategorized) === '1',
    compare: isCompareMode(compare) ? compare : 'anterior',
  };
}

/** Escribe el estado en parámetros de URL, omitiendo los valores por defecto. */
export function serializeReportState(state: ReportState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.period !== DEFAULT_PERIOD) params.set(PARAM.period, state.period);
  if (state.period === 'personalizado') {
    if (state.from) params.set(PARAM.from, state.from);
    if (state.to) params.set(PARAM.to, state.to);
  }
  if (state.accountIds.length > 0) params.set(PARAM.accounts, state.accountIds.join(','));
  if (state.categoryIds.length > 0) params.set(PARAM.categories, state.categoryIds.join(','));
  if (state.uncategorized) params.set(PARAM.uncategorized, '1');
  if (state.compare !== 'anterior') params.set(PARAM.compare, state.compare);
  return params;
}

export type ResolvedRange =
  | { ok: true; range: DateRange }
  | { ok: false; field: 'from' | 'to' | 'both'; message: string };

/** Rango de fechas del estado, o por qué no se puede usar. */
export function resolveRange(state: ReportState, today: ISODate = todayISO()): ResolvedRange {
  if (state.period !== 'personalizado') {
    return { ok: true, range: periodRange(PRESET_BY_KEY[state.period], today) };
  }
  const fromValid = isValidISODate(state.from);
  const toValid = isValidISODate(state.to);
  if (!fromValid && !toValid) {
    return { ok: false, field: 'both', message: 'Elige la fecha inicial y la final del periodo.' };
  }
  if (!fromValid) return { ok: false, field: 'from', message: 'Elige la fecha inicial.' };
  if (!toValid) return { ok: false, field: 'to', message: 'Elige la fecha final.' };
  if (state.from > state.to) {
    return { ok: false, field: 'to', message: 'La fecha final no puede ser anterior a la inicial.' };
  }
  return { ok: true, range: { from: state.from, to: state.to } };
}

/** Periodo con el que se compara, según el modo elegido. */
export function comparisonRange(range: DateRange, mode: CompareMode): DateRange {
  return mode === 'ano' ? samePeriodLastYear(range) : previousPeriod(range);
}

/** Intervalo razonable para dibujar una serie temporal de ese largo. */
export function autoGranularity(range: DateRange): Granularity {
  const days = rangeLengthInDays(range);
  if (days <= 31) return 'day';
  if (days <= 92) return 'week';
  return 'month';
}

/** Con rangos largos el detalle diario ya no se lee (ni cabe en una tabla). */
export function allowsDaily(range: DateRange): boolean {
  return rangeLengthInDays(range) <= 92;
}

/** `true` si hay algún filtro de cuentas o categorías activo. */
export function hasScopeFilters(state: ReportState): boolean {
  return state.accountIds.length > 0 || state.categoryIds.length > 0 || state.uncategorized;
}

export interface MovementsLink {
  range: DateRange;
  accountIds?: readonly ID[];
  /** Una categoría concreta, o `null` para «sin categoría». Omitido = las del filtro. */
  categoryId?: ID | null;
  categoryIds?: readonly ID[];
  uncategorized?: boolean;
  type?: TransactionType;
}

/**
 * Enlace a /movimientos con los mismos filtros (detalle de una cifra).
 * Usa `ledgerPath`, el único constructor de esa URL, para que los nombres de
 * parámetro coincidan con los que lee el libro.
 */
export function movementsUrl(link: MovementsLink): string {
  let categoryIds: ID[] = [];
  let uncategorized = false;
  if (link.categoryId === null) {
    uncategorized = true;
  } else if (link.categoryId !== undefined) {
    categoryIds = [link.categoryId];
  } else {
    categoryIds = [...(link.categoryIds ?? [])];
    uncategorized = link.uncategorized === true;
  }
  return ledgerPath({
    period: 'custom',
    from: link.range.from,
    to: link.range.to,
    accountIds: [...(link.accountIds ?? [])],
    categoryIds,
    uncategorized,
    types: link.type ? [link.type] : [],
  });
}
