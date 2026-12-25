import { db, resetDatabase } from '@/db/db';
import {
  archiveAccount,
  createAccount,
  deleteAccount,
  getAccount,
  getAccountBalance,
  getAccountBalances,
  getAccountUsage,
  getCreditCardSummary,
  getNetWorth,
  listAccounts,
  payCreditCard,
  unarchiveAccount,
  updateAccount,
} from './accounts';
import { addContribution, createGoal } from './goals';
import { createRecurringRule } from './recurring';
import { setExchangeRate } from './settings';
import { expectCode, FOOD, makeAccount, snapshot } from './testkit';
import { createTransaction, createTransfer } from './transactions';

beforeEach(() => resetDatabase());

describe('cuentas: alta y validación', () => {
  it('crea una cuenta normalizada y sin campos de tarjeta', async () => {
    const account = await createAccount({
      name: '  Mi   banco ',
      type: 'bank',
      currency: 'PEN',
      color: '#2F6F4F',
      creditLimit: 5_000,
      closingDay: 10,
      dueDay: 20,
    });
    expect(account).toMatchObject({ name: 'Mi banco', openingBalance: 0, archived: false, color: '#2f6f4f' });
    expect(account).not.toHaveProperty('creditLimit');
    expect(account).not.toHaveProperty('closingDay');
    expect(account).not.toHaveProperty('dueDay');
    expect(await getAccount(account.id)).toEqual(account);
  });

  it('conserva límite y días en una tarjeta', async () => {
    const card = await makeAccount({ type: 'credit_card', creditLimit: 500_000, closingDay: 31, dueDay: 15 });
    expect(card).toMatchObject({ creditLimit: 500_000, closingDay: 31, dueDay: 15 });
  });

  it.each([
    ['nombre vacío', { name: '   ' }],
    ['nombre largo', { name: 'x'.repeat(61) }],
    ['moneda inválida', { currency: 'SOLES' }],
    ['moneda en minúsculas', { currency: 'pen' }],
    ['color inválido', { color: 'verde' }],
    ['tipo inválido', { type: 'wallet' }],
    ['saldo decimal', { openingBalance: 10.5 }],
    ['saldo no finito', { openingBalance: Number.POSITIVE_INFINITY }],
    ['límite cero', { type: 'credit_card', creditLimit: 0 }],
    ['límite decimal', { type: 'credit_card', creditLimit: 99.9 }],
    ['cierre 0', { type: 'credit_card', closingDay: 0 }],
    ['cierre 32', { type: 'credit_card', closingDay: 32 }],
    ['vencimiento decimal', { type: 'credit_card', dueDay: 1.5 }],
  ])('rechaza %s', async (_label, overrides) => {
    const input = { name: 'Válida', type: 'bank', currency: 'PEN', color: '#2f6f4f', ...overrides };
    await expectCode(createAccount(input as Parameters<typeof createAccount>[0]), 'VALIDATION');
    expect(await db.accounts.count()).toBe(0);
  });

  it('no admite nombres repetidos entre cuentas activas (sin distinguir mayúsculas ni tildes)', async () => {
    await makeAccount({ name: 'Ahorros Débito' });
    await expectCode(makeAccount({ name: 'ahorros debito' }), 'DUPLICATE');
  });

  it('una cuenta archivada libera su nombre, pero no se puede reactivar si otra lo tomó', async () => {
    const old = await makeAccount({ name: 'Efectivo' });
    await archiveAccount(old.id);
    await makeAccount({ name: 'Efectivo' });
    await expectCode(unarchiveAccount(old.id), 'DUPLICATE');
    expect((await getAccount(old.id))?.archived).toBe(true);
  });

  it('lista por nombre y oculta las archivadas salvo que se pidan', async () => {
    const b = await makeAccount({ name: 'banco' });
    const a = await makeAccount({ name: 'Ahorro' });
    const c = await makeAccount({ name: 'Árbol' });
    await archiveAccount(b.id);
    expect((await listAccounts()).map((account) => account.id)).toEqual([a.id, c.id]);
    expect((await listAccounts({ includeArchived: true })).map((account) => account.id)).toEqual([a.id, c.id, b.id]);
  });
});

