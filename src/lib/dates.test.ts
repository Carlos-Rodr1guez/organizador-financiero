import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  addMonthsToMonth,
  addYears,
  assertRange,
  bucketStart,
  currentMonth,
  dateInMonth,
  daysInMonth,
  daysInRange,
  diffInDays,
  diffInMonths,
  formatDate,
  formatMonth,
  isFullMonthsRange,
  isValidISODate,
  isValidYearMonth,
  isWithinRange,
  monthOf,
  monthRange,
  monthsInRange,
  nextDayOfMonth,
  nextMonth,
  nextRecurrenceAfter,
  parseISODate,
  PERIOD_PRESET_LABELS,
  PERIOD_PRESETS,
  periodRange,
  previousDayOfMonth,
  previousMonth,
  previousPeriod,
  rangeLengthInDays,
  recurrenceDate,
  samePeriodLastYear,
  splitRange,
  todayISO,
  toISODate,
  weekRange,
  yearRange,
} from './dates';

describe('validación', () => {
  it('isValidISODate acepta solo fechas reales YYYY-MM-DD', () => {
    expect(isValidISODate('2026-03-05')).toBe(true);
    expect(isValidISODate('2024-02-29')).toBe(true);
    expect(isValidISODate('2026-02-29')).toBe(false);
    expect(isValidISODate('2026-13-01')).toBe(false);
    expect(isValidISODate('2026-00-10')).toBe(false);
    expect(isValidISODate('2026-04-31')).toBe(false);
    expect(isValidISODate('2026-04-00')).toBe(false);
    expect(isValidISODate('2026-3-5')).toBe(false);
    expect(isValidISODate('05/03/2026')).toBe(false);
    expect(isValidISODate('2026-03-05T00:00:00Z')).toBe(false);
    expect(isValidISODate('')).toBe(false);
    expect(isValidISODate(null)).toBe(false);
    expect(isValidISODate(20260305)).toBe(false);
  });

  it('isValidYearMonth acepta solo YYYY-MM', () => {
    expect(isValidYearMonth('2026-03')).toBe(true);
    expect(isValidYearMonth('2026-12')).toBe(true);
    expect(isValidYearMonth('2026-13')).toBe(false);
    expect(isValidYearMonth('2026-00')).toBe(false);
    expect(isValidYearMonth('2026-3')).toBe(false);
    expect(isValidYearMonth('2026-03-01')).toBe(false);
    expect(isValidYearMonth(undefined)).toBe(false);
  });
});

describe('hoy y conversión con Date', () => {
  it('toISODate usa el día LOCAL, no el UTC', () => {
    expect(toISODate(new Date(2026, 0, 5, 0, 0, 0))).toBe('2026-01-05');
    expect(toISODate(new Date(2026, 0, 5, 23, 59, 59))).toBe('2026-01-05');
    expect(toISODate(new Date(2026, 11, 31, 23, 59, 59))).toBe('2026-12-31');
  });

  it('todayISO y currentMonth aceptan un reloj inyectado', () => {
    const now = new Date(2026, 2, 9, 22, 30);
    expect(todayISO(now)).toBe('2026-03-09');
    expect(currentMonth(now)).toBe('2026-03');
    expect(isValidISODate(todayISO())).toBe(true);
  });

  it('parseISODate devuelve la medianoche local y es inversa de toISODate', () => {
    const date = parseISODate('2026-03-09');
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(2);
    expect(date.getDate()).toBe(9);
    expect(date.getHours()).toBe(0);
    expect(toISODate(parseISODate('2024-02-29'))).toBe('2024-02-29');
  });

  it('parseISODate rechaza fechas inválidas', () => {
    expect(() => parseISODate('2026-02-30')).toThrow(RangeError);
    expect(() => parseISODate('ayer')).toThrow(RangeError);
  });
});

