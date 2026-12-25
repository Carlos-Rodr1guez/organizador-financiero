/**
 * Servicio de presupuestos mensuales por categoría de gasto.
 * CONTRATO: firmas estables; ver docs/CONTRATO.md.
 *
 * - Un presupuesto es único por `categoryId` + `month` (índice único en la base).
 * - Su importe va en la MONEDA BASE vigente. Si el usuario cambia de moneda
 *   base, los importes no se reconvierten: `setBaseCurrency` lo advierte.
 * - «Gastado» = suma de los gastos (`expense`) de esa categoría con fecha en
 *   el mes, de TODAS las cuentas, convertidos a moneda base uno a uno.
 */
import { db } from '@/db/db';
import { countsAsIncomeOrExpense } from '@/domain/calc/debts';
import { newId } from '@/domain/types';
import { monthRange, previousMonth } from '@/lib/dates';
import { addMoney, convertToBase, ratioPct } from '@/lib/money';
import { fail, nameCollator, readSettings, requireMonth, requirePositive } from './_shared';
import type { Budget, Category, CurrencyCode, ID, Minor, YearMonth } from '@/domain/types';

export interface SetBudgetInput {
  /** Debe existir y ser de `kind: 'expense'`. */
  categoryId: ID;
  month: YearMonth;
  /** Entero > 0 en moneda base. Para quitar el presupuesto se usa `deleteBudget`. */
  amount: Minor;
}

export interface BudgetStatus {
  budget: Budget;
  category: Category;
  /** Gastado en el mes, en moneda base (≥ 0). */
  spent: Minor;
  /** `budget.amount − spent`; negativo si se excedió. */
  remaining: Minor;
  /** `spent / budget.amount` en porcentaje con 2 decimales (puede superar 100). */
  pct: number;
  overspent: boolean;
}

export interface UnbudgetedSpending {
  /** `null` = gastos sin categoría. */
  category: Category | null;
  spent: Minor;
}

export interface BudgetMonthSummary {
  month: YearMonth;
  /** Moneda base. */
  currency: CurrencyCode;
  /** Un elemento por presupuesto del mes, ordenado por nombre de categoría. */
  items: BudgetStatus[];
  totalBudgeted: Minor;
  /** Gastado solo en categorías CON presupuesto. */
  totalSpent: Minor;
  /** `totalBudgeted − totalSpent`. */
  totalRemaining: Minor;
  /** Gasto del mes en categorías sin presupuesto, de mayor a menor. */
  unbudgeted: UnbudgetedSpending[];
  /** Monedas sin tipo de cambio; sus gastos no están incluidos. */
  missingRates: CurrencyCode[];
}

export interface CopyBudgetsOptions {
  /** `true`: reemplaza los importes que ya existan en el mes destino. Por defecto `false` (se saltan). */
  overwrite?: boolean;
}

export interface CopyBudgetsResult {
  /** Presupuestos creados o reemplazados en el mes destino. */
  copied: number;
  /** Presupuestos del origen omitidos (ya existían, o su categoría está archivada). */
  skipped: number;
}

function budgetFor(categoryId: ID, month: YearMonth): Promise<Budget | undefined> {
  return db.budgets.where('[categoryId+month]').equals([categoryId, month]).first();
}

/** Presupuestos de un mes, sin calcular gasto. @throws DomainError `VALIDATION` (mes mal formado). */
export async function listBudgetsForMonth(month: YearMonth): Promise<Budget[]> {
  requireMonth(month);
  return db.budgets.where('month').equals(month).toArray();
}

/** Presupuestos del mes con gastado, restante y totales. @throws DomainError `VALIDATION`. */
export async function getBudgetMonthSummary(month: YearMonth): Promise<BudgetMonthSummary> {
  const range = monthRange(requireMonth(month));
  const [settings, budgets, categories, accounts, transactions] = await Promise.all([
    readSettings(),
    db.budgets.where('month').equals(month).toArray(),
    db.categories.toArray(),
    db.accounts.toArray(),
    db.transactions.where('date').between(range.from, range.to, true, true).toArray(),
  ]);
  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const currencyOf = new Map(accounts.map((account) => [account.id, account.currency]));
  const collator = nameCollator(settings.locale);

  // Gasto del mes por categoría (`null` = sin categoría), convertido movimiento a movimiento.
  const spentBy = new Map<ID | null, Minor>();
  const missing = new Set<CurrencyCode>();
  for (const tx of transactions) {
    // Los pagos de deuda no son gasto (ver `countsAsIncomeOrExpense`).
    if (tx.type !== 'expense' || !countsAsIncomeOrExpense(tx)) continue;
    const currency = currencyOf.get(tx.accountId);
    if (currency === undefined) continue;
    const amount = convertToBase(tx.amount, currency, settings);
    if (amount === null) {
      missing.add(currency);
      continue;
    }
    const key = tx.categoryId !== undefined && categoryById.has(tx.categoryId) ? tx.categoryId : null;
    spentBy.set(key, addMoney(spentBy.get(key) ?? 0, amount));
  }

  const items: BudgetStatus[] = [];
  const budgeted = new Set<ID>();
  let totalBudgeted = 0;
  let totalSpent = 0;
  for (const budget of budgets) {
    const category = categoryById.get(budget.categoryId);
    if (!category) continue;
    budgeted.add(category.id);
    const spent = spentBy.get(category.id) ?? 0;
    totalBudgeted = addMoney(totalBudgeted, budget.amount);
    totalSpent = addMoney(totalSpent, spent);
    items.push({
      budget,
      category,
      spent,
      remaining: budget.amount - spent,
      pct: ratioPct(spent, budget.amount) ?? 0,
      overspent: spent > budget.amount,
    });
  }
  items.sort((a, b) => collator.compare(a.category.name, b.category.name));

  const unbudgeted: UnbudgetedSpending[] = [];
  for (const [categoryId, spent] of spentBy) {
    if (spent <= 0 || (categoryId !== null && budgeted.has(categoryId))) continue;
    unbudgeted.push({
      category: categoryId === null ? null : (categoryById.get(categoryId) ?? null),
      spent,
    });
  }
  unbudgeted.sort(
    (a, b) => b.spent - a.spent || collator.compare(a.category?.name ?? '', b.category?.name ?? ''),
  );

  return {
    month,
    currency: settings.baseCurrency,
    items,
    totalBudgeted,
    totalSpent,
    totalRemaining: totalBudgeted - totalSpent,
    unbudgeted,
    missingRates: [...missing].sort(),
  };
}

