import { db, resetDatabase } from '@/db/db';
import { archiveAccount, getAccountBalance } from './accounts';
import { archiveCategory } from './categories';
import { closeDebt, createDebt } from './debts';
import { addContribution, createGoal } from './goals';
import { createRecurringRule } from './recurring';
import { setExchangeRate } from './settings';
import { expectCode, FOOD, makeAccount, RENT, SALARY, snapshot } from './testkit';
import {
  countTransactions,
  createTransaction,
  createTransfer,
  deleteTransaction,
  deleteTransactions,
  duplicateTransaction,
  getTransaction,
  getTransactionTotals,
  listTags,
  listTransactions,
  updateTransaction,
  updateTransfer,
} from './transactions';

beforeEach(() => resetDatabase());

describe('movimientos: alta de ingresos y gastos', () => {
  it('crea el movimiento normalizado y sin claves vacías', async () => {
    const account = await makeAccount();
    const created = await createTransaction({
      type: 'expense',
      date: '2026-03-05',
      amount: 1_999,
      accountId: account.id,
      categoryId: FOOD,
      note: '  Almuerzo  ',
      tags: [' Trabajo ', 'trabajo', '', 'MENÚ'],
    });
    expect(created).toMatchObject({
      type: 'expense',
      date: '2026-03-05',
      amount: 1_999,
      accountId: account.id,
      categoryId: FOOD,
      note: 'Almuerzo',
      tags: ['trabajo', 'menú'],
    });
    expect(Object.keys(created).sort()).toEqual(
      ['accountId', 'amount', 'categoryId', 'createdAt', 'date', 'id', 'note', 'tags', 'type', 'updatedAt'].sort(),
    );
    expect(await getTransaction(created.id)).toEqual(created);
    const bare = await createTransaction({ type: 'income', date: '2026-03-05', amount: 1, accountId: account.id });
    expect(bare).toMatchObject({ note: '', tags: [] });
    expect(bare).not.toHaveProperty('categoryId');
  });

  it('recorta las notas largas a 280 caracteres', async () => {
    const account = await makeAccount();
    const created = await createTransaction({
      type: 'income',
      date: '2026-03-05',
      amount: 1,
      accountId: account.id,
      note: 'n'.repeat(500),
    });
    expect(created.note).toHaveLength(280);
  });

  it.each([
    ['importe cero', { amount: 0 }],
    ['importe negativo', { amount: -100 }],
    ['importe decimal', { amount: 10.5 }],
    ['importe NaN', { amount: Number.NaN }],
    ['importe fuera de rango', { amount: Number.MAX_SAFE_INTEGER + 2 }],
    ['fecha imposible', { date: '2026-02-30' }],
    ['29 de febrero en año no bisiesto', { date: '2026-02-29' }],
    ['fecha con otro formato', { date: '05/03/2026' }],
    ['fecha vacía', { date: '' }],
    ['tipo transferencia', { type: 'transfer' }],
    ['categoría de otro tipo', { categoryId: SALARY }],
    ['categoría inexistente', { categoryId: 'nope' }],
    ['demasiadas etiquetas', { tags: Array.from({ length: 11 }, (_, index) => `t${index}`) }],
    ['etiqueta demasiado larga', { tags: ['x'.repeat(41)] }],
  ])('rechaza %s', async (_label, overrides) => {
    const account = await makeAccount();
    const input = { type: 'expense', date: '2026-03-05', amount: 100, accountId: account.id, ...overrides };
    await expectCode(createTransaction(input as Parameters<typeof createTransaction>[0]), 'VALIDATION');
    expect(await db.transactions.count()).toBe(0);
  });

  it('acepta el 29 de febrero de un año bisiesto', async () => {
    const account = await makeAccount();
    await expect(
      createTransaction({ type: 'income', date: '2028-02-29', amount: 1, accountId: account.id }),
    ).resolves.toMatchObject({ date: '2028-02-29' });
  });

  it('exige cuenta existente y activa, y vínculos que existan', async () => {
    const account = await makeAccount();
    const base = { type: 'expense' as const, date: '2026-03-05', amount: 100, accountId: account.id };
    await expectCode(createTransaction({ ...base, accountId: 'nope' }), 'NOT_FOUND');
    await expectCode(createTransaction({ ...base, debtId: 'nope' }), 'NOT_FOUND');
    await expectCode(createTransaction({ ...base, goalId: 'nope' }), 'NOT_FOUND');
    await expectCode(createTransaction({ ...base, recurringId: 'nope' }), 'NOT_FOUND');
    await archiveAccount(account.id);
    await expectCode(createTransaction(base), 'ARCHIVED');
    expect(await db.transactions.count()).toBe(0);
  });

  it('un pago de deuda debe ser del tipo y la moneda de la deuda', async () => {
    const pen = await makeAccount();
    const usd = await makeAccount({ currency: 'USD' });
    const iOwe = await createDebt({ name: 'Banco', direction: 'i_owe', principal: 10_000, currency: 'PEN', startDate: '2026-01-01' });
    const owedToMe = await createDebt({ name: 'Ana', direction: 'owed_to_me', principal: 10_000, currency: 'PEN', startDate: '2026-01-01' });
    const base = { date: '2026-03-05', amount: 100, accountId: pen.id };
    await expectCode(createTransaction({ ...base, type: 'income', debtId: iOwe.id }), 'VALIDATION');
    await expectCode(createTransaction({ ...base, type: 'expense', debtId: owedToMe.id }), 'VALIDATION');
    await expectCode(createTransaction({ ...base, type: 'expense', debtId: iOwe.id, accountId: usd.id }), 'CURRENCY_MISMATCH');
    await expect(createTransaction({ ...base, type: 'expense', debtId: iOwe.id })).resolves.toMatchObject({ debtId: iOwe.id });
    await expect(createTransaction({ ...base, type: 'income', debtId: owedToMe.id })).resolves.toMatchObject({ debtId: owedToMe.id });
    await closeDebt(iOwe.id);
    await expectCode(createTransaction({ ...base, type: 'expense', debtId: iOwe.id }), 'ARCHIVED');
  });
});

