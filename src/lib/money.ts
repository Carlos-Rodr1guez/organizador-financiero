/**
 * Dinero: ÚNICO punto de parseo, formateo y aritmética de importes.
 *
 * - Un importe (`Minor`) es un entero en la unidad mínima de su moneda
 *   (céntimos para PEN/USD/EUR; la propia unidad para JPY/CLP, que no tienen
 *   decimales). El número de decimales sale de `Intl` (`currencyDecimals`).
 * - Aquí no hay aritmética de coma flotante sobre importes: las conversiones y
 *   porcentajes se calculan con BigInt y se redondean UNA vez al final.
 * - Redondeo: «bancario» (half-even, mitad al par). 0,5 → 0; 1,5 → 2; 2,5 → 2.
 *   Evita el sesgo al alza que acumula el redondeo half-up en muchas operaciones.
 * - Tipos de cambio: string decimal (`RateString`), máximo 8 decimales,
 *   «1 unidad de la moneda = N unidades de la moneda base».
 */
import type { CurrencyCode, ExchangeRates, Minor, RateString } from '@/domain/types';

/** Decimales máximos admitidos en un tipo de cambio. */
export const RATE_DECIMALS = 8;
const RATE_SCALE = 10n ** BigInt(RATE_DECIMALS);

/** Contexto mínimo para convertir: moneda base y sus tipos de cambio. */
export interface RateContext {
  baseCurrency: CurrencyCode;
  exchangeRates: ExchangeRates;
}

const decimalsCache = new Map<string, number>();

/** `true` si `Intl` reconoce el código como moneda ISO 4217 bien formada. */
export function isValidCurrencyCode(code: string): boolean {
  if (!/^[A-Z]{3}$/.test(code)) return false;
  try {
    new Intl.NumberFormat('en', { style: 'currency', currency: code });
    return true;
  } catch {
    return false;
  }
}

/** Decimales de la unidad mínima de una moneda (PEN → 2, JPY → 0, KWD → 3). Desconocida → 2. */
export function currencyDecimals(currency: CurrencyCode): number {
  const cached = decimalsCache.get(currency);
  if (cached !== undefined) return cached;
  let decimals: number;
  try {
    decimals =
      new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
        .maximumFractionDigits ?? 2;
  } catch {
    decimals = 2;
  }
  decimalsCache.set(currency, decimals);
  return decimals;
}

/** `true` si el valor es un entero seguro (apto como importe). */
export function isMinor(value: unknown): value is Minor {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

/** Lanza `RangeError` si el valor no es un importe entero seguro. */
export function assertMinor(value: number, label = 'importe'): asserts value is Minor {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`El ${label} debe ser un entero en unidad mínima; se recibió ${value}.`);
  }
}

function isValidGrouping(groups: string[]): boolean {
  const [first, ...rest] = groups;
  if (first === undefined || !/^\d{1,3}$/.test(first)) return false;
  return rest.every((group) => /^\d{3}$/.test(group));
}

/**
 * Convierte texto escrito por una persona en un importe en unidad mínima.
 * Devuelve `null` si el texto no es un importe válido (nunca lanza ni redondea).
 *
 * Acepta:
 * - coma o punto como separador decimal: `12,5` y `12.5` → 1250;
 * - separadores de miles: `1,234.56`, `1.234,56`, `1 234,56`, `1'234.56`;
 * - símbolo o código de moneda delante o detrás: `S/ 12.50`, `US$5`, `12,50 €`, `12 PEN`;
 * - signo negativo con `-`, `−` o paréntesis contables: `-5`, `(5.00)`.
 *
 * Reglas de desambiguación:
 * - si aparecen coma y punto, el ÚLTIMO es el decimal y el otro agrupa miles;
 * - si un mismo separador se repite (`1.234.567`), agrupa miles;
 * - si aparece una sola vez seguido de exactamente 3 dígitos (`1,234`, `1.234`)
 *   se interpreta como miles, salvo que la parte entera sea `0` (`0,123`) o la
 *   moneda tenga 3 decimales;
 * - más decimales de los que admite la moneda (`1,2345`, `0,125`) → `null`.
 *
 * `options.decimalSeparator` (el separador decimal del formato regional de
 * quien TECLEA, ver `localeDecimalSeparator`) resuelve la ambigüedad del caso
 * «un separador + 3 dígitos»: si el separador escrito es ese, es un decimal
 * con un dígito de más y el resultado es `null`, no miles. Así, con `es-PE`
 * `1.234` es un error (se quiso escribir `1.23`) y `1,234` sigue siendo 1234.
 * Sin la opción (CSV, textos pegados de un extracto) rige la regla general.
 */