/**
 * Crea o actualiza (upsert) el presupuesto de una categoría en un mes.
 * Atómico: lectura y escritura en una transacción `rw`.
 * Con la categoría archivada solo se puede cambiar el importe de un
 * presupuesto que ya existe; crear uno nuevo lanza `ARCHIVED`.
 * @throws DomainError `VALIDATION` (importe ≤ 0, mes mal formado, categoría de
 *   ingreso) · `NOT_FOUND` (categoría) · `ARCHIVED` (presupuesto nuevo para una
 *   categoría archivada).
 */
export async function setBudget(input: SetBudgetInput): Promise<Budget> {
  const month = requireMonth(input.month);
  const amount = requirePositive(input.amount, 'El presupuesto');
  return db.transaction('rw', [db.budgets, db.categories], async () => {
    const category =
      typeof input.categoryId === 'string' ? await db.categories.get(input.categoryId) : undefined;
    if (!category) fail('NOT_FOUND', 'No se encontró la categoría.', { field: 'categoryId' });
    if (category.kind !== 'expense') {
      fail('VALIDATION', 'Solo las categorías de gasto pueden tener presupuesto.', {
        field: 'categoryId',
      });
    }
    const existing = await budgetFor(category.id, month);
    // Una categoría archivada conserva sus presupuestos y su importe se puede
    // corregir; lo que no admite es un presupuesto NUEVO.
    if (category.archived && !existing) {
      fail('ARCHIVED', `La categoría «${category.name}» está archivada. Reactívala para presupuestarla.`, {
        field: 'categoryId',
      });
    }
    const budget: Budget = { id: existing?.id ?? newId(), categoryId: category.id, month, amount };
    await db.budgets.put(budget);
    return budget;
  });
}

/** @throws DomainError `NOT_FOUND`. */
export async function deleteBudget(id: ID): Promise<void> {
  await db.transaction('rw', db.budgets, async () => {
    if (typeof id !== 'string' || !(await db.budgets.get(id))) {
      fail('NOT_FOUND', 'No se encontró el presupuesto.');
    }
    await db.budgets.delete(id);
  });
}

/**
 * Copia los presupuestos de un mes a otro. Atómico. No copia presupuestos de
 * categorías archivadas.
 * @throws DomainError `VALIDATION` (meses mal formados o iguales).
 */
export async function copyBudgets(
  fromMonth: YearMonth,
  toMonth: YearMonth,
  options?: CopyBudgetsOptions,
): Promise<CopyBudgetsResult> {
  requireMonth(fromMonth, 'fromMonth');
  requireMonth(toMonth, 'toMonth');
  if (fromMonth === toMonth) {
    fail('VALIDATION', 'El mes de origen y el de destino deben ser distintos.', { field: 'toMonth' });
  }
  return db.transaction('rw', [db.budgets, db.categories], async () => {
    const source = await db.budgets.where('month').equals(fromMonth).toArray();
    let copied = 0;
    let skipped = 0;
    for (const budget of source) {
      const category = await db.categories.get(budget.categoryId);
      if (!category || category.archived) {
        skipped += 1;
        continue;
      }
      const existing = await budgetFor(budget.categoryId, toMonth);
      if (existing && options?.overwrite !== true) {
        skipped += 1;
        continue;
      }
      await db.budgets.put({
        id: existing?.id ?? newId(),
        categoryId: budget.categoryId,
        month: toMonth,
        amount: budget.amount,
      });
      copied += 1;
    }
    return { copied, skipped };
  });
}

/** Atajo: `copyBudgets(mes anterior a month, month, options)`. */
export async function copyBudgetsFromPreviousMonth(
  month: YearMonth,
  options?: CopyBudgetsOptions,
): Promise<CopyBudgetsResult> {
  return copyBudgets(previousMonth(requireMonth(month)), month, options);
}
