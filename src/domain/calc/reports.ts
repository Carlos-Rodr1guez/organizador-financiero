/**
 * Cálculo de informes: funciones puras sobre movimientos ya cargados.
 * Todos los importes salen en moneda base; cada movimiento se convierte y
 * luego se suma. Lo que no se puede convertir se excluye y se informa.
 */
import {
  isWithinRange,
  monthOf,
  monthsInRange,
  rangeLengthInDays,
  splitRange,
  type Granularity,
} from '@/lib/dates';
import {
  addMoney,
  convertToBase,
  divRoundHalfEven,
  ratioPct,
  type RateContext,
} from '@/lib/money';
import type {
  Account,
  Category,
  CategoryKind,
  CurrencyCode,
  DateRange,
  ID,
  ISODate,
  Minor,
  Transaction,
  YearMonth,
} from '@/domain/types';
import { applyToBalances, consolidateBalances } from './balances';
import { consolidateDebts, countsAsIncomeOrExpense } from './debts';
import type { Debt } from '@/domain/types';

export const UNCATEGORIZED_NAME = 'Sin categoría';
export const UNCATEGORIZED_COLOR = '#5f6b7a';
export const UNCATEGORIZED_ICON = 'tag';

export interface LedgerContext {
  /** Cuentas por id (todas, también archivadas). */
  accounts: ReadonlyMap<ID, Pick<Account, 'id' | 'currency' | 'openingBalance'>>;
  rates: RateContext;
}

export interface LedgerFilters {
  accountIds?: readonly ID[];
  categoryIds?: readonly ID[];
  uncategorized?: boolean;
}

interface Scope {
  accounts: ReadonlySet<ID> | null;
  categories: ReadonlySet<ID> | null;
  uncategorized: boolean;
  /** `true` si hay algún filtro de categoría activo. */
  byCategory: boolean;
}

function scopeOf(filters: LedgerFilters): Scope {
  const accounts = filters.accountIds?.length ? new Set(filters.accountIds) : null;
  const categories = filters.categoryIds?.length ? new Set(filters.categoryIds) : null;
  const uncategorized = filters.uncategorized === true;
  return { accounts, categories, uncategorized, byCategory: categories !== null || uncategorized };
}

/**
 * `true` si el movimiento es un ingreso/gasto que entra en los filtros. Los
 * movimientos de deuda (desembolso y pagos) no son ingreso ni gasto; solo se
 * admiten con `includeDebtMovements` (flujo de caja: el dinero sí se movió).
 */
function isCountedEntry(tx: Transaction, scope: Scope, includeDebtMovements = false): boolean {
  if (tx.type === 'transfer') return false;
  if (!includeDebtMovements && !countsAsIncomeOrExpense(tx)) return false;
  if (scope.accounts && !scope.accounts.has(tx.accountId)) return false;
  if (!scope.byCategory) return true;
  if (tx.categoryId === undefined) return scope.uncategorized;
  return scope.categories?.has(tx.categoryId) ?? false;
}

/** Importe de un movimiento en moneda base, o `null` (anotando la moneda) si falta el tipo. */
function entryInBase(
  amount: Minor,
  accountId: ID,
  context: LedgerContext,
  missing: Set<CurrencyCode>,
): Minor | null {
  const account = context.accounts.get(accountId);
  if (!account) return null;
  const converted = convertToBase(amount, account.currency, context.rates);
  if (converted === null) missing.add(account.currency);
  return converted;
}

function sorted(set: Set<CurrencyCode>): CurrencyCode[] {
  return [...set].sort();
}

export interface PeriodTotals {
  range: DateRange;
  income: Minor;
  expense: Minor;
  net: Minor;
  savingsRatePct: number | null;
  transactionCount: number;
  averageDailyExpense: Minor;
  missingRates: CurrencyCode[];
}

export function summarizePeriod(
  transactions: Iterable<Transaction>,
  range: DateRange,
  filters: LedgerFilters,
  context: LedgerContext,
): PeriodTotals {
  const scope = scopeOf(filters);
  const missing = new Set<CurrencyCode>();
  let income = 0;
  let expense = 0;
  let transactionCount = 0;
  for (const tx of transactions) {
    if (!isWithinRange(tx.date, range) || !isCountedEntry(tx, scope)) continue;
    const amount = entryInBase(tx.amount, tx.accountId, context, missing);
    if (amount === null) continue;
    if (tx.type === 'income') income = addMoney(income, amount);
    else expense = addMoney(expense, amount);
    transactionCount += 1;
  }
  const net = income - expense;
  return {
    range,
    income,
    expense,
    net,
    savingsRatePct: ratioPct(net, income),
    transactionCount,
    averageDailyExpense: Number(divRoundHalfEven(BigInt(expense), BigInt(rangeLengthInDays(range)))),
    missingRates: sorted(missing),
  };
}

export interface MonthlyTotals {
  month: YearMonth;
  income: Minor;
  expense: Minor;
  net: Minor;
}

