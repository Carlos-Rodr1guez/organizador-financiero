import { db, resetDatabase } from '@/db/db';
import { archiveAccount, getAccountBalance } from './accounts';
import {
  buildAmortizationSchedule,
  closeDebt,
  createDebt,
  deleteDebt,
  getDebt,
  getDebtAmortization,
  getDebtStatus,
  getDebtTotals,
  listDebtPayments,
  listDebts,
  listDebtStatuses,
  registerDebtPayment,
  reopenDebt,
  updateDebt,
} from './debts';
import {
  addContribution,
  archiveGoal,
  createGoal,
  deleteContribution,
  deleteGoal,
  getGoal,
  getGoalProgress,
  listContributions,
  listGoalProgress,
  listGoals,
  unarchiveGoal,
  updateContribution,
  updateGoal,
} from './goals';
import { createRecurringRule } from './recurring';
import { setExchangeRate } from './settings';
import { expectCode, FOOD, makeAccount, SALARY, snapshot } from './testkit';
import { createTransaction, deleteTransaction } from './transactions';

beforeEach(() => resetDatabase());

const goalInput = (overrides: Partial<Parameters<typeof createGoal>[0]> = {}) => ({
  name: 'Fondo de emergencia',
  targetAmount: 100_000,
  currency: 'PEN',
  color: '#2f6f4f',
  ...overrides,
});

