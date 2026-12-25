import { describe, expect, it } from 'vitest';
import {
  addMoney,
  assertMinor,
  convert,
  convertToBase,
  currencyDecimals,
  divRoundHalfEven,
  formatMoney,
  formatNumber,
  hasRate,
  impliedRate,
  isMinor,
  isValidCurrencyCode,
  isValidRate,
  localeDecimalSeparator,
  minorToDecimalString,
  mulDiv,
  normalizeRate,
  parseMoney,
  parseRate,
  percentOf,
  ratioPct,
  subtractMoney,
  sumMoney,
  type RateContext,
} from './money';

/** Normaliza los espacios duros que `Intl` inserta entre símbolo y cifra. */
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

describe('currencyDecimals / isValidCurrencyCode', () => {
  it('conoce los decimales de cada moneda', () => {
    expect(currencyDecimals('PEN')).toBe(2);
    expect(currencyDecimals('USD')).toBe(2);
    expect(currencyDecimals('JPY')).toBe(0);
    expect(currencyDecimals('CLP')).toBe(0);
    expect(currencyDecimals('KWD')).toBe(3);
  });

  it('cae en 2 decimales si el código no es válido', () => {
    expect(currencyDecimals('nope')).toBe(2);
  });

  it('valida códigos ISO 4217 bien formados', () => {
    expect(isValidCurrencyCode('PEN')).toBe(true);
    expect(isValidCurrencyCode('EUR')).toBe(true);
    expect(isValidCurrencyCode('pen')).toBe(false);
    expect(isValidCurrencyCode('PE')).toBe(false);
    expect(isValidCurrencyCode('SOLES')).toBe(false);
    expect(isValidCurrencyCode('')).toBe(false);
  });
});

describe('parseMoney', () => {
  it.each([
    ['0', 0],
    ['5', 500],
    ['12.5', 1250],
    ['12,5', 1250],
    ['12.50', 1250],
    ['12,50', 1250],
    ['0.01', 1],
    ['0,07', 7],
    ['.5', 50],
    [',5', 50],
    ['12.', 1200],
    ['007', 700],
    ['1234567.89', 123456789],
  ])('entiende %s como %i céntimos', (text, expected) => {
    expect(parseMoney(text)).toBe(expected);
  });

  it.each([
    ['1,234.56', 123456],
    ['1.234,56', 123456],
    ['1 234,56', 123456],
    ['1\u00a0234,56', 123456],
    ["1'234.56", 123456],
    ['1,234,567', 123456700],
    ['1.234.567', 123456700],
    ['1.234.567,8', 123456780],
    ['12,345,678.90', 1234567890],
  ])('entiende separadores de miles en %s', (text, expected) => {
    expect(parseMoney(text)).toBe(expected);
  });

  it('trata un único separador seguido de 3 dígitos como miles', () => {
    expect(parseMoney('1,234')).toBe(123400);
    expect(parseMoney('1.234')).toBe(123400);
    expect(parseMoney('999.999')).toBe(99999900);
  });

  it('no confunde con miles cuando la parte entera es 0 o tiene más de 3 dígitos', () => {
    expect(parseMoney('0,123')).toBeNull();
    expect(parseMoney('1234,567')).toBeNull();
  });

  it.each([
    ['S/ 12.50', 1250],
    ['S/. 12.50', 1250],
    ['S/12,50', 1250],
    ['US$ 5', 500],
    ['$1,000.00', 100000],
    ['12,50 €', 1250],
    ['€12,50', 1250],
    ['12 PEN', 1200],
    ['PEN 12', 1200],
  ])('ignora el símbolo o código de moneda en %s', (text, expected) => {
    expect(parseMoney(text)).toBe(expected);
  });

  it.each([
    ['-5', -500],
    ['−5,25', -525],
    ['- 5', -500],
    ['(5.00)', -500],
    ['-S/ 12.50', -1250],
    ['S/ -12.50', -1250],
    ['5-', -500],
    ['+5', 500],
  ])('entiende el signo en %s', (text, expected) => {
    expect(parseMoney(text)).toBe(expected);
  });

  it('nunca devuelve -0', () => {
    expect(Object.is(parseMoney('-0'), 0)).toBe(true);
    expect(Object.is(parseMoney('-0.00'), 0)).toBe(true);
  });

  it.each([
    '',
    '   ',
    'abc',
    'S/',
    '-',
    '.',
    ',',
    '1.2.3',
    '1,2,3',
    '12,34,567',
    '1.2345',
    '1,234.5678',
    '1.234,5,6',
    '--5',
    '(-5)',
    '5+5',
    '1e5',
    '12abc34',
    '0x10',
    'NaN',
    'Infinity',
  ])('rechaza %j', (text) => {
    expect(parseMoney(text)).toBeNull();
  });

  it('rechaza más decimales de los que admite la moneda en vez de redondear', () => {
    expect(parseMoney('1.999')).toBe(199900); // miles
    expect(parseMoney('10.9999')).toBeNull();
    expect(parseMoney('0.005')).toBeNull();
  });

  it('respeta los decimales de la moneda indicada', () => {
    expect(parseMoney('1500', 'JPY')).toBe(1500);
    expect(parseMoney('1,500', 'JPY')).toBe(1500);
    expect(parseMoney('1.5', 'JPY')).toBeNull();
    expect(parseMoney('1.234', 'KWD')).toBe(1234);
    expect(parseMoney('1,5', 'KWD')).toBe(1500);
  });

  it('rechaza importes fuera del rango entero seguro', () => {
    expect(parseMoney('90071992547409.91')).toBe(Number.MAX_SAFE_INTEGER);
    expect(parseMoney('90071992547409.92')).toBeNull();
    expect(parseMoney('999999999999999999999')).toBeNull();
  });

  it('no sufre errores de coma flotante', () => {
    expect(parseMoney('0.1')! + parseMoney('0.2')!).toBe(30);
    expect(parseMoney('1.15')).toBe(115);
    expect(parseMoney('4.35')).toBe(435);
    expect(parseMoney('1.005', 'KWD')).toBe(1005);
  });
});