describe('cuentas: edición', () => {
  it('modifica campos sueltos y quita opcionales con null', async () => {
    const card = await makeAccount({ type: 'credit_card', creditLimit: 1_000, closingDay: 5, dueDay: 25 });
    const updated = await updateAccount(card.id, { name: 'Visa', creditLimit: null, dueDay: 28 });
    expect(updated).toMatchObject({ name: 'Visa', closingDay: 5, dueDay: 28, createdAt: card.createdAt });
    expect(updated).not.toHaveProperty('creditLimit');
  });

  it('al dejar de ser tarjeta pierde límite y días', async () => {
    const card = await makeAccount({ type: 'credit_card', creditLimit: 1_000, closingDay: 5, dueDay: 25 });
    const updated = await updateAccount(card.id, { type: 'bank' });
    expect(updated).not.toHaveProperty('creditLimit');
    expect(updated).not.toHaveProperty('closingDay');
    expect(updated).not.toHaveProperty('dueDay');
  });

  it('valida igual que el alta y no deja cambios a medias', async () => {
    const account = await makeAccount({ name: 'Uno' });
    await makeAccount({ name: 'Dos' });
    await expectCode(updateAccount(account.id, { name: 'dos' }), 'DUPLICATE');
    await expectCode(updateAccount(account.id, { color: '#12' }), 'VALIDATION');
    await expectCode(updateAccount(account.id, { openingBalance: 0.1 }), 'VALIDATION');
    await expectCode(updateAccount('nope', { name: 'x' }), 'NOT_FOUND');
    expect(await getAccount(account.id)).toEqual(account);
  });

  it('solo deja cambiar la moneda si la cuenta no tiene nada asociado', async () => {
    const empty = await makeAccount();
    expect((await updateAccount(empty.id, { currency: 'USD' })).currency).toBe('USD');

    const used = await makeAccount();
    await createTransaction({ type: 'income', date: '2026-01-01', amount: 100, accountId: used.id });
    await expect(updateAccount(used.id, { currency: 'USD' })).rejects.toMatchObject({
      code: 'IN_USE',
      details: { usage: { transactions: 1, goals: 0, recurringRules: 0 } },
    });

    const linked = await makeAccount();
    await createGoal({ name: 'Meta', targetAmount: 1_000, currency: 'PEN', accountId: linked.id, color: '#2f6f4f' });
    await expectCode(updateAccount(linked.id, { currency: 'USD' }), 'IN_USE');
  });
});

describe('cuentas: archivar', () => {
  it('es idempotente y pausa las reglas recurrentes que usan la cuenta', async () => {
    const account = await makeAccount();
    const other = await makeAccount();
    const mine = await createRecurringRule({
      template: { type: 'expense', amount: 100, accountId: account.id },
      frequency: 'monthly',
      startDate: '2026-01-01',
    });
    const incoming = await createRecurringRule({
      template: { type: 'transfer', amount: 100, accountId: other.id, toAccountId: account.id },
      frequency: 'monthly',
      startDate: '2026-01-01',
    });
    const unrelated = await createRecurringRule({
      template: { type: 'expense', amount: 100, accountId: other.id },
      frequency: 'monthly',
      startDate: '2026-01-01',
    });
    const archived = await archiveAccount(account.id);
    expect(archived.archived).toBe(true);
    expect(await archiveAccount(account.id)).toEqual(archived);
    expect((await db.recurringRules.get(mine.id))?.active).toBe(false);
    expect((await db.recurringRules.get(incoming.id))?.active).toBe(false);
    expect((await db.recurringRules.get(unrelated.id))?.active).toBe(true);
    expect((await unarchiveAccount(account.id)).archived).toBe(false);
    await expectCode(archiveAccount('nope'), 'NOT_FOUND');
  });

  it('una cuenta archivada no admite movimientos nuevos pero sigue contando en el patrimonio', async () => {
    const account = await makeAccount({ openingBalance: 5_000 });
    await archiveAccount(account.id);
    await expectCode(
      createTransaction({ type: 'income', date: '2026-01-01', amount: 100, accountId: account.id }),
      'ARCHIVED',
    );
    expect((await getNetWorth()).net).toBe(5_000);
    expect(await getAccountBalances()).toEqual([]);
    expect(await getAccountBalances({ includeArchived: true })).toHaveLength(1);
  });
});

