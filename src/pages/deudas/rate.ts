/**
 * Utilidades puras de la página de deudas: tasa de interés (un porcentaje, no
 * un importe) y plazo en meses.
 */
import type { ISODate } from '@/domain/types';
import { addMonths, diffInMonths } from '@/lib/dates';
import { formatNumber } from '@/lib/money';

const RATE_PATTERN = /^\d{1,4}(?:[.,]\d{1,4})?$/;

/**
 * Lee una tasa anual en % escrita con coma o punto.
 * `undefined` = campo vacío (sin interés) · `null` = texto no válido o fuera de 0–1000.
 */
export function parseRatePct(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return undefined;
  if (!RATE_PATTERN.test(trimmed)) return null;
  const value = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(value) || value < 0 || value > 1000) return null;
  return value;
}

/** Tasa como texto editable (con coma decimal); `''` si no hay. */
export function rateToText(rate: number | undefined): string {
  return rate === undefined ? '' : String(rate).replace('.', ',');
}

/** Tasa para mostrar: «12,5 %». */
export function formatRatePct(rate: number, locale: string): string {
  return `${formatNumber(rate, locale, { maximumFractionDigits: 4 })} %`;
}

/**
 * Cuotas mensuales que caben de hoy al vencimiento, redondeando hacia arriba
 * (mínimo 1). `null` si no hay vencimiento o ya pasó.
 */
export function monthsUntil(today: ISODate, dueDate: ISODate | undefined): number | null {
  if (dueDate === undefined || dueDate <= today) return null;
  const whole = diffInMonths(today, dueDate);
  return Math.max(1, addMonths(today, whole) < dueDate ? whole + 1 : whole);
}

/** Lee un número de cuotas (entero 1–600); `null` si no es válido. */
export function parseMonths(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,3}$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value >= 1 && value <= 600 ? value : null;
}
