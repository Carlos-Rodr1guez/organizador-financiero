/**
 * Lecturas propias de la página de reportes que aún no tienen hook en
 * `@/hooks/queries`. Siguen las mismas reglas: solo llaman a servicios de
 * lectura dentro de `useLiveQuery` y devuelven `undefined` mientras cargan.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import type { CurrencyCode, Minor, Transaction, YearMonth } from '@/domain/types';
import { convertToBase } from '@/lib/money';
import { listAccounts } from '@/services/accounts';
import { getBudgetMonthSummary, type BudgetMonthSummary } from '@/services/budgets';
import { listCategories } from '@/services/categories';
import type { ReportFilters } from '@/services/reports';
import { getSettings } from '@/services/settings';
import { listTransactions } from '@/services/transactions';

export interface LargestExpense {
  transaction: Transaction;
  /** Moneda de la cuenta del movimiento (la del importe mostrado). */
  currency: CurrencyCode;
  accountName: string;
  /** `null` = sin categoría. */
  categoryName: string | null;
}

/**
 * El gasto individual más alto del periodo con los filtros del reporte.
 * No suma ni recalcula nada: elige un movimiento. Para comparar gastos en
 * distintas monedas usa `convertToBase` (la misma conversión de los informes)
 * y, como ellos, deja fuera las monedas sin tipo de cambio.
 * Devuelve `null` si no hay gastos.
 */
export function useLargestExpense(filters: ReportFilters): LargestExpense | null | undefined {
  return useLiveQuery(async (): Promise<LargestExpense | null> => {
    const [settings, accounts, categories, expenses] = await Promise.all([
      getSettings(),
      listAccounts({ includeArchived: true }),
      listCategories({ includeArchived: true }),
      listTransactions({
        from: filters.range.from,
        to: filters.range.to,
        accountIds: filters.accountIds ?? [],
        categoryIds: filters.categoryIds ?? [],
        uncategorized: filters.uncategorized === true,
        types: ['expense'],
      }),
    ]);
    const accountById = new Map(accounts.map((account) => [account.id, account]));
    let best: { transaction: Transaction; inBase: Minor } | null = null;
    for (const transaction of expenses) {
      const account = accountById.get(transaction.accountId);
      if (!account) continue;
      const inBase = convertToBase(transaction.amount, account.currency, settings);
      if (inBase === null) continue;
      if (best === null || inBase > best.inBase) best = { transaction, inBase };
    }
    if (best === null) return null;
    const account = accountById.get(best.transaction.accountId);
    const category = categories.find((item) => item.id === best.transaction.categoryId);
    return {
      transaction: best.transaction,
      currency: account?.currency ?? settings.baseCurrency,
      accountName: account?.name ?? '',
      categoryName: category?.name ?? null,
    };
  }, [JSON.stringify(filters)]);
}

/** Resumen de presupuestos (servicio `getBudgetMonthSummary`) de varios meses, en el mismo orden. */
export function useBudgetMonths(months: readonly YearMonth[]): BudgetMonthSummary[] | undefined {
  return useLiveQuery(
    () => Promise.all(months.map((month) => getBudgetMonthSummary(month))),
    [months.join(',')],
  );
}
