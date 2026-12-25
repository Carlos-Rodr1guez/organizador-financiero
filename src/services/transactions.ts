/**
 * Servicio de movimientos (ingresos, gastos y transferencias).
 * CONTRATO: firmas estables; ver docs/CONTRATO.md.
 *
 * Validaciones comunes a toda escritura (lanzan `DomainError`):
 * - `date` es `YYYY-MM-DD` real → `VALIDATION`.
 * - `amount` (y `toAmount` si aplica) es entero > 0 → `VALIDATION`.
 * - Las cuentas existen → `NOT_FOUND`; no están archivadas al CREAR → `ARCHIVED`
 *   (editar un movimiento antiguo de una cuenta archivada sí se permite mientras
 *   no se cambie a otra cuenta archivada).
 * - `categoryId`, si viene, existe y su `kind` coincide con el `type` → `VALIDATION`.
 * - `debtId` / `goalId` / `recurringId`, si vienen, existen → `NOT_FOUND`.
 * - `debtId`: el tipo debe ser el de pago de esa deuda (`expense` para `i_owe`,
 *   `income` para `owed_to_me`) y la moneda de la cuenta debe ser la de la
 *   deuda → `VALIDATION` / `CURRENCY_MISMATCH`. Crear, editar o borrar un pago
 *   mantiene el estado de la deuda en la misma transacción: se cierra al
 *   quedar sin pendiente y se reabre si, estando saldada, vuelve a tenerlo.
 * - Los movimientos con `debtId` no cuentan como ingreso ni gasto en los
 *   totales (son movimientos de capital; ver `countsAsIncomeOrExpense`).
 * - `note` se recorta (máx. 280 caracteres); `tags` se normalizan (trim,
 *   minúsculas, sin vacíos ni duplicados, máx. 10).
 */
import { db } from '@/db/db';
import { countsAsIncomeOrExpense, isDebtDisbursement } from '@/domain/calc/debts';
import { foldText, normalizeTagList } from '@/domain/calc/text';
import { nowIso, type GoalContribution } from '@/domain/types';
import { todayISO } from '@/lib/dates';
import { addMoney, convertToBase } from '@/lib/money';
import {
  compact,
  debtOutstandingBefore,
  fail,
  insertMovement,
  movementTables,
  readSettings,
  reconcileDebtClosure,
  requireDate,
  validateMovement,
} from './_shared';
import type { CurrencyCode, ID, ISODate, Minor, Transaction, TransactionType } from '@/domain/types';

export interface TransactionFilters {
  /** Fecha mínima, inclusive. */
  from?: ISODate;
  /** Fecha máxima, inclusive. */
  to?: ISODate;
  /** Movimientos donde la cuenta es origen O destino. Vacío/omitido = todas. */
  accountIds?: ID[];
  /** Vacío/omitido = todas. Las transferencias nunca tienen categoría. */
  categoryIds?: ID[];
  /** `true`: solo ingresos/gastos sin categoría. Se combina con OR con `categoryIds`. */
  uncategorized?: boolean;
  types?: TransactionType[];
  /** Busca (sin distinguir mayúsculas ni tildes) en nota y etiquetas. */
  text?: string;
  /** Movimientos que tengan TODAS estas etiquetas. */
  tags?: string[];
  debtId?: ID;
  goalId?: ID;
  recurringId?: ID;
  /** Sobre `amount`, en la moneda de la cuenta de origen. */
  minAmount?: Minor;
  maxAmount?: Minor;
}

export interface ListTransactionsOptions {
  /** Por defecto `'date_desc'` (más recientes primero; a igual fecha, `createdAt` descendente). */
  order?: 'date_desc' | 'date_asc';
  /** Máximo de resultados. Sin límite si se omite. */
  limit?: number;
  /** Resultados a saltar (paginación). */
  offset?: number;
}

/** Alta de un ingreso o gasto. */
export interface TransactionInput {
  type: 'income' | 'expense';
  date: ISODate;
  /** > 0, en la moneda de la cuenta. */
  amount: Minor;
  accountId: ID;
  categoryId?: ID;
  note?: string;
  tags?: string[];
  debtId?: ID;
  goalId?: ID;
  recurringId?: ID;
}

/**
 * Cambios parciales de un ingreso o gasto. `null` quita el vínculo opcional.
 * `type` puede alternar entre `income` y `expense` (se revalida la categoría);
 * para convertir a/desde transferencia se borra y se crea de nuevo.
 */
export type TransactionPatch = Partial<
  Omit<TransactionInput, 'categoryId' | 'debtId' | 'goalId' | 'recurringId'>