describe('minorToDecimalString', () => {
  it('devuelve el decimal exacto con punto', () => {
    expect(minorToDecimalString(0)).toBe('0.00');
    expect(minorToDecimalString(5)).toBe('0.05');
    expect(minorToDecimalString(123456)).toBe('1234.56');
    expect(minorToDecimalString(-123456)).toBe('-1234.56');
    expect(minorToDecimalString(-5)).toBe('-0.05');
  });

  it('respeta los decimales de la moneda', () => {
    expect(minorToDecimalString(1500, 'JPY')).toBe('1500');
    expect(minorToDecimalString(1234, 'KWD')).toBe('1.234');
  });

  it('es la inversa de parseMoney', () => {
    for (const amount of [0, 1, 99, 100, 101, 123456789, -1, -250075]) {
      expect(parseMoney(minorToDecimalString(amount, 'USD'), 'USD')).toBe(amount);
    }
  });

  it('rechaza valores no enteros', () => {
    expect(() => minorToDecimalString(1.5)).toThrow(RangeError);
  });
});

describe('formatMoney', () => {
  it('formatea en soles con el locale de Perú', () => {
    expect(plain(formatMoney(123456, 'PEN', 'es-PE'))).toBe('S/ 1,234.56');
    expect(plain(formatMoney(0, 'PEN', 'es-PE'))).toBe('S/ 0.00');
    expect(plain(formatMoney(5, 'PEN', 'es-PE'))).toBe('S/ 0.05');
  });

  it('formatea negativos y nunca muestra -0', () => {
    expect(plain(formatMoney(-123456, 'PEN', 'es-PE'))).toMatch(/^-\s?S\/ 1,234\.56$|^S\/ -1,234\.56$/);
    expect(plain(formatMoney(-0, 'PEN', 'es-PE'))).toBe('S/ 0.00');
  });

  it('usa los separadores del locale', () => {
    expect(plain(formatMoney(123456, 'EUR', 'es-ES'))).toBe('1234,56 €');
    expect(plain(formatMoney(1234567, 'EUR', 'de-DE'))).toBe('12.345,67 €');
    expect(plain(formatMoney(123456, 'USD', 'en-US'))).toBe('$1,234.56');
  });

  it('respeta monedas sin decimales', () => {
    expect(plain(formatMoney(1500, 'JPY', 'en-US'))).toBe('¥1,500');
  });

  it('admite signo explícito', () => {
    expect(plain(formatMoney(1250, 'USD', 'en-US', { signDisplay: 'always' }))).toBe('+$12.50');
    expect(plain(formatMoney(-1250, 'USD', 'en-US', { signDisplay: 'never' }))).toBe('$12.50');
    expect(plain(formatMoney(0, 'USD', 'en-US', { signDisplay: 'exceptZero' }))).toBe('$0.00');
  });

  it('puede omitir el símbolo', () => {
    expect(plain(formatMoney(123456, 'PEN', 'es-PE', { withSymbol: false }))).toBe('1,234.56');
    expect(plain(formatMoney(1500, 'JPY', 'en-US', { withSymbol: false }))).toBe('1,500');
  });

  it('tiene notación compacta para gráficos', () => {
    expect(plain(formatMoney(123456789, 'USD', 'en-US', { compact: true }))).toBe('$1.2M');
    expect(plain(formatMoney(150000, 'USD', 'en-US', { compact: true }))).toBe('$1.5K');
  });

  it('no falla con un locale inválido', () => {
    expect(formatMoney(1250, 'PEN', 'no_es_un_locale')).toContain('12.50');
  });

  it('rechaza importes no enteros', () => {
    expect(() => formatMoney(12.5, 'PEN')).toThrow(RangeError);
    expect(() => formatMoney(Number.NaN, 'PEN')).toThrow(RangeError);
  });
});

