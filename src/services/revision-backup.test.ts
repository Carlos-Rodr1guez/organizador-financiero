/**
 * Regresiones de la revisión independiente sobre copias de seguridad,
 * validación de datos importados y borrado total.
 */
import { db, resetDatabase } from '@/db/db';
import { collectIntegrityIssues, type Dataset } from '@/domain/calc/integrity';
import { MAX_AMOUNT_MINOR } from '@/domain/constants';
import { getAccountBalance, getNetWorth, updateAccount } from './accounts';
import { exportBackup, importBackup, parseBackup, type BackupFile } from './backup';
import { createCategory } from './categories';
import { createDebt, getDebtStatus, registerDebtPayment } from './debts';
import { addContribution, createGoal } from './goals';
import { createRecurringRule } from './recurring';
import { clearLocalPreferences, getSettings, updateSettings, wipeAllData } from './settings';
import { expectCode, FOOD, makeAccount, snapshot } from './testkit';
import { createTransaction, getTransactionTotals } from './transactions';

beforeEach(async () => {
  await resetDatabase();
  window.localStorage.clear();
});

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

async function issuesOf(change: (data: BackupFile['data']) => void): Promise<string[]> {
  const backup = clone(await exportBackup());
  change(backup.data);
  return collectIntegrityIssues(backup.data as Dataset);
}

describe('copia: formato regional', () => {
  it('un locale inválido se sustituye por el de por defecto y no llega a la base', async () => {
    const backup = clone(await exportBackup());
    backup.data.settings.locale = 'zz_bad!!';
    const parsed = await parseBackup(JSON.stringify(backup));
    expect(parsed.data.settings.locale).toBe('es-PE');
    await importBackup(backup, 'replace');
    const { locale } = await getSettings();
    expect(locale).toBe('es-PE');
    expect(() => new Intl.NumberFormat(locale)).not.toThrow();
  });

  it('un locale válido se conserva en forma canónica', async () => {
    const backup = clone(await exportBackup());
    backup.data.settings.locale = 'es-es';
    expect((await parseBackup(JSON.stringify(backup))).data.settings.locale).toBe('es-ES');
    await expectCode(updateSettings({ locale: 'zz_bad!!' }), 'VALIDATION');
  });
});

