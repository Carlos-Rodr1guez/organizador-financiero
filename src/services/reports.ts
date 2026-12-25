/**
 * Servicio de informes. Solo lectura. CONTRATO: firmas estables; ver docs/CONTRATO.md.
 *
 * Reglas comunes:
 * - Todos los importes salen consolidados en MONEDA BASE: cada movimiento se
 *   convierte con el tipo de cambio vigente y luego se suma.
 * - Los movimientos en monedas sin tipo de cambio se EXCLUYEN de los importes
 *   y su moneda se lista en `missingRates` para que la interfaz lo avise.
 * - Los movimientos de deuda (desembolso y pagos, con `debtId`) no son ingreso
 *   ni gasto: solo cuentan en `getCashFlow` (el dinero se movió) y, a través
 *   del pendiente de la deuda, en `getNetWorthSeries`.
 * - Las transferencias no son ingreso ni gasto. Con filtro de cuentas, una
 *   transferencia que cruza la frontera del filtro (una cuenta dentro y otra
 *   fuera) solo cuenta en `getCashFlow` (como entrada o salida) y en
 *   `getNetWorthSeries`; nunca en ingresos/gastos.
 * - `categoryIds` filtra ingresos y gastos; `uncategorized` añade los que no
 *   tienen categoría. Con filtro de categorías las transferencias se ignoran.
 * - Rangos inclusivos por ambos extremos. Rango invertido → `VALIDATION`.
 */
import { db } from '@/db/db';
import {
  cashFlow,
  categoryBreakdown,
  compareBreakdowns,
  delta,
  monthlySeries,
  netWorthSeries,
  summarizePeriod,
  type LedgerContext,
  type LedgerFilters,
} from '@/domain/calc/reports';
import { paymentsByDebt } from '@/domain/calc/debts';
import type { Category, Transaction } from '@/domain/types';
import { isValidISODate, previousPeriod } from '@/lib/dates';
import { fail, readSettings } from './_shared';
import type { Granularity } from '@/lib/dates';
import type {
  CategoryKind,
  CurrencyCode,
  DateRange,
  ID,
  ISODate,
  Minor,
  YearMonth,
} from '@/domain/types';

export interface ReportFilters {
  range: DateRange;
  /** Omitido o vacío = todas las cuentas (incluidas archivadas). */
  accountIds?: ID[];
  /** Omitido o vacío = todas las categorías. */
  categoryIds?: ID[];
  /** Incluir también movimientos sin categoría cuando hay `categoryIds`. */
  uncategorized?: boolean;
}

interface ReportBase {
  /** Moneda base en la que van los importes. */
  currency: CurrencyCode;
  /** Monedas excluidas por no tener tipo de cambio. */
  missingRates: CurrencyCode[];
}

export interface PeriodSummary extends ReportBase {
  range: DateRange;
  income: Minor;
  expense: Minor;
  /** `income − expense`. */
  net: Minor;
  /** `net / income` en porcentaje con 2 decimales (negativo si se gastó más); `null` si no hubo ingresos. */
  savingsRatePct: number | null;
  /** Ingresos + gastos contados (sin transferencias). */
  transactionCount: number;
  /** Gasto medio por día del rango (`expense ÷ días`, half-even). */
  averageDailyExpense: Minor;
}

export interface MonthlyPoint {
  month: YearMonth;
  income: Minor;
  expense: Minor;
  net: Minor;
}

export interface MonthlySeries extends ReportBase {
  /** Un punto por cada mes que toca el rango, también los que no tienen movimientos (en 0). */
  points: MonthlyPoint[];
}

export interface CategorySlice {
  /** `null` = sin categoría. */
  categoryId: ID | null;
  /** Nombre de la categoría, o «Sin categoría». */
  name: string;
  color: string;
  icon: string;
  amount: Minor;
  /** Porcentaje del total, 2 decimales. */
  pct: number;
  transactionCount: number;
}

export interface CategoryBreakdown extends ReportBase {
  kind: CategoryKind;
  total: Minor;
  /** De mayor a menor importe; solo categorías con importe > 0. */
  slices: CategorySlice[];
}

export interface NetWorthPoint {
  /** Fin del intervalo al que corresponde el saldo. */
  date: ISODate;
  assets: Minor;
  liabilities: Minor;
  net: Minor;
}

export interface NetWorthSeries extends ReportBase {
  points: NetWorthPoint[];
}

