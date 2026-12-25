import {
  allowsDaily,
  autoGranularity,
  comparisonRange,
  DEFAULT_STATE,
  movementsUrl,
  parseReportState,
  resolveRange,
  serializeReportState,
  type ReportState,
} from './filters';

describe('filtros de reportes en la URL', () => {
  it('sin parámetros devuelve los valores por defecto', () => {
    expect(parseReportState(new URLSearchParams())).toEqual(DEFAULT_STATE);
    expect(serializeReportState(DEFAULT_STATE).toString()).toBe('');
  });

  it('ida y vuelta conserva el estado', () => {
    const state: ReportState = {
      period: 'personalizado',
      from: '2026-01-15',
      to: '2026-03-10',
      accountIds: ['a1', 'a2'],
      categoryIds: ['default-expense-alimentacion'],
      uncategorized: true,
      compare: 'ano',
    };
    expect(parseReportState(serializeReportState(state))).toEqual(state);
  });

  it('ignora valores desconocidos y fechas fuera del modo personalizado', () => {
    const state = parseReportState(
      new URLSearchParams('periodo=nunca&desde=2026-01-01&comparar=xyz&cuentas=a,,a,b'),
    );
    expect(state.period).toBe(DEFAULT_STATE.period);
    expect(state.from).toBe('');
    expect(state.compare).toBe('anterior');
    expect(state.accountIds).toEqual(['a', 'b']);
  });
});

describe('resolveRange', () => {
  it('resuelve los atajos respecto a hoy', () => {
    expect(resolveRange({ ...DEFAULT_STATE, period: 'este-mes' }, '2026-03-15')).toEqual({
      ok: true,
      range: { from: '2026-03-01', to: '2026-03-31' },
    });
    expect(resolveRange({ ...DEFAULT_STATE, period: 'ultimos-6' }, '2026-03-15')).toEqual({
      ok: true,
      range: { from: '2025-10-01', to: '2026-03-31' },
    });
    expect(resolveRange({ ...DEFAULT_STATE, period: 'ano-pasado' }, '2026-03-15')).toEqual({
      ok: true,
      range: { from: '2025-01-01', to: '2025-12-31' },
    });
  });

  it('rechaza un periodo personalizado incompleto, inválido o invertido', () => {
    const custom = { ...DEFAULT_STATE, period: 'personalizado' as const };
    expect(resolveRange(custom)).toMatchObject({ ok: false, field: 'both' });
    expect(resolveRange({ ...custom, from: '2026-02-30', to: '2026-03-01' })).toMatchObject({
      ok: false,
      field: 'from',
    });
    expect(resolveRange({ ...custom, from: '2026-03-01' })).toMatchObject({ ok: false, field: 'to' });
    expect(resolveRange({ ...custom, from: '2026-03-02', to: '2026-03-01' })).toMatchObject({
      ok: false,
      field: 'to',
    });
    expect(resolveRange({ ...custom, from: '2026-03-01', to: '2026-03-01' })).toEqual({
      ok: true,
      range: { from: '2026-03-01', to: '2026-03-01' },
    });
  });
});

describe('ayudas de periodo', () => {
  it('elige el periodo de comparación', () => {
    const march = { from: '2026-03-01', to: '2026-03-31' };
    expect(comparisonRange(march, 'anterior')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(comparisonRange(march, 'ano')).toEqual({ from: '2025-03-01', to: '2025-03-31' });
  });

  it('adapta el intervalo al largo del rango', () => {
    expect(autoGranularity({ from: '2026-03-01', to: '2026-03-31' })).toBe('day');
    expect(autoGranularity({ from: '2026-01-01', to: '2026-03-31' })).toBe('week');
    expect(autoGranularity({ from: '2025-10-01', to: '2026-03-31' })).toBe('month');
    expect(allowsDaily({ from: '2026-01-01', to: '2026-03-31' })).toBe(true);
    expect(allowsDaily({ from: '2025-01-01', to: '2025-12-31' })).toBe(false);
  });
});

describe('movementsUrl', () => {
  const range = { from: '2026-03-01', to: '2026-03-31' };

  it('enlaza una categoría concreta con su tipo y las cuentas del filtro', () => {
    const url = movementsUrl({ range, accountIds: ['a1'], categoryId: 'c1', type: 'expense' });
    const params = new URLSearchParams(url.split('?')[1]);
    expect(url.startsWith('/movimientos?')).toBe(true);
    expect(Object.fromEntries(params)).toEqual({
      desde: '2026-03-01',
      hasta: '2026-03-31',
      tipos: 'gasto',
      cuentas: 'a1',
      categorias: 'c1',
    });
  });

  it('«sin categoría» viaja dentro de categorias, como lo lee el libro', () => {
    const params = new URLSearchParams(movementsUrl({ range, categoryId: null }).split('?')[1]);
    expect(params.get('categorias')).toBe('sin-categoria');
  });
});