describe('metas', () => {
  it('crea y valida', async () => {
    const pen = await makeAccount();
    const usd = await makeAccount({ currency: 'USD' });
    const goal = await createGoal(goalInput({ accountId: pen.id, targetDate: '2026-12-31' }));
    expect(goal).toMatchObject({ name: 'Fondo de emergencia', accountId: pen.id, targetDate: '2026-12-31', archived: false });
    const bare = await createGoal(goalInput({ name: 'Otra' }));
    expect(bare).not.toHaveProperty('accountId');
    expect(bare).not.toHaveProperty('targetDate');

    await expectCode(createGoal(goalInput({ name: ' ' })), 'VALIDATION');
    await expectCode(createGoal(goalInput({ targetAmount: 0 })), 'VALIDATION');
    await expectCode(createGoal(goalInput({ targetAmount: 10.5 })), 'VALIDATION');
    await expectCode(createGoal(goalInput({ currency: 'XX' })), 'VALIDATION');
    await expectCode(createGoal(goalInput({ targetDate: '2026-06-31' })), 'VALIDATION');
    await expectCode(createGoal(goalInput({ color: 'azul' })), 'VALIDATION');
    await expectCode(createGoal(goalInput({ accountId: 'nope' })), 'NOT_FOUND');
    await expectCode(createGoal(goalInput({ accountId: usd.id })), 'CURRENCY_MISMATCH');
    await archiveAccount(usd.id);
    await expectCode(createGoal(goalInput({ currency: 'USD', accountId: usd.id })), 'ARCHIVED');
    expect(await db.goals.count()).toBe(2);
  });

  it('ordena por fecha objetivo (sin fecha al final) y nombre; oculta archivadas', async () => {
    const c = await createGoal(goalInput({ name: 'C' }));
    const b = await createGoal(goalInput({ name: 'B', targetDate: '2027-01-01' }));
    const a = await createGoal(goalInput({ name: 'A', targetDate: '2026-06-01' }));
    const z = await createGoal(goalInput({ name: 'Z', targetDate: '2026-06-01' }));
    const d = await createGoal(goalInput({ name: 'A sin fecha' }));
    expect((await listGoals()).map((goal) => goal.id)).toEqual([a.id, z.id, b.id, d.id, c.id]);
    await archiveGoal(a.id);
    expect((await archiveGoal(a.id)).archived).toBe(true);
    expect((await listGoals()).map((goal) => goal.id)).toEqual([z.id, b.id, d.id, c.id]);
    expect(await listGoals({ includeArchived: true })).toHaveLength(5);
    expect((await unarchiveGoal(a.id)).archived).toBe(false);
    await expectCode(archiveGoal('nope'), 'NOT_FOUND');
  });

  it('edita, quita opcionales con null y protege la moneda', async () => {
    const pen = await makeAccount();
    const usd = await makeAccount({ currency: 'USD' });
    const goal = await createGoal(goalInput({ accountId: pen.id, targetDate: '2026-12-31' }));
    const updated = await updateGoal(goal.id, { name: 'Viaje', targetDate: null, accountId: null });
    expect(updated).toMatchObject({ name: 'Viaje', createdAt: goal.createdAt });
    expect(updated).not.toHaveProperty('targetDate');
    expect(updated).not.toHaveProperty('accountId');
    await expectCode(updateGoal(goal.id, { accountId: usd.id }), 'CURRENCY_MISMATCH');
    // Sin aportes sí se puede cambiar la moneda (junto con una cuenta coherente).
    expect(await updateGoal(goal.id, { currency: 'USD', accountId: usd.id })).toMatchObject({ currency: 'USD', accountId: usd.id });
    await expectCode(updateGoal(goal.id, { currency: 'PEN' }), 'CURRENCY_MISMATCH');
    await addContribution({ goalId: goal.id, date: '2026-01-01', amount: 100 });
    await expectCode(updateGoal(goal.id, { currency: 'PEN', accountId: null }), 'IN_USE');
    await expectCode(updateGoal(goal.id, { targetAmount: -1 }), 'VALIDATION');
    await expectCode(updateGoal('nope', { name: 'x' }), 'NOT_FOUND');
    // La cuenta ya vinculada puede estar archivada al editar otros campos.
    await archiveAccount(usd.id);
    await expect(updateGoal(goal.id, { name: 'Viaje 2' })).resolves.toMatchObject({ name: 'Viaje 2' });
  });

  it('aportes y retiros sin transferencia: solo cambian lo ahorrado', async () => {
    const pen = await makeAccount({ openingBalance: 5_000 });
    const goal = await createGoal(goalInput({ accountId: pen.id, targetDate: '2026-12-31' }));
    const { contribution, transaction } = await addContribution({ goalId: goal.id, date: '2026-03-31', amount: 30_000, note: ' inicial ' });
    expect(transaction).toBeUndefined();
    expect(contribution).toMatchObject({ amount: 30_000, note: 'inicial' });
    expect(contribution).not.toHaveProperty('transactionId');
    await addContribution({ goalId: goal.id, date: '2026-04-01', amount: -5_000 });
    expect(await db.transactions.count()).toBe(0);
    const progress = await getGoalProgress(goal.id, '2026-03-31');
    expect(progress).toMatchObject({
      saved: 25_000,
      remaining: 75_000,
      pct: 25,
      completed: false,
      contributionsCount: 2,
      requiredMonthly: 8_334,
      linkedAccountBalance: 5_000,
      overdue: false,
    });
    expect((await listContributions(goal.id)).map((item) => item.amount)).toEqual([-5_000, 30_000]);
    expect((await listGoalProgress({ today: '2026-03-31' }))[0]).toEqual(progress);
  });

  it('valida los aportes', async () => {
    const pen = await makeAccount();
    const goal = await createGoal(goalInput());
    const base = { goalId: goal.id, date: '2026-03-31', amount: 100 };
    await expectCode(addContribution({ ...base, amount: 0 }), 'VALIDATION');
    await expectCode(addContribution({ ...base, amount: 0.5 }), 'VALIDATION');
    await expectCode(addContribution({ ...base, date: '31-03-2026' }), 'VALIDATION');
    await expectCode(addContribution({ ...base, goalId: 'nope' }), 'NOT_FOUND');
    // Transferencia sin cuenta vinculada.
    await expectCode(addContribution({ ...base, transfer: { counterAccountId: pen.id } }), 'VALIDATION');
    await archiveGoal(goal.id);
    await expectCode(addContribution(base), 'ARCHIVED');
    await expectCode(listContributions('nope'), 'NOT_FOUND');
    await expectCode(getGoalProgress('nope'), 'NOT_FOUND');
    expect(await db.goalContributions.count()).toBe(0);
  });

  it('aporte con transferencia: mueve el dinero de verdad, en una sola operación', async () => {
    const bank = await makeAccount({ openingBalance: 100_000 });
    const savings = await makeAccount();
    const goal = await createGoal(goalInput({ accountId: savings.id }));
    const deposit = await addContribution({ goalId: goal.id, date: '2026-03-05', amount: 20_000, transfer: { counterAccountId: bank.id } });
    expect(deposit.transaction).toMatchObject({ type: 'transfer', accountId: bank.id, toAccountId: savings.id, amount: 20_000, goalId: goal.id });
    expect(deposit.contribution.transactionId).toBe(deposit.transaction?.id);
    const withdrawal = await addContribution({ goalId: goal.id, date: '2026-03-06', amount: -5_000, transfer: { counterAccountId: bank.id } });
    expect(withdrawal.transaction).toMatchObject({ accountId: savings.id, toAccountId: bank.id, amount: 5_000 });
    expect(await getAccountBalance(bank.id)).toBe(85_000);
    expect(await getAccountBalance(savings.id)).toBe(15_000);
    expect(await getGoalProgress(goal.id)).toMatchObject({ saved: 15_000, linkedAccountBalance: 15_000 });

    // Errores: no queda ni aporte ni transferencia a medias.
    const before = await snapshot();
    await expectCode(addContribution({ goalId: goal.id, date: '2026-03-07', amount: 100, transfer: { counterAccountId: savings.id } }), 'VALIDATION');
    await expectCode(addContribution({ goalId: goal.id, date: '2026-03-07', amount: 100, transfer: { counterAccountId: 'nope' } }), 'NOT_FOUND');
    await expectCode(addContribution({ goalId: goal.id, date: '2026-03-07', amount: 100, transfer: { counterAccountId: bank.id, counterAmount: 99 } }), 'VALIDATION');
    await archiveAccount(bank.id);
    await expectCode(addContribution({ goalId: goal.id, date: '2026-03-07', amount: 100, transfer: { counterAccountId: bank.id } }), 'ARCHIVED');
    const after = await snapshot();
    expect(after.goalContributions).toEqual(before.goalContributions);
    expect(after.transactions).toEqual(before.transactions);
  });

  it('aporte con transferencia entre monedas: cada cuenta en su moneda', async () => {
    const pen = await makeAccount({ openingBalance: 500_000 });
    const usdSavings = await makeAccount({ currency: 'USD' });
    const goal = await createGoal(goalInput({ currency: 'USD', accountId: usdSavings.id, targetAmount: 100_000 }));
    await expectCode(addContribution({ goalId: goal.id, date: '2026-03-05', amount: 10_000, transfer: { counterAccountId: pen.id } }), 'VALIDATION');
    const deposit = await addContribution({ goalId: goal.id, date: '2026-03-05', amount: 10_000, transfer: { counterAccountId: pen.id, counterAmount: 37_800 } });
    expect(deposit.transaction).toMatchObject({ accountId: pen.id, toAccountId: usdSavings.id, amount: 37_800, toAmount: 10_000 });
    const withdrawal = await addContribution({ goalId: goal.id, date: '2026-03-06', amount: -2_000, transfer: { counterAccountId: pen.id, counterAmount: 7_400 } });
    expect(withdrawal.transaction).toMatchObject({ accountId: usdSavings.id, toAccountId: pen.id, amount: 2_000, toAmount: 7_400 });
    expect(await getAccountBalance(pen.id)).toBe(500_000 - 37_800 + 7_400);
    expect(await getAccountBalance(usdSavings.id)).toBe(8_000);
    expect((await getGoalProgress(goal.id)).saved).toBe(8_000);

    // Con monedas distintas no se puede cambiar el importe del aporte, sí la fecha.
    await expectCode(updateContribution(deposit.contribution.id, { amount: 11_000 }), 'VALIDATION');
    await updateContribution(deposit.contribution.id, { date: '2026-03-09', note: 'corregido' });
    expect((await db.transactions.get(deposit.transaction?.id ?? ''))?.date).toBe('2026-03-09');
  });

  it('editar un aporte con transferencia actualiza ambos; no admite cambiar de signo', async () => {
    const bank = await makeAccount({ openingBalance: 100_000 });
    const savings = await makeAccount();
    const goal = await createGoal(goalInput({ accountId: savings.id }));
    const { contribution, transaction } = await addContribution({ goalId: goal.id, date: '2026-03-05', amount: 20_000, transfer: { counterAccountId: bank.id } });
    const updated = await updateContribution(contribution.id, { amount: 25_000, date: '2026-03-08' });
    expect(updated).toMatchObject({ amount: 25_000, date: '2026-03-08', transactionId: transaction?.id });
    expect(await db.transactions.get(transaction?.id ?? '')).toMatchObject({ amount: 25_000, date: '2026-03-08' });
    expect(await getAccountBalance(savings.id)).toBe(25_000);
    await expectCode(updateContribution(contribution.id, { amount: -1 }), 'VALIDATION');
    await expectCode(updateContribution(contribution.id, { amount: 0 }), 'VALIDATION');
    await expectCode(updateContribution(contribution.id, { date: 'x' }), 'VALIDATION');
    await expectCode(updateContribution('nope', { amount: 1 }), 'NOT_FOUND');
    // Un aporte sin transferencia sí puede cambiar de signo.
    const manual = await addContribution({ goalId: goal.id, date: '2026-03-05', amount: 100 });
    expect((await updateContribution(manual.contribution.id, { amount: -100 })).amount).toBe(-100);
  });

  it('borrar un aporte: conserva la transferencia sin vínculo, o la borra si se pide', async () => {
    const bank = await makeAccount({ openingBalance: 100_000 });
    const savings = await makeAccount();
    const goal = await createGoal(goalInput({ accountId: savings.id }));
    const first = await addContribution({ goalId: goal.id, date: '2026-03-05', amount: 1_000, transfer: { counterAccountId: bank.id } });
    const second = await addContribution({ goalId: goal.id, date: '2026-03-06', amount: 2_000, transfer: { counterAccountId: bank.id } });
    await deleteContribution(first.contribution.id);
    const kept = await db.transactions.get(first.transaction?.id ?? '');
    expect(kept).toBeDefined();
    expect(kept).not.toHaveProperty('goalId');
    await deleteContribution(second.contribution.id, { deleteTransaction: true });
    expect(await db.transactions.get(second.transaction?.id ?? '')).toBeUndefined();
    expect(await db.goalContributions.count()).toBe(0);
    expect(await getAccountBalance(savings.id)).toBe(1_000);
    await expectCode(deleteContribution(first.contribution.id), 'NOT_FOUND');
  });

  it('borrar una meta elimina sus aportes y desvincula movimientos y plantillas', async () => {
    const bank = await makeAccount({ openingBalance: 100_000 });
    const savings = await makeAccount();
    const goal = await createGoal(goalInput({ accountId: savings.id }));
    const other = await createGoal(goalInput({ name: 'Otra' }));
    const { transaction } = await addContribution({ goalId: goal.id, date: '2026-03-05', amount: 1_000, transfer: { counterAccountId: bank.id } });
    await addContribution({ goalId: goal.id, date: '2026-03-06', amount: 50 });
    const untouched = await addContribution({ goalId: other.id, date: '2026-03-06', amount: 70 });
    const rule = await createRecurringRule({
      template: { type: 'transfer', amount: 100, accountId: bank.id, toAccountId: savings.id, goalId: goal.id },
      frequency: 'monthly',
      startDate: '2026-04-01',
    });
    await deleteGoal(goal.id);
    expect(await getGoal(goal.id)).toBeUndefined();
    expect(await db.goalContributions.toArray()).toEqual([untouched.contribution]);
    const kept = await db.transactions.get(transaction?.id ?? '');
    expect(kept).toMatchObject({ amount: 1_000 });
    expect(kept).not.toHaveProperty('goalId');
    expect((await db.recurringRules.get(rule.id))?.template).not.toHaveProperty('goalId');
    expect(await getAccountBalance(savings.id)).toBe(1_000);
    await expectCode(deleteGoal(goal.id), 'NOT_FOUND');
  });

  it('progreso: completada, vencida y con cuenta de otra moneda', async () => {
    const goal = await createGoal(goalInput({ targetAmount: 1_000, targetDate: '2026-06-30' }));
    expect(await getGoalProgress(goal.id, '2026-07-01')).toMatchObject({ overdue: true, requiredMonthly: null, daysLeft: -1, linkedAccountBalance: null });
    await addContribution({ goalId: goal.id, date: '2026-07-02', amount: 1_000 });
    expect(await getGoalProgress(goal.id, '2026-07-03')).toMatchObject({ completed: true, pct: 100, remaining: 0, requiredMonthly: 0, overdue: false });
    await expectCode(getGoalProgress(goal.id, 'mañana'), 'VALIDATION');
  });
});

