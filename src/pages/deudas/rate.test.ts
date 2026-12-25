import { monthsUntil, parseMonths, parseRatePct, rateToText } from './rate';

describe('parseRatePct', () => {
  it('acepta coma o punto decimal', () => {
    expect(parseRatePct('12,5')).toBe(12.5);
    expect(parseRatePct(' 12.5 ')).toBe(12.5);
    expect(parseRatePct('0')).toBe(0);
  });

  it('distingue vacío de no válido', () => {
    expect(parseRatePct('  ')).toBeUndefined();
    expect(parseRatePct('abc')).toBeNull();
    expect(parseRatePct('-3')).toBeNull();
    expect(parseRatePct('1001')).toBeNull();
    expect(parseRatePct('1.2.3')).toBeNull();
  });
});

describe('rateToText', () => {
  it('usa coma decimal y vacío sin tasa', () => {
    expect(rateToText(12.5)).toBe('12,5');
    expect(rateToText(undefined)).toBe('');
  });
});

describe('monthsUntil', () => {
  it('redondea hacia arriba los meses hasta el vencimiento', () => {
    expect(monthsUntil('2026-01-15', '2026-07-15')).toBe(6);
    expect(monthsUntil('2026-01-15', '2026-07-16')).toBe(7);
    expect(monthsUntil('2026-01-15', '2026-01-20')).toBe(1);
  });

  it('no aplica sin vencimiento o si ya pasó', () => {
    expect(monthsUntil('2026-01-15', undefined)).toBeNull();
    expect(monthsUntil('2026-01-15', '2026-01-15')).toBeNull();
    expect(monthsUntil('2026-01-15', '2025-12-01')).toBeNull();
  });
});

describe('parseMonths', () => {
  it('admite enteros de 1 a 600', () => {
    expect(parseMonths('12')).toBe(12);
    expect(parseMonths('600')).toBe(600);
    expect(parseMonths('0')).toBeNull();
    expect(parseMonths('601')).toBeNull();
    expect(parseMonths('1,5')).toBeNull();
    expect(parseMonths('')).toBeNull();
  });
});
