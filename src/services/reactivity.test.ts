/**
 * Los hooks envuelven los servicios de lectura con `useLiveQuery(() => servicio())`,
 * es decir, con una función NO async. Estos tests reproducen ese uso con
 * `liveQuery` y comprueban que cada lectura se vuelve a emitir cuando cambia
 * cualquier dato del que depende (también los que lee tras su primer `await`).
 */
import { liveQuery } from 'dexie';
import { resetDatabase } from '@/db/db';
import { getAccountBalance, getAccountBalances, getAccountUsage, getCreditCardSummary, getNetWorth } from './accounts';
import { getBudgetMonthSummary, setBudget } from './budgets';
import { getCategoryUsage } from './categories';
import { createDebt, getDebtStatus, getDebtTotals, listDebtPayments, registerDebtPayment } from './debts';
import { addContribution, createGoal, getGoalProgress, listContributions, listGoalProgress } from './goals';
import { createRecurringRule, listDueRecurring, materializeRecurring } from './recurring';
import { comparePeriods, getCashFlow, getCategoryBreakdown, getNetWorthSeries, getPeriodSummary } from './reports';
import { listMissingRates, setExchangeRate } from './settings';
import { FOOD, makeAccount } from './testkit';
import { createTransaction, createTransfer, getTransactionTotals, listTransactions } from './transactions';

beforeEach(() => resetDatabase());

/** Observa una lectura como lo hace un hook y devuelve cómo leer su último valor. */
function watch<T>(querier: () => Promise<T>): { latest: () => T | undefined; stop: () => void } {
  let latest: T | undefined;
  let failure: unknown;
  const subscription = liveQuery(querier).subscribe({
    next: (value) => {
      latest = value;
    },
    error: (error) => {
      failure = error;
    },
  });
  return {
    latest: () => {
      if (failure !== undefined) throw failure;
      return latest;
    },
    stop: () => subscription.unsubscribe(),
  };
}

const RANGE = { from: '2026-01-01', to: '2026-12-31' };