export function parseMoney(
  input: string,
  currency: CurrencyCode = 'PEN',
  options: { decimalSeparator?: '.' | ',' } = {},
): Minor | null {
  const decimals = currencyDecimals(currency);
  let text = input.replace(/[\s\u00a0\u202f']/g, '').replace(/−/g, '-');
  if (text === '') return null;

  let negative = false;
  let signs = 0;
  const parenthesized = /^\((.*)\)$/.exec(text);
  if (parenthesized) {
    negative = true;
    signs += 1;
    text = parenthesized[1] ?? '';
  }
  const stripLeadingSign = () => {
    const first = text[0];
    if (first === '-' || first === '+') {
      if (first === '-') negative = true;
      signs += 1;
      text = text.slice(1);
    }
  };
  stripLeadingSign();
  // Prefijo de moneda: «S/», «S/.», «US$», «€», «PEN»…
  text = text.replace(/^[\p{L}\p{Sc}/]+\.?(?=[-+\d.,])/u, '');
  stripLeadingSign();
  // Sufijo de moneda: «€», «PEN», «soles»…
  text = text.replace(/[\p{L}\p{Sc}]+\.?$/u, '');
  if (text.endsWith('-')) {
    negative = true;
    signs += 1;
    text = text.slice(0, -1);
  }
  if (signs > 1) return null;
  if (!/^[\d.,]+$/.test(text) || !/\d/.test(text)) return null;

  const dots = text.split('.').length - 1;
  const commas = text.split(',').length - 1;
  let integerPart = text;
  let fractionPart = '';

  const splitDecimal = (separator: '.' | ',', thousands: '.' | ',' | null): boolean => {
    const index = text.lastIndexOf(separator);
    const rawInteger = text.slice(0, index);
    fractionPart = text.slice(index + 1);
    if (thousands !== null && rawInteger.includes(thousands)) {
      const groups = rawInteger.split(thousands);
      if (!isValidGrouping(groups)) return false;
      integerPart = groups.join('');
    } else {
      integerPart = rawInteger;
    }
    return true;
  };

  if (dots > 0 && commas > 0) {
    const decimalSeparator = text.lastIndexOf('.') > text.lastIndexOf(',') ? '.' : ',';
    const thousandsSeparator = decimalSeparator === '.' ? ',' : '.';
    if ((decimalSeparator === '.' ? dots : commas) !== 1) return null;
    if (!splitDecimal(decimalSeparator, thousandsSeparator)) return null;
  } else if (dots + commas > 1) {
    const groups = text.split(dots > 0 ? '.' : ',');
    if (!isValidGrouping(groups)) return null;
    integerPart = groups.join('');
  } else if (dots + commas === 1) {
    const separator = dots === 1 ? '.' : ',';
    const [before = '', after = ''] = text.split(separator);
    const looksLikeThousands =
      after.length === 3 &&
      /^[1-9]\d{0,2}$/.test(before) &&
      decimals !== 3 &&
      separator !== options.decimalSeparator;
    if (looksLikeThousands) {
      integerPart = before + after;
    } else if (!splitDecimal(separator, null)) {
      return null;
    }
  }

  if (!/^\d*$/.test(integerPart) || !/^\d*$/.test(fractionPart)) return null;
  if (integerPart === '' && fractionPart === '') return null;
  if (fractionPart.length > decimals) return null;

  const minor =
    BigInt(integerPart === '' ? '0' : integerPart) * 10n ** BigInt(decimals) +
    BigInt(fractionPart === '' ? '0' : fractionPart.padEnd(decimals, '0'));
  const signed = negative ? -minor : minor;
  const result = Number(signed);
  if (!Number.isSafeInteger(result)) return null;
  return result === 0 ? 0 : result;
}

const numberFormatterCache = new Map<string, Intl.NumberFormat>();

/**
 * Número (no importe: recuentos, porcentajes, tasas) con el formato regional.
 * Nunca lanza: si el locale no es válido usa `es-PE`. Es lo que deben usar las
 * pantallas en lugar de `new Intl.NumberFormat(locale)` directo.
 */
export function formatNumber(
  value: number,
  locale: string,
  options: Intl.NumberFormatOptions = {},
): string {
  const key = `${locale}|${JSON.stringify(options)}`;
  let formatter = numberFormatterCache.get(key);
  if (!formatter) {
    try {
      formatter = new Intl.NumberFormat(locale, options);
    } catch {
      formatter = new Intl.NumberFormat('es-PE', options);
    }
    numberFormatterCache.set(key, formatter);
  }
  return formatter.format(value);
}

const decimalSeparatorCache = new Map<string, '.' | ','>();

/** Separador decimal del formato regional (`.` o `,`); `.` si el locale no es válido. */
export function localeDecimalSeparator(locale: string): '.' | ',' {
  let separator = decimalSeparatorCache.get(locale);
  if (separator === undefined) {
    try {
      const part = new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === 'decimal');
      separator = part?.value === ',' ? ',' : '.';
    } catch {
      separator = '.';
    }
    decimalSeparatorCache.set(locale, separator);
  }
  return separator;
}

/**
 * Importe como decimal plano con punto y sin agrupar (`-1234.50`), exacto.
 * Sirve para rellenar campos de formulario y para CSV/JSON legibles.
 */
export function minorToDecimalString(amount: Minor, currency: CurrencyCode = 'PEN'): string {
  assertMinor(amount);
  const decimals = currencyDecimals(currency);
  const negative = amount < 0;
  const digits = String(Math.abs(amount)).padStart(decimals + 1, '0');
  const integerPart = decimals === 0 ? digits : digits.slice(0, -decimals);
  const fractionPart = decimals === 0 ? '' : `.${digits.slice(-decimals)}`;
  return `${negative ? '-' : ''}${integerPart}${fractionPart}`;
}

export interface FormatMoneyOptions {
  /** `always` antepone `+` a los positivos; `never` oculta el signo. Por defecto `auto`. */
  signDisplay?: 'auto' | 'always' | 'exceptZero' | 'never';
  /** Notación compacta (`S/ 1,2 mil`) para ejes de gráficos. */
  compact?: boolean;
  /** `false` devuelve solo el número agrupado, sin símbolo de moneda. */
  withSymbol?: boolean;
}

const formatterCache = new Map<string, Intl.NumberFormat>();

/**
 * Formatea un importe para mostrarlo, con `Intl.NumberFormat`.
 * La división por 10^decimales es solo de presentación: para enteros seguros
 * el resultado formateado a los decimales de la moneda es exacto.
 */
export function formatMoney(
  amount: Minor,
  currency: CurrencyCode,
  locale = 'es-PE',
  options: FormatMoneyOptions = {},
): string {
  assertMinor(amount);
  const { signDisplay = 'auto', compact = false, withSymbol = true } = options;
  const decimals = currencyDecimals(currency);
  const key = `${locale}|${currency}|${signDisplay}|${compact}|${withSymbol}`;
  let formatter = formatterCache.get(key);
  if (!formatter) {
    const base: Intl.NumberFormatOptions = withSymbol
      ? { style: 'currency', currency }
      : { style: 'decimal', minimumFractionDigits: decimals, maximumFractionDigits: decimals };
    const compactOptions: Intl.NumberFormatOptions = compact
      ? { notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 }
      : {};
    try {
      formatter = new Intl.NumberFormat(locale, { ...base, ...compactOptions, signDisplay });
    } catch {
      formatter = new Intl.NumberFormat('es-PE', {
        style: 'decimal',
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
        signDisplay,
      });
    }
    formatterCache.set(key, formatter);
  }
  const major = amount === 0 ? 0 : amount / 10 ** decimals;
  return formatter.format(major);
}

/** Suma segura de importes: exige enteros y lanza `RangeError` si se sale del rango seguro. */
export function sumMoney(values: Iterable<Minor>): Minor {
  let total = 0;
  for (const value of values) {
    assertMinor(value);
    total += value;
    if (!Number.isSafeInteger(total)) {
      throw new RangeError('La suma de importes excede el rango entero seguro.');
    }
  }
  return total;
}

/** `a + b` con las mismas garantías que `sumMoney`. */
export function addMoney(a: Minor, b: Minor): Minor {
  return sumMoney([a, b]);
}

/** `a − b` con las mismas garantías que `sumMoney`. */
export function subtractMoney(a: Minor, b: Minor): Minor {
  assertMinor(b);
  return sumMoney([a, -b]);
}

/** División entera con redondeo bancario (mitad al par). Simétrica para negativos. */
export function divRoundHalfEven(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new RangeError('División entre cero.');
  let n = numerator;
  let d = denominator;
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const negative = n < 0n;
  const absolute = negative ? -n : n;
  let quotient = absolute / d;
  const twiceRemainder = (absolute % d) * 2n;
  if (twiceRemainder > d || (twiceRemainder === d && (quotient & 1n) === 1n)) quotient += 1n;
  return negative ? -quotient : quotient;
}

function toSafeMinor(value: bigint): Minor {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) {
    throw new RangeError('El resultado excede el rango entero seguro.');
  }
  return result === 0 ? 0 : result;
}

