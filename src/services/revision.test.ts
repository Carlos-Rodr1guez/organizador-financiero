/**
 * Regresiones de la revisión independiente: cada test falla sin su arreglo.
 */
import { db, resetDatabase } from '@/db/db';
import { deleteAccount, getAccountBalance, getAccountUsage, getNetWorth } from './accounts';
import { getBudgetMonthSummary, setBudget } from './budgets';
import { archiveCategory } from './categories';
import {
  createDebt,
  deleteDebt,
  getDebt,
  getDebtStatus,
  getDebtTotals,
  listDebtPayments,
  listDebts,
  registerDebtPayment,
  reopenDebt,
  closeDebt,
  updateDebt,
} from './debts';
import { addContribution, createGoal, getGoalProgress, listContributions } from './goals';
import {
  createRecurringRule,
  createRecurringWithFirstOccurrence,
  getRecurringRule,
  materializeRecurring,
} from './recurring';
import { getCashFlow, getCategoryBreakdown, getNetWorthSeries, getPeriodSummary } from './reports';
import { expectCode, FOOD, makeAccount, SALARY } from './testkit';
import {
  createTransaction,
  deleteTransaction,
  duplicateTransaction,
  getTransactionTotals,
  listTransactions,
  updateTransaction,
} from './transactions';

beforeEach(() => resetDatabase());

const loan = (overrides: Partial<Parameters<typeof createDebt>[0]> = {}) => ({
  name: 'Préstamo',
  direction: 'i_owe' as const,
  counterparty: 'Banco',
  principal: 1_000_000,
  currency: 'PEN',
  startDate: '2026-03-10',
  ...overrides,
});
const march = { range: { from: '2026-03-01', to: '2026-03-31' } };

describe('patrimonio y deudas', () => {
  it('pedir prestado no sube el patrimonio ni cuenta como ingreso', async () => {
    const bank = await makeAccount();
    const debt = await createDebt(loan(), { recordInitialMovement: { accountId: bank.id } });

    expect(await getAccountBalance(bank.id)).toBe(1_000_000);
    expect(await getNetWorth()).toMatchObject({
      assets: 1_000_000,
      liabilities: 1_000_000,
      net: 0,
      debtsOwed: 1_000_000,
      debtsReceivable: 0,
    });
    expect(await getPeriodSummary(march)).toMatchObject({ income: 0, expense: 0, savingsRatePct: null });
    expect(await getTransactionTotals(march.range)).toMatchObject({ income: 0, expense: 0, count: 1 });
    expect((await getDebtTotals()).iOwe).toBe(1_000_000);

    // El desembolso queda ligado a la deuda, pero no es un pago.
    const [initial] = await listTransactions({ debtId: debt.id });
    expect(initial).toMatchObject({ type: 'income', debtRole: 'disbursement', amount: 1_000_000 });
    expect(await listDebtPayments(debt.id)).toEqual([]);
    expect(await getDebtStatus(debt.id)).toMatchObject({ paid: 0, outstanding: 1_000_000 });
  });

  it('devolver el préstamo no es gasto: baja el pendiente y el patrimonio no cambia', async () => {
    const bank = await makeAccount({ openingBalance: 500_000 });
    const debt = await createDebt(loan(), { recordInitialMovement: { accountId: bank.id } });
    await setBudget({ categoryId: FOOD, month: '2026-03', amount: 100_000 });
    await registerDebtPayment({ debtId: debt.id, accountId: bank.id, date: '2026-03-20', amount: 400_000, categoryId: FOOD });

    expect(await getNetWorth()).toMatchObject({ assets: 1_100_000, liabilities: 600_000, net: 500_000 });
    expect(await getPeriodSummary(march)).toMatchObject({ income: 0, expense: 0, transactionCount: 0 });
    expect((await getCategoryBreakdown(march)).total).toBe(0);
    expect((await getBudgetMonthSummary('2026-03')).totalSpent).toBe(0);
    // El dinero sí se movió: el flujo de caja lo recoge.
    expect(await getCashFlow(march)).toMatchObject({ totalInflow: 1_000_000, totalOutflow: 400_000 });
  });

  it('lo que me deben cuenta como activo y prestarlo no es gasto', async () => {
    const bank = await makeAccount({ openingBalance: 300_000 });
    await createDebt(loan({ direction: 'owed_to_me', principal: 100_000 }), {
      recordInitialMovement: { accountId: bank.id },
    });
    expect(await getNetWorth()).toMatchObject({ assets: 300_000, liabilities: 0, net: 300_000, debtsReceivable: 100_000 });
    expect(await getPeriodSummary(march)).toMatchObject({ income: 0, expense: 0 });
  });

  it('el patrimonio a una fecha usa el pendiente de esa fecha; las condonadas no cuentan', async () => {
    const bank = await makeAccount();
    const debt = await createDebt(loan(), { recordInitialMovement: { accountId: bank.id } });
    await registerDebtPayment({ debtId: debt.id, accountId: bank.id, date: '2026-04-05', amount: 1_000_000 });
    expect((await getDebt(debt.id))?.closed).toBe(true);

    expect((await getNetWorth('2026-03-09')).net).toBe(0); // aún no existía
    expect(await getNetWorth('2026-03-31')).toMatchObject({ assets: 1_000_000, liabilities: 1_000_000, net: 0 });
    expect(await getNetWorth('2026-04-30')).toMatchObject({ assets: 0, liabilities: 0, net: 0 });
    const series = await getNetWorthSeries({ range: { from: '2026-03-01', to: '2026-04-30' } }, 'month');
    expect(series.points.map((p) => [p.assets, p.liabilities, p.net])).toEqual([
      [1_000_000, 1_000_000, 0],
      [0, 0, 0],
    ]);
    // Con filtro de cuentas es solo el saldo de esas cuentas.
    const filtered = await getNetWorthSeries({ range: march.range, accountIds: [bank.id] }, 'month');
    expect(filtered.points[0]).toMatchObject({ assets: 1_000_000, liabilities: 0 });

    const forgiven = await createDebt(loan({ name: 'Condonada', principal: 50_000 }));
    await closeDebt(forgiven.id);
    expect((await getNetWorth()).liabilities).toBe(0);
  });

  it('el desembolso se puede editar, no admite cambiar de sentido y se desliga al borrar la deuda', async () => {
    const bank = await makeAccount();
    const debt = await createDebt(loan(), { recordInitialMovement: { accountId: bank.id } });
    const [initial] = await listTransactions({ debtId: debt.id });
    if (!initial) throw new Error('falta el desembolso');

    const edited = await updateTransaction(initial.id, { amount: 900_000, note: 'Abono del banco' });
    expect(edited).toMatchObject({ debtId: debt.id, debtRole: 'disbursement', amount: 900_000 });
    await expectCode(updateTransaction(initial.id, { type: 'expense' }), 'VALIDATION');
    await expectCode(updateDebt(debt.id, { currency: 'USD' }), 'IN_USE');

    const copy = await duplicateTransaction(initial.id, '2026-03-11');
    expect(copy).not.toHaveProperty('debtId');
    expect(copy).not.toHaveProperty('debtRole');

    // Sin pagos se borra sin pedir nada; el desembolso queda como ingreso normal.
    await deleteDebt(debt.id);
    const kept = await db.transactions.get(initial.id);
    expect(kept).not.toHaveProperty('debtId');
    expect(kept).not.toHaveProperty('debtRole');
    expect((await getPeriodSummary(march)).income).toBe(1_800_000);
  });
});

