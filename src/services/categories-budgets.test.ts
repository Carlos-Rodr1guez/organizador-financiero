import { db, resetDatabase } from '@/db/db';
import { DEFAULT_CATEGORIES } from '@/domain/constants';
import {
  copyBudgets,
  copyBudgetsFromPreviousMonth,
  deleteBudget,
  getBudgetMonthSummary,
  listBudgetsForMonth,
  setBudget,
} from './budgets';
import {
  archiveCategory,
  createCategory,
  deleteCategory,
  getCategory,
  getCategoryUsage,
  listCategories,
  restoreDefaultCategories,
  unarchiveCategory,
  updateCategory,
} from './categories';
import { createRecurringRule } from './recurring';
import { setExchangeRate } from './settings';
import { expectCode, FOOD, makeAccount, RENT, SALARY, snapshot } from './testkit';
import { createTransaction, createTransfer } from './transactions';

beforeEach(() => resetDatabase());

const newCategory = (overrides: Partial<Parameters<typeof createCategory>[0]> = {}) =>
  createCategory({ name: 'Mascotas', kind: 'expense', color: '#3566a8', icon: 'paw-print', ...overrides });

describe('categorías', () => {
  it('crea, valida y evita nombres repetidos dentro del mismo tipo', async () => {
    const created = await newCategory({ name: '  Mascotas ' });
    expect(created).toMatchObject({ name: 'Mascotas', kind: 'expense', archived: false });
    await expectCode(newCategory({ name: 'MASCOTAS' }), 'DUPLICATE');
    await expectCode(newCategory({ name: 'alimentacion' }), 'DUPLICATE');
    // El mismo nombre sí vale en el otro tipo.
    await expect(newCategory({ kind: 'income' })).resolves.toMatchObject({ kind: 'income' });
    await expectCode(newCategory({ name: '' }), 'VALIDATION');
    await expectCode(newCategory({ name: 'x'.repeat(41) }), 'VALIDATION');
    await expectCode(newCategory({ name: 'Otra', color: 'rojo' }), 'VALIDATION');
    await expectCode(newCategory({ name: 'Otra', icon: ' ' }), 'VALIDATION');
    await expectCode(newCategory({ name: 'Otra', kind: 'transfer' as 'expense' }), 'VALIDATION');
  });

  it('el nombre de una categoría archivada sigue reservado', async () => {
    const created = await newCategory();
    await archiveCategory(created.id);
    await expectCode(newCategory(), 'DUPLICATE');
  });

  it('lista gastos antes que ingresos, por nombre, y filtra', async () => {
    const all = await listCategories();
    expect(all).toHaveLength(DEFAULT_CATEGORIES.length);
    const kinds = all.map((category) => category.kind);
    expect(kinds.lastIndexOf('expense')).toBeLessThan(kinds.indexOf('income'));
    const expenses = await listCategories({ kind: 'expense' });
    expect(expenses[0]?.name).toBe('Alimentación');
    expect(expenses.map((category) => category.name)).toEqual(
      [...expenses.map((category) => category.name)].sort((a, b) => a.localeCompare(b, 'es')),
    );
    await archiveCategory(FOOD);
    expect((await listCategories({ kind: 'expense' })).some((category) => category.id === FOOD)).toBe(false);
    expect((await listCategories({ includeArchived: true })).some((category) => category.id === FOOD)).toBe(true);
  });

  it('archivar y reactivar son idempotentes', async () => {
    expect((await archiveCategory(FOOD)).archived).toBe(true);
    expect((await archiveCategory(FOOD)).archived).toBe(true);
    expect((await unarchiveCategory(FOOD)).archived).toBe(false);
    expect((await unarchiveCategory(FOOD)).archived).toBe(false);
    await expectCode(archiveCategory('nope'), 'NOT_FOUND');
    await expectCode(unarchiveCategory('nope'), 'NOT_FOUND');
  });

  it('edita y solo deja cambiar el tipo si no tiene nada asociado', async () => {
    const created = await newCategory();
    expect(await updateCategory(created.id, { name: 'Perro', color: '#c2504a' })).toMatchObject({ name: 'Perro', color: '#c2504a', icon: 'paw-print' });
    expect((await updateCategory(created.id, { kind: 'income' })).kind).toBe('income');
    await expectCode(updateCategory(created.id, { name: 'Sueldo' }), 'DUPLICATE');
    await expectCode(updateCategory(created.id, { name: ' ' }), 'VALIDATION');
    await expectCode(updateCategory('nope', { name: 'x' }), 'NOT_FOUND');

    const account = await makeAccount();
    await createTransaction({ type: 'expense', date: '2026-01-01', amount: 100, accountId: account.id, categoryId: FOOD });
    await expect(updateCategory(FOOD, { kind: 'income' })).rejects.toMatchObject({
      code: 'IN_USE',
      details: { usage: { transactions: 1, budgets: 0, recurringRules: 0 } },
    });
    await setBudget({ categoryId: RENT, month: '2026-01', amount: 100 });
    await expectCode(updateCategory(RENT, { kind: 'income' }), 'IN_USE');
  });

  it('borra sin más una categoría sin uso y bloquea si tiene datos', async () => {
    const created = await newCategory();
    await deleteCategory(created.id);
    expect(await getCategory(created.id)).toBeUndefined();
    await expectCode(deleteCategory(created.id), 'NOT_FOUND');

    const account = await makeAccount();
    await createTransaction({ type: 'expense', date: '2026-01-01', amount: 100, accountId: account.id, categoryId: FOOD });
    await setBudget({ categoryId: FOOD, month: '2026-01', amount: 5_000 });
    await createRecurringRule({ template: { type: 'expense', amount: 1, accountId: account.id, categoryId: FOOD }, frequency: 'monthly', startDate: '2026-01-01' });
    expect(await getCategoryUsage(FOOD)).toEqual({ transactions: 1, budgets: 1, recurringRules: 1 });
    const before = await snapshot();
    await expect(deleteCategory(FOOD)).rejects.toMatchObject({
      code: 'IN_USE',
      details: { usage: { transactions: 1, budgets: 1, recurringRules: 1 } },
    });
    await expectCode(deleteCategory(FOOD, { reassignTo: FOOD }), 'VALIDATION');
    await expectCode(deleteCategory(FOOD, { reassignTo: SALARY }), 'VALIDATION');
    await expectCode(deleteCategory(FOOD, { reassignTo: 'nope' }), 'VALIDATION');
    expect(await snapshot()).toEqual(before);
  });

  it('reasigna movimientos, plantillas y presupuestos (sumando si el destino ya tenía)', async () => {
    const account = await makeAccount();
    const tx = await createTransaction({ type: 'expense', date: '2026-01-01', amount: 100, accountId: account.id, categoryId: FOOD });
    const rule = await createRecurringRule({ template: { type: 'expense', amount: 1, accountId: account.id, categoryId: FOOD }, frequency: 'monthly', startDate: '2026-01-01' });
    await setBudget({ categoryId: FOOD, month: '2026-01', amount: 5_000 });
    await setBudget({ categoryId: FOOD, month: '2026-02', amount: 7_000 });
    const existing = await setBudget({ categoryId: RENT, month: '2026-01', amount: 1_234 });

    await deleteCategory(FOOD, { reassignTo: RENT });

    expect(await getCategory(FOOD)).toBeUndefined();
    expect((await db.transactions.get(tx.id))?.categoryId).toBe(RENT);
    expect((await db.recurringRules.get(rule.id))?.template.categoryId).toBe(RENT);
    const budgets = await db.budgets.toArray();
    expect(budgets).toHaveLength(2);
    expect(budgets.find((budget) => budget.month === '2026-01')).toEqual({ ...existing, amount: 6_234 });
    expect(budgets.find((budget) => budget.month === '2026-02')).toMatchObject({ categoryId: RENT, amount: 7_000 });
    expect(await getCategoryUsage(RENT)).toEqual({ transactions: 1, budgets: 2, recurringRules: 1 });
  });

  it('con reassignTo null deja los movimientos sin categoría y borra sus presupuestos', async () => {
    const account = await makeAccount();
    const tx = await createTransaction({ type: 'expense', date: '2026-01-01', amount: 100, accountId: account.id, categoryId: FOOD });
    const rule = await createRecurringRule({ template: { type: 'expense', amount: 1, accountId: account.id, categoryId: FOOD }, frequency: 'monthly', startDate: '2026-01-01' });
    await setBudget({ categoryId: FOOD, month: '2026-01', amount: 5_000 });
    await deleteCategory(FOOD, { reassignTo: null });
    expect(await db.transactions.get(tx.id)).not.toHaveProperty('categoryId');
    expect((await db.recurringRules.get(rule.id))?.template).not.toHaveProperty('categoryId');
    expect(await db.budgets.count()).toBe(0);
    expect(await db.categories.get(FOOD)).toBeUndefined();
  });

  it('restaura las categorías por defecto que falten o estén archivadas', async () => {
    expect(await restoreDefaultCategories()).toBe(0);
    await archiveCategory(FOOD);
    await deleteCategory(RENT);
    await deleteCategory(SALARY);
    // Una categoría propia ya usa el nombre de una de fábrica: no se duplica.
    const custom = await newCategory({ name: 'vivienda' });
    expect(await restoreDefaultCategories()).toBe(2);
    expect((await getCategory(FOOD))?.archived).toBe(false);
    expect(await getCategory(SALARY)).toMatchObject({ name: 'Sueldo' });
    expect(await getCategory(RENT)).toBeUndefined();
    expect(await getCategory(custom.id)).toEqual(custom);
    expect(await restoreDefaultCategories()).toBe(0);
  });
});