const debtInput = (overrides: Partial<Parameters<typeof createDebt>[0]> = {}) => ({
  name: 'Préstamo personal',
  direction: 'i_owe' as const,
  principal: 100_000,
  currency: 'PEN',
  startDate: '2026-01-01',
  ...overrides,
});

describe('deudas', () => {
  it('crea y valida', async () => {
    const debt = await createDebt(debtInput({ counterparty: ' Banco ', annualRatePct: 12.5, dueDate: '2026-12-31', note: ' nota ' }));
    expect(debt).toMatchObject({ counterparty: 'Banco', annualRatePct: 12.5, dueDate: '2026-12-31', note: 'nota', closed: false });
    const bare = await createDebt(debtInput({ name: 'Otra' }));
    expect(bare).toMatchObject({ counterparty: '', note: '' });
    expect(bare).not.toHaveProperty('annualRatePct');
    expect(bare).not.toHaveProperty('dueDate');

    await expectCode(createDebt(debtInput({ name: '' })), 'VALIDATION');
    await expectCode(createDebt(debtInput({ principal: 0 })), 'VALIDATION');
    await expectCode(createDebt(debtInput({ principal: 99.9 })), 'VALIDATION');
    await expectCode(createDebt(debtInput({ currency: 'soles' })), 'VALIDATION');
    await expectCode(createDebt(debtInput({ direction: 'mine' as 'i_owe' })), 'VALIDATION');
    await expectCode(createDebt(debtInput({ annualRatePct: -1 })), 'VALIDATION');
    await expectCode(createDebt(debtInput({ annualRatePct: 1001 })), 'VALIDATION');
    await expectCode(createDebt(debtInput({ startDate: '2026-02-29' })), 'VALIDATION');
    await expectCode(createDebt(debtInput({ dueDate: '2025-12-31' })), 'VALIDATION');
    await expectCode(createDebt(debtInput({ counterparty: 'x'.repeat(81) })), 'VALIDATION');
    expect(await db.debts.count()).toBe(2);
  });

  it('puede registrar el movimiento inicial en la misma operación', async () => {
    const pen = await makeAccount();
    const usd = await makeAccount({ currency: 'USD' });
    const received = await createDebt(debtInput(), { recordInitialMovement: { accountId: pen.id } });
    const lent = await createDebt(debtInput({ name: 'A Luis', direction: 'owed_to_me', principal: 30_000 }), {
      recordInitialMovement: { accountId: pen.id },
    });
    const movements = (await db.transactions.toArray()).sort((a, b) => a.amount - b.amount);
    expect(movements.map((tx) => [tx.type, tx.amount, tx.date])).toEqual([
      ['expense', 30_000, '2026-01-01'],
      ['income', 100_000, '2026-01-01'],
    ]);
    // No son pagos: van ligados a la deuda como desembolso y la deuda sigue entera.
    expect(movements.map((tx) => [tx.debtId, tx.debtRole])).toEqual([
      [lent.id, 'disbursement'],
      [received.id, 'disbursement'],
    ]);
    expect(await getAccountBalance(pen.id)).toBe(70_000);
    expect((await getDebtStatus(received.id)).outstanding).toBe(100_000);
    expect((await getDebtStatus(lent.id)).outstanding).toBe(30_000);

    // Si el movimiento inicial no es válido, tampoco se crea la deuda.
    const before = await snapshot();
    await expectCode(createDebt(debtInput({ name: 'X' }), { recordInitialMovement: { accountId: usd.id } }), 'CURRENCY_MISMATCH');
    await expectCode(createDebt(debtInput({ name: 'X' }), { recordInitialMovement: { accountId: 'nope' } }), 'NOT_FOUND');
    await expectCode(createDebt(debtInput({ name: 'X' }), { recordInitialMovement: { accountId: pen.id, categoryId: FOOD } }), 'VALIDATION');
    await archiveAccount(pen.id);
    await expectCode(createDebt(debtInput({ name: 'X' }), { recordInitialMovement: { accountId: pen.id } }), 'ARCHIVED');
    const after = await snapshot();
    expect(after.debts).toEqual(before.debts);
    expect(after.transactions).toEqual(before.transactions);
  });

  it('registra pagos como gasto o ingreso, y cierra la deuda al saldarla', async () => {
    const pen = await makeAccount({ openingBalance: 200_000 });
    const iOwe = await createDebt(debtInput());
    const owedToMe = await createDebt(debtInput({ name: 'A Luis', direction: 'owed_to_me', principal: 30_000 }));

    const payment = await registerDebtPayment({ debtId: iOwe.id, accountId: pen.id, date: '2026-02-01', amount: 40_000, note: 'Cuota 1' });
    expect(payment).toMatchObject({ type: 'expense', debtId: iOwe.id, amount: 40_000, note: 'Cuota 1' });
    const collection = await registerDebtPayment({ debtId: owedToMe.id, accountId: pen.id, date: '2026-02-02', amount: 10_000, categoryId: SALARY });
    expect(collection).toMatchObject({ type: 'income', debtId: owedToMe.id, categoryId: SALARY });
    expect(await getAccountBalance(pen.id)).toBe(170_000);
    expect(await getDebtStatus(iOwe.id, '2026-02-10')).toMatchObject({ paid: 40_000, outstanding: 60_000, pct: 40, paymentsCount: 1, lastPaymentDate: '2026-02-01' });
    expect((await getDebt(iOwe.id))?.closed).toBe(false);

    // Pagar de más salda (el pendiente no baja de 0) y cierra.
    await registerDebtPayment({ debtId: iOwe.id, accountId: pen.id, date: '2026-03-01', amount: 70_000 });
    expect(await getDebtStatus(iOwe.id, '2026-03-02')).toMatchObject({ paid: 110_000, outstanding: 0, pct: 100 });
    expect((await getDebt(iOwe.id))?.closed).toBe(true);
    await expectCode(registerDebtPayment({ debtId: iOwe.id, accountId: pen.id, date: '2026-03-02', amount: 1 }), 'ARCHIVED');

    // Con closeWhenSettled: false no se cierra sola.
    await registerDebtPayment({ debtId: owedToMe.id, accountId: pen.id, date: '2026-03-03', amount: 20_000, closeWhenSettled: false });
    expect((await getDebt(owedToMe.id))?.closed).toBe(false);
    expect((await listDebtPayments(owedToMe.id)).map((tx) => tx.amount)).toEqual([20_000, 10_000]);
  });

  it('valida los pagos y no deja nada a medias', async () => {
    const pen = await makeAccount();
    const usd = await makeAccount({ currency: 'USD' });
    const debt = await createDebt(debtInput());
    const base = { debtId: debt.id, accountId: pen.id, date: '2026-02-01', amount: 100 };
    await expectCode(registerDebtPayment({ ...base, amount: 0 }), 'VALIDATION');
    await expectCode(registerDebtPayment({ ...base, amount: 1.5 }), 'VALIDATION');
    await expectCode(registerDebtPayment({ ...base, date: '2026-02-31' }), 'VALIDATION');
    await expectCode(registerDebtPayment({ ...base, categoryId: SALARY }), 'VALIDATION');
    await expectCode(registerDebtPayment({ ...base, debtId: 'nope' }), 'NOT_FOUND');
    await expectCode(registerDebtPayment({ ...base, accountId: 'nope' }), 'NOT_FOUND');
    await expectCode(registerDebtPayment({ ...base, accountId: usd.id }), 'CURRENCY_MISMATCH');
    await archiveAccount(pen.id);
    await expectCode(registerDebtPayment(base), 'ARCHIVED');
    expect(await db.transactions.count()).toBe(0);
    expect((await getDebt(debt.id))?.closed).toBe(false);
    await expectCode(listDebtPayments('nope'), 'NOT_FOUND');
    await expectCode(getDebtStatus('nope'), 'NOT_FOUND');
  });

  it('borrar un pago hace que deje de contar', async () => {
    const pen = await makeAccount();
    const debt = await createDebt(debtInput());
    const payment = await registerDebtPayment({ debtId: debt.id, accountId: pen.id, date: '2026-02-01', amount: 25_000 });
    await deleteTransaction(payment.id);
    expect(await getDebtStatus(debt.id)).toMatchObject({ paid: 0, outstanding: 100_000, paymentsCount: 0 });
  });

  it('edita, y protege sentido y moneda cuando ya hay pagos', async () => {
    const pen = await makeAccount();
    const debt = await createDebt(debtInput({ annualRatePct: 10, dueDate: '2026-12-31' }));
    const updated = await updateDebt(debt.id, { name: 'Renombrada', annualRatePct: null, dueDate: null, principal: 90_000 });
    expect(updated).toMatchObject({ name: 'Renombrada', principal: 90_000, createdAt: debt.createdAt });
    expect(updated).not.toHaveProperty('annualRatePct');
    expect(updated).not.toHaveProperty('dueDate');
    expect((await updateDebt(debt.id, { direction: 'owed_to_me', currency: 'USD' })).currency).toBe('USD');
    await updateDebt(debt.id, { direction: 'i_owe', currency: 'PEN' });
    await expectCode(updateDebt(debt.id, { dueDate: '2025-01-01' }), 'VALIDATION');
    await expectCode(updateDebt(debt.id, { startDate: '2027-01-01', dueDate: '2026-06-01' }), 'VALIDATION');
    await expectCode(updateDebt('nope', { name: 'x' }), 'NOT_FOUND');
    await registerDebtPayment({ debtId: debt.id, accountId: pen.id, date: '2026-02-01', amount: 100 });
    await expect(updateDebt(debt.id, { currency: 'USD' })).rejects.toMatchObject({ code: 'IN_USE', details: { usage: { transactions: 1 } } });
    await expectCode(updateDebt(debt.id, { direction: 'owed_to_me' }), 'IN_USE');
    await expect(updateDebt(debt.id, { note: 'ok' })).resolves.toMatchObject({ note: 'ok' });
  });

  it('cerrar y reabrir son idempotentes', async () => {
    const debt = await createDebt(debtInput());
    expect((await closeDebt(debt.id)).closed).toBe(true);
    expect((await closeDebt(debt.id)).closed).toBe(true);
    expect((await reopenDebt(debt.id)).closed).toBe(false);
    expect((await reopenDebt(debt.id)).closed).toBe(false);
    await expectCode(closeDebt('nope'), 'NOT_FOUND');
  });

  it('borrado: bloquea con pagos, o los conserva como movimientos normales', async () => {
    const pen = await makeAccount();
    const empty = await createDebt(debtInput({ name: 'Sin pagos' }));
    const ruleOfEmpty = await createRecurringRule({
      template: { type: 'expense', amount: 100, accountId: pen.id, debtId: empty.id },
      frequency: 'monthly',
      startDate: '2026-04-01',
    });
    await deleteDebt(empty.id);
    expect(await getDebt(empty.id)).toBeUndefined();
    expect((await db.recurringRules.get(ruleOfEmpty.id))?.template).not.toHaveProperty('debtId');

    const debt = await createDebt(debtInput());
    const payment = await registerDebtPayment({ debtId: debt.id, accountId: pen.id, date: '2026-02-01', amount: 100 });
    const rule = await createRecurringRule({
      template: { type: 'expense', amount: 100, accountId: pen.id, debtId: debt.id },
      frequency: 'monthly',
      startDate: '2026-04-01',
    });
    const before = await snapshot();
    await expect(deleteDebt(debt.id)).rejects.toMatchObject({ code: 'IN_USE', details: { usage: { transactions: 1 } } });
    expect(await snapshot()).toEqual(before);

    await deleteDebt(debt.id, { unlinkPayments: true });
    expect(await getDebt(debt.id)).toBeUndefined();
    const kept = await db.transactions.get(payment.id);
    expect(kept).toMatchObject({ amount: 100, type: 'expense' });
    expect(kept).not.toHaveProperty('debtId');
    expect((await db.recurringRules.get(rule.id))?.template).not.toHaveProperty('debtId');
    expect(await getAccountBalance(pen.id)).toBe(-100);
    await expectCode(deleteDebt(debt.id), 'NOT_FOUND');
  });

  it('lista abiertas primero, por vencimiento y nombre; filtra por sentido', async () => {
    const late = await createDebt(debtInput({ name: 'Tarde', dueDate: '2027-01-01' }));
    const soonB = await createDebt(debtInput({ name: 'B pronto', dueDate: '2026-06-01' }));
    const soonA = await createDebt(debtInput({ name: 'A pronto', dueDate: '2026-06-01', direction: 'owed_to_me' }));
    const noDate = await createDebt(debtInput({ name: 'Sin fecha' }));
    const closed = await createDebt(debtInput({ name: 'Cerrada', dueDate: '2026-02-01' }));
    await closeDebt(closed.id);
    expect((await listDebts()).map((debt) => debt.id)).toEqual([soonA.id, soonB.id, late.id, noDate.id]);
    expect((await listDebts({ includeClosed: true })).map((debt) => debt.id)).toEqual([soonA.id, soonB.id, late.id, noDate.id, closed.id]);
    expect((await listDebts({ direction: 'owed_to_me' })).map((debt) => debt.id)).toEqual([soonA.id]);
    expect((await listDebtStatuses({ includeClosed: true, today: '2026-06-02' })).map((status) => status.overdue)).toEqual([true, true, false, false, false]);
  });

  it('totales por sentido en moneda base, solo deudas abiertas', async () => {
    const pen = await makeAccount();
    const mine = await createDebt(debtInput());
    await createDebt(debtInput({ name: 'USD', currency: 'USD', principal: 10_000 }));
    await createDebt(debtInput({ name: 'EUR', currency: 'EUR', principal: 5_000, direction: 'owed_to_me' }));
    await createDebt(debtInput({ name: 'Me deben', direction: 'owed_to_me', principal: 20_000 }));
    const closed = await createDebt(debtInput({ name: 'Cerrada', principal: 999_999 }));
    await closeDebt(closed.id);
    await registerDebtPayment({ debtId: mine.id, accountId: pen.id, date: '2026-02-01', amount: 25_000 });
    expect(await getDebtTotals()).toEqual({ currency: 'PEN', iOwe: 75_000, owedToMe: 20_000, missingRates: ['EUR', 'USD'] });
    await setExchangeRate('USD', '3.75');
    await setExchangeRate('EUR', '4.1');
    expect(await getDebtTotals()).toEqual({ currency: 'PEN', iOwe: 112_500, owedToMe: 40_500, missingRates: [] });
  });

  it('interés estimado y tabla de amortización del pendiente', async () => {
    const pen = await makeAccount();
    const debt = await createDebt(debtInput({ annualRatePct: 10 }));
    await registerDebtPayment({ debtId: debt.id, accountId: pen.id, date: '2026-03-15', amount: 60_000 });
    // 40 000 × 10 % × 73 días ÷ 365 = 800.
    expect((await getDebtStatus(debt.id, '2026-05-27')).estimatedInterest).toBe(800);

    const schedule = await getDebtAmortization(debt.id, { months: 4 }, '2026-05-31');
    expect(schedule.rows).toHaveLength(4);
    expect(schedule.rows.map((row) => row.date)).toEqual(['2026-06-30', '2026-07-31', '2026-08-31', '2026-09-30']);
    expect(schedule.rows.reduce((sum, row) => sum + row.principal, 0)).toBe(40_000);
    expect(schedule.rows.at(-1)?.balance).toBe(0);
    expect(schedule).toEqual(
      buildAmortizationSchedule({ principal: 40_000, annualRatePct: 10, startDate: '2026-05-31', plan: { months: 4 } }),
    );
    await expectCode(getDebtAmortization(debt.id, { months: 0 }), 'VALIDATION');
    await expectCode(getDebtAmortization('nope', { months: 3 }), 'NOT_FOUND');
    await registerDebtPayment({ debtId: debt.id, accountId: pen.id, date: '2026-06-01', amount: 40_000 });
    await expectCode(getDebtAmortization(debt.id, { months: 3 }), 'VALIDATION');
    expect(() => buildAmortizationSchedule({ principal: 0, annualRatePct: 0, startDate: '2026-01-01', plan: { months: 1 } })).toThrowError(
      expect.objectContaining({ code: 'VALIDATION' }),
    );
  });
});

describe('metas y deudas: coherencia con los movimientos', () => {
  it('un gasto ligado a una deuda de otra moneda no se puede crear a mano', async () => {
    const usd = await makeAccount({ currency: 'USD' });
    const debt = await createDebt(debtInput());
    await expectCode(
      createTransaction({ type: 'expense', date: '2026-01-01', amount: 1, accountId: usd.id, debtId: debt.id }),
      'CURRENCY_MISMATCH',
    );
  });
});
