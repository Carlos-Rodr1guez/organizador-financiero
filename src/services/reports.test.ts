import { resetDatabase } from '@/db/db';
import { archiveAccount, getNetWorth } from './accounts';
import { deleteCategory } from './categories';
import {
  comparePeriods,
  getCashFlow,
  getCategoryBreakdown,
  getMonthlySeries,
  getNetWorthSeries,
  getPeriodSummary,
} from './reports';
import { setExchangeRate } from './settings';
import { expectCode, FOOD, makeAccount, RENT, SALARY } from './testkit';
import { createTransaction, createTransfer } from './transactions';

beforeEach(() => resetDatabase());

async function seed() {
  const pen = await makeAccount({ openingBalance: 100_000 });
  const usd = await makeAccount({ currency: 'USD', openingBalance: 10_000 });
  const card = await makeAccount({ type: 'credit_card', creditLimit: 500_000, closingDay: 25, dueDay: 10 });
  await setExchangeRate('USD', '4');
  // Enero
  await createTransaction({ type: 'income', date: '2026-01-05', amount: 500_000, accountId: pen.id, categoryId: SALARY });
  await createTransaction({ type: 'expense', date: '2026-01-10', amount: 150_000, accountId: pen.id, categoryId: RENT });
  await createTransaction({ type: 'expense', date: '2026-01-31', amount: 30_000, accountId: card.id, categoryId: FOOD });
  // Febrero (28 días)
  await createTransaction({ type: 'income', date: '2026-02-05', amount: 500_000, accountId: pen.id, categoryId: SALARY });
  await createTransaction({ type: 'expense', date: '2026-02-10', amount: 150_000, accountId: pen.id, categoryId: RENT });
  await createTransaction({ type: 'expense', date: '2026-02-14', amount: 2_500, accountId: usd.id, categoryId: FOOD });
  await createTransaction({ type: 'expense', date: '2026-02-28', amount: 4_001, accountId: pen.id });
  await createTransfer({ date: '2026-02-15', amount: 40_000, fromAccountId: pen.id, toAccountId: usd.id, toAmount: 10_000 });
  await createTransfer({ date: '2026-02-20', amount: 30_000, fromAccountId: pen.id, toAccountId: card.id });
  return { pen, usd, card };
}

const JAN = { from: '2026-01-01', to: '2026-01-31' };
const FEB = { from: '2026-02-01', to: '2026-02-28' };