describe('copia: datos incoherentes', () => {
  it('rechaza un pago de deuda en otra moneda o en sentido contrario', async () => {
    const pen = await makeAccount();
    const usd = await makeAccount({ currency: 'USD' });
    const debt = await createDebt({ name: 'Préstamo', direction: 'i_owe', principal: 100_000, currency: 'PEN', startDate: '2026-01-01' });
    const payment = await registerDebtPayment({ debtId: debt.id, accountId: pen.id, date: '2026-01-10', amount: 100 });
    expect(await issuesOf(() => undefined)).toEqual([]);

    const wrong = await issuesOf((data) => {
      const row = data.transactions.find((tx) => tx.id === payment.id);
      if (!row) throw new Error('falta el pago');
      row.type = 'income';
      row.accountId = usd.id;
      row.amount = 100_000;
    });
    expect(wrong.some((issue) => issue.includes('sentido contrario'))).toBe(true);
    expect(wrong.some((issue) => issue.includes('PEN') && issue.includes('USD'))).toBe(true);

    const backup = clone(await exportBackup());
    const row = backup.data.transactions.find((tx) => tx.id === payment.id);
    if (!row) throw new Error('falta el pago');
    row.type = 'income';
    row.accountId = usd.id;
    row.amount = 100_000;
    const before = await snapshot();
    await expectCode(parseBackup(JSON.stringify(backup)), 'INVALID_BACKUP');
    await expectCode(importBackup(backup, 'replace'), 'INVALID_BACKUP');
    expect(await snapshot()).toEqual(before);
    expect((await getDebtStatus(debt.id)).outstanding).toBe(99_900);
  });

  it('acepta el desembolso de un préstamo y rechaza uno mal marcado', async () => {
    const pen = await makeAccount();
    await createDebt(
      { name: 'Préstamo', direction: 'i_owe', principal: 100_000, currency: 'PEN', startDate: '2026-01-01' },
      { recordInitialMovement: { accountId: pen.id } },
    );
    expect(await issuesOf(() => undefined)).toEqual([]);
    const flipped = await issuesOf((data) => {
      const row = data.transactions[0];
      if (row) row.type = 'expense';
    });
    expect(flipped.some((issue) => issue.includes('desembolso'))).toBe(true);
    const orphanRole = await issuesOf((data) => {
      const row = data.transactions[0];
      if (row) delete row.debtId;
    });
    expect(orphanRole.some((issue) => issue.includes('no indica de qué deuda'))).toBe(true);
  });

  it('rechaza un aporte ligado a un movimiento que no es la transferencia de su meta', async () => {
    const bank = await makeAccount({ openingBalance: 100_000 });
    const savings = await makeAccount({ type: 'savings' });
    const goal = await createGoal({ name: 'Viaje', targetAmount: 50_000, currency: 'PEN', color: '#2f6f4f', accountId: savings.id });
    await addContribution({ goalId: goal.id, date: '2026-01-02', amount: 1_000, transfer: { counterAccountId: bank.id } });
    const expense = await createTransaction({ type: 'expense', date: '2026-01-03', amount: 7, accountId: bank.id });
    expect(await issuesOf(() => undefined)).toEqual([]);
    const issues = await issuesOf((data) => {
      const row = data.goalContributions[0];
      if (row) row.transactionId = expense.id;
    });
    expect(issues.some((issue) => issue.includes('no es la transferencia de su meta'))).toBe(true);
  });

  it('rechaza nombres vacíos o repetidos y fechas de recurrentes imposibles', async () => {
    const one = await makeAccount({ name: 'Efectivo' });
    await makeAccount({ name: 'Banco' });
    const rule = await createRecurringRule({
      template: { type: 'expense', amount: 100, accountId: one.id },
      frequency: 'monthly',
      startDate: '2026-03-01',
    });

    const repeated = await issuesOf((data) => {
      const row = data.accounts.find((account) => account.name === 'Banco');
      if (row) row.name = 'EFECTIVO';
    });
    expect(repeated.some((issue) => issue.includes('más de una cuenta activa'))).toBe(true);
    // Una cuenta archivada sí puede compartir nombre (igual que en la app).
    expect(
      await issuesOf((data) => {
        const row = data.accounts.find((account) => account.name === 'Banco');
        if (row) Object.assign(row, { name: 'EFECTIVO', archived: true });
      }),
    ).toEqual([]);

    const categories = await issuesOf((data) => {
      const row = data.categories.find((category) => category.id === FOOD);
      if (row) Object.assign(row, { name: 'Sueldo', kind: 'income' });
    });
    expect(categories.some((issue) => issue.includes('más de una categoría de ingreso'))).toBe(true);

    const dates = await issuesOf((data) => {
      const row = data.recurringRules.find((candidate) => candidate.id === rule.id);
      if (row) Object.assign(row, { nextDate: '0001-01-01', endDate: '2026-02-28' });
    });
    expect(dates.some((issue) => issue.includes('próxima fecha es anterior'))).toBe(true);
    expect(dates.some((issue) => issue.includes('fecha de fin es anterior'))).toBe(true);

    const blank = clone(await exportBackup());
    const account = blank.data.accounts[0];
    if (account) account.name = '   ';
    await expectCode(parseBackup(JSON.stringify(blank)), 'INVALID_BACKUP');
  });

  it('acota los importes para que las sumas no salgan del rango seguro', async () => {
    const account = await makeAccount();
    const backup = clone(await exportBackup());
    const row = backup.data.accounts[0];
    if (!row) throw new Error('falta la cuenta');
    row.openingBalance = Number.MAX_SAFE_INTEGER;
    await expectCode(parseBackup(JSON.stringify(backup)), 'INVALID_BACKUP');
    row.openingBalance = MAX_AMOUNT_MINOR + 1;
    await expectCode(parseBackup(JSON.stringify(backup)), 'INVALID_BACKUP');
    row.openingBalance = MAX_AMOUNT_MINOR;
    await expect(parseBackup(JSON.stringify(backup))).resolves.toBeDefined();

    // Los servicios aplican el mismo tope: la app tampoco puede generar esos importes.
    await expectCode(updateAccount(account.id, { openingBalance: MAX_AMOUNT_MINOR + 1 }), 'VALIDATION');
    await expectCode(
      createTransaction({ type: 'income', date: '2026-01-01', amount: MAX_AMOUNT_MINOR + 1, accountId: account.id }),
      'VALIDATION',
    );
    await updateAccount(account.id, { openingBalance: MAX_AMOUNT_MINOR });
    await makeAccount({ openingBalance: MAX_AMOUNT_MINOR });
    await createTransaction({ type: 'income', date: '2026-01-01', amount: MAX_AMOUNT_MINOR, accountId: account.id });
    await expect(getNetWorth()).resolves.toMatchObject({ net: MAX_AMOUNT_MINOR * 3 });
    await expect(getTransactionTotals()).resolves.toMatchObject({ income: MAX_AMOUNT_MINOR });
  });
});

