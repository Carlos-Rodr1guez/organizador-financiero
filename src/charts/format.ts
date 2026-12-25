/**
 * Formato compartido por los gráficos. Solo PRESENTACIÓN: ningún importe se
 * calcula aquí; los valores llegan ya calculados por los servicios.
 */
import type { CurrencyCode, DateRange, ISODate, Minor, YearMonth } from '@/domain/types';
import { formatDate, formatMonth, monthOf, parseISODate, type Granularity } from '@/lib/dates';
import { formatMoney } from '@/lib/money';

const numberFormatters = new Map<string, Intl.NumberFormat>();
const dayFormatters = new Map<string, Intl.DateTimeFormat>();

function percentFormatter(locale: string, signed: boolean): Intl.NumberFormat {
  const key = `${locale}|${signed}`;
  let formatter = numberFormatters.get(key);
  if (!formatter) {
    const options: Intl.NumberFormatOptions = {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
      signDisplay: signed ? 'exceptZero' : 'auto',
    };
    try {
      formatter = new Intl.NumberFormat(locale, options);
    } catch {
      formatter = new Intl.NumberFormat('es-PE', options);
    }
    numberFormatters.set(key, formatter);
  }
  return formatter;
}

/** Porcentaje ya calculado por un servicio → «23,4 %». `signed` antepone + o −. */
export function formatPct(pct: number, locale: string, signed = false): string {
  return `${percentFormatter(locale, signed).format(pct)} %`;
}

/** Día y mes sin año («5 mar»), para ejes con poco espacio. */
export function formatDayShort(date: ISODate, locale: string): string {
  let formatter = dayFormatters.get(locale);
  if (!formatter) {
    const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
    try {
      formatter = new Intl.DateTimeFormat(locale, options);
    } catch {
      formatter = new Intl.DateTimeFormat('es-PE', options);
    }
    dayFormatters.set(locale, formatter);
  }
  return formatter.format(parseISODate(date));
}

/** Mes abreviado para ejes («mar 2026»). */
export function formatMonthShort(month: YearMonth, locale: string): string {
  return formatMonth(month, locale, 'short');
}

/** Rótulo corto de un intervalo (día, semana o mes) para el eje. */
export function bucketAxisLabel(bucket: DateRange, granularity: Granularity, locale: string): string {
  if (granularity === 'month') return formatMonthShort(monthOf(bucket.from), locale);
  return formatDayShort(bucket.from, locale);
}

/** Rótulo completo de un intervalo, para tablas y tooltips. */
export function bucketFullLabel(bucket: DateRange, granularity: Granularity, locale: string): string {
  if (granularity === 'day' || bucket.from === bucket.to) return formatDate(bucket.from, locale);
  if (granularity === 'month' && monthOf(bucket.from) === monthOf(bucket.to)) {
    return formatMonth(monthOf(bucket.from), locale);
  }
  return `${formatDate(bucket.from, locale)} – ${formatDate(bucket.to, locale)}`;
}

/** Periodo legible: «1 mar 2026 – 31 mar 2026». */
export function formatRange(range: DateRange, locale: string): string {
  if (range.from === range.to) return formatDate(range.from, locale);
  return `${formatDate(range.from, locale)} – ${formatDate(range.to, locale)}`;
}

/** Recorta nombres largos en ejes de categorías. */
export function truncateLabel(text: string, max = 18): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export interface MoneyFormatters {
  /** Importe completo: «S/ 1,234.50». */
  full: (amount: Minor) => string;
  /** Importe compacto para ejes: «S/ 1,2 mil». */
  axis: (amount: Minor) => string;
  /** Valor crudo de Recharts (tooltip) → importe completo. */
  tooltip: (value: unknown) => string;
}

/**
 * Formateadores de dinero para un gráfico. Recharts trabaja con los enteros en
 * unidad mínima; el eje puede pedir marcas intermedias no enteras, que se
 * redondean solo para rotular.
 */
export function moneyFormatters(currency: CurrencyCode, locale: string): MoneyFormatters {
  const full = (amount: Minor) => formatMoney(amount, currency, locale);
  return {
    full,
    axis: (amount) => formatMoney(Math.round(amount), currency, locale, { compact: true }),
    tooltip: (value) => (typeof value === 'number' && Number.isFinite(value) ? full(Math.round(value)) : ''),
  };
}
