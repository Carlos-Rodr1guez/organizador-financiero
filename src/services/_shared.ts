/**
 * Utilidades internas de la capa de servicios: validadores de entrada que
 * lanzan `DomainError` y la validación común de movimientos. No forma parte
 * del contrato público (la interfaz no importa de aquí).
 */
import type { Table } from 'dexie';
import { buildDefaultSettings, db } from '@/db/db';
import {
  MAX_TAG_LENGTH,
  MAX_TAGS,
  normalizeNote,
  normalizeTagList,
} from '@/domain/calc/text';
import { isDebtPayment } from '@/domain/calc/debts';
import { MAX_AMOUNT_MINOR } from '@/domain/constants';
import { DomainError, type DomainErrorCode, type DomainErrorDetails } from '@/domain/errors';
import {
  SETTINGS_ID,
  newId,
  nowIso,
  type Account,
  type CurrencyCode,
  type ID,
  type ISODate,
  type Minor,
  type RecurringTemplate,
  type Settings,
  type Transaction,
  type TransactionType,
  type YearMonth,
} from '@/domain/types';
import { isValidISODate, isValidYearMonth } from '@/lib/dates';
import { isValidCurrencyCode, sumMoney } from '@/lib/money';

export function fail(
  code: DomainErrorCode,
  message: string,
  details: DomainErrorDetails = {},
): never {
  throw new DomainError(code, message, details);
}

/** Texto obligatorio recortado, con longitud máxima. */
export function requireName(value: unknown, max: number, label: string, field = 'name'): string {
  if (typeof value !== 'string') fail('VALIDATION', `${label} es obligatorio.`, { field });
  const name = value.trim().replace(/\s+/g, ' ');
  if (name === '') fail('VALIDATION', `${label} es obligatorio.`, { field });
  if (name.length > max) {
    fail('VALIDATION', `${label} no puede superar los ${max} caracteres.`, { field });
  }
  return name;
}

/** Texto opcional recortado, con longitud máxima. */
export function optionalText(value: unknown, max: number, label: string, field: string): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') fail('VALIDATION', `${label} no es válido.`, { field });
  const text = value.trim();
  if (text.length > max) {
    fail('VALIDATION', `${label} no puede superar los ${max} caracteres.`, { field });
  }
  return text;
}

export function requireColor(value: unknown, field = 'color'): string {
  if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) {
    fail('VALIDATION', 'El color no es válido: usa el formato #rrggbb.', { field });
  }
  return value.toLowerCase();
}

export function requireCurrency(value: unknown, field = 'currency'): CurrencyCode {
  if (typeof value !== 'string' || !isValidCurrencyCode(value)) {
    fail('VALIDATION', 'La moneda no es válida: usa un código ISO de tres letras, como PEN o USD.', {
      field,
    });
  }
  return value;
}

export function requireDate(value: unknown, label = 'La fecha', field = 'date'): ISODate {
  if (!isValidISODate(value)) fail('VALIDATION', `${label} no es válida.`, { field });
  return value;
}

export function requireMonth(value: unknown, field = 'month'): YearMonth {
  if (!isValidYearMonth(value)) fail('VALIDATION', 'El mes no es válido.', { field });
  return value;
}

/** Entero seguro (importe con signo) dentro del tope `MAX_AMOUNT_MINOR`. */
export function requireInteger(value: unknown, label = 'El importe', field = 'amount'): Minor {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    fail('VALIDATION', `${label} no es válido.`, { field });
  }
  if (Math.abs(value) > MAX_AMOUNT_MINOR) {
    fail('VALIDATION', `${label} es demasiado grande.`, { field });
  }
  return value;
}

/** Entero seguro estrictamente positivo. */
export function requirePositive(value: unknown, label = 'El importe', field = 'amount'): Minor {
  const amount = requireInteger(value, label, field);
  if (amount <= 0) fail('VALIDATION', `${label} debe ser mayor que cero.`, { field });
  return amount;
}

/** Día del mes 1–31. */
export function requireDayOfMonth(value: unknown, label: string, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 31) {
    fail('VALIDATION', `${label} debe ser un número entre 1 y 31.`, { field });
  }
  return value;
}