/** `amount × numerator ÷ denominator` exacto, redondeado una sola vez (half-even). */
export function mulDiv(amount: Minor, numerator: bigint, denominator: bigint): Minor {
  assertMinor(amount);
  return toSafeMinor(divRoundHalfEven(BigInt(amount) * numerator, denominator));
}

/**
 * Porcentaje de un importe (`percentOf(10000, 12.5)` → 1250), half-even.
 * `pct` no es dinero: se fija a 6 decimales antes de operar con enteros.
 */
export function percentOf(amount: Minor, pct: number): Minor {
  if (!Number.isFinite(pct)) throw new RangeError('Porcentaje no válido.');
  return mulDiv(amount, BigInt(Math.round(pct * 1_000_000)), 100_000_000n);
}

/**
 * Qué porcentaje es `part` de `total`, con 2 decimales (para barras y etiquetas).
 * `null` si `total` es 0. El resultado es una proporción, no un importe.
 */
export function ratioPct(part: Minor, total: Minor): number | null {
  assertMinor(part);
  assertMinor(total);
  if (total === 0) return null;
  return Number(divRoundHalfEven(BigInt(part) * 10_000n, BigInt(total))) / 100;
}

/**
 * Lee un tipo de cambio y lo devuelve escalado ×10^8 como BigInt.
 * Acepta coma o punto decimal. `null` si no es un decimal positivo con ≤ 8 decimales.
 */