describe('sumas seguras', () => {
  it('suma enteros', () => {
    expect(sumMoney([])).toBe(0);
    expect(sumMoney([10, 20, 30])).toBe(60);
    expect(sumMoney([10, -25])).toBe(-15);
    expect(sumMoney(new Set([1, 2, 3]))).toBe(6);
  });

  it('es exacta donde los floats fallan', () => {
    // 0.1 + 0.2 !== 0.3 en coma flotante; en céntimos sí.
    expect(sumMoney([10, 20])).toBe(30);
    expect(sumMoney(Array.from({ length: 1000 }, () => 1))).toBe(1000);
  });

  it('rechaza valores que no son importes', () => {
    expect(() => sumMoney([10, 0.5])).toThrow(RangeError);
    expect(() => sumMoney([10, Number.NaN])).toThrow(RangeError);
    expect(() => sumMoney([10, Number.POSITIVE_INFINITY])).toThrow(RangeError);
  });

  it('detecta el desbordamiento', () => {
    expect(() => sumMoney([Number.MAX_SAFE_INTEGER, 1])).toThrow(RangeError);
    expect(() => sumMoney([Number.MIN_SAFE_INTEGER, -1])).toThrow(RangeError);
  });

  it('addMoney y subtractMoney', () => {
    expect(addMoney(150, 250)).toBe(400);
    expect(subtractMoney(150, 250)).toBe(-100);
    expect(() => subtractMoney(1, 0.1)).toThrow(RangeError);
  });

  it('isMinor / assertMinor', () => {
    expect(isMinor(10)).toBe(true);
    expect(isMinor(-10)).toBe(true);
    expect(isMinor(1.5)).toBe(false);
    expect(isMinor('10')).toBe(false);
    expect(isMinor(Number.MAX_SAFE_INTEGER + 1)).toBe(false);
    expect(() => assertMinor(1.5)).toThrow(RangeError);
    expect(() => assertMinor(2)).not.toThrow();
  });
});