/** Etiquetas normalizadas; lanza si hay demasiadas o alguna es demasiado larga. */
export function cleanTags(tags: readonly string[] | undefined): string[] {
  if (tags !== undefined && (!Array.isArray(tags) || tags.some((tag) => typeof tag !== 'string'))) {
    fail('VALIDATION', 'Las etiquetas no son válidas.', { field: 'tags' });
  }
  const normalized = normalizeTagList(tags);
  if (normalized.length > MAX_TAGS) {
    fail('VALIDATION', `Un movimiento admite como máximo ${MAX_TAGS} etiquetas.`, { field: 'tags' });
  }
  if (normalized.some((tag) => tag.length > MAX_TAG_LENGTH)) {
    fail('VALIDATION', `Cada etiqueta admite como máximo ${MAX_TAG_LENGTH} caracteres.`, {
      field: 'tags',
    });
  }
  return normalized;
}

/** Copia del objeto sin las claves cuyo valor es `undefined` (no se guardan huecos). */
export function compact<T extends object>(value: T): T {
  const copy = { ...value };
  for (const key of Object.keys(copy) as Array<keyof T>) {
    if (copy[key] === undefined) delete copy[key];
  }
  return copy;
}

/** Ajustes actuales sin escribir nada (valores por defecto si falta la fila). */
export async function readSettings(): Promise<Settings> {
  return (await db.settings.get(SETTINGS_ID)) ?? buildDefaultSettings();
}

/** Comparador de nombres según el locale de los ajustes (con respaldo en español). */
export function nameCollator(locale: string): Intl.Collator {
  try {
    return new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
  } catch {
    return new Intl.Collator('es', { sensitivity: 'base', numeric: true });
  }
}

/** Tablas que lee o escribe la creación/validación de un movimiento. */
export function movementTables(): Table[] {
  return [
    db.transactions,
    db.accounts,
    db.categories,
    db.debts,
    db.goals,
    db.recurringRules,
    db.goalContributions,
  ];
}

export interface MovementDraft {
  type: TransactionType;
  amount: Minor;
  accountId: ID;
  toAccountId?: ID | undefined;
  toAmount?: Minor | undefined;
  categoryId?: ID | undefined;
  note?: string | undefined;
  tags?: readonly string[] | undefined;
  debtId?: ID | undefined;
  /** Solo con `debtId`: el movimiento es el desembolso inicial de la deuda, no un pago. */
  debtRole?: 'disbursement' | undefined;
  goalId?: ID | undefined;
  recurringId?: ID | undefined;
}

export interface MovementCheckOptions {
  /** Cuentas que pueden estar archivadas porque ya eran las del movimiento que se edita. */
  allowArchivedAccounts?: ReadonlySet<ID>;
  /** Deuda que puede estar cerrada porque ya era la del movimiento que se edita. */
  allowClosedDebtId?: ID | undefined;
  /**
   * Solo `insertMovement`: `false` evita que un pago que deja la deuda sin
   * pendiente la cierre. Por defecto se cierra (ver `reconcileDebtClosure`).
   */
  settleDebt?: boolean;
}

export type CheckedMovement = RecurringTemplate & { recurringId?: ID; debtRole?: 'disbursement' };

async function requireUsableAccount(
  id: unknown,
  field: string,
  role: string,
  options: MovementCheckOptions,
): Promise<Account> {
  if (typeof id !== 'string' || id === '') {
    fail('VALIDATION', `Elige ${role}.`, { field });
  }
  const account = await db.accounts.get(id);
  if (!account) fail('NOT_FOUND', `No se encontró ${role}.`, { field });
  if (account.archived && !options.allowArchivedAccounts?.has(account.id)) {
    fail('ARCHIVED', `La cuenta «${account.name}» está archivada. Reactívala para usarla.`, { field });
  }
  return account;
}

/**
 * Valida un movimiento (o la plantilla de una regla) contra la base y lo
 * devuelve normalizado. Debe llamarse dentro de una transacción que incluya
 * `movementTables()` cuando forme parte de una escritura.
 * @throws DomainError `VALIDATION` · `NOT_FOUND` · `ARCHIVED` · `CURRENCY_MISMATCH`.
 */