describe('cuentas: borrado sin huérfanos', () => {
  it('borra directamente una cuenta sin datos', async () => {
    const account = await makeAccount();
    await deleteAccount(account.id);
    expect(await getAccount(account.id)).toBeUndefined();
    await expectCode(deleteAccount(account.id), 'NOT_FOUND');
  });

  it('bloquea por defecto si tiene datos y no toca nada', async () => {
    const account = await makeAccount();
    const other = await makeAccount();
    await createTransfer({ date: '2026-01-01', amount: 100, fromAccountId: other.id, toAccountId: account.id });
    await createGoal({ name: 'Meta', targetAmount: 1_000, currency: 'PEN', accountId: account.id, color: '#2f6f4f' });
    await createRecurringRule({
      template: { type: 'expense', amount: 100, accountId: account.id },
      frequency: 'weekly',
      startDate: '2026-01-01',
    });
    expect(await getAccountUsage(account.id)).toEqual({ transactions: 1, goals: 1, recurringRules: 1, goalContributions: 0 });
    const before = await snapshot();
    await expect(deleteAccount(account.id)).rejects.toMatchObject({
      code: 'IN_USE',
      details: { usage: { transactions: 1, goals: 1, recurringRules: 1 } },
    });
    await expectCode(deleteAccount(account.id, { strategy: 'block' }), 'IN_USE');
    expect(await snapshot()).toEqual(before);
  });

  it('en cascada borra movimientos, sus aportes de meta y reglas, desvincula metas y no deja referencias', async () => {
    const doomed = await makeAccount({ openingBalance: 100_000 });
    const keeper = await makeAccount({ openingBalance: 50_000 });
    const third = await makeAccount();
    const goal = await createGoal({ name: 'Meta', targetAmount: 10_000, currency: 'PEN', accountId: doomed.id, color: '#2f6f4f' });
    await createTransaction({ type: 'expense', date: '2026-01-02', amount: 700, accountId: doomed.id, categoryId: FOOD });
    await createTransfer({ date: '2026-01-03', amount: 2_000, fromAccountId: doomed.id, toAccountId: keeper.id });
    await createTransfer({ date: '2026-01-04', amount: 300, fromAccountId: keeper.id, toAccountId: doomed.id });
    const untouched = await createTransfer({ date: '2026-01-05', amount: 1_000, fromAccountId: keeper.id, toAccountId: third.id });
    const { contribution } = await addContribution({
      goalId: goal.id,
      date: '2026-01-06',
      amount: 500,
      transfer: { counterAccountId: keeper.id },
    });
    const rule = await createRecurringRule({
      template: { type: 'transfer', amount: 100, accountId: keeper.id, toAccountId: doomed.id },
      frequency: 'monthly',
      startDate: '2026-01-01',
    });
    // Movimiento de OTRA cuenta que quedó ligado a la regla que se va a borrar.
    const generated = await createTransaction({
      type: 'expense',
      date: '2026-01-07',
      amount: 50,
      accountId: keeper.id,
      recurringId: rule.id,
    });

    await deleteAccount(doomed.id, { strategy: 'cascade' });

    expect(await getAccount(doomed.id)).toBeUndefined();
    const remaining = await db.transactions.toArray();
    expect(remaining.map((tx) => tx.id).sort()).toEqual([untouched.id, generated.id].sort());
    expect(remaining.some((tx) => tx.accountId === doomed.id || tx.toAccountId === doomed.id)).toBe(false);
    expect(remaining.find((tx) => tx.id === generated.id)).not.toHaveProperty('recurringId');
    expect(await db.recurringRules.count()).toBe(0);
    expect(await db.goals.get(goal.id)).not.toHaveProperty('accountId');
    // El aporte iba ligado a una transferencia borrada: el dinero ya no se movió.
    expect(await db.goalContributions.get(contribution.id)).toBeUndefined();
    // El saldo de la cuenta superviviente solo refleja lo que queda.
    expect(await getAccountBalance(keeper.id)).toBe(50_000 - 1_000 - 50);
  });
});