describe('aritmética de días, meses y años', () => {
  it('addDays cruza meses, años y bisiestos', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2026-03-09', 0)).toBe('2026-03-09');
    expect(addDays('2026-01-01', 365)).toBe('2027-01-01');
  });

  it('addDays no se ve afectado por cambios de hora', () => {
    // Fechas alrededor de cambios de horario de verano en varias zonas.
    expect(addDays('2026-03-07', 1)).toBe('2026-03-08');
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09');
    expect(addDays('2026-10-24', 1)).toBe('2026-10-25');
    expect(addDays('2026-10-25', 1)).toBe('2026-10-26');
    expect(diffInDays('2026-03-01', '2026-04-01')).toBe(31);
    expect(diffInDays('2026-10-01', '2026-11-01')).toBe(31);
  });

  it('addMonths recorta al último día del mes destino', () => {
    expect(addMonths('2026-01-15', 1)).toBe('2026-02-15');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2026-03-31', 1)).toBe('2026-04-30');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28');
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15');
    expect(addMonths('2026-01-15', -13)).toBe('2024-12-15');
    expect(addMonths('2026-05-10', 0)).toBe('2026-05-10');
    expect(addMonths('2026-05-10', 24)).toBe('2028-05-10');
  });

  it('addYears trata el 29 de febrero', () => {
    expect(addYears('2024-02-29', 1)).toBe('2025-02-28');
    expect(addYears('2024-02-29', 4)).toBe('2028-02-29');
    expect(addYears('2026-06-15', -1)).toBe('2025-06-15');
  });

  it('diffInDays', () => {
    expect(diffInDays('2026-03-01', '2026-03-01')).toBe(0);
    expect(diffInDays('2026-03-01', '2026-03-10')).toBe(9);
    expect(diffInDays('2026-03-10', '2026-03-01')).toBe(-9);
    expect(diffInDays('2024-01-01', '2025-01-01')).toBe(366);
    expect(diffInDays('2025-01-01', '2026-01-01')).toBe(365);
  });

  it('diffInMonths cuenta meses completos', () => {
    expect(diffInMonths('2026-01-01', '2026-01-31')).toBe(0);
    expect(diffInMonths('2026-01-15', '2026-02-14')).toBe(0);
    expect(diffInMonths('2026-01-15', '2026-02-15')).toBe(1);
    expect(diffInMonths('2026-01-31', '2026-02-28')).toBe(1);
    expect(diffInMonths('2026-01-31', '2026-03-30')).toBe(1);
    expect(diffInMonths('2026-01-31', '2026-03-31')).toBe(2);
    expect(diffInMonths('2026-01-15', '2027-01-15')).toBe(12);
    expect(diffInMonths('2026-02-15', '2026-01-15')).toBe(-1);
    expect(diffInMonths('2026-03-09', '2026-03-09')).toBe(0);
  });
});