describe('movimientos: edición de ingresos y gastos', () => {
  it('aplica cambios parciales, quita vínculos con null y conserva createdAt', async () => {
    const account = await makeAccount();
    const other = await makeAccount();
    const created = await createTransaction({
      type: 'expense',
      date: '2026-03-05',
      amount: 1_000,
      accountId: account.id,
      categoryId: FOOD,
      note: 'Nota',
      tags: ['a'],
    });
    const updated = await updateTransaction(created.id, { amount: 2_500, accountId: other.id, categoryId: null, note: '' });
    expect(updated).toMatchObject({ id: created.id, amount: 2_500, accountId: other.id, note: '', tags: ['a'], createdAt: created.createdAt });
    expect(updated).not.toHaveProperty('categoryId');
    expect(await getAccountBalance(account.id)).toBe(0);
    expect(await getAccountBalance(other.id)).toBe(-2_500);
  });

  it('al cambiar de gasto a ingreso revalida la categoría', async () => {
    const account = await makeAccount();
    const created = await createTransaction({ type: 'expense', date: '2026-03-05', amount: 1_000, accountId: account.id, categoryId: FOOD });
    await expectCode(updateTransaction(created.id, { type: 'income' }), 'VALIDATION');
    const flipped = await updateTransaction(created.id, { type: 'income', categoryId: SALARY });
    expect(flipped).toMatchObject({ type: 'income', categoryId: SALARY });
    expect(await getAccountBalance(account.id)).toBe(1_000);
  });

  it('permite editar un movimiento antiguo de una cuenta archivada, pero no moverlo a otra archivada', async () => {
    const account = await makeAccount();
    const other = await makeAccount();
    const created = await createTransaction({ type: 'expense', date: '2026-03-05', amount: 1_000, accountId: account.id });
    await archiveAccount(account.id);
    await archiveAccount(other.id);
    await expect(updateTransaction(created.id, { amount: 900 })).resolves.toMatchObject({ amount: 900 });
    await expectCode(updateTransaction(created.id, { accountId: other.id }), 'ARCHIVED');
  });

  it('rechaza transferencias, ids inexistentes y datos inválidos sin cambiar nada', async () => {
    const a = await makeAccount();
    const b = await makeAccount();
    const transfer = await createTransfer({ date: '2026-03-05', amount: 100, fromAccountId: a.id, toAccountId: b.id });
    const expense = await createTransaction({ type: 'expense', date: '2026-03-05', amount: 100, accountId: a.id });
    const before = await snapshot();
    await expectCode(updateTransaction(transfer.id, { amount: 5 }), 'VALIDATION');
    await expectCode(updateTransaction('nope', { amount: 5 }), 'NOT_FOUND');
    await expectCode(updateTransaction(expense.id, { amount: 0 }), 'VALIDATION');
    await expectCode(updateTransaction(expense.id, { date: '2026-04-31' }), 'VALIDATION');
    await expectCode(updateTransaction(expense.id, { accountId: 'nope' }), 'NOT_FOUND');
    expect(await snapshot()).toEqual(before);
  });
});