export function parseRate(text: string): bigint | null {
  const normalized = text.trim().replace(',', '.');
  const match = /^(\d+)(?:\.(\d*))?$|^\.(\d+)$/.exec(normalized);
  if (!match) return null;
  const integerPart = match[1] ?? '0';
  const fractionPart = match[2] ?? match[3] ?? '';
  if (fractionPart.length > RATE_DECIMALS) return null;
  const scaled = BigInt(integerPart) * RATE_SCALE + BigInt(fractionPart.padEnd(RATE_DECIMALS, '0'));
  return scaled > 0n ? scaled : null;
}

function scaledRateToString(scaled: bigint): RateString {
  const digits = scaled.toString().padStart(RATE_DECIMALS + 1, '0');
  const integerPart = digits.slice(0, -RATE_DECIMALS);
  const fractionPart = digits.slice(-RATE_DECIMALS).replace(/0+$/, '');
  return fractionPart === '' ? integerPart : `${integerPart}.${fractionPart}`;
}

/** Forma canónica de un tipo de cambio (`"3,750"` → `"3.75"`), o `null` si no es válido. */
export function normalizeRate(text: string): RateString | null {
  const scaled = parseRate(text);
  return scaled === null ? null : scaledRateToString(scaled);
}

export function isValidRate(text: string): boolean {
  return parseRate(text) !== null;
}