describe('estado de la deuda coherente con sus pagos', () => {
  it('borrar o reducir el pago que la saldó la reabre', async () => {
    const bank = await makeAccount({ openingBalance: 500_000 });
    const debt = await createDebt(loan({ principal: 100_000 }));
    const payment = await registerDebtPayment({ debtId: debt.id, accountId: bank.id, date: '2026-03-15', amount: 100_000 });
    expect((await getDebt(debt.id))?.closed).toBe(true);

    await updateTransaction(payment.id, { amount: 1_000 });
    expect(await getDebtStatus(debt.id)).toMatchObject({ outstanding: 99_000, debt: { closed: false } });
    expect((await getDebtTotals()).iOwe).toBe(99_000);

    await updateTransaction(payment.id, { amount: 100_000 });
    expect((await getDebt(debt.id))?.closed).toBe(true);

    await deleteTransaction(payment.id);
    expect(await getDebtStatus(debt.id)).toMatchObject({ outstanding: 100_000, debt: { closed: false } });
    expect(await listDebts()).toHaveLength(1);
    expect((await getDebtTotals()).iOwe).toBe(100_000);
  });

  it('respeta lo decidido a mano: condonada sigue cerrada, reabierta sigue abierta', async () => {
    const bank = await makeAccount({ openingBalance: 500_000 });
    const debt = await createDebt(loan({ principal: 100_000 }));
    const partial = await registerDebtPayment({ debtId: debt.id, accountId: bank.id, date: '2026-03-15', amount: 40_000 });
    await closeDebt(debt.id); // condonada con 600,00 pendientes
    await deleteTransaction(partial.id);
    expect((await getDebt(debt.id))?.closed).toBe(true);

    await reopenDebt(debt.id);
    await registerDebtPayment({ debtId: debt.id, accountId: bank.id, date: '2026-03-16', amount: 100_000, closeWhenSettled: false });
    expect((await getDebt(debt.id))?.closed).toBe(false);
  });

  it('un pago creado desde el formulario de movimientos también la cierra', async () => {
    const bank = await makeAccount({ openingBalance: 500_000 });
    const debt = await createDebt(loan({ principal: 30_000 }));
    await createTransaction({ type: 'expense', date: '2026-03-15', amount: 10_000, accountId: bank.id, debtId: debt.id });
    expect((await getDebt(debt.id))?.closed).toBe(false);
    await createTransaction({ type: 'expense', date: '2026-03-16', amount: 20_000, accountId: bank.id, debtId: debt.id });
    expect((await getDebt(debt.id))?.closed).toBe(true);
  });

  it('una regla recurrente deja de pagar cuando la deuda queda saldada', async () => {
    const bank = await makeAccount({ openingBalance: 500_000 });
    const debt = await createDebt(loan({ principal: 30_000, startDate: '2026-01-01' }));
    const rule = await createRecurringRule({
      template: { type: 'expense', amount: 10_000, accountId: bank.id, debtId: debt.id },
      frequency: 'monthly',
      startDate: '2026-01-15',
    });
    const result = await materializeRecurring(rule.id, '2026-12-31');
    expect(result.created.map((tx) => tx.date)).toEqual(['2026-01-15', '2026-02-15', '2026-03-15']);
    expect(result.rule).toMatchObject({ active: false, nextDate: '2026-04-15' });
    expect(await getDebtStatus(debt.id)).toMatchObject({ paid: 30_000, outstanding: 0, debt: { closed: true } });
    expect((await getRecurringRule(rule.id))?.active).toBe(false);
  });

  it('cambiar el importe de la deuda también ajusta su estado', async () => {
    const bank = await makeAccount({ openingBalance: 500_000 });
    const debt = await createDebt(loan({ principal: 50_000 }));
    await registerDebtPayment({ debtId: debt.id, accountId: bank.id, date: '2026-03-15', amount: 50_000 });
    expect((await updateDebt(debt.id, { principal: 80_000 })).closed).toBe(false);
    expect((await updateDebt(debt.id, { principal: 50_000 })).closed).toBe(true);
  });

  it('borrar en cascada la cuenta de los pagos reabre la deuda', async () => {
    const bank = await makeAccount({ openingBalance: 500_000 });
    const debt = await createDebt(loan({ principal: 50_000 }));
    await registerDebtPayment({ debtId: debt.id, accountId: bank.id, date: '2026-03-15', amount: 50_000 });
    await deleteAccount(bank.id, { strategy: 'cascade' });
    expect(await getDebtStatus(debt.id)).toMatchObject({ outstanding: 50_000, debt: { closed: false } });
  });
});