> & {
  categoryId?: ID | null;
  debtId?: ID | null;
  goalId?: ID | null;
  recurringId?: ID | null;
};

/** Alta de una transferencia entre dos cuentas propias. */
export interface TransferInput {
  date: ISODate;
  /** > 0, en la moneda de la cuenta de origen. */
  amount: Minor;
  fromAccountId: ID;
  toAccountId: ID;
  /**
   * Importe que entra en destino, en su moneda. OBLIGATORIO (> 0) si las
   * monedas difieren. Si coinciden debe omitirse o ser igual a `amount`
   * (se guarda `undefined`).
   */
  toAmount?: Minor;
  note?: string;
  tags?: string[];
  goalId?: ID;
  recurringId?: ID;
}

export type TransferPatch = Partial<Omit<TransferInput, 'toAmount' | 'goalId' | 'recurringId'>> & {
  toAmount?: Minor | null;
  goalId?: ID | null;
  recurringId?: ID | null;
};

export interface TransactionTotals {
  /** Moneda base. */
  currency: CurrencyCode;
  income: Minor;
  expense: Minor;
  /** `income − expense`. */
  net: Minor;
  /** Número de movimientos que cumplen los filtros (incluye transferencias). */
  count: number;
  /** Monedas sin tipo de cambio; sus movimientos no entran en los importes. */
  missingRates: CurrencyCode[];
}

function hasItems<T>(list: readonly T[] | undefined): list is readonly T[] {
  return Array.isArray(list) && list.length > 0;
}

/** Predicado en memoria con todos los filtros salvo el rango de fechas. */
function buildMatcher(filters: TransactionFilters): (tx: Transaction) => boolean {
  const accounts = hasItems(filters.accountIds) ? new Set(filters.accountIds) : null;
  const categories = hasItems(filters.categoryIds) ? new Set(filters.categoryIds) : null;
  const uncategorized = filters.uncategorized === true;
  const types = hasItems(filters.types) ? new Set(filters.types) : null;
  const text = filters.text === undefined ? '' : foldText(filters.text);
  const tags = normalizeTagList(filters.tags);
  return (tx) => {
    if (filters.from !== undefined && tx.date < filters.from) return false;
    if (filters.to !== undefined && tx.date > filters.to) return false;
    if (
      accounts &&
      !accounts.has(tx.accountId) &&
      !(tx.toAccountId !== undefined && accounts.has(tx.toAccountId))
    ) {
      return false;
    }
    if (categories || uncategorized) {
      if (tx.type === 'transfer') return false;
      const matches =
        tx.categoryId === undefined ? uncategorized : (categories?.has(tx.categoryId) ?? false);
      if (!matches) return false;
    }
    if (types && !types.has(tx.type)) return false;
    if (filters.debtId !== undefined && tx.debtId !== filters.debtId) return false;
    if (filters.goalId !== undefined && tx.goalId !== filters.goalId) return false;
    if (filters.recurringId !== undefined && tx.recurringId !== filters.recurringId) return false;
    if (filters.minAmount !== undefined && tx.amount < filters.minAmount) return false;
    if (filters.maxAmount !== undefined && tx.amount > filters.maxAmount) return false;
    if (tags.length > 0 && !tags.every((tag) => tx.tags.includes(tag))) return false;
    if (text !== '') {
      const haystack = foldText(`${tx.note} ${tx.tags.join(' ')}`);
      if (!haystack.includes(text)) return false;
    }
    return true;
  };
}

/** Carga los candidatos usando el índice más selectivo disponible y filtra el resto en memoria. */
async function queryTransactions(filters: TransactionFilters = {}): Promise<Transaction[]> {
  if (filters.from !== undefined) requireDate(filters.from, 'La fecha inicial', 'from');
  if (filters.to !== undefined) requireDate(filters.to, 'La fecha final', 'to');
  const matches = buildMatcher(filters);
  let candidates: Transaction[];
  if (filters.debtId !== undefined) {
    candidates = await db.transactions.where('debtId').equals(filters.debtId).toArray();
  } else if (filters.goalId !== undefined) {
    candidates = await db.transactions.where('goalId').equals(filters.goalId).toArray();
  } else if (filters.recurringId !== undefined) {
    candidates = await db.transactions.where('recurringId').equals(filters.recurringId).toArray();
  } else if (filters.from !== undefined || filters.to !== undefined) {
    candidates = await db.transactions
      .where('date')
      .between(filters.from ?? '0000-01-01', filters.to ?? '9999-12-31', true, true)
      .toArray();
  } else if (hasItems(filters.accountIds) && filters.accountIds.length === 1) {
    const accountId = filters.accountIds[0] ?? '';
    const [outgoing, incoming] = await Promise.all([
      db.transactions.where('accountId').equals(accountId).toArray(),
      db.transactions.where('toAccountId').equals(accountId).toArray(),
    ]);
    candidates = [...outgoing, ...incoming];
  } else {
    candidates = await db.transactions.toArray();
  }
  return candidates.filter(matches);
}