describe('divRoundHalfEven (redondeo bancario)', () => {
  it.each([
    [5n, 10n, 0n],
    [15n, 10n, 2n],
    [25n, 10n, 2n],
    [35n, 10n, 4n],
    [14n, 10n, 1n],
    [16n, 10n, 2n],
    [24n, 10n, 2n],
    [26n, 10n, 3n],
    [10n, 10n, 1n],
    [0n, 10n, 0n],
  ])('%s / %s → %s', (numerator, denominator, expected) => {
    expect(divRoundHalfEven(numerator, denominator)).toBe(expected);
  });

  it('es simétrico para negativos', () => {
    expect(divRoundHalfEven(-5n, 10n)).toBe(0n);
    expect(divRoundHalfEven(-15n, 10n)).toBe(-2n);
    expect(divRoundHalfEven(-25n, 10n)).toBe(-2n);
    expect(divRoundHalfEven(-26n, 10n)).toBe(-3n);
    expect(divRoundHalfEven(15n, -10n)).toBe(-2n);
    expect(divRoundHalfEven(-15n, -10n)).toBe(2n);
  });

  it('rechaza dividir entre cero', () => {
    expect(() => divRoundHalfEven(1n, 0n)).toThrow(RangeError);
  });
});

describe('mulDiv / percentOf / ratioPct', () => {
  it('mulDiv multiplica y divide con un solo redondeo', () => {
    expect(mulDiv(1000, 1n, 3n)).toBe(333);
    expect(mulDiv(2000, 1n, 3n)).toBe(667);
    expect(mulDiv(5, 1n, 2n)).toBe(2);
    expect(mulDiv(15, 1n, 2n)).toBe(8);
    expect(mulDiv(-15, 1n, 2n)).toBe(-8);
  });

  it('mulDiv detecta el desbordamiento', () => {
    expect(() => mulDiv(Number.MAX_SAFE_INTEGER, 2n, 1n)).toThrow(RangeError);
  });

  it('percentOf calcula porcentajes de importes', () => {
    expect(percentOf(10000, 12.5)).toBe(1250);
    expect(percentOf(10000, 0)).toBe(0);
    expect(percentOf(999, 10)).toBe(100); // 99.9 → 100
    expect(percentOf(5, 50)).toBe(2); // 2.5 → 2 (par)
    expect(percentOf(15, 50)).toBe(8); // 7.5 → 8 (par)
    expect(percentOf(-10000, 18)).toBe(-1800);
    expect(() => percentOf(100, Number.NaN)).toThrow(RangeError);
  });

  it('ratioPct devuelve la proporción con dos decimales', () => {
    expect(ratioPct(50, 200)).toBe(25);
    expect(ratioPct(1, 3)).toBe(33.33);
    expect(ratioPct(2, 3)).toBe(66.67);
    expect(ratioPct(300, 200)).toBe(150);
    expect(ratioPct(-50, 200)).toBe(-25);
    expect(ratioPct(0, 200)).toBe(0);
    expect(ratioPct(10, 0)).toBeNull();
  });
});

describe('tipos de cambio', () => {
  it('parseRate lee decimales con coma o punto, escalados ×10^8', () => {
    expect(parseRate('3.75')).toBe(375000000n);
    expect(parseRate('3,75')).toBe(375000000n);
    expect(parseRate(' 1 ')).toBe(100000000n);
    expect(parseRate('.5')).toBe(50000000n);
    expect(parseRate('4.')).toBe(400000000n);
    expect(parseRate('0.00000001')).toBe(1n);
  });

  it('parseRate rechaza lo que no es un decimal positivo', () => {
    for (const text of ['', '0', '0.0', '-1', 'abc', '1.2.3', '1e3', '0.000000001', '3,7,5', '+2']) {
      expect(parseRate(text)).toBeNull();
    }
  });

  it('normalizeRate devuelve la forma canónica', () => {
    expect(normalizeRate('3,750')).toBe('3.75');
    expect(normalizeRate('04.00')).toBe('4');
    expect(normalizeRate('.5')).toBe('0.5');
    expect(normalizeRate('0.00000001')).toBe('0.00000001');
    expect(normalizeRate('x')).toBeNull();
  });

  it('isValidRate', () => {
    expect(isValidRate('3.75')).toBe(true);
    expect(isValidRate('0')).toBe(false);
  });
});

