import type { CurrencyCode, Minor } from '@/domain/types';
import { formatMoney, type FormatMoneyOptions } from '@/lib/money';
import { cx } from './cx';
import { useFormat } from './format';
import './Money.css';

export type MoneyTone = 'neutral' | 'auto' | 'positive' | 'negative' | 'muted';

export interface MoneyProps {
  /** Importe en unidad mínima (céntimos). */
  amount: Minor;
  /** Moneda del importe. Por defecto, la moneda base. */
  currency?: CurrencyCode;
  /**
   * Color: `neutral` (tinta, por defecto), `auto` (verde si > 0, teja si < 0),
   * `positive`, `negative` o `muted`.
   */
  tone?: MoneyTone;
  /** `always` antepone «+» a los positivos (variaciones); `never` oculta el signo. */
  signDisplay?: FormatMoneyOptions['signDisplay'];
  /** Notación compacta (`S/ 1,2 mil`): solo para ejes y espacios mínimos. */
  compact?: boolean;
  /** `false` omite el símbolo de moneda. */
  withSymbol?: boolean;
  /** Tamaño tipográfico; por defecto hereda el del contexto. */
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** Peso 500 para totales. */
  strong?: boolean;
  /** Locale; por defecto el de los ajustes. */
  locale?: string;
  className?: string;
}

/** Pinta un importe: monoespaciado tabular, sin saltos de línea, con signo y color opcionales. */
export function Money({
  amount,
  currency,
  tone = 'neutral',
  signDisplay = 'auto',
  compact = false,
  withSymbol = true,
  size,
  strong = false,
  locale,
  className,
}: MoneyProps) {
  const format = useFormat();
  const resolvedCurrency = currency ?? format.baseCurrency;
  const resolvedLocale = locale ?? format.locale;
  const text = formatMoney(amount, resolvedCurrency, resolvedLocale, {
    signDisplay,
    compact,
    withSymbol,
  });
  const resolvedTone: Exclude<MoneyTone, 'auto'> =
    tone === 'auto' ? (amount > 0 ? 'positive' : amount < 0 ? 'negative' : 'neutral') : tone;
  return (
    <span
      className={cx(
        'ui-money',
        `ui-money--${resolvedTone}`,
        size && `ui-money--${size}`,
        strong && 'ui-money--strong',
        className,
      )}
      title={compact ? formatMoney(amount, resolvedCurrency, resolvedLocale, { signDisplay }) : undefined}
    >
      {text}
    </span>
  );
}
