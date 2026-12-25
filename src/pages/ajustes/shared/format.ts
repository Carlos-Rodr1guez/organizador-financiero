import { isDomainError } from '@/domain/errors';
import type { ISODate, ISODateTime } from '@/domain/types';
import { isValidISODate, toISODate } from '@/lib/dates';
import { FileReadError } from './files';

/**
 * Mensaje para mostrar a partir de un error: los de dominio y los de lectura
 * de archivo ya vienen en español; el resto se sustituye por `fallback`.
 */
export function errorMessage(error: unknown, fallback: string): string {
  if (isDomainError(error) || error instanceof FileReadError) return error.message;
  return fallback;
}

/** Día local (`YYYY-MM-DD`) de un instante ISO, o `null` si no es válido. */
export function localDateOf(instant: ISODateTime): ISODate | null {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return null;
  const iso = toISODate(date);
  return isValidISODate(iso) ? iso : null;
}

/** Fecha y hora locales de un instante ISO («5 de marzo de 2026, 14:30»), o `null` si no es válido. */
export function formatDateTime(instant: ISODateTime, locale: string): string | null {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return null;
  const options: Intl.DateTimeFormatOptions = { dateStyle: 'long', timeStyle: 'short' };
  try {
    return new Intl.DateTimeFormat(locale, options).format(date);
  } catch {
    return new Intl.DateTimeFormat('es-PE', options).format(date);
  }
}

const BYTE_UNITS = ['B', 'kB', 'MB', 'GB', 'TB'] as const;

/** Tamaño legible («12,4 MB») con el formato numérico del locale. */
export function formatBytes(bytes: number, locale: string): string {
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const options: Intl.NumberFormatOptions = { maximumFractionDigits: unit === 0 || value >= 100 ? 0 : 1 };
  let text: string;
  try {
    text = new Intl.NumberFormat(locale, options).format(value);
  } catch {
    text = new Intl.NumberFormat('es-PE', options).format(value);
  }
  return `${text} ${BYTE_UNITS[unit] ?? 'B'}`;
}

/** Entero con separadores del locale (conteos de filas). */
export function formatCount(value: number, locale: string): string {
  try {
    return new Intl.NumberFormat(locale).format(value);
  } catch {
    return new Intl.NumberFormat('es-PE').format(value);
  }
}