/** Tipo de cambio escalado de una moneda hacia la base; la base vale 1. `null` si falta o es inválido. */
function scaledRateFor(currency: CurrencyCode, context: RateContext): bigint | null {
  if (currency === context.baseCurrency) return RATE_SCALE;
  const raw = context.exchangeRates[currency];
  return raw === undefined ? null : parseRate(raw);
}

/** `true` si se puede convertir esa moneda a la base (es la base o tiene tipo de cambio válido). */
export function hasRate(currency: CurrencyCode, context: RateContext): boolean {
  return scaledRateFor(currency, context) !== null;
}

/**
 * Convierte un importe entre dos monedas pasando por la moneda base.
 *
 *   resultado = amount × tasa(from) × 10^dec(to) ÷ (tasa(to) × 10^dec(from))
 *
 * Todo en BigInt, con UN único redondeo bancario al final, así que no hay
 * error acumulado por floats ni por redondeos intermedios. Devuelve `null`
 * si falta el tipo de cambio de alguna de las dos monedas (el llamador decide
 * si lo informa como «tipo de cambio pendiente» o lanza `MISSING_RATE`).
 *
 * Nota: convertir importe a importe y sumar no equivale exactamente a sumar y
 * convertir; los informes convierten cada movimiento y suman los resultados.
 */
export function convert(
  amount: Minor,
  from: CurrencyCode,
  to: CurrencyCode,
  context: RateContext,
): Minor | null {
  assertMinor(amount);
  if (from === to) return amount;
  const fromRate = scaledRateFor(from, context);
  const toRate = scaledRateFor(to, context);
  if (fromRate === null || toRate === null) return null;
  const numerator = BigInt(amount) * fromRate * 10n ** BigInt(currencyDecimals(to));
  const denominator = toRate * 10n ** BigInt(currencyDecimals(from));
  return toSafeMinor(divRoundHalfEven(numerator, denominator));
}

/** Atajo de `convert` hacia la moneda base. */
export function convertToBase(
  amount: Minor,
  currency: CurrencyCode,
  context: RateContext,
): Minor | null {
  return convert(amount, currency, context.baseCurrency, context);
}

/**
 * Tipo de cambio implícito en una transferencia entre monedas:
 * cuántas unidades de `toCurrency` se recibieron por 1 de `fromCurrency`.
 * `null` si algún importe no es positivo.
 */
export function impliedRate(
  fromAmount: Minor,
  fromCurrency: CurrencyCode,
  toAmount: Minor,
  toCurrency: CurrencyCode,
): RateString | null {
  assertMinor(fromAmount);
  assertMinor(toAmount);
  if (fromAmount <= 0 || toAmount <= 0) return null;
  const numerator = BigInt(toAmount) * 10n ** BigInt(currencyDecimals(fromCurrency)) * RATE_SCALE;
  const denominator = BigInt(fromAmount) * 10n ** BigInt(currencyDecimals(toCurrency));
  const scaled = divRoundHalfEven(numerator, denominator);
  return scaled > 0n ? scaledRateToString(scaled) : null;
}