describe('informes', () => {
  it('resumen del periodo: sin transferencias, en moneda base, con tasa de ahorro', async () => {
    await seed();
    expect(await getPeriodSummary({ range: FEB })).toEqual({
      range: FEB,
      currency: 'PEN',
      income: 500_000,
      expense: 150_000 + 10_000 + 4_001,
      net: 335_999,
      savingsRatePct: 67.2,
      transactionCount: 4,
      // 164 001 ÷ 28 = 5 857,18 → 5 857.
      averageDailyExpense: 5_857,
      missingRates: [],
    });
    const empty = await getPeriodSummary({ range: { from: '2025-01-01', to: '2025-01-31' } });
    expect(empty).toMatchObject({ income: 0, expense: 0, net: 0, savingsRatePct: null, transactionCount: 0, averageDailyExpense: 0 });
  });

  it('filtra por cuentas y categorías; las monedas sin tipo quedan fuera y se avisa', async () => {
    const { pen, usd } = await seed();
    expect(await getPeriodSummary({ range: FEB, accountIds: [usd.id] })).toMatchObject({ income: 0, expense: 10_000, transactionCount: 1 });
    expect(await getPeriodSummary({ range: FEB, categoryIds: [RENT] })).toMatchObject({ income: 0, expense: 150_000 });
    expect(await getPeriodSummary({ range: FEB, categoryIds: [RENT], uncategorized: true })).toMatchObject({ expense: 154_001 });
    expect(await getPeriodSummary({ range: FEB, accountIds: [pen.id], categoryIds: [FOOD] })).toMatchObject({ expense: 0 });
    const eur = await makeAccount({ currency: 'EUR' });
    await createTransaction({ type: 'expense', date: '2026-02-03', amount: 9_999, accountId: eur.id });
    expect(await getPeriodSummary({ range: FEB })).toMatchObject({ expense: 164_001, missingRates: ['EUR'], transactionCount: 4 });
    // Las cuentas archivadas siguen contando en los informes.
    await archiveAccount(usd.id);
    expect((await getPeriodSummary({ range: FEB })).expense).toBe(164_001);
  });

  it('valida los rangos', async () => {
    await expectCode(getPeriodSummary({ range: { from: '2026-02-01', to: '2026-01-01' } }), 'VALIDATION');
    await expectCode(getPeriodSummary({ range: { from: '2026-02-30', to: '2026-03-01' } }), 'VALIDATION');
    await expectCode(getMonthlySeries({ range: { from: 'x', to: 'y' } }), 'VALIDATION');
    await expectCode(getCashFlow({ range: FEB }, 'year' as 'month'), 'VALIDATION');
    await expectCode(getNetWorthSeries({ range: FEB }, 'hour' as 'day'), 'VALIDATION');
    await expectCode(comparePeriods({ from: '2026-02-10', to: '2026-02-01' }), 'VALIDATION');
  });

  it('serie mensual: un punto por mes, también los vacíos', async () => {
    await seed();
    const series = await getMonthlySeries({ range: { from: '2025-12-15', to: '2026-03-10' } });
    expect(series.points).toEqual([
      { month: '2025-12', income: 0, expense: 0, net: 0 },
      { month: '2026-01', income: 500_000, expense: 180_000, net: 320_000 },
      { month: '2026-02', income: 500_000, expense: 164_001, net: 335_999 },
      { month: '2026-03', income: 0, expense: 0, net: 0 },
    ]);
    // El rango recorta dentro del mes.
    const partial = await getMonthlySeries({ range: { from: '2026-01-06', to: '2026-01-30' } });
    expect(partial.points).toEqual([{ month: '2026-01', income: 0, expense: 150_000, net: -150_000 }]);
  });

  it('desglose por categoría con porcentajes y «Sin categoría»', async () => {
    await seed();
    const breakdown = await getCategoryBreakdown({ range: FEB });
    expect(breakdown).toMatchObject({ kind: 'expense', total: 164_001, currency: 'PEN' });
    expect(breakdown.slices.map((slice) => [slice.categoryId, slice.amount, slice.pct, slice.transactionCount])).toEqual([
      [RENT, 150_000, 91.46, 1],
      [FOOD, 10_000, 6.1, 1],
      [null, 4_001, 2.44, 1],
    ]);
    expect(breakdown.slices[2]?.name).toBe('Sin categoría');
    const income = await getCategoryBreakdown({ range: FEB }, 'income');
    expect(income.slices.map((slice) => [slice.categoryId, slice.amount, slice.pct])).toEqual([[SALARY, 500_000, 100]]);
    expect((await getCategoryBreakdown({ range: { from: '2025-01-01', to: '2025-01-02' } })).slices).toEqual([]);
    // Si la categoría se borra dejando los movimientos sin categoría, pasan a «Sin categoría».
    await deleteCategory(FOOD, { reassignTo: null });
    const after = await getCategoryBreakdown({ range: FEB });
    expect(after.slices.map((slice) => [slice.categoryId, slice.amount])).toEqual([
      [RENT, 150_000],
      [null, 14_001],
    ]);
  });

  it('flujo de caja: sin filtro las transferencias no cuentan; con filtro, solo las que cruzan', async () => {
    const { pen, usd } = await seed();
    const monthly = await getCashFlow({ range: { from: '2026-01-01', to: '2026-02-28' } });
    expect(monthly.granularity).toBe('month');
    expect(monthly.points).toEqual([
      { from: '2026-01-01', to: '2026-01-31', inflow: 500_000, outflow: 180_000, net: 320_000, cumulative: 320_000 },
      { from: '2026-02-01', to: '2026-02-28', inflow: 500_000, outflow: 164_001, net: 335_999, cumulative: 655_999 },
    ]);
    expect(monthly).toMatchObject({ totalInflow: 1_000_000, totalOutflow: 344_001 });

    const onlyUsd = await getCashFlow({ range: FEB, accountIds: [usd.id] });
    // Entra la transferencia (100 USD = 400 PEN) y sale el gasto (25 USD = 100 PEN).
    expect(onlyUsd.points).toEqual([{ from: '2026-02-01', to: '2026-02-28', inflow: 40_000, outflow: 10_000, net: 30_000, cumulative: 30_000 }]);
    const onlyPen = await getCashFlow({ range: FEB, accountIds: [pen.id] });
    expect(onlyPen.points[0]).toMatchObject({ inflow: 500_000, outflow: 154_001 + 40_000 + 30_000 });
    // Las dos puntas dentro del filtro: la transferencia es interna.
    const both = await getCashFlow({ range: FEB, accountIds: [pen.id, usd.id] });
    expect(both.points[0]).toMatchObject({ inflow: 500_000, outflow: 164_001 + 30_000 });
  });

  it('flujo de caja diario y semanal cubren el rango sin huecos', async () => {
    await seed();
    const daily = await getCashFlow({ range: { from: '2026-02-27', to: '2026-03-02' } }, 'day');
    expect(daily.points.map((point) => [point.from, point.to, point.outflow, point.cumulative])).toEqual([
      ['2026-02-27', '2026-02-27', 0, 0],
      ['2026-02-28', '2026-02-28', 4_001, -4_001],
      ['2026-03-01', '2026-03-01', 0, -4_001],
      ['2026-03-02', '2026-03-02', 0, -4_001],
    ]);
    const weekly = await getCashFlow({ range: FEB }, 'week');
    expect(weekly.points[0]?.from).toBe('2026-02-01');
    expect(weekly.points.at(-1)?.to).toBe('2026-02-28');
    for (let index = 1; index < weekly.points.length; index += 1) {
      const previous = weekly.points[index - 1];
      const current = weekly.points[index];
      expect(previous && current && previous.to < current.from).toBe(true);
    }
    expect(weekly.totalInflow).toBe(500_000);
    expect(weekly.totalOutflow).toBe(164_001);
    expect(weekly.points.at(-1)?.cumulative).toBe(335_999);
  });

  it('patrimonio en el tiempo: coincide con el patrimonio a cada fecha', async () => {
    const { pen, usd } = await seed();
    const series = await getNetWorthSeries({ range: { from: '2025-12-01', to: '2026-02-28' } });
    expect(series.points.map((point) => point.date)).toEqual(['2025-12-31', '2026-01-31', '2026-02-28']);
    // Diciembre: solo saldos iniciales (1 000 PEN + 100 USD × 4).
    expect(series.points[0]).toEqual({ date: '2025-12-31', assets: 140_000, liabilities: 0, net: 140_000 });
    // Enero: 100 000 + 500 000 − 150 000 = 450 000 PEN; 400 en USD; tarjeta −300.
    expect(series.points[1]).toEqual({ date: '2026-01-31', assets: 490_000, liabilities: 30_000, net: 460_000 });
    for (const point of series.points) {
      const snapshotAt = await getNetWorth(point.date);
      expect({ assets: snapshotAt.assets, liabilities: snapshotAt.liabilities, net: snapshotAt.net }).toEqual({
        assets: point.assets,
        liabilities: point.liabilities,
        net: point.net,
      });
    }
    // El neto de febrero = neto de enero + resultado de febrero (las transferencias no cambian el patrimonio:
    // 400 PEN salieron y entraron 100 USD = 400 PEN).
    expect(series.points[2]?.net).toBe(460_000 + 335_999);

    const filtered = await getNetWorthSeries({ range: FEB, accountIds: [usd.id] }, 'month');
    expect(filtered.points).toEqual([{ date: '2026-02-28', assets: (10_000 - 2_500 + 10_000) * 4, liabilities: 0, net: 70_000 }]);
    const daily = await getNetWorthSeries({ range: { from: '2026-02-09', to: '2026-02-10' }, accountIds: [pen.id] }, 'day');
    expect(daily.points.map((point) => point.net)).toEqual([950_000, 800_000]);
  });

  it('compara con el periodo anterior equivalente', async () => {
    await seed();
    const comparison = await comparePeriods(FEB);
    expect(comparison.previous.range).toEqual(JAN);
    expect(comparison.current.range).toEqual(FEB);
    expect(comparison.income).toEqual({ absolute: 0, pct: 0 });
    expect(comparison.expense).toEqual({ absolute: -15_999, pct: -8.89 });
    expect(comparison.net).toEqual({ absolute: 15_999, pct: 5 });
    expect(comparison.expenseByCategory.map((row) => [row.categoryId, row.current, row.previous, row.delta.absolute, row.delta.pct])).toEqual([
      [FOOD, 10_000, 30_000, -20_000, -66.67],
      [null, 4_001, 0, 4_001, null],
      [RENT, 150_000, 150_000, 0, 0],
    ]);
    // Periodo anterior explícito y filtros.
    const custom = await comparePeriods(FEB, { from: '2025-02-01', to: '2025-02-28' }, { categoryIds: [RENT] });
    expect(custom.previous).toMatchObject({ income: 0, expense: 0 });
    expect(custom.expense).toEqual({ absolute: 150_000, pct: null });
    expect(custom.expenseByCategory).toHaveLength(1);
  });
});