describe('saldos y patrimonio', () => {
  it('deriva el saldo a una fecha y rechaza fechas mal formadas', async () => {
    const account = await makeAccount({ openingBalance: 1_000 });
    const other = await makeAccount();
    await createTransaction({ type: 'income', date: '2026-01-10', amount: 500, accountId: account.id });
    await createTransaction({ type: 'expense', date: '2026-01-20', amount: 199, accountId: account.id });
    await createTransfer({ date: '2026-02-01', amount: 300, fromAccountId: account.id, toAccountId: other.id });
    await createTransfer({ date: '2026-12-31', amount: 1, fromAccountId: other.id, toAccountId: account.id });
    expect(await getAccountBalance(account.id)).toBe(1_000 + 500 - 199 - 300 + 1);
    expect(await getAccountBalance(account.id, '2026-01-19')).toBe(1_500);
    expect(await getAccountBalance(account.id, '2026-01-20')).toBe(1_301);
    expect(await getAccountBalance(account.id, '2025-01-01')).toBe(1_000);
    expect(await getAccountBalance(other.id, '2026-02-01')).toBe(300);
    await expectCode(getAccountBalance(account.id, '2026-02-30'), 'VALIDATION');
    await expectCode(getAccountBalance('nope'), 'NOT_FOUND');
  });

  it('getAccountBalances coincide con getAccountBalance y convierte a moneda base', async () => {
    const pen = await makeAccount({ name: 'A', openingBalance: 10_000 });
    const usd = await makeAccount({ name: 'B', currency: 'USD', openingBalance: 2_000 });
    const eur = await makeAccount({ name: 'C', currency: 'EUR', openingBalance: 100 });
    await setExchangeRate('USD', '3.75');
    await createTransfer({ date: '2026-01-05', amount: 3_750, fromAccountId: pen.id, toAccountId: usd.id, toAmount: 1_000 });
    const balances = await getAccountBalances();
    expect(balances.map((item) => [item.account.id, item.balance, item.balanceInBase])).toEqual([
      [pen.id, 6_250, 6_250],
      [usd.id, 3_000, 11_250],
      [eur.id, 100, null],
    ]);
    for (const item of balances) {
      expect(item.balance).toBe(await getAccountBalance(item.account.id));
    }
    const before = await getAccountBalances({ asOf: '2026-01-04' });
    expect(before.map((item) => item.balance)).toEqual([10_000, 2_000, 100]);
  });

  it('patrimonio neto: activos, pasivos y monedas sin tipo de cambio', async () => {
    await makeAccount({ openingBalance: 100_000 });
    await makeAccount({ type: 'credit_card', openingBalance: -30_000 });
    await makeAccount({ currency: 'USD', openingBalance: 10_000 });
    await makeAccount({ currency: 'EUR', openingBalance: 999 });
    await makeAccount({ currency: 'GBP', openingBalance: 0 });
    expect(await getNetWorth()).toEqual({
      currency: 'PEN',
      assets: 100_000,
      liabilities: 30_000,
      net: 70_000,
      debtsOwed: 0,
      debtsReceivable: 0,
      missingRates: ['EUR', 'USD'],
    });
    await setExchangeRate('USD', '3.8');
    expect(await getNetWorth()).toMatchObject({ assets: 138_000, net: 108_000, missingRates: ['EUR'] });
    await expectCode(getNetWorth('ayer'), 'VALIDATION');
  });
});

