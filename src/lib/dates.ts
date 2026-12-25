/**
 * Fechas de negocio: strings `YYYY-MM-DD` (día local, sin zona horaria) y
 * meses `YYYY-MM`. Como ambos formatos ordenan igual que el calendario, se
 * comparan con `<`, `>` y `localeCompare` directamente.
 *
 * La aritmética se hace sobre el calendario (vía `Date.UTC`, solo como
 * calculadora de días) y nunca depende de la zona horaria ni del horario de
 * verano. «Hoy» sí se lee del reloj LOCAL del dispositivo.
 */
import type { DateRange, ISODate, RecurringFrequency, YearMonth } from '@/domain/types';

const DAY_MS = 86_400_000;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const YEAR_MONTH_RE = /^(\d{4})-(\d{2})$/;

interface Ymd {
  year: number;
  /** 1–12 */
  month: number;
  day: number;
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

function fromYmd(year: number, month: number, day: number): ISODate {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

function daysInMonthOf(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function toYmd(date: ISODate): Ymd {
  const match = ISO_DATE_RE.exec(date);
  if (!match) throw new RangeError(`Fecha no válida: «${date}». Se esperaba YYYY-MM-DD.`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonthOf(year, month)) {
    throw new RangeError(`Fecha no válida: «${date}».`);
  }
  return { year, month, day };
}

function toEpochDay({ year, month, day }: Ymd): number {
  return Math.round(Date.UTC(year, month - 1, day) / DAY_MS);
}

function fromEpochDay(epochDay: number): ISODate {
  const date = new Date(epochDay * DAY_MS);
  return fromYmd(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function parseYearMonth(month: YearMonth): { year: number; month: number } {
  const match = YEAR_MONTH_RE.exec(month);
  const year = Number(match?.[1]);
  const monthNumber = Number(match?.[2]);
  if (!match || monthNumber < 1 || monthNumber > 12) {
    throw new RangeError(`Mes no válido: «${month}». Se esperaba YYYY-MM.`);
  }
  return { year, month: monthNumber };
}

/** `true` si es una fecha de calendario real en formato `YYYY-MM-DD`. */
export function isValidISODate(value: unknown): value is ISODate {
  if (typeof value !== 'string') return false;
  try {
    toYmd(value);
    return true;
  } catch {
    return false;
  }
}

/** `true` si es un mes `YYYY-MM` válido. */
export function isValidYearMonth(value: unknown): value is YearMonth {
  if (typeof value !== 'string') return false;
  const match = YEAR_MONTH_RE.exec(value);
  if (!match) return false;
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

/** Día LOCAL de un `Date` como `YYYY-MM-DD`. */
export function toISODate(date: Date): ISODate {
  return fromYmd(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

/** Hoy en hora local. Acepta `now` para tests. */
export function todayISO(now: Date = new Date()): ISODate {
  return toISODate(now);
}

/** `Date` a medianoche LOCAL del día indicado (para `Intl` o selectores de fecha). */
export function parseISODate(date: ISODate): Date {
  const { year, month, day } = toYmd(date);
  return new Date(year, month - 1, day);
}

/** Suma (o resta) días de calendario. */
export function addDays(date: ISODate, days: number): ISODate {
  return fromEpochDay(toEpochDay(toYmd(date)) + days);
}

/**
 * Suma (o resta) meses conservando el día; si el mes destino es más corto,
 * se recorta al último día (31 ene + 1 mes → 28/29 feb).
 */
export function addMonths(date: ISODate, months: number): ISODate {
  const { year, month, day } = toYmd(date);
  const index = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(index / 12);
  const targetMonth = (((index % 12) + 12) % 12) + 1;
  return fromYmd(targetYear, targetMonth, Math.min(day, daysInMonthOf(targetYear, targetMonth)));
}

/** Suma (o resta) años; el 29 de febrero cae en 28 en años no bisiestos. */
export function addYears(date: ISODate, years: number): ISODate {
  return addMonths(date, years * 12);
}

/** Días de calendario de `from` a `to` (`to − from`; negativo si `to` es anterior). */
export function diffInDays(from: ISODate, to: ISODate): number {
  return toEpochDay(toYmd(to)) - toEpochDay(toYmd(from));
}

/**
 * Meses completos de `from` a `to` (1 ene → 31 ene = 0; 15 ene → 15 feb = 1).
 * El último día de un mes corto cuenta como mes completo (31 ene → 28 feb = 1).
 * Negativo si `to` es anterior.
 */
export function diffInMonths(from: ISODate, to: ISODate): number {
  if (to < from) return -diffInMonths(to, from);
  const a = toYmd(from);
  const b = toYmd(to);
  let months = (b.year - a.year) * 12 + (b.month - a.month);
  if (addMonths(from, months) > to) months -= 1;
  return months;
}

/** Mes (`YYYY-MM`) al que pertenece una fecha. */
export function monthOf(date: ISODate): YearMonth {
  const { year, month } = toYmd(date);
  return `${pad(year, 4)}-${pad(month)}`;
}

/** Mes actual en hora local. */
export function currentMonth(now: Date = new Date()): YearMonth {
  return monthOf(toISODate(now));
}

/** Número de días de un mes. */
export function daysInMonth(month: YearMonth): number {
  const parsed = parseYearMonth(month);
  return daysInMonthOf(parsed.year, parsed.month);
}

/** Suma (o resta) meses a un `YYYY-MM`. */
export function addMonthsToMonth(month: YearMonth, months: number): YearMonth {
  parseYearMonth(month);
  return monthOf(addMonths(`${month}-01`, months));
}

export function previousMonth(month: YearMonth): YearMonth {
  return addMonthsToMonth(month, -1);
}

export function nextMonth(month: YearMonth): YearMonth {
  return addMonthsToMonth(month, 1);
}

/** Primer y último día de un mes. */
export function monthRange(month: YearMonth): DateRange {
  return { from: `${month}-01`, to: `${month}-${pad(daysInMonth(month))}` };
}

/** 1 de enero a 31 de diciembre de un año. */
export function yearRange(year: number): DateRange {
  return { from: fromYmd(year, 1, 1), to: fromYmd(year, 12, 31) };
}

/** Semana de lunes a domingo que contiene la fecha. */
export function weekRange(date: ISODate): DateRange {
  const epochDay = toEpochDay(toYmd(date));
  // 1970-01-01 fue jueves: (epochDay + 3) % 7 → 0 = lunes … 6 = domingo.
  const weekday = (((epochDay + 3) % 7) + 7) % 7;
  return { from: fromEpochDay(epochDay - weekday), to: fromEpochDay(epochDay - weekday + 6) };
}

/** Fecha de un mes con el día pedido, recortado al último día si no existe (día 31 en abril → 30). */
export function dateInMonth(month: YearMonth, day: number): ISODate {
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    throw new RangeError(`Día del mes no válido: ${day}.`);
  }
  return `${month}-${pad(Math.min(day, daysInMonth(month)))}`;
}

/**
 * Primera fecha ≥ `from` cuyo día del mes es `day` (recortado en meses cortos).
 * Sirve para el próximo cierre o vencimiento de una tarjeta.
 */
export function nextDayOfMonth(day: number, from: ISODate): ISODate {
  const month = monthOf(from);
  const candidate = dateInMonth(month, day);
  return candidate >= from ? candidate : dateInMonth(nextMonth(month), day);
}

/** Última fecha ≤ `from` cuyo día del mes es `day` (recortado en meses cortos). */
export function previousDayOfMonth(day: number, from: ISODate): ISODate {
  const month = monthOf(from);
  const candidate = dateInMonth(month, day);
  return candidate <= from ? candidate : dateInMonth(previousMonth(month), day);
}

/** Valida y devuelve el rango; lanza `RangeError` si `from > to` o alguna fecha es inválida. */
export function assertRange(range: DateRange): DateRange {
  toYmd(range.from);
  toYmd(range.to);
  if (range.from > range.to) {
    throw new RangeError(`Rango invertido: ${range.from} es posterior a ${range.to}.`);
  }
  return range;
}

/** `true` si la fecha cae dentro del rango (extremos incluidos). */
export function isWithinRange(date: ISODate, range: DateRange): boolean {
  return date >= range.from && date <= range.to;
}

/** Número de días del rango, contando ambos extremos. */
export function rangeLengthInDays(range: DateRange): number {
  assertRange(range);
  return diffInDays(range.from, range.to) + 1;
}

/** `true` si el rango empieza un día 1 y termina el último día de un mes. */
export function isFullMonthsRange(range: DateRange): boolean {
  assertRange(range);
  return range.from === monthRange(monthOf(range.from)).from && range.to === monthRange(monthOf(range.to)).to;
}

/** Meses (`YYYY-MM`) que toca el rango, en orden ascendente. */
export function monthsInRange(range: DateRange): YearMonth[] {
  assertRange(range);
  const last = monthOf(range.to);
  const months: YearMonth[] = [];
  for (let month = monthOf(range.from); month <= last; month = nextMonth(month)) {
    months.push(month);
  }
  return months;
}

/** Todos los días del rango, en orden ascendente. */
export function daysInRange(range: DateRange): ISODate[] {
  const length = rangeLengthInDays(range);
  return Array.from({ length }, (_, index) => addDays(range.from, index));
}

export type Granularity = 'day' | 'week' | 'month';

/** Inicio del intervalo (día, semana de lunes o mes) que contiene la fecha. */
export function bucketStart(date: ISODate, granularity: Granularity): ISODate {
  if (granularity === 'day') {
    toYmd(date);
    return date;
  }
  return granularity === 'week' ? weekRange(date).from : monthRange(monthOf(date)).from;
}

/**
 * Parte un rango en intervalos consecutivos de la granularidad pedida,
 * recortando el primero y el último a los límites del rango.
 */
export function splitRange(range: DateRange, granularity: Granularity): DateRange[] {
  assertRange(range);
  const buckets: DateRange[] = [];
  let cursor = range.from;
  while (cursor <= range.to) {
    let end = cursor;
    if (granularity === 'week') end = weekRange(cursor).to;
    else if (granularity === 'month') end = monthRange(monthOf(cursor)).to;
    if (end > range.to) end = range.to;
    buckets.push({ from: cursor, to: end });
    cursor = addDays(end, 1);
  }
  return buckets;
}

export const PERIOD_PRESETS = [
  'this_month',
  'last_month',
  'last_3_months',
  'last_6_months',
  'last_12_months',
  'this_year',
  'last_year',
  'last_30_days',
] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

export const PERIOD_PRESET_LABELS: Record<PeriodPreset, string> = {
  this_month: 'Este mes',
  last_month: 'Mes pasado',
  last_3_months: 'Últimos 3 meses',
  last_6_months: 'Últimos 6 meses',
  last_12_months: 'Últimos 12 meses',
  this_year: 'Este año',
  last_year: 'Año pasado',
  last_30_days: 'Últimos 30 días',
};

/**
 * Rango de un periodo predefinido respecto a `today`.
 * Los «últimos N meses» son N meses de calendario COMPLETOS que terminan en
 * el mes en curso (incluido hasta su último día). «Últimos 30 días» termina hoy.
 */
export function periodRange(preset: PeriodPreset, today: ISODate = todayISO()): DateRange {
  const month = monthOf(today);
  const lastMonths = (count: number): DateRange => ({
    from: monthRange(addMonthsToMonth(month, -(count - 1))).from,
    to: monthRange(month).to,
  });
  switch (preset) {
    case 'this_month':
      return monthRange(month);
    case 'last_month':
      return monthRange(previousMonth(month));
    case 'last_3_months':
      return lastMonths(3);
    case 'last_6_months':
      return lastMonths(6);
    case 'last_12_months':
      return lastMonths(12);
    case 'this_year':
      return yearRange(toYmd(today).year);
    case 'last_year':
      return yearRange(toYmd(today).year - 1);
    case 'last_30_days':
      return { from: addDays(today, -29), to: today };
  }
}

/**
 * Periodo inmediatamente anterior, para comparar.
 * - Rango de meses completos (p. ej. marzo, o ene–mar): los mismos N meses
 *   justo antes (febrero; oct–dic), aunque tengan distinto número de días.
 * - Cualquier otro rango: los mismos N días que terminan el día anterior a `from`.
 */
export function previousPeriod(range: DateRange): DateRange {
  assertRange(range);
  if (isFullMonthsRange(range)) {
    const count = monthsInRange(range).length;
    const firstMonth = monthOf(range.from);
    return {
      from: monthRange(addMonthsToMonth(firstMonth, -count)).from,
      to: monthRange(previousMonth(firstMonth)).to,
    };
  }
  const length = rangeLengthInDays(range);
  return { from: addDays(range.from, -length), to: addDays(range.from, -1) };
}

/** El mismo periodo un año antes (meses completos siguen siendo meses completos). */
export function samePeriodLastYear(range: DateRange): DateRange {
  assertRange(range);
  if (isFullMonthsRange(range)) {
    return {
      from: monthRange(addMonthsToMonth(monthOf(range.from), -12)).from,
      to: monthRange(addMonthsToMonth(monthOf(range.to), -12)).to,
    };
  }
  return { from: addYears(range.from, -1), to: addYears(range.to, -1) };
}

/**
 * Fecha de la ocurrencia número `index` (0 = `startDate`) de una recurrencia.
 * Siempre se calcula desde el ancla para que el día no se desplace:
 * mensual desde el 31 ene → 28 feb, 31 mar, 30 abr…
 */
export function recurrenceDate(
  startDate: ISODate,
  frequency: RecurringFrequency,
  interval: number,
  index: number,
): ISODate {
  if (!Number.isInteger(interval) || interval < 1) {
    throw new RangeError(`Intervalo no válido: ${interval}.`);
  }
  if (!Number.isInteger(index) || index < 0) {
    throw new RangeError(`Índice de ocurrencia no válido: ${index}.`);
  }
  const steps = interval * index;
  switch (frequency) {
    case 'weekly':
      return addDays(startDate, 7 * steps);
    case 'biweekly':
      return addDays(startDate, 14 * steps);
    case 'monthly':
      return addMonths(startDate, steps);
    case 'yearly':
      return addYears(startDate, steps);
  }
}

/**
 * Primera ocurrencia de la recurrencia estrictamente posterior a `after`
 * (o `startDate` si `after` es anterior al ancla).
 */
export function nextRecurrenceAfter(
  startDate: ISODate,
  frequency: RecurringFrequency,
  interval: number,
  after: ISODate,
): ISODate {
  if (after < startDate) return startDate;
  let index: number;
  if (frequency === 'weekly' || frequency === 'biweekly') {
    const step = (frequency === 'weekly' ? 7 : 14) * interval;
    index = Math.floor(diffInDays(startDate, after) / step) + 1;
  } else {
    const step = (frequency === 'monthly' ? 1 : 12) * interval;
    index = Math.floor(diffInMonths(startDate, after) / step);
  }
  let candidate = recurrenceDate(startDate, frequency, interval, index);
  while (candidate <= after) {
    index += 1;
    candidate = recurrenceDate(startDate, frequency, interval, index);
  }
  return candidate;
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function dateFormatter(locale: string, key: string, options: Intl.DateTimeFormatOptions) {
  const cacheKey = `${locale}|${key}`;
  let formatter = dateFormatters.get(cacheKey);
  if (!formatter) {
    try {
      formatter = new Intl.DateTimeFormat(locale, options);
    } catch {
      formatter = new Intl.DateTimeFormat('es-PE', options);
    }
    dateFormatters.set(cacheKey, formatter);
  }
  return formatter;
}

export type DateStyle = 'short' | 'medium' | 'long';

const DATE_STYLE_OPTIONS: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  short: { day: '2-digit', month: '2-digit', year: 'numeric' },
  medium: { day: 'numeric', month: 'short', year: 'numeric' },
  long: { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
};

/** Fecha para mostrar: `short` 05/03/2026 · `medium` 5 mar 2026 · `long` jueves, 5 de marzo de 2026. */
export function formatDate(date: ISODate, locale = 'es-PE', style: DateStyle = 'medium'): string {
  return dateFormatter(locale, `date-${style}`, DATE_STYLE_OPTIONS[style]).format(parseISODate(date));
}

/** Mes para mostrar: `long` «marzo de 2026» · `short` «mar 2026». */
export function formatMonth(month: YearMonth, locale = 'es-PE', style: 'short' | 'long' = 'long'): string {
  const options: Intl.DateTimeFormatOptions = { month: style, year: 'numeric' };
  return dateFormatter(locale, `month-${style}`, options).format(parseISODate(`${month}-01`));
}
