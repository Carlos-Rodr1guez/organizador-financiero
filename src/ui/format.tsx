import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { FALLBACK_LOCALE, canonicalLocale } from '@/domain/constants';
import type { CurrencyCode } from '@/domain/types';

export interface FormatContextValue {
  /** Locale BCP 47 para cifras y fechas (ajustes → `locale`). */
  locale: string;
  /** Moneda base (ajustes → `baseCurrency`). */
  baseCurrency: CurrencyCode;
}

const DEFAULT_FORMAT: FormatContextValue = { locale: 'es-PE', baseCurrency: 'PEN' };

const FormatContext = createContext<FormatContextValue>(DEFAULT_FORMAT);

/**
 * Publica el locale y la moneda base para `Money`, `MoneyInput` y `MonthPicker`.
 * El armazón lo monta con los ajustes; fuera de él valen `es-PE` y `PEN`.
 * Un locale que `Intl` no acepte (ajustes dañados) se sustituye aquí por el de
 * respaldo, para que ninguna pantalla lo reciba.
 */
export function FormatProvider({
  locale,
  baseCurrency,
  children,
}: FormatContextValue & { children: ReactNode }) {
  const value = useMemo(
    () => ({ locale: canonicalLocale(locale) ?? FALLBACK_LOCALE, baseCurrency }),
    [locale, baseCurrency],
  );
  return <FormatContext.Provider value={value}>{children}</FormatContext.Provider>;
}

/** Locale y moneda base vigentes. */
export function useFormat(): FormatContextValue {
  return useContext(FormatContext);
}