export function monthlySeries(
  transactions: Iterable<Transaction>,
  range: DateRange,
  filters: LedgerFilters,
  context: LedgerContext,
): { points: MonthlyTotals[]; missingRates: CurrencyCode[] } {
  const scope = scopeOf(filters);
  const missing = new Set<CurrencyCode>();
  const byMonth = new Map<YearMonth, MonthlyTotals>();
  for (const month of monthsInRange(range)) byMonth.set(month, { month, income: 0, expense: 0, net: 0 });
  for (const tx of transactions) {
    if (!isWithinRange(tx.date, range) || !isCountedEntry(tx, scope)) continue;
    const point = byMonth.get(monthOf(tx.date));
    if (!point) continue;
    const amount = entryInBase(tx.amount, tx.accountId, context, missing);
    if (amount === null) continue;
    if (tx.type === 'income') point.income = addMoney(point.income, amount);
    else point.expense = addMoney(point.expense, amount);
    point.net = point.income - point.expense;
  }
  return { points: [...byMonth.values()], missingRates: sorted(missing) };
}

export interface CategoryTotal {
  categoryId: ID | null;
  name: string;
  color: string;
  icon: string;
  amount: Minor;
  pct: number;
  transactionCount: number;
}

export function categoryBreakdown(
  transactions: Iterable<Transaction>,
  range: DateRange,
  filters: LedgerFilters,
  kind: CategoryKind,
  context: LedgerContext,
  categories: ReadonlyMap<ID, Category>,
): { total: Minor; slices: CategoryTotal[]; missingRates: CurrencyCode[] } {
  const scope = scopeOf(filters);
  const missing = new Set<CurrencyCode>();
  const totals = new Map<ID | null, { amount: Minor; count: number }>();
  let total = 0;
  for (const tx of transactions) {
    if (tx.type !== kind || !isWithinRange(tx.date, range) || !isCountedEntry(tx, scope)) continue;
    const amount = entryInBase(tx.amount, tx.accountId, context, missing);
    if (amount === null) continue;
    const key = tx.categoryId !== undefined && categories.has(tx.categoryId) ? tx.categoryId : null;
    const entry = totals.get(key) ?? { amount: 0, count: 0 };
    entry.amount = addMoney(entry.amount, amount);
    entry.count += 1;
    totals.set(key, entry);
    total = addMoney(total, amount);
  }
  const slices: CategoryTotal[] = [];
  for (const [categoryId, entry] of totals) {
    if (entry.amount <= 0) continue;
    const category = categoryId === null ? undefined : categories.get(categoryId);
    slices.push({
      categoryId,
      name: category?.name ?? UNCATEGORIZED_NAME,
      color: category?.color ?? UNCATEGORIZED_COLOR,
      icon: category?.icon ?? UNCATEGORIZED_ICON,
      amount: entry.amount,
      pct: ratioPct(entry.amount, total) ?? 0,
      transactionCount: entry.count,
    });
  }
  slices.sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'es'));
  return { total, slices, missingRates: sorted(missing) };
}

export interface CashFlowBucket {
  from: ISODate;
  to: ISODate;
  inflow: Minor;
  outflow: Minor;
  net: Minor;
  cumulative: Minor;
}

export function cashFlow(
  transactions: Iterable<Transaction>,
  range: DateRange,
  filters: LedgerFilters,
  granularity: Granularity,
  context: LedgerContext,
): { points: CashFlowBucket[]; totalInflow: Minor; totalOutflow: Minor; missingRates: CurrencyCode[] } {
  const scope = scopeOf(filters);
  const missing = new Set<CurrencyCode>();
  const points: CashFlowBucket[] = splitRange(range, granularity).map((bucket) => ({
    ...bucket,
    inflow: 0,
    outflow: 0,
    net: 0,
    cumulative: 0,
  }));
  // Los intervalos son consecutivos y ordenados: búsqueda binaria por fecha.
  const bucketFor = (date: ISODate): CashFlowBucket | undefined => {
    let low = 0;
    let high = points.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      const point = points[middle];
      if (!point) return undefined;
      if (date < point.from) high = middle - 1;
      else if (date > point.to) low = middle + 1;
      else return point;
    }
    return undefined;
  };

  for (const tx of transactions) {
    if (!isWithinRange(tx.date, range)) continue;
    const bucket = bucketFor(tx.date);
    if (!bucket) continue;
    if (tx.type === 'transfer') {
      // Solo cuentan las transferencias que cruzan la frontera del filtro de cuentas.
      if (!scope.accounts || scope.byCategory || tx.toAccountId === undefined) continue;
      const fromInside = scope.accounts.has(tx.accountId);
      const toInside = scope.accounts.has(tx.toAccountId);
      if (fromInside === toInside) continue;
      if (fromInside) {
        const amount = entryInBase(tx.amount, tx.accountId, context, missing);
        if (amount !== null) bucket.outflow = addMoney(bucket.outflow, amount);
      } else {
        const amount = entryInBase(tx.toAmount ?? tx.amount, tx.toAccountId, context, missing);
        if (amount !== null) bucket.inflow = addMoney(bucket.inflow, amount);
      }
      continue;
    }
    if (!isCountedEntry(tx, scope, true)) continue;
    const amount = entryInBase(tx.amount, tx.accountId, context, missing);
    if (amount === null) continue;
    if (tx.type === 'income') bucket.inflow = addMoney(bucket.inflow, amount);
    else bucket.outflow = addMoney(bucket.outflow, amount);
  }

  let cumulative = 0;
  let totalInflow = 0;
  let totalOutflow = 0;
  for (const point of points) {
    point.net = point.inflow - point.outflow;
    cumulative = addMoney(cumulative, point.net);
    point.cumulative = cumulative;
    totalInflow = addMoney(totalInflow, point.inflow);
    totalOutflow = addMoney(totalOutflow, point.outflow);
  }
  return { points, totalInflow, totalOutflow, missingRates: sorted(missing) };
}