describe('convert', () => {
  const context: RateContext = {
    baseCurrency: 'PEN',
    exchangeRates: { USD: '3.75', EUR: '4.1', JPY: '0.025', KWD: '12.2' },
  };

  it('no toca el importe si la moneda es la misma', () => {
    expect(convert(12345, 'USD', 'USD', context)).toBe(12345);
    expect(convert(12345, 'XXX', 'XXX', context)).toBe(12345);
  });

  it('convierte a la moneda base', () => {
    expect(convert(10000, 'USD', 'PEN', context)).toBe(37500);
    expect(convertToBase(10000, 'USD', context)).toBe(37500);
    expect(convertToBase(10000, 'PEN', context)).toBe(10000);
    expect(convertToBase(-10000, 'USD', context)).toBe(-37500);
    expect(convertToBase(0, 'USD', context)).toBe(0);
  });

  it('convierte desde la moneda base', () => {
    expect(convert(37500, 'PEN', 'USD', context)).toBe(10000);
    expect(convert(100, 'PEN', 'USD', context)).toBe(27); // 26.666… → 27
  });

  it('convierte entre dos monedas pasando por la base', () => {
    // 100 USD = 375 PEN = 91.4634… EUR
    expect(convert(10000, 'USD', 'EUR', context)).toBe(9146);
  });

  it('tiene en cuenta monedas con distinto número de decimales', () => {
    expect(convert(1000, 'JPY', 'PEN', context)).toBe(2500); // ¥1000 × 0.025 = S/ 25.00
    expect(convert(2500, 'PEN', 'JPY', context)).toBe(1000);
    expect(convert(1000, 'KWD', 'PEN', context)).toBe(1220); // 1.000 KWD = S/ 12.20
    expect(convert(10000, 'USD', 'JPY', context)).toBe(15000); // 375 PEN / 0.025
  });

  it('redondea al par una sola vez, al final', () => {
    const half: RateContext = { baseCurrency: 'PEN', exchangeRates: { USD: '0.5', EUR: '1.5' } };
    expect(convertToBase(1, 'USD', half)).toBe(0); // 0.5 → 0
    expect(convertToBase(3, 'USD', half)).toBe(2); // 1.5 → 2
    expect(convertToBase(5, 'USD', half)).toBe(2); // 2.5 → 2
    expect(convertToBase(1, 'EUR', half)).toBe(2); // 1.5 → 2
    expect(convertToBase(3, 'EUR', half)).toBe(4); // 4.5 → 4
    expect(convertToBase(-3, 'USD', half)).toBe(-2);
    expect(convertToBase(-5, 'USD', half)).toBe(-2);
  });

  it('es exacta con tipos de cambio que los floats no representan', () => {
    const tricky: RateContext = { baseCurrency: 'PEN', exchangeRates: { USD: '3.7' } };
    // En floats, 1.15 * 3.7 = 4.255000000000001 y se redondearía hacia arriba.
    expect(convertToBase(115, 'USD', tricky)).toBe(426); // 425.5 → 426 (par)
    expect(convertToBase(105, 'USD', tricky)).toBe(388); // 388.5 → 388 (par)
  });

  it('devuelve null si falta un tipo de cambio o es inválido', () => {
    expect(convert(100, 'GBP', 'PEN', context)).toBeNull();
    expect(convert(100, 'PEN', 'GBP', context)).toBeNull();
    expect(convert(100, 'USD', 'GBP', context)).toBeNull();
    const broken: RateContext = { baseCurrency: 'PEN', exchangeRates: { USD: 'abc', EUR: '0' } };
    expect(convertToBase(100, 'USD', broken)).toBeNull();
    expect(convertToBase(100, 'EUR', broken)).toBeNull();
  });

  it('ignora una entrada de la moneda base en el mapa (la base siempre vale 1)', () => {
    const odd: RateContext = { baseCurrency: 'PEN', exchangeRates: { PEN: '2', USD: '4' } };
    expect(convertToBase(100, 'PEN', odd)).toBe(100);
    expect(convert(100, 'USD', 'PEN', odd)).toBe(400);
  });

  it('hasRate indica si una moneda es convertible', () => {
    expect(hasRate('PEN', context)).toBe(true);
    expect(hasRate('USD', context)).toBe(true);
    expect(hasRate('GBP', context)).toBe(false);
  });

  it('rechaza importes no enteros y detecta desbordamientos', () => {
    expect(() => convert(1.5, 'USD', 'PEN', context)).toThrow(RangeError);
    const huge: RateContext = { baseCurrency: 'PEN', exchangeRates: { USD: '99999999' } };
    expect(() => convertToBase(Number.MAX_SAFE_INTEGER, 'USD', huge)).toThrow(RangeError);
  });
});