function compareDesc(a: Transaction, b: Transaction): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

async function requireTransaction(id: ID): Promise<Transaction> {
  const transaction = typeof id === 'string' ? await db.transactions.get(id) : undefined;
  if (!transaction) fail('NOT_FOUND', 'No se encontró el movimiento.');
  return transaction;
}

/** `undefined` = no tocar; `null` = quitar; otro valor = sustituir. */
function patched<T>(next: T | null | undefined, previous: T | undefined): T | undefined {
  if (next === undefined) return previous;
  return next === null ? undefined : next;
}

/** Lista movimientos que cumplen los filtros. Usa los índices por fecha/cuenta cuando puede. */
export async function listTransactions(
  filters?: TransactionFilters,
  options?: ListTransactionsOptions,
): Promise<Transaction[]> {
  const rows = await queryTransactions(filters);
  rows.sort(compareDesc);
  if (options?.order === 'date_asc') rows.reverse();
  const offset = Math.max(0, Math.trunc(options?.offset ?? 0));
  const limit = options?.limit;
  if (limit === undefined) return offset === 0 ? rows : rows.slice(offset);
  return rows.slice(offset, offset + Math.max(0, Math.trunc(limit)));
}

/** Número de movimientos que cumplen los filtros (para paginar). */
export async function countTransactions(filters?: TransactionFilters): Promise<number> {
  return (await queryTransactions(filters)).length;
}

export async function getTransaction(id: ID): Promise<Transaction | undefined> {
  return db.transactions.get(id);
}

/**
 * Ingresos, gastos y neto de los movimientos filtrados, en moneda base.
 * Las transferencias y los movimientos de deuda (desembolso y pagos) no
 * cuentan como ingreso ni gasto.
 */
export async function getTransactionTotals(filters?: TransactionFilters): Promise<TransactionTotals> {
  const [settings, accounts, rows] = await Promise.all([
    readSettings(),
    db.accounts.toArray(),
    queryTransactions(filters),
  ]);
  const currencyOf = new Map(accounts.map((account) => [account.id, account.currency]));
  const missing = new Set<CurrencyCode>();
  let income = 0;
  let expense = 0;
  for (const tx of rows) {
    if (!countsAsIncomeOrExpense(tx)) continue;
    const currency = currencyOf.get(tx.accountId);
    if (currency === undefined) continue;
    const amount = convertToBase(tx.amount, currency, settings);
    if (amount === null) {
      missing.add(currency);
      continue;
    }
    if (tx.type === 'income') income = addMoney(income, amount);
    else expense = addMoney(expense, amount);
  }
  return {
    currency: settings.baseCurrency,
    income,
    expense,
    net: income - expense,
    count: rows.length,
    missingRates: [...missing].sort(),
  };
}

/**
 * Crea un ingreso o gasto.
 * @throws DomainError `VALIDATION` · `NOT_FOUND` · `ARCHIVED` · `CURRENCY_MISMATCH`.
 */
export async function createTransaction(input: TransactionInput): Promise<Transaction> {
  if (input.type !== 'income' && input.type !== 'expense') {
    fail('VALIDATION', 'El movimiento debe ser un ingreso o un gasto.', { field: 'type' });
  }
  return db.transaction('rw', movementTables(), async () =>
    insertMovement(
      {
        type: input.type,
        amount: input.amount,
        accountId: input.accountId,
        categoryId: input.categoryId,
        note: input.note,
        tags: input.tags,
        debtId: input.debtId,
        goalId: input.goalId,
        recurringId: input.recurringId,
      },
      input.date,
    ),
  );
}

/**
 * Modifica un ingreso o gasto.
 * @throws DomainError `NOT_FOUND` · `VALIDATION` (incluye: el movimiento es una
 *   transferencia → usar `updateTransfer`) · `ARCHIVED` · `CURRENCY_MISMATCH`.
 */