export interface NetWorthSnapshot {
  date: ISODate;
  assets: Minor;
  liabilities: Minor;
  net: Minor;
}

/**
 * Patrimonio al final de cada intervalo. Los movimientos anteriores al rango
 * cuentan para el saldo de partida; los saldos se actualizan de forma
 * incremental en una sola pasada (los movimientos se ordenan por fecha).
 * Si se pasan `debts`, su pendiente a cada fecha entra en el patrimonio: lo
 * que debo como pasivo y lo que me deben como activo.
 */
export function netWorthSeries(
  transactions: readonly Transaction[],
  accounts: readonly Pick<Account, 'id' | 'currency' | 'openingBalance'>[],
  range: DateRange,
  granularity: Granularity,
  rates: RateContext,
  debts?: {
    list: readonly Debt[];
    payments: ReadonlyMap<ID, readonly Pick<Transaction, 'amount' | 'date'>[]>;
  },
): { points: NetWorthSnapshot[]; missingRates: CurrencyCode[] } {
  const balances = new Map<ID, Minor>();
  for (const account of accounts) balances.set(account.id, account.openingBalance);
  const ordered = [...transactions].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const missing = new Set<CurrencyCode>();
  const points: NetWorthSnapshot[] = [];
  let cursor = 0;
  for (const bucket of splitRange(range, granularity)) {
    for (; cursor < ordered.length; cursor += 1) {
      const tx = ordered[cursor];
      if (!tx || tx.date > bucket.to) break;
      applyToBalances(balances, tx);
    }
    const consolidated = consolidateBalances(
      accounts.map((account) => ({
        currency: account.currency,
        balance: balances.get(account.id) ?? 0,
      })),
      rates,
    );
    for (const currency of consolidated.missingRates) missing.add(currency);
    let assets = consolidated.assets;
    let liabilities = consolidated.liabilities;
    if (debts && debts.list.length > 0) {
      const owing = consolidateDebts(debts.list, debts.payments, rates, bucket.to);
      for (const currency of owing.missingRates) missing.add(currency);
      assets = addMoney(assets, owing.receivable);
      liabilities = addMoney(liabilities, owing.owed);
    }
    points.push({ date: bucket.to, assets, liabilities, net: assets - liabilities });
  }
  return { points, missingRates: sorted(missing) };
}

export interface DeltaValue {
  absolute: Minor;
  pct: number | null;
}

/** Variación entre dos importes; `pct` relativo al valor absoluto del anterior. */
export function delta(current: Minor, previous: Minor): DeltaValue {
  const absolute = current - previous;
  return { absolute, pct: previous === 0 ? null : ratioPct(absolute, Math.abs(previous)) };
}

export interface CategoryDelta {
  categoryId: ID | null;
  name: string;
  color: string;
  icon: string;
  current: Minor;
  previous: Minor;
  delta: DeltaValue;
}

/** Une los desgloses de dos periodos, ordenados por mayor variación absoluta. */
export function compareBreakdowns(
  current: readonly CategoryTotal[],
  previous: readonly CategoryTotal[],
): CategoryDelta[] {
  const rows = new Map<ID | null, CategoryDelta>();
  for (const slice of current) {
    rows.set(slice.categoryId, {
      categoryId: slice.categoryId,
      name: slice.name,
      color: slice.color,
      icon: slice.icon,
      current: slice.amount,
      previous: 0,
      delta: { absolute: 0, pct: null },
    });
  }
  for (const slice of previous) {
    const row = rows.get(slice.categoryId);
    if (row) row.previous = slice.amount;
    else {
      rows.set(slice.categoryId, {
        categoryId: slice.categoryId,
        name: slice.name,
        color: slice.color,
        icon: slice.icon,
        current: 0,
        previous: slice.amount,
        delta: { absolute: 0, pct: null },
      });
    }
  }
  const result = [...rows.values()];
  for (const row of result) row.delta = delta(row.current, row.previous);
  result.sort(
    (a, b) =>
      Math.abs(b.delta.absolute) - Math.abs(a.delta.absolute) || a.name.localeCompare(b.name, 'es'),
  );
  return result;
}