describe('presupuestos', () => {
  it('crea y actualiza (upsert) un único presupuesto por categoría y mes', async () => {
    const first = await setBudget({ categoryId: FOOD, month: '2026-03', amount: 50_000 });
    const second = await setBudget({ categoryId: FOOD, month: '2026-03', amount: 65_000 });
    expect(second).toEqual({ ...first, amount: 65_000 });
    await setBudget({ categoryId: FOOD, month: '2026-04', amount: 1 });
    await setBudget({ categoryId: RENT, month: '2026-03', amount: 2 });
    expect(await db.budgets.count()).toBe(3);
    expect((await listBudgetsForMonth('2026-03')).map((budget) => budget.amount).sort((a, b) => a - b)).toEqual([2, 65_000]);
    expect(await listBudgetsForMonth('2026-05')).toEqual([]);
  });

  it('valida importe, mes y categoría', async () => {
    const base = { categoryId: FOOD, month: '2026-03', amount: 100 };
    await expectCode(setBudget({ ...base, amount: 0 }), 'VALIDATION');
    await expectCode(setBudget({ ...base, amount: -5 }), 'VALIDATION');
    await expectCode(setBudget({ ...base, amount: 1.5 }), 'VALIDATION');
    await expectCode(setBudget({ ...base, month: '2026-13' }), 'VALIDATION');
    await expectCode(setBudget({ ...base, month: '2026-3' }), 'VALIDATION');
    await expectCode(setBudget({ ...base, categoryId: SALARY }), 'VALIDATION');
    await expectCode(setBudget({ ...base, categoryId: 'nope' }), 'NOT_FOUND');
    await archiveCategory(FOOD);
    await expectCode(setBudget(base), 'ARCHIVED');
    await expectCode(listBudgetsForMonth('marzo'), 'VALIDATION');
    await expectCode(getBudgetMonthSummary('2026-00'), 'VALIDATION');
    await expectCode(deleteBudget('nope'), 'NOT_FOUND');
    expect(await db.budgets.count()).toBe(0);
  });

  it('resume gastado, restante y gasto sin presupuesto, en moneda base', async () => {
    const pen = await makeAccount();
    const usd = await makeAccount({ currency: 'USD' });
    const eur = await makeAccount({ currency: 'EUR' });
    await setExchangeRate('USD', '3.75');
    await setBudget({ categoryId: FOOD, month: '2026-02', amount: 30_000 });
    await setBudget({ categoryId: RENT, month: '2026-02', amount: 100_000 });
    // Dentro del mes (febrero de 28 días): primer y último día incluidos.
    await createTransaction({ type: 'expense', date: '2026-02-01', amount: 10_000, accountId: pen.id, categoryId: FOOD });
    await createTransaction({ type: 'expense', date: '2026-02-28', amount: 8_000, accountId: usd.id, categoryId: FOOD });
    await createTransaction({ type: 'expense', date: '2026-02-10', amount: 3_333, accountId: pen.id, categoryId: 'default-expense-ocio' });
    await createTransaction({ type: 'expense', date: '2026-02-11', amount: 777, accountId: pen.id });
    await createTransaction({ type: 'expense', date: '2026-02-12', amount: 4_000, accountId: eur.id, categoryId: RENT });
    // Fuera del mes, ingresos y transferencias: no cuentan.
    await createTransaction({ type: 'expense', date: '2026-01-31', amount: 99_999, accountId: pen.id, categoryId: FOOD });
    await createTransaction({ type: 'expense', date: '2026-03-01', amount: 99_999, accountId: pen.id, categoryId: FOOD });
    await createTransaction({ type: 'income', date: '2026-02-05', amount: 500_000, accountId: pen.id, categoryId: SALARY });
    await createTransfer({ date: '2026-02-06', amount: 1_000, fromAccountId: pen.id, toAccountId: eur.id, toAmount: 250 });

    const summary = await getBudgetMonthSummary('2026-02');
    expect(summary).toMatchObject({
      month: '2026-02',
      currency: 'PEN',
      totalBudgeted: 130_000,
      totalSpent: 40_000,
      totalRemaining: 90_000,
      missingRates: ['EUR'],
    });
    expect(summary.items.map((item) => [item.category.id, item.spent, item.remaining, item.pct, item.overspent])).toEqual([
      [FOOD, 40_000, -10_000, 133.33, true],
      [RENT, 0, 100_000, 0, false],
    ]);
    expect(summary.unbudgeted.map((item) => [item.category?.id ?? null, item.spent])).toEqual([
      ['default-expense-ocio', 3_333],
      [null, 777],
    ]);
  });

  it('gastar exactamente el presupuesto no es excederse', async () => {
    const pen = await makeAccount();
    await setBudget({ categoryId: FOOD, month: '2028-02', amount: 2_900 });
    await createTransaction({ type: 'expense', date: '2028-02-29', amount: 2_900, accountId: pen.id, categoryId: FOOD });
    const summary = await getBudgetMonthSummary('2028-02');
    expect(summary.items[0]).toMatchObject({ spent: 2_900, remaining: 0, pct: 100, overspent: false });
  });

  it('copia presupuestos entre meses saltando existentes y archivadas', async () => {
    await setBudget({ categoryId: FOOD, month: '2026-01', amount: 100 });
    await setBudget({ categoryId: RENT, month: '2026-01', amount: 200 });
    await setBudget({ categoryId: 'default-expense-ocio', month: '2026-01', amount: 300 });
    const kept = await setBudget({ categoryId: RENT, month: '2026-02', amount: 999 });
    await archiveCategory('default-expense-ocio');

    expect(await copyBudgets('2026-01', '2026-02')).toEqual({ copied: 1, skipped: 2 });
    expect((await listBudgetsForMonth('2026-02')).map((budget) => [budget.categoryId, budget.amount]).sort()).toEqual([
      [FOOD, 100],
      [RENT, 999],
    ]);
    expect(await copyBudgets('2026-01', '2026-02', { overwrite: true })).toEqual({ copied: 2, skipped: 1 });
    const february = await listBudgetsForMonth('2026-02');
    expect(february.find((budget) => budget.categoryId === RENT)).toEqual({ ...kept, amount: 200 });
    expect(await listBudgetsForMonth('2026-01')).toHaveLength(3);

    // Enero → diciembre del año anterior con el atajo, y validaciones.
    expect(await copyBudgetsFromPreviousMonth('2026-03')).toEqual({ copied: 2, skipped: 0 });
    expect(await copyBudgetsFromPreviousMonth('2027-01')).toEqual({ copied: 0, skipped: 0 });
    await expectCode(copyBudgets('2026-01', '2026-01'), 'VALIDATION');
    await expectCode(copyBudgets('2026-01', 'feb'), 'VALIDATION');
    await expectCode(copyBudgetsFromPreviousMonth('2026'), 'VALIDATION');
  });

  it('borra un presupuesto', async () => {
    const budget = await setBudget({ categoryId: FOOD, month: '2026-01', amount: 100 });
    await deleteBudget(budget.id);
    expect(await db.budgets.count()).toBe(0);
  });
});
