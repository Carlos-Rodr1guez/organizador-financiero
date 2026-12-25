/**
 * Hooks de lectura reactiva. Cada hook envuelve un servicio de lectura con
 * `useLiveQuery` (dexie-react-hooks): se vuelve a ejecutar solo cuando cambia
 * alguna fila que la consulta leyó, también desde otra pestaña.
 *
 * Convenciones:
 * - Devuelven `undefined` MIENTRAS CARGAN. Al cambiar de argumentos, dexie
 *   puede devolver un instante el resultado anterior hasta tener el nuevo.
 * - Los hooks de UNA entidad por id devuelven `null` si no existe (o si el id
 *   es `undefined`), para distinguirlo de «cargando».
 * - Los argumentos objeto (filtros, opciones) se comparan por contenido
 *   (JSON), así que se pueden pasar literales sin `useMemo`.
 * - Si el servicio lanza un error que no sea `NOT_FOUND`, el hook lo relanza
 *   durante el render: lo captura el error boundary de la app.
 *
 * Requisito para los servicios de lectura: dentro de la consulta solo se
 * pueden esperar (`await`) operaciones de Dexie; esperar otra cosa (timers,
 * WebCrypto…) rompe el seguimiento reactivo.
 *
 * Las ESCRITURAS no pasan por hooks: se llama al servicio directamente
 * (`await createTransaction(…)`) y los hooks afectados se actualizan solos.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { isDomainError } from '@/domain/errors';
import type {
  Account,
  Budget,
  Category,
  CurrencyCode,
  DateRange,
  Debt,
  Goal,
  GoalContribution,
  ID,
  ISODate,
  Minor,
  RecurringRule,
  Settings,
  Transaction,
  YearMonth,
} from '@/domain/types';
import type { Granularity } from '@/lib/dates';
import * as accounts from '@/services/accounts';
import * as budgets from '@/services/budgets';
import * as categories from '@/services/categories';
import * as debts from '@/services/debts';
import * as goals from '@/services/goals';
import * as recurring from '@/services/recurring';
import * as reports from '@/services/reports';
import * as settings from '@/services/settings';
import * as transactions from '@/services/transactions';

/** Clave estable por contenido para usar objetos como dependencia. */
function keyOf(value: unknown): string {
  return value === undefined ? '' : JSON.stringify(value);
}

/** Convierte `undefined` y el error `NOT_FOUND` en `null` («no existe»). */
async function orNull<T>(load: () => Promise<T | undefined>): Promise<T | null> {
  try {
    return (await load()) ?? null;
  } catch (error) {
    if (isDomainError(error) && error.code === 'NOT_FOUND') return null;
    throw error;
  }
}

// ── Ajustes ────────────────────────────────────────────────────────────────

export function useSettings(): Settings | undefined {
  return useLiveQuery(() => settings.getSettings(), []);
}

/** Monedas en uso, con la base primero. */
export function useUsedCurrencies(): CurrencyCode[] | undefined {
  return useLiveQuery(() => settings.listUsedCurrencies(), []);
}

/** Monedas en uso sin tipo de cambio (para avisar en inicio y ajustes). */
export function useMissingRates(): CurrencyCode[] | undefined {
  return useLiveQuery(() => settings.listMissingRates(), []);
}

// ── Cuentas ────────────────────────────────────────────────────────────────

export function useAccounts(options?: accounts.ListAccountsOptions): Account[] | undefined {
  return useLiveQuery(() => accounts.listAccounts(options), [keyOf(options)]);
}

export function useAccount(id: ID | undefined): Account | null | undefined {
  return useLiveQuery(() => orNull(async () => (id ? accounts.getAccount(id) : undefined)), [id]);
}

export function useAccountBalances(
  options?: accounts.ListAccountsOptions & { asOf?: ISODate },
): accounts.AccountBalance[] | undefined {
  return useLiveQuery(() => accounts.getAccountBalances(options), [keyOf(options)]);
}

export function useAccountBalance(id: ID | undefined, asOf?: ISODate): Minor | null | undefined {
  return useLiveQuery(
    () => orNull(async () => (id ? accounts.getAccountBalance(id, asOf) : undefined)),
    [id, asOf],
  );
}