export async function validateMovement(
  draft: MovementDraft,
  options: MovementCheckOptions = {},
): Promise<CheckedMovement> {
  if (draft.type !== 'income' && draft.type !== 'expense' && draft.type !== 'transfer') {
    fail('VALIDATION', 'El tipo de movimiento no es válido.', { field: 'type' });
  }
  const amount = requirePositive(draft.amount);
  const note = normalizeNote(typeof draft.note === 'string' ? draft.note : undefined);
  const tags = cleanTags(draft.tags);

  let toAccountId: ID | undefined;
  let toAmount: Minor | undefined;
  let categoryId: ID | undefined;
  let debtId: ID | undefined;
  let debtRole: 'disbursement' | undefined;

  const account = await requireUsableAccount(
    draft.accountId,
    'accountId',
    draft.type === 'transfer' ? 'la cuenta de origen' : 'la cuenta',
    options,
  );

  if (draft.type === 'transfer') {
    if (draft.categoryId !== undefined) {
      fail('VALIDATION', 'Una transferencia no lleva categoría.', { field: 'categoryId' });
    }
    if (draft.debtId !== undefined) {
      fail('VALIDATION', 'Una transferencia no puede ser el pago de una deuda.', { field: 'debtId' });
    }
    if (draft.toAccountId === draft.accountId) {
      fail('VALIDATION', 'La cuenta de destino debe ser distinta de la de origen.', {
        field: 'toAccountId',
      });
    }
    const target = await requireUsableAccount(
      draft.toAccountId,
      'toAccountId',
      'la cuenta de destino',
      options,
    );
    toAccountId = target.id;
    if (target.currency !== account.currency) {
      if (draft.toAmount === undefined) {
        fail(
          'VALIDATION',
          `Las cuentas tienen monedas distintas: indica cuánto entra en «${target.name}» (${target.currency}).`,
          { field: 'toAmount' },
        );
      }
      toAmount = requirePositive(draft.toAmount, 'El importe que entra en destino', 'toAmount');
    } else if (draft.toAmount !== undefined && draft.toAmount !== amount) {
      fail(
        'VALIDATION',
        'Las dos cuentas usan la misma moneda: el importe que entra debe ser igual al que sale.',
        { field: 'toAmount' },
      );
    }
  } else {
    if (draft.toAccountId !== undefined || draft.toAmount !== undefined) {
      fail('VALIDATION', 'Solo las transferencias tienen cuenta de destino.', { field: 'toAccountId' });
    }
    if (draft.categoryId !== undefined) {
      const category = await db.categories.get(draft.categoryId);
      if (!category) fail('VALIDATION', 'La categoría elegida no existe.', { field: 'categoryId' });
      if (category.kind !== draft.type) {
        fail(
          'VALIDATION',
          draft.type === 'income'
            ? `«${category.name}» es una categoría de gasto y el movimiento es un ingreso.`
            : `«${category.name}» es una categoría de ingreso y el movimiento es un gasto.`,
          { field: 'categoryId' },
        );
      }
      categoryId = category.id;
    }
    if (draft.debtId !== undefined) {
      const debt = await db.debts.get(draft.debtId);
      if (!debt) fail('NOT_FOUND', 'No se encontró la deuda.', { field: 'debtId' });
      const isDisbursement = draft.debtRole === 'disbursement';
      const paymentType = debt.direction === 'i_owe' ? 'expense' : 'income';
      if (isDisbursement) {
        // El desembolso va en sentido contrario a los pagos: entra si debo, sale si me deben.
        if (draft.type === paymentType) {
          fail(
            'VALIDATION',
            debt.direction === 'i_owe'
              ? `Este movimiento es el dinero que recibiste por «${debt.name}»: tiene que ser un ingreso. Para tratarlo como un movimiento normal, quítale el vínculo con la deuda.`
              : `Este movimiento es el dinero que entregaste por «${debt.name}»: tiene que ser un gasto. Para tratarlo como un movimiento normal, quítale el vínculo con la deuda.`,
            { field: 'type' },
          );
        }
      } else if (draft.type !== paymentType) {
        fail(
          'VALIDATION',
          debt.direction === 'i_owe'
            ? 'El pago de una deuda que debes tiene que ser un gasto.'
            : 'El cobro de una deuda que te deben tiene que ser un ingreso.',
          { field: 'type' },
        );
      }
      if (debt.currency !== account.currency) {
        fail(
          'CURRENCY_MISMATCH',
          `La deuda está en ${debt.currency} y la cuenta «${account.name}» en ${account.currency}. Usa una cuenta en ${debt.currency}.`,
          { field: 'accountId' },
        );
      }
      if (!isDisbursement && debt.closed && options.allowClosedDebtId !== debt.id) {
        fail('ARCHIVED', `La deuda «${debt.name}» está cerrada. Reábrela para registrar pagos.`, {
          field: 'debtId',
        });
      }
      debtId = debt.id;
      if (isDisbursement) debtRole = 'disbursement';
    }
  }

  if (draft.goalId !== undefined && !(await db.goals.get(draft.goalId))) {
    fail('NOT_FOUND', 'No se encontró la meta.', { field: 'goalId' });
  }
  if (draft.recurringId !== undefined && !(await db.recurringRules.get(draft.recurringId))) {
    fail('NOT_FOUND', 'No se encontró el movimiento recurrente.', { field: 'recurringId' });
  }

  return compact({
    type: draft.type,
    amount,
    accountId: account.id,
    toAccountId,
    toAmount,
    categoryId,
    note,
    tags,
    debtId,
    debtRole,
    goalId: draft.goalId,
    recurringId: draft.recurringId,
  });
}