describe('meses', () => {
  it('monthOf', () => {
    expect(monthOf('2026-03-09')).toBe('2026-03');
    expect(monthOf('2026-12-31')).toBe('2026-12');
    expect(() => monthOf('2026-13-01')).toThrow(RangeError);
  });

  it('daysInMonth', () => {
    expect(daysInMonth('2026-01')).toBe(31);
    expect(daysInMonth('2026-02')).toBe(28);
    expect(daysInMonth('2024-02')).toBe(29);
    expect(daysInMonth('2026-04')).toBe(30);
    expect(daysInMonth('2100-02')).toBe(28);
    expect(daysInMonth('2000-02')).toBe(29);
    expect(() => daysInMonth('2026-13')).toThrow(RangeError);
  });

  it('addMonthsToMonth, previousMonth y nextMonth cruzan años', () => {
    expect(addMonthsToMonth('2026-03', 1)).toBe('2026-04');
    expect(addMonthsToMonth('2026-12', 1)).toBe('2027-01');
    expect(addMonthsToMonth('2026-01', -1)).toBe('2025-12');
    expect(addMonthsToMonth('2026-03', -15)).toBe('2024-12');
    expect(addMonthsToMonth('2026-03', 0)).toBe('2026-03');
    expect(previousMonth('2026-01')).toBe('2025-12');
    expect(nextMonth('2026-12')).toBe('2027-01');
    expect(() => addMonthsToMonth('marzo', 1)).toThrow(RangeError);
  });

  it('monthRange y yearRange', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthRange('2024-02')).toEqual({ from: '2024-02-01', to: '2024-02-29' });
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(yearRange(2026)).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });

  it('weekRange va de lunes a domingo', () => {
    // 2026-03-09 es lunes.
    expect(parseISODate('2026-03-09').getDay()).toBe(1);
    expect(weekRange('2026-03-09')).toEqual({ from: '2026-03-09', to: '2026-03-15' });
    expect(weekRange('2026-03-11')).toEqual({ from: '2026-03-09', to: '2026-03-15' });
    expect(weekRange('2026-03-15')).toEqual({ from: '2026-03-09', to: '2026-03-15' });
    expect(weekRange('2026-03-16')).toEqual({ from: '2026-03-16', to: '2026-03-22' });
    expect(weekRange('2026-01-01')).toEqual({ from: '2025-12-29', to: '2026-01-04' });
    expect(weekRange('1969-12-31')).toEqual({ from: '1969-12-29', to: '1970-01-04' });
  });

  it('dateInMonth recorta el día a la longitud del mes', () => {
    expect(dateInMonth('2026-03', 15)).toBe('2026-03-15');
    expect(dateInMonth('2026-04', 31)).toBe('2026-04-30');
    expect(dateInMonth('2026-02', 30)).toBe('2026-02-28');
    expect(dateInMonth('2024-02', 30)).toBe('2024-02-29');
    expect(() => dateInMonth('2026-03', 0)).toThrow(RangeError);
    expect(() => dateInMonth('2026-03', 32)).toThrow(RangeError);
    expect(() => dateInMonth('2026-03', 1.5)).toThrow(RangeError);
  });

  it('nextDayOfMonth devuelve el próximo cierre o vencimiento', () => {
    expect(nextDayOfMonth(15, '2026-03-09')).toBe('2026-03-15');
    expect(nextDayOfMonth(15, '2026-03-15')).toBe('2026-03-15');
    expect(nextDayOfMonth(15, '2026-03-16')).toBe('2026-04-15');
    expect(nextDayOfMonth(5, '2026-12-20')).toBe('2027-01-05');
    expect(nextDayOfMonth(31, '2026-02-10')).toBe('2026-02-28');
    expect(nextDayOfMonth(31, '2026-04-30')).toBe('2026-04-30');
    expect(nextDayOfMonth(30, '2026-01-31')).toBe('2026-02-28');
  });

  it('previousDayOfMonth devuelve el último cierre', () => {
    expect(previousDayOfMonth(15, '2026-03-20')).toBe('2026-03-15');
    expect(previousDayOfMonth(15, '2026-03-15')).toBe('2026-03-15');
    expect(previousDayOfMonth(15, '2026-03-09')).toBe('2026-02-15');
    expect(previousDayOfMonth(25, '2026-01-10')).toBe('2025-12-25');
    expect(previousDayOfMonth(31, '2026-03-15')).toBe('2026-02-28');
  });
});