export function useAccountUsage(id: ID | undefined): accounts.AccountUsage | null | undefined {
  return useLiveQuery(() => orNull(async () => (id ? accounts.getAccountUsage(id) : undefined)), [id]);
}

export function useNetWorth(asOf?: ISODate): accounts.NetWorthSummary | undefined {
  return useLiveQuery(() => accounts.getNetWorth(asOf), [asOf]);
}

export function useCreditCardSummary(
  accountId: ID | undefined,
  today?: ISODate,
): accounts.CreditCardSummary | null | undefined {
  return useLiveQuery(
    () => orNull(async () => (accountId ? accounts.getCreditCardSummary(accountId, today) : undefined)),
    [accountId, today],
  );
}

// ── Categorías ─────────────────────────────────────────────────────────────

export function useCategories(options?: categories.ListCategoriesOptions): Category[] | undefined {
  return useLiveQuery(() => categories.listCategories(options), [keyOf(options)]);
}

export function useCategory(id: ID | undefined): Category | null | undefined {
  return useLiveQuery(() => orNull(async () => (id ? categories.getCategory(id) : undefined)), [id]);
}

export function useCategoryUsage(id: ID | undefined): categories.CategoryUsage | null | undefined {
  return useLiveQuery(
    () => orNull(async () => (id ? categories.getCategoryUsage(id) : undefined)),
    [id],
  );
}

// ── Movimientos ────────────────────────────────────────────────────────────

export function useTransactions(
  filters?: transactions.TransactionFilters,
  options?: transactions.ListTransactionsOptions,
): Transaction[] | undefined {
  return useLiveQuery(
    () => transactions.listTransactions(filters, options),
    [keyOf(filters), keyOf(options)],
  );
}

export function useTransactionCount(filters?: transactions.TransactionFilters): number | undefined {
  return useLiveQuery(() => transactions.countTransactions(filters), [keyOf(filters)]);
}

export function useTransaction(id: ID | undefined): Transaction | null | undefined {
  return useLiveQuery(() => orNull(async () => (id ? transactions.getTransaction(id) : undefined)), [id]);
}

export function useTransactionTotals(
  filters?: transactions.TransactionFilters,
): transactions.TransactionTotals | undefined {
  return useLiveQuery(() => transactions.getTransactionTotals(filters), [keyOf(filters)]);
}

/** Etiquetas existentes, para autocompletar. */
export function useTags(): string[] | undefined {
  return useLiveQuery(() => transactions.listTags(), []);
}

// ── Presupuestos ───────────────────────────────────────────────────────────

/** Presupuestos del mes con gastado, restante y totales. */
export function useBudgetsForMonth(month: YearMonth): budgets.BudgetMonthSummary | undefined {
  return useLiveQuery(() => budgets.getBudgetMonthSummary(month), [month]);
}

/** Solo las filas de presupuesto del mes, sin calcular gasto. */
export function useBudgetRows(month: YearMonth): Budget[] | undefined {
  return useLiveQuery(() => budgets.listBudgetsForMonth(month), [month]);
}

// ── Metas ──────────────────────────────────────────────────────────────────

export function useGoals(options?: goals.ListGoalsOptions): Goal[] | undefined {
  return useLiveQuery(() => goals.listGoals(options), [keyOf(options)]);
}

export function useGoal(id: ID | undefined): Goal | null | undefined {
  return useLiveQuery(() => orNull(async () => (id ? goals.getGoal(id) : undefined)), [id]);
}

/** Progreso de todas las metas (ahorrado, restante, aporte mensual necesario). */
export function useGoalsProgress(
  options?: goals.ListGoalsOptions & { today?: ISODate },
): goals.GoalProgress[] | undefined {
  return useLiveQuery(() => goals.listGoalProgress(options), [keyOf(options)]);
}

export function useGoalProgress(
  goalId: ID | undefined,
  today?: ISODate,
): goals.GoalProgress | null | undefined {
  return useLiveQuery(
    () => orNull(async () => (goalId ? goals.getGoalProgress(goalId, today) : undefined)),
    [goalId, today],
  );
}