describe('copia: fusionar no se salta las reglas de edición', () => {
  it('no cambia la moneda de una cuenta que ya tiene movimientos', async () => {
    const account = await makeAccount({ name: 'Banco' });
    const old = clone(await exportBackup()); // copia de cuando la cuenta estaba vacía…
    const row = old.data.accounts.find((candidate) => candidate.id === account.id);
    if (!row) throw new Error('falta la cuenta');
    row.currency = 'USD'; // …y en otra moneda
    await createTransaction({ type: 'expense', date: '2026-01-02', amount: 10_000, accountId: account.id });

    const before = await snapshot();
    await expect(importBackup(old, 'merge')).rejects.toMatchObject({
      code: 'INVALID_BACKUP',
      details: { issues: [expect.stringContaining('«Banco» está en PEN y en la copia en USD')] },
    });
    expect(await snapshot()).toEqual(before);
    expect((await db.accounts.get(account.id))?.currency).toBe('PEN');
    expect(await getAccountBalance(account.id)).toBe(-10_000);
  });

  it('sí permite el cambio de moneda si la cuenta local no tiene nada', async () => {
    const account = await makeAccount();
    const copy = clone(await exportBackup());
    const row = copy.data.accounts.find((candidate) => candidate.id === account.id);
    if (row) row.currency = 'USD';
    await importBackup(copy, 'merge');
    expect((await db.accounts.get(account.id))?.currency).toBe('USD');
  });

  it('no cambia el tipo de una categoría en uso ni deja nombres repetidos', async () => {
    const account = await makeAccount();
    const copy = clone(await exportBackup());
    const food = copy.data.categories.find((category) => category.id === FOOD);
    if (!food) throw new Error('falta la categoría');
    Object.assign(food, { name: 'Comida fuera', kind: 'income' });
    await createTransaction({ type: 'expense', date: '2026-01-02', amount: 500, accountId: account.id, categoryId: FOOD });
    const before = await snapshot();
    await expect(importBackup(copy, 'merge')).rejects.toMatchObject({
      code: 'INVALID_BACKUP',
      details: { issues: [expect.stringContaining('cambia de tipo')] },
    });
    expect(await snapshot()).toEqual(before);

    // Dos dispositivos crearon la misma categoría con distinto id: no se duplica el nombre.
    const other = clone(await exportBackup());
    other.data.categories.push({ id: 'otra-mascotas', name: 'mascotas', kind: 'expense', color: '#3566a8', icon: 'paw-print', archived: false });
    await createCategory({ name: 'Mascotas', kind: 'expense', color: '#3566a8', icon: 'paw-print' });
    const beforeNames = await snapshot();
    await expect(importBackup(other, 'merge')).rejects.toMatchObject({
      code: 'INVALID_BACKUP',
      details: { issues: [expect.stringContaining('más de una categoría de gasto llamada')] },
    });
    expect(await snapshot()).toEqual(beforeNames);
  });

  it('no cambia moneda ni sentido de una deuda con pagos, ni la moneda de una meta con aportes', async () => {
    const account = await makeAccount({ openingBalance: 100_000 });
    const debt = await createDebt({ name: 'Préstamo', direction: 'i_owe', principal: 50_000, currency: 'PEN', startDate: '2026-01-01' });
    const goal = await createGoal({ name: 'Viaje', targetAmount: 50_000, currency: 'PEN', color: '#2f6f4f' });
    const copy = clone(await exportBackup());
    const debtRow = copy.data.debts.find((candidate) => candidate.id === debt.id);
    const goalRow = copy.data.goals.find((candidate) => candidate.id === goal.id);
    if (!debtRow || !goalRow) throw new Error('faltan filas');
    debtRow.direction = 'owed_to_me';
    goalRow.currency = 'USD';
    await registerDebtPayment({ debtId: debt.id, accountId: account.id, date: '2026-01-05', amount: 1_000 });
    await addContribution({ goalId: goal.id, date: '2026-01-06', amount: 2_000 });
    const before = await snapshot();
    await expect(importBackup(copy, 'merge')).rejects.toMatchObject({
      code: 'INVALID_BACKUP',
      details: {
        issues: expect.arrayContaining([
          expect.stringContaining('metas: «Viaje» está en PEN y en la copia en USD'),
          expect.stringContaining('deudas: «Préstamo» cambia de moneda o de sentido'),
        ]),
      },
    });
    expect(await snapshot()).toEqual(before);
  });
});

describe('borrado total', () => {
  it('limpia también las preferencias guardadas en localStorage', async () => {
    window.localStorage.setItem('organizador-financiero:tema', 'dark');
    window.localStorage.setItem('organizador-financiero:ultima-cuenta', 'id-que-ya-no-existe');
    window.localStorage.setItem('otra-app:clave', 'no se toca');
    await wipeAllData();
    expect(window.localStorage.getItem('organizador-financiero:tema')).toBeNull();
    expect(window.localStorage.getItem('organizador-financiero:ultima-cuenta')).toBeNull();
    expect(window.localStorage.getItem('otra-app:clave')).toBe('no se toca');
  });

  it('restaurar reemplazando olvida la última cuenta usada pero conserva el tema', async () => {
    const backup = clone(await exportBackup());
    window.localStorage.setItem('organizador-financiero:tema', 'dark');
    window.localStorage.setItem('organizador-financiero:ultima-cuenta', 'vieja');
    await importBackup(backup, 'replace');
    expect(window.localStorage.getItem('organizador-financiero:ultima-cuenta')).toBeNull();
    expect(window.localStorage.getItem('organizador-financiero:tema')).toBe('dark');
    clearLocalPreferences();
    expect(window.localStorage.length).toBe(0);
  });
});