export async function updateTransaction(id: ID, patch: TransactionPatch): Promise<Transaction> {
  return db.transaction('rw', movementTables(), async () => {
    const current = await requireTransaction(id);
    if (current.type === 'transfer') {
      fail('VALIDATION', 'Este movimiento es una transferencia y se edita como tal.', { field: 'type' });
    }
    const type = patch.type ?? current.type;
    if (type !== 'income' && type !== 'expense') {
      fail('VALIDATION', 'El movimiento debe ser un ingreso o un gasto.', { field: 'type' });
    }
    const date = requireDate(patch.date ?? current.date);
    const debtId = patched(patch.debtId, current.debtId);
    const debtsBefore = await debtOutstandingBefore([current.debtId, debtId]);
    const checked = await validateMovement(
      {
        type,
        amount: patch.amount ?? current.amount,
        accountId: patch.accountId ?? current.accountId,
        categoryId: patched(patch.categoryId, current.categoryId),
        note: patch.note ?? current.note,
        tags: patch.tags ?? current.tags,
        debtId,
        // El desembolso de un préstamo lo sigue siendo mientras no cambie de deuda.
        debtRole: debtId === current.debtId ? current.debtRole : undefined,
        goalId: patched(patch.goalId, current.goalId),
        recurringId: patched(patch.recurringId, current.recurringId),
      },
      { allowArchivedAccounts: new Set([current.accountId]), allowClosedDebtId: current.debtId },
    );
    const next: Transaction = {
      id: current.id,
      date,
      ...checked,
      createdAt: current.createdAt,
      updatedAt: nowIso(),
    };
    await db.transactions.put(next);
    await reconcileDebtClosure(debtsBefore);
    return next;
  });
}

/**
 * Crea una transferencia: UN solo registro que resta en origen y suma en destino.
 * @throws DomainError `VALIDATION` (misma cuenta en origen y destino, importes ≤ 0,
 *   `toAmount` ausente con monedas distintas o distinto de `amount` con la misma
 *   moneda) · `NOT_FOUND` · `ARCHIVED`.
 */
export async function createTransfer(input: TransferInput): Promise<Transaction> {
  return db.transaction('rw', movementTables(), async () =>
    insertMovement(
      {
        type: 'transfer',
        amount: input.amount,
        accountId: input.fromAccountId,
        toAccountId: input.toAccountId,
        toAmount: input.toAmount,
        note: input.note,
        tags: input.tags,
        goalId: input.goalId,
        recurringId: input.recurringId,
      },
      input.date,
    ),
  );
}

/** Aporte de meta ligado a una transferencia, si lo hay. */
async function linkedContribution(transactionId: ID): Promise<GoalContribution | undefined> {
  return db.goalContributions.where('transactionId').equals(transactionId).first();
}

/**
 * Modifica una transferencia. Si cambian las cuentas se revalida `toAmount`
 * con las nuevas monedas (si pasan a tener la misma moneda y no se indica
 * `toAmount`, el contravalor anterior se descarta). Atómico: si la
 * transferencia está ligada a un aporte de meta, el aporte se actualiza en la
 * misma transacción `rw` (fecha e importe, conservando el signo); cambiar la
 * cuenta del lado de la meta, o su `goalId`, en ese caso lanza `VALIDATION`.
 * @throws DomainError `NOT_FOUND` · `VALIDATION` (incluye: no es transferencia) · `ARCHIVED`.
 */