export interface CashFlowPoint {
  from: ISODate;
  to: ISODate;
  /** Ingresos + transferencias que entran desde fuera del filtro de cuentas. */
  inflow: Minor;
  /** Gastos + transferencias que salen fuera del filtro de cuentas. */
  outflow: Minor;
  /** `inflow − outflow`. */
  net: Minor;
  /** Suma acumulada de `net` desde el inicio del rango. */
  cumulative: Minor;
}

export interface CashFlowSeries extends ReportBase {
  granularity: Granularity;
  points: CashFlowPoint[];
  totalInflow: Minor;
  totalOutflow: Minor;
}

export interface Delta {
  /** `actual − anterior`. */
  absolute: Minor;
  /** Variación en porcentaje con 2 decimales; `null` si el valor anterior es 0. */
  pct: number | null;
}

export interface CategoryComparison {
  categoryId: ID | null;
  name: string;
  color: string;
  icon: string;
  current: Minor;
  previous: Minor;
  delta: Delta;
}

export interface PeriodComparison extends ReportBase {
  current: PeriodSummary;
  previous: PeriodSummary;
  income: Delta;
  expense: Delta;
  net: Delta;
  /** Gasto por categoría en ambos periodos, ordenado por mayor variación absoluta. */
  expenseByCategory: CategoryComparison[];
}

const GRANULARITIES: readonly Granularity[] = ['day', 'week', 'month'];

function requireRange(range: DateRange | undefined, field = 'range'): DateRange {
  if (!range || !isValidISODate(range.from) || !isValidISODate(range.to)) {
    fail('VALIDATION', 'El periodo no es válido.', { field });
  }
  if (range.from > range.to) {
    fail('VALIDATION', 'El periodo no es válido: la fecha inicial es posterior a la final.', { field });
  }
  return { from: range.from, to: range.to };
}

function requireGranularity(value: Granularity | undefined): Granularity {
  const granularity = value ?? 'month';
  if (!GRANULARITIES.includes(granularity)) {
    fail('VALIDATION', 'El intervalo del informe no es válido.', { field: 'granularity' });
  }
  return granularity;
}

function ledgerFilters(filters: Omit<ReportFilters, 'range'> | undefined): LedgerFilters {
  return {
    accountIds: filters?.accountIds ?? [],
    categoryIds: filters?.categoryIds ?? [],
    uncategorized: filters?.uncategorized === true,
  };
}

async function loadContext(): Promise<LedgerContext & { currency: CurrencyCode }> {
  const [settings, accounts] = await Promise.all([readSettings(), db.accounts.toArray()]);
  return {
    accounts: new Map(accounts.map((account) => [account.id, account])),
    rates: settings,
    currency: settings.baseCurrency,
  };
}

function loadRange(range: DateRange): Promise<Transaction[]> {
  return db.transactions.where('date').between(range.from, range.to, true, true).toArray();
}

async function loadCategories(): Promise<Map<ID, Category>> {
  return new Map((await db.categories.toArray()).map((category) => [category.id, category]));
}

function mergeMissing(...lists: CurrencyCode[][]): CurrencyCode[] {
  return [...new Set(lists.flat())].sort();
}

/** Ingresos, gastos, neto y tasa de ahorro del periodo. @throws DomainError `VALIDATION`. */
export async function getPeriodSummary(filters: ReportFilters): Promise<PeriodSummary> {
  const range = requireRange(filters?.range);
  const [context, transactions] = await Promise.all([loadContext(), loadRange(range)]);
  return {
    currency: context.currency,
    ...summarizePeriod(transactions, range, ledgerFilters(filters), context),
  };
}

/** Serie mensual de ingresos y gastos. @throws DomainError `VALIDATION`. */
export async function getMonthlySeries(filters: ReportFilters): Promise<MonthlySeries> {
  const range = requireRange(filters?.range);
  const [context, transactions] = await Promise.all([loadContext(), loadRange(range)]);
  return {
    currency: context.currency,
    ...monthlySeries(transactions, range, ledgerFilters(filters), context),
  };
}

/**
 * Importe por categoría. `kind` por defecto `'expense'`.
 * @throws DomainError `VALIDATION`.
 */
export async function getCategoryBreakdown(
  filters: ReportFilters,
  kind?: CategoryKind,
): Promise<CategoryBreakdown> {
  const range = requireRange(filters?.range);
  const resolvedKind = kind ?? 'expense';
  if (resolvedKind !== 'income' && resolvedKind !== 'expense') {
    fail('VALIDATION', 'El tipo de categoría no es válido.', { field: 'kind' });
  }
  const [context, transactions, categories] = await Promise.all([
    loadContext(),
    loadRange(range),
    loadCategories(),
  ]);
  return {
    currency: context.currency,
    kind: resolvedKind,
    ...categoryBreakdown(transactions, range, ledgerFilters(filters), resolvedKind, context, categories),
  };
}