describe('borrado de cuenta en cascada y aportes de meta', () => {
  it('borra los aportes ligados a las transferencias eliminadas', async () => {
    const bank = await makeAccount({ openingBalance: 500_000 });
    const savings = await makeAccount({ type: 'savings' });
    const goal = await createGoal({ name: 'Viaje', targetAmount: 200_000, currency: 'PEN', color: '#2f6f4f', accountId: savings.id });
    await addContribution({ goalId: goal.id, date: '2026-03-01', amount: 79_000, transfer: { counterAccountId: bank.id } });
    await addContribution({ goalId: goal.id, date: '2026-03-02', amount: 5_000 }); // sin transferencia: se conserva
    expect((await getAccountUsage(savings.id)).goalContributions).toBe(1);

    await deleteAccount(savings.id, { strategy: 'cascade' });
    expect(await getAccountBalance(bank.id)).toBe(500_000);
    expect((await getGoalProgress(goal.id)).saved).toBe(5_000);
    expect(await listContributions(goal.id)).toHaveLength(1);
    expect(await db.goalContributions.filter((c) => c.transactionId !== undefined).count()).toBe(0);
  });
});

describe('presupuesto de una categoría archivada', () => {
  it('permite corregir el importe del que ya existe, pero no crear otro', async () => {
    const budget = await setBudget({ categoryId: FOOD, month: '2026-03', amount: 90_000 });
    await archiveCategory(FOOD);
    const updated = await setBudget({ categoryId: FOOD, month: '2026-03', amount: 120_000 });
    expect(updated).toMatchObject({ id: budget.id, amount: 120_000 });
    await expect(setBudget({ categoryId: FOOD, month: '2026-04', amount: 1 })).rejects.toMatchObject({
      code: 'ARCHIVED',
      details: { field: 'categoryId' },
    });
  });
});

describe('repetir un movimiento', () => {
  it('crea la regla y su primer movimiento en una sola transacción', async () => {
    const bank = await makeAccount();
    const { created, rule } = await createRecurringWithFirstOccurrence({
      template: { type: 'income', amount: 250_000, accountId: bank.id, categoryId: SALARY },
      frequency: 'monthly',
      startDate: '2026-03-01',
    });
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ date: '2026-03-01', recurringId: rule.id });
    expect(rule).toMatchObject({ nextDate: '2026-04-01', active: true });
  });

  it('si el primer movimiento no se puede registrar no queda la regla', async () => {
    const bank = await makeAccount();
    await expectCode(
      createRecurringWithFirstOccurrence({
        template: { type: 'expense', amount: 0, accountId: bank.id },
        frequency: 'monthly',
        startDate: '2026-03-01',
      }),
      'VALIDATION',
    );
    const debt = await createDebt(loan({ principal: 10_000 }));
    await closeDebt(debt.id);
    await expectCode(
      createRecurringWithFirstOccurrence({
        template: { type: 'expense', amount: 1_000, accountId: bank.id, debtId: debt.id },
        frequency: 'monthly',
        startDate: '2026-03-01',
      }),
      'ARCHIVED',
    );
    expect(await db.recurringRules.count()).toBe(0);
    expect(await db.transactions.count()).toBe(0);
  });
});
