import { COMMON_CURRENCIES, COMMON_LOCALES } from '@/domain/constants';
import type { CurrencyCode } from '@/domain/types';
import type { SelectOption } from '@/ui';

/** Nombre en español de una moneda de la lista común, o `null`. */
export function currencyName(code: CurrencyCode): string | null {
  return COMMON_CURRENCIES.find((currency) => currency.code === code)?.name ?? null;
}

/** «USD · Dólar estadounidense», o solo el código si no está en la lista común. */
export function currencyLabel(code: CurrencyCode): string {
  const name = currencyName(code);
  return name ? `${code} · ${name}` : code;
}

/**
 * Opciones de moneda: las comunes más las `extra` que no estén en la lista
 * (p. ej. la moneda base actual si se restauró de una copia con otra).
 */
export function currencyOptions(extra: readonly CurrencyCode[] = []): SelectOption[] {
  const known = new Set(COMMON_CURRENCIES.map((currency) => currency.code));
  const others = [...new Set(extra)].filter((code) => code !== '' && !known.has(code));
  return [
    ...COMMON_CURRENCIES.map((currency) => ({ value: currency.code, label: currencyLabel(currency.code) })),
    ...others.map((code) => ({ value: code, label: code })),
  ];
}

/** Opciones de formato regional: las comunes más el actual si no está entre ellas. */
export function localeOptions(current?: string): SelectOption[] {
  const options = COMMON_LOCALES.map((locale) => ({ value: locale.code, label: locale.name }));
  if (current && !COMMON_LOCALES.some((locale) => locale.code === current)) {
    options.push({ value: current, label: current });
  }
  return options;
}