describe('tarjeta de crédito', () => {
  it('pagar la tarjeta es una transferencia: reduce la deuda sin ser un gasto', async () => {
    const bank = await makeAccount({ openingBalance: 200_000 });
    const card = await makeAccount({ type: 'credit_card', creditLimit: 300_000, closingDay: 20, dueDay: 5 });
    await createTransaction({ type: 'expense', date: '2026-02-10', amount: 80_000, accountId: card.id, categoryId: FOOD });
    expect(await getAccountBalance(card.id)).toBe(-80_000);

    const payment = await payCreditCard({
      cardAccountId: card.id,
      fromAccountId: bank.id,
      amount: 50_000,
      date: '2026-03-01',
      note: 'Pago de marzo',
    });
    expect(payment).toMatchObject({ type: 'transfer', accountId: bank.id, toAccountId: card.id, amount: 50_000, note: 'Pago de marzo' });
    expect(payment).not.toHaveProperty('categoryId');
    expect(await getAccountBalance(card.id)).toBe(-30_000);
    expect(await getAccountBalance(bank.id)).toBe(150_000);

    const summary = await getCreditCardSummary(card.id, '2026-03-10');
    expect(summary).toMatchObject({
      accountId: card.id,
      balance: -30_000,
      debt: 30_000,
      creditLimit: 300_000,
      availableCredit: 270_000,
      utilizationPct: 10,
      nextClosingDate: '2026-03-20',
      nextDueDate: '2026-04-05',
      daysUntilClosing: 10,
      daysUntilDue: 26,
      statementBalance: 30_000,
    });
  });

  it('cierre el día 31 en febrero (28 y 29 días)', async () => {
    const card = await makeAccount({ type: 'credit_card', closingDay: 31, dueDay: 30 });
    expect(await getCreditCardSummary(card.id, '2026-02-15')).toMatchObject({
      nextClosingDate: '2026-02-28',
      nextDueDate: '2026-02-28',
    });
    expect(await getCreditCardSummary(card.id, '2028-02-29')).toMatchObject({
      nextClosingDate: '2028-02-29',
      nextDueDate: '2028-02-29',
      daysUntilClosing: 0,
    });
    expect(await getCreditCardSummary(card.id, '2026-03-01')).toMatchObject({
      nextClosingDate: '2026-03-31',
      nextDueDate: '2026-03-30',
    });
  });

  it('pago entre monedas exige el importe abonado en la moneda de la tarjeta', async () => {
    const bank = await makeAccount({ openingBalance: 500_000 });
    const card = await makeAccount({ type: 'credit_card', currency: 'USD' });
    await expectCode(
      payCreditCard({ cardAccountId: card.id, fromAccountId: bank.id, amount: 37_500, date: '2026-03-01' }),
      'VALIDATION',
    );
    await payCreditCard({ cardAccountId: card.id, fromAccountId: bank.id, amount: 37_500, toAmount: 10_000, date: '2026-03-01' });
    expect(await getAccountBalance(card.id)).toBe(10_000);
    expect(await getAccountBalance(bank.id)).toBe(462_500);
  });

  it('valida destino, origen e importe', async () => {
    const bank = await makeAccount();
    const card = await makeAccount({ type: 'credit_card' });
    const base = { cardAccountId: card.id, fromAccountId: bank.id, amount: 100, date: '2026-03-01' };
    await expectCode(payCreditCard({ ...base, cardAccountId: bank.id, fromAccountId: card.id }), 'VALIDATION');
    await expectCode(payCreditCard({ ...base, fromAccountId: card.id }), 'VALIDATION');
    await expectCode(payCreditCard({ ...base, amount: 0 }), 'VALIDATION');
    await expectCode(payCreditCard({ ...base, date: '2026-13-01' }), 'VALIDATION');
    await expectCode(payCreditCard({ ...base, cardAccountId: 'nope' }), 'NOT_FOUND');
    await expectCode(payCreditCard({ ...base, fromAccountId: 'nope' }), 'NOT_FOUND');
    await archiveAccount(bank.id);
    await expectCode(payCreditCard(base), 'ARCHIVED');
    expect(await db.transactions.count()).toBe(0);
    await expectCode(getCreditCardSummary(bank.id), 'VALIDATION');
    await expectCode(getCreditCardSummary('nope'), 'NOT_FOUND');
  });
});