describe('transferencias', () => {
  it('es un único registro que resta en origen y suma en destino', async () => {
    const from = await makeAccount({ openingBalance: 10_000 });
    const to = await makeAccount();
    const transfer = await createTransfer({ date: '2026-03-05', amount: 2_500, fromAccountId: from.id, toAccountId: to.id, toAmount: 2_500 });
    expect(transfer).toMatchObject({ type: 'transfer', accountId: from.id, toAccountId: to.id, amount: 2_500 });
    expect(transfer).not.toHaveProperty('toAmount');
    expect(transfer).not.toHaveProperty('categoryId');
    expect(await db.transactions.count()).toBe(1);
    expect(await getAccountBalance(from.id)).toBe(7_500);
    expect(await getAccountBalance(to.id)).toBe(2_500);
  });

  it('entre monedas exige toAmount y guarda el contravalor real', async () => {
    const pen = await makeAccount({ openingBalance: 100_000 });
    const usd = await makeAccount({ currency: 'USD' });
    const base = { date: '2026-03-05', amount: 37_990, fromAccountId: pen.id, toAccountId: usd.id };
    await expectCode(createTransfer(base), 'VALIDATION');
    await expectCode(createTransfer({ ...base, toAmount: 0 }), 'VALIDATION');
    await expectCode(createTransfer({ ...base, toAmount: 100.5 }), 'VALIDATION');
    const transfer = await createTransfer({ ...base, toAmount: 10_000 });
    expect(transfer.toAmount).toBe(10_000);
    expect(await getAccountBalance(pen.id)).toBe(62_010);
    expect(await getAccountBalance(usd.id)).toBe(10_000);
  });

  it('valida cuentas distintas, importes, existencia y archivadas', async () => {
    const a = await makeAccount();
    const b = await makeAccount();
    const base = { date: '2026-03-05', amount: 100, fromAccountId: a.id, toAccountId: b.id };
    await expectCode(createTransfer({ ...base, toAccountId: a.id }), 'VALIDATION');
    await expectCode(createTransfer({ ...base, amount: 0 }), 'VALIDATION');
    await expectCode(createTransfer({ ...base, amount: -1 }), 'VALIDATION');
    await expectCode(createTransfer({ ...base, toAmount: 99 }), 'VALIDATION');
    await expectCode(createTransfer({ ...base, date: 'hoy' }), 'VALIDATION');
    await expectCode(createTransfer({ ...base, toAccountId: 'nope' }), 'NOT_FOUND');
    await expectCode(createTransfer({ ...base, fromAccountId: 'nope' }), 'NOT_FOUND');
    await archiveAccount(b.id);
    await expectCode(createTransfer(base), 'ARCHIVED');
    expect(await db.transactions.count()).toBe(0);
  });

  it('se edita con updateTransfer y revalida toAmount al cambiar de cuentas', async () => {
    const pen = await makeAccount({ openingBalance: 100_000 });
    const pen2 = await makeAccount();
    const usd = await makeAccount({ currency: 'USD' });
    const transfer = await createTransfer({ date: '2026-03-05', amount: 1_000, fromAccountId: pen.id, toAccountId: pen2.id });

    // A otra moneda sin contravalor: no se puede.
    await expectCode(updateTransfer(transfer.id, { toAccountId: usd.id }), 'VALIDATION');
    const cross = await updateTransfer(transfer.id, { toAccountId: usd.id, toAmount: 260, amount: 990, date: '2026-03-06' });
    expect(cross).toMatchObject({ toAccountId: usd.id, toAmount: 260, amount: 990, date: '2026-03-06' });
    expect(await getAccountBalance(pen2.id)).toBe(0);
    expect(await getAccountBalance(usd.id)).toBe(260);

    // De vuelta a la misma moneda: el contravalor anterior se descarta.
    const back = await updateTransfer(transfer.id, { toAccountId: pen2.id });
    expect(back).not.toHaveProperty('toAmount');
    expect(await getAccountBalance(pen2.id)).toBe(990);
    expect(await getAccountBalance(usd.id)).toBe(0);
    expect(await getAccountBalance(pen.id)).toBe(99_010);

    await expectCode(updateTransfer(transfer.id, { toAccountId: pen.id }), 'VALIDATION');
    await expectCode(updateTransfer(transfer.id, { amount: 0 }), 'VALIDATION');
    await expectCode(updateTransfer('nope', { amount: 1 }), 'NOT_FOUND');
    const expense = await createTransaction({ type: 'expense', date: '2026-03-05', amount: 1, accountId: pen.id });
    await expectCode(updateTransfer(expense.id, { amount: 2 }), 'VALIDATION');
  });

  it('quitar toAmount con null en una transferencia entre monedas no es válido', async () => {
    const pen = await makeAccount();
    const usd = await makeAccount({ currency: 'USD' });
    const transfer = await createTransfer({ date: '2026-03-05', amount: 375, fromAccountId: pen.id, toAccountId: usd.id, toAmount: 100 });
    await expectCode(updateTransfer(transfer.id, { toAmount: null }), 'VALIDATION');
    expect((await getTransaction(transfer.id))?.toAmount).toBe(100);
  });

  it('si es el traspaso de un aporte de meta, el aporte se actualiza a la vez', async () => {
    const bank = await makeAccount({ openingBalance: 50_000 });
    const savings = await makeAccount();
    const other = await makeAccount();
    const goal = await createGoal({ name: 'Meta', targetAmount: 10_000, currency: 'PEN', accountId: savings.id, color: '#2f6f4f' });
    const deposit = await addContribution({ goalId: goal.id, date: '2026-03-05', amount: 2_000, transfer: { counterAccountId: bank.id } });
    const withdrawal = await addContribution({ goalId: goal.id, date: '2026-03-10', amount: -500, transfer: { counterAccountId: bank.id } });
    if (!deposit.transaction || !withdrawal.transaction) throw new Error('faltan las transferencias');

    await updateTransfer(deposit.transaction.id, { amount: 3_000, date: '2026-03-06', fromAccountId: other.id });
    expect(await db.goalContributions.get(deposit.contribution.id)).toMatchObject({ amount: 3_000, date: '2026-03-06' });
    await updateTransfer(withdrawal.transaction.id, { amount: 700 });
    expect(await db.goalContributions.get(withdrawal.contribution.id)).toMatchObject({ amount: -700 });

    // No se puede cambiar el lado de la meta ni desvincularla desde aquí.
    await expectCode(updateTransfer(deposit.transaction.id, { toAccountId: other.id }), 'VALIDATION');
    await expectCode(updateTransfer(withdrawal.transaction.id, { fromAccountId: other.id }), 'VALIDATION');
    await expectCode(updateTransfer(deposit.transaction.id, { goalId: null }), 'VALIDATION');
    expect(await db.goalContributions.get(deposit.contribution.id)).toMatchObject({ amount: 3_000 });
  });
});