/**
 * Pendiente actual (`principal − Σ pagos`, mínimo 0) de cada deuda citada,
 * para compararlo después de una escritura con `reconcileDebtClosure`.
 * Ignora `undefined` y deudas que no existen.
 */
export async function debtOutstandingBefore(
  debtIds: Iterable<ID | undefined>,
): Promise<Map<ID, Minor>> {
  const result = new Map<ID, Minor>();
  for (const debtId of new Set(debtIds)) {
    if (debtId === undefined) continue;
    const outstanding = await debtOutstanding(debtId);
    if (outstanding !== null) result.set(debtId, outstanding);
  }
  return result;
}

async function debtOutstanding(debtId: ID): Promise<Minor | null> {
  const debt = await db.debts.get(debtId);
  if (!debt) return null;
  const payments = (await db.transactions.where('debtId').equals(debtId).toArray()).filter(isDebtPayment);
  return Math.max(0, debt.principal - sumMoney(payments.map((payment) => payment.amount)));
}

/** Cierra una deuda saldada y pausa las reglas recurrentes que seguirían generándole pagos. */
export async function closeSettledDebt(debtId: ID): Promise<void> {
  await db.debts.update(debtId, { closed: true });
  await db.recurringRules
    .filter((rule) => rule.active && rule.template.debtId === debtId)
    .modify({ active: false });
}

/**
 * Mantiene `Debt.closed` coherente con los pagos tras crear, editar o borrar
 * movimientos. `before` es el pendiente de cada deuda ANTES de la escritura
 * (`debtOutstandingBefore`). Dentro de la misma transacción `rw` (necesita
 * `debts`, `transactions` y `recurringRules`):
 * - tenía pendiente y ya no → se cierra (y se pausan sus reglas recurrentes);
 * - estaba cerrada por saldada (pendiente 0) y vuelve a tener pendiente → se reabre.
 * Una deuda cerrada a mano con pendiente (condonada) o reabierta a mano sin
 * pendiente no se toca: ese estado lo decidió la persona.
 */
export async function reconcileDebtClosure(before: ReadonlyMap<ID, Minor>): Promise<void> {
  for (const [debtId, previous] of before) {
    const debt = await db.debts.get(debtId);
    const current = await debtOutstanding(debtId);
    if (!debt || current === null) continue;
    if (debt.closed && previous === 0 && current > 0) {
      await db.debts.update(debtId, { closed: false });
    } else if (!debt.closed && previous > 0 && current === 0) {
      await closeSettledDebt(debtId);
    }
  }
}

/** Construye el registro persistible de un movimiento ya validado. */
export function buildTransaction(checked: CheckedMovement, date: ISODate): Transaction {
  const now = nowIso();
  return { id: newId(), date, ...checked, createdAt: now, updatedAt: now };
}

/**
 * Valida e inserta un movimiento. NO abre transacción: el llamador debe estar
 * dentro de una `rw` que incluya `movementTables()`. Si es un pago que deja
 * una deuda sin pendiente, la cierra (salvo `settleDebt: false`).
 */
export async function insertMovement(
  draft: MovementDraft,
  date: ISODate,
  options: MovementCheckOptions = {},
): Promise<Transaction> {
  const validDate = requireDate(date);
  const transaction = buildTransaction(await validateMovement(draft, options), validDate);
  const settles = options.settleDebt !== false && isDebtPayment(transaction);
  const before = settles ? await debtOutstandingBefore([transaction.debtId]) : null;
  await db.transactions.add(transaction);
  if (before) await reconcileDebtClosure(before);
  return transaction;
}