/**
 * Evolución del patrimonio neto: saldo consolidado de las cuentas (todas, o
 * `accountIds`) al final de cada intervalo del rango. `categoryIds` se ignora.
 * Sin filtro de cuentas incluye además el pendiente de las deudas a cada fecha
 * (lo que debes como pasivo, lo que te deben como activo); con `accountIds`
 * es solo el saldo de esas cuentas.
 * `granularity` por defecto `'month'`. Calcula los saldos de forma incremental
 * en una sola pasada por los movimientos.
 * @throws DomainError `VALIDATION`.
 */
export async function getNetWorthSeries(
  filters: Pick<ReportFilters, 'range' | 'accountIds'>,
  granularity?: Granularity,
): Promise<NetWorthSeries> {
  const range = requireRange(filters?.range);
  const resolved = requireGranularity(granularity);
  const [settings, allAccounts, transactions, debts] = await Promise.all([
    readSettings(),
    db.accounts.toArray(),
    db.transactions.where('date').belowOrEqual(range.to).toArray(),
    db.debts.toArray(),
  ]);
  const wanted = filters.accountIds?.length ? new Set(filters.accountIds) : null;
  const accounts = wanted ? allAccounts.filter((account) => wanted.has(account.id)) : allAccounts;
  // El pendiente a una fecha solo depende de los pagos hasta esa fecha, salvo
  // saber si una deuda cerrada llegó a pagarse entera: para eso hacen falta todos.
  const payments =
    wanted || debts.length === 0
      ? new Map<ID, Transaction[]>()
      : paymentsByDebt(
          await db.transactions
            .where('debtId')
            .anyOf(debts.map((debt) => debt.id))
            .toArray(),
        );
  return {
    currency: settings.baseCurrency,
    ...netWorthSeries(
      transactions,
      accounts,
      range,
      resolved,
      settings,
      wanted ? undefined : { list: debts, payments },
    ),
  };
}

/**
 * Flujo de caja por intervalos (`splitRange` de `lib/dates`), con acumulado.
 * `granularity` por defecto `'month'`.
 * @throws DomainError `VALIDATION`.
 */
export async function getCashFlow(
  filters: ReportFilters,
  granularity?: Granularity,
): Promise<CashFlowSeries> {
  const range = requireRange(filters?.range);
  const resolved = requireGranularity(granularity);
  const [context, transactions] = await Promise.all([loadContext(), loadRange(range)]);
  return {
    currency: context.currency,
    granularity: resolved,
    ...cashFlow(transactions, range, ledgerFilters(filters), resolved, context),
  };
}

/**
 * Compara dos periodos con los mismos filtros de cuentas y categorías.
 * Si `previous` se omite se usa `previousPeriod(current)` de `lib/dates`.
 * @throws DomainError `VALIDATION`.
 */
export async function comparePeriods(
  current: DateRange,
  previous?: DateRange,
  filters?: Omit<ReportFilters, 'range'>,
): Promise<PeriodComparison> {
  const currentRange = requireRange(current, 'current');
  const previousRange =
    previous === undefined ? previousPeriod(currentRange) : requireRange(previous, 'previous');
  const scope = ledgerFilters(filters);
  const [context, categories, currentRows, previousRows] = await Promise.all([
    loadContext(),
    loadCategories(),
    loadRange(currentRange),
    loadRange(previousRange),
  ]);
  const currentTotals = summarizePeriod(currentRows, currentRange, scope, context);
  const previousTotals = summarizePeriod(previousRows, previousRange, scope, context);
  const currentBreakdown = categoryBreakdown(currentRows, currentRange, scope, 'expense', context, categories);
  const previousBreakdown = categoryBreakdown(previousRows, previousRange, scope, 'expense', context, categories);
  return {
    currency: context.currency,
    missingRates: mergeMissing(currentTotals.missingRates, previousTotals.missingRates),
    current: { currency: context.currency, ...currentTotals },
    previous: { currency: context.currency, ...previousTotals },
    income: delta(currentTotals.income, previousTotals.income),
    expense: delta(currentTotals.expense, previousTotals.expense),
    net: delta(currentTotals.net, previousTotals.net),
    expenseByCategory: compareBreakdowns(currentBreakdown.slices, previousBreakdown.slices),
  };
}