describe('movimientos: borrar y duplicar', () => {
  it('borrar el traspaso de un aporte borra también el aporte', async () => {
    const bank = await makeAccount({ openingBalance: 50_000 });
    const savings = await makeAccount();
    const goal = await createGoal({ name: 'Meta', targetAmount: 10_000, currency: 'PEN', accountId: savings.id, color: '#2f6f4f' });
    const linked = await addContribution({ goalId: goal.id, date: '2026-03-05', amount: 2_000, transfer: { counterAccountId: bank.id } });
    const manual = await addContribution({ goalId: goal.id, date: '2026-03-05', amount: 100 });
    if (!linked.transaction) throw new Error('falta la transferencia');
    await deleteTransaction(linked.transaction.id);
    expect(await db.goalContributions.toArray()).toEqual([manual.contribution]);
    expect(await getAccountBalance(bank.id)).toBe(50_000);
    await expectCode(deleteTransaction(linked.transaction.id), 'NOT_FOUND');
  });

  it('borrado múltiple: todo o nada, ignora ids inexistentes y repetidos', async () => {
    const account = await makeAccount();
    const ids: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      ids.push((await createTransaction({ type: 'income', date: '2026-03-05', amount: 100, accountId: account.id })).id);
    }
    expect(await deleteTransactions([ids[0] ?? '', ids[1] ?? '', ids[1] ?? '', 'nope'])).toBe(2);
    expect(await countTransactions()).toBe(2);
    expect(await deleteTransactions([])).toBe(0);
    expect(await getAccountBalance(account.id)).toBe(200);
  });

  it('duplica sin heredar la regla recurrente ni el vínculo con el aporte', async () => {
    const bank = await makeAccount({ openingBalance: 50_000 });
    const savings = await makeAccount();
    const rule = await createRecurringRule({
      template: { type: 'expense', amount: 100, accountId: bank.id },
      frequency: 'monthly',
      startDate: '2026-01-01',
    });
    const original = await createTransaction({
      type: 'expense',
      date: '2026-01-01',
      amount: 4_500,
      accountId: bank.id,
      categoryId: RENT,
      note: 'Alquiler',
      tags: ['casa'],
      recurringId: rule.id,
    });
    const copy = await duplicateTransaction(original.id, '2026-02-01');
    expect(copy).toMatchObject({ date: '2026-02-01', amount: 4_500, categoryId: RENT, note: 'Alquiler', tags: ['casa'] });
    expect(copy.id).not.toBe(original.id);
    expect(copy).not.toHaveProperty('recurringId');

    const goal = await createGoal({ name: 'Meta', targetAmount: 10_000, currency: 'PEN', accountId: savings.id, color: '#2f6f4f' });
    const { transaction } = await addContribution({ goalId: goal.id, date: '2026-03-05', amount: 2_000, transfer: { counterAccountId: bank.id } });
    if (!transaction) throw new Error('falta la transferencia');
    const transferCopy = await duplicateTransaction(transaction.id, '2026-03-06');
    expect(transferCopy).toMatchObject({ type: 'transfer', amount: 2_000, toAccountId: savings.id });
    expect(transferCopy).not.toHaveProperty('goalId');
    expect(await db.goalContributions.count()).toBe(1);

    await expectCode(duplicateTransaction('nope'), 'NOT_FOUND');
    await expectCode(duplicateTransaction(original.id, '2026-02-31'), 'VALIDATION');
    await archiveAccount(savings.id);
    await expectCode(duplicateTransaction(transaction.id), 'ARCHIVED');
  });
});