export function useGoalContributions(goalId: ID | undefined): GoalContribution[] | null | undefined {
  return useLiveQuery(
    () => orNull(async () => (goalId ? goals.listContributions(goalId) : undefined)),
    [goalId],
  );
}

// ── Deudas ─────────────────────────────────────────────────────────────────

export function useDebts(options?: debts.ListDebtsOptions): Debt[] | undefined {
  return useLiveQuery(() => debts.listDebts(options), [keyOf(options)]);
}

export function useDebt(id: ID | undefined): Debt | null | undefined {
  return useLiveQuery(() => orNull(async () => (id ? debts.getDebt(id) : undefined)), [id]);
}

/** Estado de todas las deudas (pagado, pendiente, interés estimado, vencimiento). */
export function useDebtStatuses(
  options?: debts.ListDebtsOptions & { today?: ISODate },
): debts.DebtStatus[] | undefined {
  return useLiveQuery(() => debts.listDebtStatuses(options), [keyOf(options)]);
}

export function useDebtStatus(
  debtId: ID | undefined,
  today?: ISODate,
): debts.DebtStatus | null | undefined {
  return useLiveQuery(
    () => orNull(async () => (debtId ? debts.getDebtStatus(debtId, today) : undefined)),
    [debtId, today],
  );
}

export function useDebtPayments(debtId: ID | undefined): Transaction[] | null | undefined {
  return useLiveQuery(
    () => orNull(async () => (debtId ? debts.listDebtPayments(debtId) : undefined)),
    [debtId],
  );
}

export function useDebtTotals(): debts.DebtTotals | undefined {
  return useLiveQuery(() => debts.getDebtTotals(), []);
}

// ── Recurrentes ────────────────────────────────────────────────────────────

export function useRecurringRules(options?: recurring.ListRecurringOptions): RecurringRule[] | undefined {
  return useLiveQuery(() => recurring.listRecurringRules(options), [keyOf(options)]);
}

/** Reglas activas con ocurrencias vencidas a `today` (por defecto, hoy). */
export function useDueRecurring(today?: ISODate): recurring.DueRecurring[] | undefined {
  return useLiveQuery(() => recurring.listDueRecurring(today), [today]);
}

// ── Informes ───────────────────────────────────────────────────────────────

export function useReportSummary(filters: reports.ReportFilters): reports.PeriodSummary | undefined {
  return useLiveQuery(() => reports.getPeriodSummary(filters), [keyOf(filters)]);
}

export function useReportMonthlySeries(filters: reports.ReportFilters): reports.MonthlySeries | undefined {
  return useLiveQuery(() => reports.getMonthlySeries(filters), [keyOf(filters)]);
}

export function useReportCategoryBreakdown(
  filters: reports.ReportFilters,
  kind: Category['kind'] = 'expense',
): reports.CategoryBreakdown | undefined {
  return useLiveQuery(() => reports.getCategoryBreakdown(filters, kind), [keyOf(filters), kind]);
}

export function useReportNetWorthSeries(
  filters: Pick<reports.ReportFilters, 'range' | 'accountIds'>,
  granularity: Granularity = 'month',
): reports.NetWorthSeries | undefined {
  return useLiveQuery(
    () => reports.getNetWorthSeries(filters, granularity),
    [keyOf(filters), granularity],
  );
}

export function useReportCashFlow(
  filters: reports.ReportFilters,
  granularity: Granularity = 'month',
): reports.CashFlowSeries | undefined {
  return useLiveQuery(() => reports.getCashFlow(filters, granularity), [keyOf(filters), granularity]);
}

/** Compara `current` con `previous` (por defecto, el periodo inmediatamente anterior). */
export function useReportComparison(
  current: DateRange,
  previous?: DateRange,
  filters?: Omit<reports.ReportFilters, 'range'>,
): reports.PeriodComparison | undefined {
  return useLiveQuery(
    () => reports.comparePeriods(current, previous, filters),
    [keyOf(current), keyOf(previous), keyOf(filters)],
  );
}