describe('lecturas reactivas (uso desde useLiveQuery)', () => {
  it('saldos, patrimonio y resumen de tarjeta se actualizan al registrar movimientos', async () => {
    const bank = await makeAccount({ openingBalance: 10_000 });
    const card = await makeAccount({ type: 'credit_card', closingDay: 20 });
    const balance = watch(() => getAccountBalance(bank.id));
    const balances = watch(() => getAccountBalances());
    const netWorth = watch(() => getNetWorth());
    const summary = watch(() => getCreditCardSummary(card.id, '2026-03-01'));
    const usage = watch(() => getAccountUsage(bank.id));
    await vi.waitFor(() => {
      expect(balance.latest()).toBe(10_000);
      expect(netWorth.latest()?.net).toBe(10_000);
      expect(summary.latest()?.debt).toBe(0);
      expect(usage.latest()?.transactions).toBe(0);
      expect(balances.latest()).toHaveLength(2);
    });

    await createTransaction({ type: 'expense', date: '2026-02-01', amount: 4_000, accountId: card.id });
    await createTransfer({ date: '2026-02-05', amount: 1_500, fromAccountId: bank.id, toAccountId: card.id });

    await vi.waitFor(() => {
      expect(balance.latest()).toBe(8_500);
      expect(netWorth.latest()).toMatchObject({ assets: 8_500, liabilities: 2_500, net: 6_000 });
      expect(summary.latest()?.debt).toBe(2_500);
      expect(usage.latest()?.transactions).toBe(1);
      expect(balances.latest()?.map((item) => item.balance).sort((a, b) => a - b)).toEqual([-2_500, 8_500]);
    });
    for (const item of [balance, balances, netWorth, summary, usage]) item.stop();
  });

  it('movimientos, totales, presupuestos e informes se actualizan', async () => {
    const bank = await makeAccount();
    const list = watch(() => listTransactions({ accountIds: [bank.id] }));
    const totals = watch(() => getTransactionTotals(RANGE));
    const budget = watch(() => getBudgetMonthSummary('2026-02'));
    const period = watch(() => getPeriodSummary({ range: RANGE }));
    const breakdown = watch(() => getCategoryBreakdown({ range: RANGE }));
    const flow = watch(() => getCashFlow({ range: RANGE }));
    const worth = watch(() => getNetWorthSeries({ range: RANGE }));
    const comparison = watch(() => comparePeriods({ from: '2026-02-01', to: '2026-02-28' }));
    const categoryUsage = watch(() => getCategoryUsage(FOOD));
    await vi.waitFor(() => {
      expect(list.latest()).toEqual([]);
      expect(totals.latest()?.expense).toBe(0);
      expect(budget.latest()?.items).toEqual([]);
      expect(period.latest()?.expense).toBe(0);
      expect(breakdown.latest()?.total).toBe(0);
      expect(flow.latest()?.totalOutflow).toBe(0);
      expect(worth.latest()?.points.at(-1)?.net).toBe(0);
      expect(comparison.latest()?.current.expense).toBe(0);
      expect(categoryUsage.latest()?.transactions).toBe(0);
    });

    await setBudget({ categoryId: FOOD, month: '2026-02', amount: 10_000 });
    await createTransaction({ type: 'expense', date: '2026-02-10', amount: 2_500, accountId: bank.id, categoryId: FOOD });

    await vi.waitFor(() => {
      expect(list.latest()).toHaveLength(1);
      expect(totals.latest()?.expense).toBe(2_500);
      expect(budget.latest()?.items[0]).toMatchObject({ spent: 2_500, remaining: 7_500 });
      expect(period.latest()?.expense).toBe(2_500);
      expect(breakdown.latest()?.total).toBe(2_500);
      expect(flow.latest()?.totalOutflow).toBe(2_500);
      expect(worth.latest()?.points.at(-1)?.net).toBe(-2_500);
      expect(comparison.latest()?.current.expense).toBe(2_500);
      expect(categoryUsage.latest()).toMatchObject({ transactions: 1, budgets: 1 });
    });
    for (const item of [list, totals, budget, period, breakdown, flow, worth, comparison, categoryUsage]) item.stop();
  });

  it('metas, deudas, recurrentes y tipos de cambio se actualizan', async () => {
    const bank = await makeAccount({ openingBalance: 100_000 });
    const savings = await makeAccount({ currency: 'USD' });
    const goal = await createGoal({ name: 'Meta', targetAmount: 50_000, currency: 'PEN', accountId: bank.id, color: '#2f6f4f' });
    const debt = await createDebt({ name: 'Deuda', direction: 'i_owe', principal: 20_000, currency: 'PEN', startDate: '2026-01-01' });
    const rule = await createRecurringRule({
      template: { type: 'expense', amount: 100, accountId: bank.id },
      frequency: 'monthly',
      startDate: '2026-01-15',
    });
    const progress = watch(() => getGoalProgress(goal.id, '2026-02-01'));
    const allProgress = watch(() => listGoalProgress({ today: '2026-02-01' }));
    const contributions = watch(() => listContributions(goal.id));
    const status = watch(() => getDebtStatus(debt.id, '2026-02-01'));
    const payments = watch(() => listDebtPayments(debt.id));
    const debtTotals = watch(() => getDebtTotals());
    const due = watch(() => listDueRecurring('2026-03-20'));
    const missing = watch(() => listMissingRates());
    await vi.waitFor(() => {
      expect(progress.latest()).toMatchObject({ saved: 0, linkedAccountBalance: 100_000 });
      expect(allProgress.latest()?.[0]?.saved).toBe(0);
      expect(contributions.latest()).toEqual([]);
      expect(status.latest()?.outstanding).toBe(20_000);
      expect(payments.latest()).toEqual([]);
      expect(debtTotals.latest()?.iOwe).toBe(20_000);
      expect(due.latest()?.[0]?.dueDates).toHaveLength(3);
      expect(missing.latest()).toEqual(['USD']);
    });

    await addContribution({ goalId: goal.id, date: '2026-01-20', amount: 7_000 });
    await registerDebtPayment({ debtId: debt.id, accountId: bank.id, date: '2026-01-25', amount: 5_000 });
    await materializeRecurring(rule.id, '2026-02-20');
    await setExchangeRate('USD', '3.75');
    expect(savings.currency).toBe('USD');

    await vi.waitFor(() => {
      expect(progress.latest()).toMatchObject({ saved: 7_000, linkedAccountBalance: 100_000 - 5_000 - 200 });
      expect(allProgress.latest()?.[0]).toMatchObject({ saved: 7_000, linkedAccountBalance: 94_800 });
      expect(contributions.latest()).toHaveLength(1);
      expect(status.latest()).toMatchObject({ outstanding: 15_000, paymentsCount: 1 });
      expect(payments.latest()).toHaveLength(1);
      expect(debtTotals.latest()?.iOwe).toBe(15_000);
      expect(due.latest()?.[0]?.dueDates).toEqual(['2026-03-15']);
      expect(missing.latest()).toEqual([]);
    });
    for (const item of [progress, allProgress, contributions, status, payments, debtTotals, due, missing]) item.stop();
  });
});