describe('movimientos: listados, filtros y totales', () => {
  async function seed() {
    const pen = await makeAccount();
    const usd = await makeAccount({ currency: 'USD' });
    const eur = await makeAccount({ currency: 'EUR' });
    const t1 = await createTransaction({ type: 'income', date: '2026-01-05', amount: 500_000, accountId: pen.id, categoryId: SALARY, note: 'Nómina de enero' });
    const t2 = await createTransaction({ type: 'expense', date: '2026-01-10', amount: 12_000, accountId: pen.id, categoryId: FOOD, note: 'Menú del día', tags: ['trabajo', 'comida'] });
    const t3 = await createTransaction({ type: 'expense', date: '2026-01-10', amount: 2_000, accountId: usd.id, categoryId: FOOD, tags: ['viaje'] });
    const t4 = await createTransaction({ type: 'expense', date: '2026-02-01', amount: 999, accountId: pen.id, note: 'Café' });
    const t5 = await createTransfer({ date: '2026-02-02', amount: 37_500, fromAccountId: pen.id, toAccountId: usd.id, toAmount: 10_000, tags: ['viaje'] });
    const t6 = await createTransaction({ type: 'expense', date: '2026-02-03', amount: 5_000, accountId: eur.id, categoryId: RENT });
    return { pen, usd, eur, t1, t2, t3, t4, t5, t6 };
  }
  const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id);

  it('ordena por fecha descendente y, a igual fecha, por creación descendente', async () => {
    const s = await seed();
    // t2 y t3 comparten fecha: se fuerza un createdAt distinto para comprobar el desempate.
    await db.transactions.update(s.t2.id, { createdAt: '2026-01-10T10:00:00.000Z' });
    await db.transactions.update(s.t3.id, { createdAt: '2026-01-10T11:00:00.000Z' });
    expect(ids(await listTransactions())).toEqual([s.t6.id, s.t5.id, s.t4.id, s.t3.id, s.t2.id, s.t1.id]);
    expect(ids(await listTransactions({}, { order: 'date_asc' }))).toEqual([s.t1.id, s.t2.id, s.t3.id, s.t4.id, s.t5.id, s.t6.id]);
    expect(ids(await listTransactions({}, { limit: 2, offset: 1 }))).toEqual([s.t5.id, s.t4.id]);
    expect(ids(await listTransactions({}, { offset: 5 }))).toEqual([s.t1.id]);
    expect(await listTransactions({}, { limit: 0 })).toEqual([]);
  });

  it('filtra por fechas (inclusive), cuentas, tipos e importes', async () => {
    const s = await seed();
    expect(await countTransactions({ from: '2026-01-10', to: '2026-02-01' })).toBe(3);
    expect(await countTransactions({ from: '2026-02-03' })).toBe(1);
    expect(await countTransactions({ to: '2026-01-05' })).toBe(1);
    // La cuenta cuenta como origen O destino.
    expect(ids(await listTransactions({ accountIds: [s.usd.id] }))).toEqual([s.t5.id, s.t3.id]);
    expect(await countTransactions({ accountIds: [s.usd.id, s.eur.id] })).toBe(3);
    expect(await countTransactions({ accountIds: [] })).toBe(6);
    expect(ids(await listTransactions({ types: ['transfer'] }))).toEqual([s.t5.id]);
    expect(await countTransactions({ types: ['income', 'transfer'] })).toBe(2);
    expect(ids(await listTransactions({ minAmount: 12_000, maxAmount: 37_500 }))).toEqual([s.t5.id, s.t2.id]);
    await expectCode(listTransactions({ from: '2026-1-1' }), 'VALIDATION');
  });

  it('filtra por categorías, sin categoría, texto y etiquetas', async () => {
    const s = await seed();
    expect(ids(await listTransactions({ categoryIds: [FOOD] }))).toEqual(expect.arrayContaining([s.t2.id, s.t3.id]));
    expect(await countTransactions({ categoryIds: [FOOD] })).toBe(2);
    // «Sin categoría» no incluye transferencias.
    expect(ids(await listTransactions({ uncategorized: true }))).toEqual([s.t4.id]);
    expect(await countTransactions({ categoryIds: [RENT], uncategorized: true })).toBe(2);
    // Texto sin distinguir mayúsculas ni tildes, en nota y etiquetas.
    expect(ids(await listTransactions({ text: 'MENU' }))).toEqual([s.t2.id]);
    expect(ids(await listTransactions({ text: 'nomina' }))).toEqual([s.t1.id]);
    expect(ids(await listTransactions({ text: 'cafe' }))).toEqual([s.t4.id]);
    expect(await countTransactions({ text: 'viaje' })).toBe(2);
    expect(await countTransactions({ text: '   ' })).toBe(6);
    expect(ids(await listTransactions({ tags: ['Trabajo', 'comida'] }))).toEqual([s.t2.id]);
    expect(await countTransactions({ tags: ['trabajo', 'viaje'] })).toBe(0);
    expect(await listTags()).toEqual(['comida', 'trabajo', 'viaje']);
  });

  it('filtra por deuda, meta y regla', async () => {
    const s = await seed();
    const debt = await createDebt({ name: 'Banco', direction: 'i_owe', principal: 10_000, currency: 'PEN', startDate: '2026-01-01' });
    const payment = await createTransaction({ type: 'expense', date: '2026-03-01', amount: 100, accountId: s.pen.id, debtId: debt.id });
    expect(ids(await listTransactions({ debtId: debt.id }))).toEqual([payment.id]);
    expect(await countTransactions({ goalId: 'ninguna' })).toBe(0);
    expect(await countTransactions({ recurringId: 'ninguna' })).toBe(0);
  });

  it('totales en moneda base: sin transferencias y excluyendo monedas sin tipo', async () => {
    await seed();
    await setExchangeRate('USD', '3.75');
    expect(await getTransactionTotals()).toEqual({
      currency: 'PEN',
      income: 500_000,
      expense: 12_000 + 7_500 + 999,
      net: 500_000 - 20_499,
      count: 6,
      missingRates: ['EUR'],
    });
    await setExchangeRate('EUR', '4');
    expect(await getTransactionTotals({ from: '2026-02-01', to: '2026-02-28' })).toMatchObject({
      income: 0,
      expense: 999 + 20_000,
      count: 3,
      missingRates: [],
    });
  });

  it('una categoría archivada sigue filtrando su historial', async () => {
    const s = await seed();
    await archiveCategory(FOOD);
    expect(await countTransactions({ categoryIds: [FOOD] })).toBe(2);
    await expect(updateTransaction(s.t2.id, { amount: 1 })).resolves.toMatchObject({ categoryId: FOOD });
  });
});