describe('parseMoney con el separador decimal de quien teclea', () => {
  it('un dígito de más tras el separador decimal es un error, no miles', () => {
    const dot = { decimalSeparator: '.' } as const;
    expect(parseMoney('1.23', 'PEN', dot)).toBe(123);
    expect(parseMoney('1.234', 'PEN', dot)).toBeNull();
    expect(parseMoney('12.345', 'PEN', dot)).toBeNull();
    expect(parseMoney('1.000', 'PEN', dot)).toBeNull();
    // El otro separador sigue agrupando miles, y con ambos no hay ambigüedad.
    expect(parseMoney('1,234', 'PEN', dot)).toBe(123400);
    expect(parseMoney('1,234.56', 'PEN', dot)).toBe(123456);
    expect(parseMoney('1.234.567', 'PEN', dot)).toBe(123456700);

    const comma = { decimalSeparator: ',' } as const;
    expect(parseMoney('1,234', 'EUR', comma)).toBeNull();
    expect(parseMoney('1.234', 'EUR', comma)).toBe(123400);
    expect(parseMoney('1,23', 'EUR', comma)).toBe(123);
    // Monedas sin decimales: el agrupador sigue valiendo.
    expect(parseMoney('1,234', 'JPY', dot)).toBe(1234);
  });

  it('sin la opción (CSV, extractos) se mantiene la regla general', () => {
    expect(parseMoney('1,234')).toBe(123400);
    expect(parseMoney('1.234')).toBe(123400);
  });

  it('formatNumber no lanza con un locale inválido', () => {
    expect(formatNumber(1234.5, 'es-PE', { maximumFractionDigits: 0 })).toBe('1,235');
    expect(formatNumber(1234, 'zz_bad!!')).toBe('1,234');
    expect(formatNumber(12.5, 'zz_bad!!', { maximumFractionDigits: 4 })).toBe('12.5');
  });

  it('localeDecimalSeparator sigue al formato regional y no lanza', () => {
    expect(localeDecimalSeparator('es-PE')).toBe('.');
    expect(localeDecimalSeparator('en-US')).toBe('.');
    expect(localeDecimalSeparator('es-ES')).toBe(',');
    expect(localeDecimalSeparator('zz_bad!!')).toBe('.');
  });
});

describe('impliedRate', () => {
  it('deduce el tipo de cambio de una transferencia entre monedas', () => {
    expect(impliedRate(10000, 'USD', 37500, 'PEN')).toBe('3.75');
    expect(impliedRate(37500, 'PEN', 10000, 'USD')).toBe('0.26666667');
    expect(impliedRate(10000, 'USD', 15000, 'JPY')).toBe('150');
    expect(impliedRate(100, 'USD', 100, 'USD')).toBe('1');
  });

  it('devuelve null con importes no positivos', () => {
    expect(impliedRate(0, 'USD', 100, 'PEN')).toBeNull();
    expect(impliedRate(100, 'USD', 0, 'PEN')).toBeNull();
    expect(impliedRate(-100, 'USD', 100, 'PEN')).toBeNull();
  });
});