describe('rangos', () => {
  it('assertRange valida fechas y orden', () => {
    const range = { from: '2026-03-01', to: '2026-03-31' };
    expect(assertRange(range)).toBe(range);
    expect(assertRange({ from: '2026-03-09', to: '2026-03-09' })).toBeTruthy();
    expect(() => assertRange({ from: '2026-03-31', to: '2026-03-01' })).toThrow(RangeError);
    expect(() => assertRange({ from: '2026-02-30', to: '2026-03-01' })).toThrow(RangeError);
  });

  it('isWithinRange incluye los extremos', () => {
    const range = { from: '2026-03-01', to: '2026-03-31' };
    expect(isWithinRange('2026-03-01', range)).toBe(true);
    expect(isWithinRange('2026-03-31', range)).toBe(true);
    expect(isWithinRange('2026-03-15', range)).toBe(true);
    expect(isWithinRange('2026-02-28', range)).toBe(false);
    expect(isWithinRange('2026-04-01', range)).toBe(false);
  });

  it('rangeLengthInDays cuenta ambos extremos', () => {
    expect(rangeLengthInDays({ from: '2026-03-09', to: '2026-03-09' })).toBe(1);
    expect(rangeLengthInDays({ from: '2026-03-01', to: '2026-03-31' })).toBe(31);
    expect(rangeLengthInDays(yearRange(2024))).toBe(366);
  });

  it('isFullMonthsRange', () => {
    expect(isFullMonthsRange({ from: '2026-03-01', to: '2026-03-31' })).toBe(true);
    expect(isFullMonthsRange({ from: '2026-01-01', to: '2026-03-31' })).toBe(true);
    expect(isFullMonthsRange({ from: '2026-02-01', to: '2026-02-28' })).toBe(true);
    expect(isFullMonthsRange({ from: '2026-03-01', to: '2026-03-30' })).toBe(false);
    expect(isFullMonthsRange({ from: '2026-03-02', to: '2026-03-31' })).toBe(false);
  });

  it('monthsInRange lista los meses tocados', () => {
    expect(monthsInRange({ from: '2026-03-09', to: '2026-03-20' })).toEqual(['2026-03']);
    expect(monthsInRange({ from: '2025-11-15', to: '2026-02-01' })).toEqual([
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
    expect(monthsInRange(yearRange(2026))).toHaveLength(12);
  });

  it('daysInRange lista todos los días', () => {
    expect(daysInRange({ from: '2026-02-27', to: '2026-03-02' })).toEqual([
      '2026-02-27',
      '2026-02-28',
      '2026-03-01',
      '2026-03-02',
    ]);
    expect(daysInRange({ from: '2026-03-09', to: '2026-03-09' })).toEqual(['2026-03-09']);
  });

  it('bucketStart devuelve el inicio del día, semana o mes', () => {
    expect(bucketStart('2026-03-11', 'day')).toBe('2026-03-11');
    expect(bucketStart('2026-03-11', 'week')).toBe('2026-03-09');
    expect(bucketStart('2026-03-11', 'month')).toBe('2026-03-01');
    expect(() => bucketStart('2026-02-30', 'day')).toThrow(RangeError);
  });

  it('splitRange parte el rango sin huecos ni solapes', () => {
    expect(splitRange({ from: '2026-03-30', to: '2026-04-01' }, 'day')).toEqual([
      { from: '2026-03-30', to: '2026-03-30' },
      { from: '2026-03-31', to: '2026-03-31' },
      { from: '2026-04-01', to: '2026-04-01' },
    ]);
    // 2026-03-11 es miércoles: la primera y la última semana quedan recortadas.
    expect(splitRange({ from: '2026-03-11', to: '2026-03-24' }, 'week')).toEqual([
      { from: '2026-03-11', to: '2026-03-15' },
      { from: '2026-03-16', to: '2026-03-22' },
      { from: '2026-03-23', to: '2026-03-24' },
    ]);
    expect(splitRange({ from: '2026-01-15', to: '2026-03-10' }, 'month')).toEqual([
      { from: '2026-01-15', to: '2026-01-31' },
      { from: '2026-02-01', to: '2026-02-28' },
      { from: '2026-03-01', to: '2026-03-10' },
    ]);
    const buckets = splitRange(yearRange(2026), 'week');
    const total = buckets.reduce((days, bucket) => days + rangeLengthInDays(bucket), 0);
    expect(total).toBe(365);
  });
});

describe('periodos', () => {
  const today = '2026-03-09';

  it('periodRange resuelve cada periodo predefinido', () => {
    expect(periodRange('this_month', today)).toEqual({ from: '2026-03-01', to: '2026-03-31' });
    expect(periodRange('last_month', today)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(periodRange('last_3_months', today)).toEqual({ from: '2026-01-01', to: '2026-03-31' });
    expect(periodRange('last_6_months', today)).toEqual({ from: '2025-10-01', to: '2026-03-31' });
    expect(periodRange('last_12_months', today)).toEqual({ from: '2025-04-01', to: '2026-03-31' });
    expect(periodRange('this_year', today)).toEqual({ from: '2026-01-01', to: '2026-12-31' });
    expect(periodRange('last_year', today)).toEqual({ from: '2025-01-01', to: '2025-12-31' });
    expect(periodRange('last_30_days', today)).toEqual({ from: '2026-02-08', to: '2026-03-09' });
  });

  it('periodRange cruza el cambio de año', () => {
    expect(periodRange('last_month', '2026-01-15')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(periodRange('last_3_months', '2026-01-15')).toEqual({ from: '2025-11-01', to: '2026-01-31' });
  });

  it('periodRange usa hoy por defecto', () => {
    expect(periodRange('this_month')).toEqual(monthRange(currentMonth()));
    expect(rangeLengthInDays(periodRange('last_30_days'))).toBe(30);
  });

  it('cada periodo predefinido tiene etiqueta en español', () => {
    for (const preset of PERIOD_PRESETS) {
      expect(PERIOD_PRESET_LABELS[preset]).toMatch(/\S/);
    }
  });

  it('previousPeriod con meses completos devuelve los meses anteriores', () => {
    expect(previousPeriod({ from: '2026-03-01', to: '2026-03-31' })).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
    });
    expect(previousPeriod({ from: '2026-01-01', to: '2026-03-31' })).toEqual({
      from: '2025-10-01',
      to: '2025-12-31',
    });
    expect(previousPeriod(yearRange(2026))).toEqual(yearRange(2025));
    expect(previousPeriod({ from: '2026-01-01', to: '2026-01-31' })).toEqual({
      from: '2025-12-01',
      to: '2025-12-31',
    });
  });

  it('previousPeriod con un rango cualquiera devuelve los mismos días justo antes', () => {
    expect(previousPeriod({ from: '2026-03-10', to: '2026-03-16' })).toEqual({
      from: '2026-03-03',
      to: '2026-03-09',
    });
    expect(previousPeriod({ from: '2026-03-09', to: '2026-03-09' })).toEqual({
      from: '2026-03-08',
      to: '2026-03-08',
    });
    const last30 = periodRange('last_30_days', today);
    const before = previousPeriod(last30);
    expect(rangeLengthInDays(before)).toBe(30);
    expect(addDays(before.to, 1)).toBe(last30.from);
  });

  it('previousPeriod rechaza rangos invertidos', () => {
    expect(() => previousPeriod({ from: '2026-03-31', to: '2026-03-01' })).toThrow(RangeError);
  });

  it('samePeriodLastYear', () => {
    expect(samePeriodLastYear({ from: '2024-02-01', to: '2024-02-29' })).toEqual({
      from: '2023-02-01',
      to: '2023-02-28',
    });
    expect(samePeriodLastYear({ from: '2026-03-10', to: '2026-03-16' })).toEqual({
      from: '2025-03-10',
      to: '2025-03-16',
    });
    expect(samePeriodLastYear(yearRange(2026))).toEqual(yearRange(2025));
  });
});

describe('recurrencias', () => {
  it('recurrenceDate calcula cada ocurrencia desde el ancla', () => {
    expect(recurrenceDate('2026-01-05', 'weekly', 1, 0)).toBe('2026-01-05');
    expect(recurrenceDate('2026-01-05', 'weekly', 1, 3)).toBe('2026-01-26');
    expect(recurrenceDate('2026-01-05', 'weekly', 2, 2)).toBe('2026-02-02');
    expect(recurrenceDate('2026-01-05', 'biweekly', 1, 2)).toBe('2026-02-02');
    expect(recurrenceDate('2026-01-15', 'monthly', 1, 2)).toBe('2026-03-15');
    expect(recurrenceDate('2026-01-15', 'monthly', 3, 2)).toBe('2026-07-15');
    expect(recurrenceDate('2026-01-15', 'yearly', 1, 2)).toBe('2028-01-15');
  });

  it('una regla mensual del día 31 no se desplaza tras un mes corto', () => {
    const dates = [0, 1, 2, 3, 4].map((index) => recurrenceDate('2026-01-31', 'monthly', 1, index));
    expect(dates).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
    expect(recurrenceDate('2024-02-29', 'yearly', 1, 1)).toBe('2025-02-28');
    expect(recurrenceDate('2024-02-29', 'yearly', 1, 4)).toBe('2028-02-29');
  });

  it('recurrenceDate valida intervalo e índice', () => {
    expect(() => recurrenceDate('2026-01-05', 'weekly', 0, 1)).toThrow(RangeError);
    expect(() => recurrenceDate('2026-01-05', 'weekly', 1.5, 1)).toThrow(RangeError);
    expect(() => recurrenceDate('2026-01-05', 'weekly', 1, -1)).toThrow(RangeError);
  });

  it('nextRecurrenceAfter devuelve la primera ocurrencia posterior', () => {
    expect(nextRecurrenceAfter('2026-01-05', 'weekly', 1, '2025-12-01')).toBe('2026-01-05');
    expect(nextRecurrenceAfter('2026-01-05', 'weekly', 1, '2026-01-04')).toBe('2026-01-05');
    expect(nextRecurrenceAfter('2026-01-05', 'weekly', 1, '2026-01-05')).toBe('2026-01-12');
    expect(nextRecurrenceAfter('2026-01-05', 'weekly', 1, '2026-01-11')).toBe('2026-01-12');
    expect(nextRecurrenceAfter('2026-01-05', 'biweekly', 1, '2026-01-12')).toBe('2026-01-19');
    expect(nextRecurrenceAfter('2026-01-05', 'weekly', 3, '2026-01-06')).toBe('2026-01-26');
    expect(nextRecurrenceAfter('2026-01-31', 'monthly', 1, '2026-01-31')).toBe('2026-02-28');
    expect(nextRecurrenceAfter('2026-01-31', 'monthly', 1, '2026-02-28')).toBe('2026-03-31');
    expect(nextRecurrenceAfter('2026-01-31', 'monthly', 1, '2026-03-30')).toBe('2026-03-31');
    expect(nextRecurrenceAfter('2026-01-15', 'monthly', 2, '2026-02-01')).toBe('2026-03-15');
    expect(nextRecurrenceAfter('2026-01-15', 'yearly', 1, '2026-06-01')).toBe('2027-01-15');
    expect(nextRecurrenceAfter('2024-02-29', 'yearly', 1, '2025-02-28')).toBe('2026-02-28');
  });

  it('nextRecurrenceAfter coincide con recorrer las ocurrencias una a una', () => {
    const cases = [
      { start: '2026-01-31', frequency: 'monthly', interval: 1 },
      { start: '2026-01-30', frequency: 'monthly', interval: 2 },
      { start: '2026-01-07', frequency: 'weekly', interval: 2 },
      { start: '2026-01-07', frequency: 'biweekly', interval: 1 },
      { start: '2024-02-29', frequency: 'yearly', interval: 1 },
    ] as const;
    for (const { start, frequency, interval } of cases) {
      for (let offset = -5; offset < 800; offset += 7) {
        const after = addDays(start, offset);
        let index = 0;
        while (recurrenceDate(start, frequency, interval, index) <= after) index += 1;
        expect(nextRecurrenceAfter(start, frequency, interval, after)).toBe(
          recurrenceDate(start, frequency, interval, index),
        );
      }
    }
  });
});

describe('formato', () => {
  const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

  it('formatDate en español', () => {
    expect(formatDate('2026-03-05', 'es-PE', 'short')).toBe('05/03/2026');
    expect(plain(formatDate('2026-03-05', 'es-PE', 'medium'))).toMatch(/^5 mar\.? 2026$/);
    expect(plain(formatDate('2026-03-05', 'es-PE', 'long'))).toBe('jueves, 5 de marzo de 2026');
    expect(plain(formatDate('2026-03-05', 'es-PE'))).toMatch(/^5 mar\.? 2026$/);
  });

  it('formatMonth en español', () => {
    expect(plain(formatMonth('2026-03', 'es-PE'))).toBe('marzo de 2026');
    expect(plain(formatMonth('2026-03', 'es-PE', 'short'))).toMatch(/^mar\.? 2026$/);
    expect(plain(formatMonth('2026-12', 'es-PE'))).toBe('diciembre de 2026');
  });

  it('no falla con un locale inválido', () => {
    expect(formatDate('2026-03-05', 'no_es_un_locale', 'short')).toBe('05/03/2026');
  });

  it('rechaza fechas y meses inválidos', () => {
    expect(() => formatDate('2026-02-30')).toThrow(RangeError);
    expect(() => formatMonth('2026-13')).toThrow(RangeError);
  });
});
