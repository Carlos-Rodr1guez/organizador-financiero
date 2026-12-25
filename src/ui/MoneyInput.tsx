import { useState, type ComponentPropsWithRef } from 'react';
import type { CurrencyCode, Minor } from '@/domain/types';
import { formatMoney, localeDecimalSeparator, minorToDecimalString, parseMoney } from '@/lib/money';
import { cx } from './cx';
import { useFieldControl } from './Field';
import { useFormat } from './format';
import './Field.css';
import './MoneyInput.css';

export interface MoneyInputProps
  extends Omit<
    ComponentPropsWithRef<'input'>,
    'value' | 'defaultValue' | 'onChange' | 'type' | 'inputMode' | 'size'
  > {
  /** Importe en unidad mínima, o `null` si el campo está vacío o no es válido. */
  value: Minor | null;
  /** Recibe céntimos, o `null` cuando el texto está vacío o no es un importe válido. */
  onChange: (value: Minor | null) => void;
  /** Moneda del importe (decide los decimales admitidos). Por defecto, la moneda base. */
  currency?: CurrencyCode;
  /** Admite importes negativos (saldo inicial de una tarjeta, ajustes). Por defecto no. */
  allowNegative?: boolean;
  /**
   * Avisa cuando el texto escrito deja de ser (o vuelve a ser) un importe
   * válido, para distinguir «vacío» de «mal escrito» al validar el formulario.
   */
  onInvalidChange?: (invalid: boolean) => void;
  /** Oculta el código de moneda a la izquierda. */
  hideCurrency?: boolean;
  /** Tamaño `lg`: cifra protagonista del formulario de movimiento. */
  size?: 'md' | 'lg';
  wrapperClassName?: string;
}

/**
 * Interpreta lo tecleado con el separador decimal del formato regional
 * activo: un único separador decimal seguido de tres dígitos (`1.234` con
 * `es-PE`) es un importe mal escrito, no «mil doscientos treinta y cuatro».
 */
function parseText(
  text: string,
  currency: CurrencyCode,
  allowNegative: boolean,
  locale: string,
): Minor | null {
  if (text.trim() === '') return null;
  const parsed = parseMoney(text, currency, { decimalSeparator: localeDecimalSeparator(locale) });
  if (parsed === null) return null;
  if (!allowNegative && parsed < 0) return null;
  return parsed;
}

function isInvalidText(
  text: string,
  currency: CurrencyCode,
  allowNegative: boolean,
  locale: string,
): boolean {
  return text.trim() !== '' && parseText(text, currency, allowNegative, locale) === null;
}

/**
 * Campo de importe. Es un campo de TEXTO con teclado decimal: acepta coma o
 * punto, separadores de miles y símbolo (`parseMoney`), y entrega céntimos.
 * Al salir del campo muestra el importe agrupado; al entrar, el decimal plano
 * para editarlo cómodamente.
 */
export function MoneyInput({
  value,
  onChange,
  currency,
  allowNegative = false,
  onInvalidChange,
  hideCurrency = false,
  size = 'md',
  wrapperClassName,
  className,
  id,
  required,
  placeholder,
  onFocus,
  onBlur,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  ...rest
}: MoneyInputProps) {
  const format = useFormat();
  const resolvedCurrency = currency ?? format.baseCurrency;
  const locale = format.locale;

  const display = (amount: Minor | null, editing: boolean): string => {
    if (amount === null) return '';
    return editing
      ? minorToDecimalString(amount, resolvedCurrency)
      : formatMoney(amount, resolvedCurrency, locale, { withSymbol: false });
  };

  const [focused, setFocused] = useState(false);
  const [text, setText] = useState(() => display(value, false));
  const [seen, setSeen] = useState({ value, currency: resolvedCurrency, locale });

  // Sincroniza el texto cuando el valor cambia desde fuera (reinicio del
  // formulario, cambio de moneda…) sin pisar lo que la persona está escribiendo.
  if (seen.value !== value || seen.currency !== resolvedCurrency || seen.locale !== locale) {
    setSeen({ value, currency: resolvedCurrency, locale });
    if (parseText(text, resolvedCurrency, allowNegative, locale) !== value || !focused) {
      setText(display(value, focused));
    }
  }

  const invalid = isInvalidText(text, resolvedCurrency, allowNegative, locale);
  const a11y = useFieldControl({
    id,
    required,
    'aria-describedby': ariaDescribedBy,
    'aria-invalid': ariaInvalid ?? (invalid || undefined),
  });

  const emit = (nextText: string) => {
    const wasInvalid = invalid;
    const nextInvalid = isInvalidText(nextText, resolvedCurrency, allowNegative, locale);
    const parsed = parseText(nextText, resolvedCurrency, allowNegative, locale);
    if (parsed !== value) onChange(parsed);
    if (nextInvalid !== wasInvalid) onInvalidChange?.(nextInvalid);
  };

  return (
    <div
      className={cx(
        'ui-control',
        'ui-control--numeric',
        'ui-money-input',
        size === 'lg' && 'ui-money-input--lg',
        wrapperClassName,
      )}
      data-disabled={rest.disabled || undefined}
    >
      {!hideCurrency && (
        <span className="ui-control__adornment ui-money-input__currency" aria-hidden="true">
          {resolvedCurrency}
        </span>
      )}
      <input
        {...rest}
        {...a11y}
        type="text"
        inputMode={allowNegative ? 'text' : 'decimal'}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        placeholder={placeholder ?? display(0, true)}
        className={cx('ui-control__input', className)}
        value={text}
        onChange={(event) => {
          const nextText = event.currentTarget.value;
          setText(nextText);
          emit(nextText);
        }}
        onFocus={(event) => {
          setFocused(true);
          const parsed = parseText(text, resolvedCurrency, allowNegative, locale);
          if (parsed !== null) setText(display(parsed, true));
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          const parsed = parseText(text, resolvedCurrency, allowNegative, locale);
          if (parsed !== null) setText(display(parsed, false));
          onBlur?.(event);
        }}
      />
    </div>
  );
}