export async function updateTransfer(id: ID, patch: TransferPatch): Promise<Transaction> {
  return db.transaction('rw', movementTables(), async () => {
    const current = await requireTransaction(id);
    if (current.type !== 'transfer' || current.toAccountId === undefined) {
      fail('VALIDATION', 'Este movimiento no es una transferencia.', { field: 'type' });
    }
    const date = requireDate(patch.date ?? current.date);
    const accountId = patch.fromAccountId ?? current.accountId;
    const toAccountId = patch.toAccountId ?? current.toAccountId;
    const accountsChanged = accountId !== current.accountId || toAccountId !== current.toAccountId;

    let toAmount = patched(patch.toAmount, current.toAmount);
    if (patch.toAmount === undefined && toAmount !== undefined && accountsChanged) {
      const [from, to] = await Promise.all([db.accounts.get(accountId), db.accounts.get(toAccountId)]);
      if (from && to && from.currency === to.currency) toAmount = undefined;
    }

    const contribution = await linkedContribution(id);
    if (contribution) {
      const goalSideChanged =
        contribution.amount > 0
          ? toAccountId !== current.toAccountId
          : accountId !== current.accountId;
      if (goalSideChanged) {
        fail(
          'VALIDATION',
          'Esta transferencia es un aporte a una meta: no se puede cambiar la cuenta de la meta. Borra el aporte y créalo de nuevo.',
          { field: contribution.amount > 0 ? 'toAccountId' : 'fromAccountId' },
        );
      }
      if (patch.goalId !== undefined && patch.goalId !== current.goalId) {
        fail('VALIDATION', 'Esta transferencia es un aporte a una meta: no se puede desvincular aquí.', {
          field: 'goalId',
        });
      }
    }

    const checked = await validateMovement(
      {
        type: 'transfer',
        amount: patch.amount ?? current.amount,
        accountId,
        toAccountId,
        toAmount,
        note: patch.note ?? current.note,
        tags: patch.tags ?? current.tags,
        goalId: patched(patch.goalId, current.goalId),
        recurringId: patched(patch.recurringId, current.recurringId),
      },
      { allowArchivedAccounts: new Set([current.accountId, current.toAccountId]) },
    );
    const next: Transaction = {
      id: current.id,
      date,
      ...checked,
      createdAt: current.createdAt,
      updatedAt: nowIso(),
    };
    await db.transactions.put(next);

    if (contribution) {
      // Lado de la meta: destino en un aporte (entra `toAmount ?? amount`), origen en un retiro.
      const goalSideAmount = contribution.amount > 0 ? (next.toAmount ?? next.amount) : next.amount;
      await db.goalContributions.update(contribution.id, {
        date,
        amount: contribution.amount > 0 ? goalSideAmount : -goalSideAmount,
      });
    }
    return next;
  });
}

async function removeTransactions(ids: readonly ID[]): Promise<number> {
  const unique = [...new Set(ids)];
  const existing = (await db.transactions.bulkGet(unique)).filter(
    (tx): tx is Transaction => tx !== undefined,
  );
  if (existing.length === 0) return 0;
  const existingIds = existing.map((tx) => tx.id);
  const debtsBefore = await debtOutstandingBefore(existing.map((tx) => tx.debtId));
  await db.goalContributions.where('transactionId').anyOf(existingIds).delete();
  await db.transactions.bulkDelete(existingIds);
  await reconcileDebtClosure(debtsBefore);
  return existingIds.length;
}

/** Tablas que toca el borrado de movimientos. */
function removalTables() {
  return [db.transactions, db.goalContributions, db.debts, db.recurringRules];
}

/**
 * Borra un movimiento. Atómico: si hay un aporte de meta ligado a él, el
 * aporte se borra también (el dinero ya no se movió). Un pago de deuda deja
 * de contar y, si la deuda estaba saldada y vuelve a tener pendiente, se
 * reabre en la misma transacción.
 * @throws DomainError `NOT_FOUND`.
 */
export async function deleteTransaction(id: ID): Promise<void> {
  await db.transaction('rw', removalTables(), async () => {
    await requireTransaction(id);
    await removeTransactions([id]);
  });
}

/** Borra varios movimientos con las reglas de `deleteTransaction`, todo o nada. IDs inexistentes se ignoran. @returns cuántos se borraron. */
export async function deleteTransactions(ids: ID[]): Promise<number> {
  return db.transaction('rw', removalTables(), async () => removeTransactions(ids));
}

/**
 * Crea una copia del movimiento con otra fecha (por defecto, hoy). La copia
 * no hereda `recurringId` ni vínculo con aportes de meta (si el original era
 * la transferencia de un aporte, la copia tampoco lleva `goalId`; si era el
 * desembolso de un préstamo, la copia no queda ligada a la deuda).
 * @throws DomainError `NOT_FOUND` · `ARCHIVED` (alguna cuenta está archivada).
 */
export async function duplicateTransaction(id: ID, date?: ISODate): Promise<Transaction> {
  return db.transaction('rw', movementTables(), async () => {
    const original = await requireTransaction(id);
    const isContribution = (await linkedContribution(id)) !== undefined;
    return insertMovement(
      compact({
        type: original.type,
        amount: original.amount,
        accountId: original.accountId,
        toAccountId: original.toAccountId,
        toAmount: original.toAmount,
        categoryId: original.categoryId,
        note: original.note,
        tags: original.tags,
        debtId: isDebtDisbursement(original) ? undefined : original.debtId,
        goalId: isContribution ? undefined : original.goalId,
      }),
      date ?? todayISO(),
    );
  });
}

/** Todas las etiquetas usadas, sin duplicados y en orden alfabético (para autocompletar). */
export async function listTags(): Promise<string[]> {
  const keys = await db.transactions.orderBy('tags').uniqueKeys();
  return keys
    .filter((key): key is string => typeof key === 'string')
    .sort((a, b) => a.localeCompare(b, 'es'));
}
