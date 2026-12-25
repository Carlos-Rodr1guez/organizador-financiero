/**
 * Servicio de cuentas, saldos derivados y tarjetas de crédito.
 *
 * CONTRATO: las firmas exportadas son estables; el agente de implementación
 * rellena los cuerpos sin cambiarlas. Todas las validaciones fallidas lanzan
 * `DomainError`.
 *
 * Saldo de una cuenta a una fecha (NUNCA se guarda):
 *   openingBalance
 *   + Σ income.amount                      (accountId = cuenta)
 *   − Σ expense.amount                     (accountId = cuenta)
 *   − Σ transfer.amount                    (accountId = cuenta, origen)
 *   + Σ (transfer.toAmount ?? amount)      (toAccountId = cuenta, destino)
 * contando solo movimientos con `date <= asOf`. El saldo inicial cuenta siempre,
 * sea cual sea `asOf`. En tarjetas de crédito, saldo negativo = deuda.
 */
import { db } from '@/db/db';
import { computeBalance, computeBalances, consolidateBalances } from '@/domain/calc/balances';
import { summarizeCreditCard } from '@/domain/calc/creditCard';
import { consolidateDebts, paymentsByDebt } from '@/domain/calc/debts';
import { sameName } from '@/domain/calc/text';
import { ACCOUNT_TYPES, newId, nowIso } from '@/domain/types';
import { todayISO } from '@/lib/dates';
import { addMoney, convertToBase } from '@/lib/money';
import {
  compact,
  debtOutstandingBefore,
  fail,
  nameCollator,
  readSettings,
  reconcileDebtClosure,
  requireColor,
  requireCurrency,
  requireDate,
  requireDayOfMonth,
  requireInteger,
  requireName,
  requirePositive,
} from './_shared';
import { createTransfer } from './transactions';
import type {
  Account,
  AccountType,
  CurrencyCode,
  ID,
  ISODate,
  Minor,
  Transaction,
} from '@/domain/types';

export interface AccountInput {
  /** Obligatorio, 1–60 caracteres tras recortar espacios. Único entre cuentas no archivadas (sin distinguir mayúsculas). */
  name: string;
  type: AccountType;
  /** ISO 4217 válido. */
  currency: CurrencyCode;
  /** Entero con signo; 0 si se omite. */
  openingBalance?: Minor;
  /** Solo `credit_card`; > 0. En otros tipos se descarta. */
  creditLimit?: Minor;
  /** Solo `credit_card`; entero 1–31. */
  closingDay?: number;
  /** Solo `credit_card`; entero 1–31. */
  dueDay?: number;
  /** Hex `#rrggbb`. */
  color: string;
}

/**
 * Cambios parciales. Para quitar un campo opcional (límite, día de cierre o
 * de vencimiento) se pasa `null`.
 */
export type AccountPatch = Partial<Omit<AccountInput, 'creditLimit' | 'closingDay' | 'dueDay'>> & {
  creditLimit?: Minor | null;
  closingDay?: number | null;
  dueDay?: number | null;
};

export interface ListAccountsOptions {
  /** Por defecto `false`: solo cuentas activas. */
  includeArchived?: boolean;
}

/** Registros que dependen de una cuenta. */
export interface AccountUsage {
  /** Movimientos donde es `accountId` o `toAccountId`. */
  transactions: number;
  /** Metas vinculadas (`goal.accountId`). */
  goals: number;
  /** Reglas recurrentes cuya plantilla la usa como origen o destino. */
  recurringRules: number;
  /** Aportes de meta ligados a sus transferencias (se borrarían con ellas en cascada). */
  goalContributions: number;
}

export interface AccountBalance {
  account: Account;
  /** Saldo derivado, en la moneda de la cuenta. */
  balance: Minor;
  /** El mismo saldo en moneda base, o `null` si falta el tipo de cambio. */
  balanceInBase: Minor | null;
}

export interface NetWorthSummary {
  /** Moneda base en la que van todos los importes. */
  currency: CurrencyCode;
  /** Saldos positivos de las cuentas + lo que te deben (`debtsReceivable`). */
  assets: Minor;
  /** Saldos negativos de las cuentas, en positivo, + lo que debes (`debtsOwed`). */
  liabilities: Minor;
  /** `assets − liabilities`. */
  net: Minor;
  /** Parte de `liabilities` que es pendiente de deudas `i_owe` abiertas. */
  debtsOwed: Minor;
  /** Parte de `assets` que es pendiente de deudas `owed_to_me` abiertas. */
  debtsReceivable: Minor;
  /** Monedas con saldo o deuda que no se pudieron convertir (quedan fuera de los totales). */
  missingRates: CurrencyCode[];
}

export interface CreditCardSummary {
  accountId: ID;
  currency: CurrencyCode;
  /** Saldo derivado tal cual (negativo = deuda, positivo = saldo a favor). */
  balance: Minor;
  /** Deuda actual en positivo: `max(0, −balance)`. */
  debt: Minor;
  creditLimit: Minor | null;
  /** `creditLimit − debt` (puede ser negativo si se excedió); `null` sin límite. */
  availableCredit: Minor | null;
  /** `debt / creditLimit` en porcentaje con 2 decimales; `null` sin límite. */
  utilizationPct: number | null;
  /** Primer cierre con fecha ≥ hoy; `null` si la tarjeta no tiene `closingDay`. */
  nextClosingDate: ISODate | null;
  /** Primer vencimiento con fecha ≥ hoy; `null` si no tiene `dueDay`. */
  nextDueDate: ISODate | null;
  daysUntilClosing: number | null;
  daysUntilDue: number | null;
  /**
   * Deuda facturada pendiente: deuda al último cierre (fecha ≤ hoy) menos los
   * pagos (transferencias entrantes) posteriores a ese cierre, mínimo 0.
   * `null` si no tiene `closingDay`.
   */
  statementBalance: Minor | null;
}

export interface PayCreditCardInput {
  cardAccountId: ID;
  /** Cuenta desde la que se paga; no puede ser una tarjeta de crédito archivada ni la propia tarjeta. */
  fromAccountId: ID;
  /** > 0, en la moneda de la cuenta de origen. */
  amount: Minor;
  date: ISODate;
  /** Obligatorio (> 0) solo si las monedas difieren: lo abonado a la tarjeta en su moneda. */
  toAmount?: Minor;
  note?: string;
}

export interface DeleteAccountOptions {
  /**
   * - `'block'` (por defecto): si la cuenta tiene movimientos, metas o reglas
   *   asociadas lanza `IN_USE` con `details.usage`. La alternativa sin pérdida
   *   es `archiveAccount`.
   * - `'cascade'`: borra la cuenta Y todos sus movimientos (incluidas las
   *   transferencias con otras cuentas, que cambian el saldo de estas). Los
   *   aportes de meta ligados a esas transferencias se BORRAN con ellas (igual
   *   que en `deleteTransaction`: el dinero ya no se movió), las metas
   *   vinculadas pierden `accountId`, las deudas cuyos pagos desaparecen se
   *   reabren si vuelven a tener pendiente y las reglas recurrentes que la
   *   usan se borran. Requiere confirmación expresa en la interfaz.
   */
  strategy?: 'block' | 'cascade';
}

async function requireAccount(id: ID): Promise<Account> {
  const account = typeof id === 'string' ? await db.accounts.get(id) : undefined;
  if (!account) fail('NOT_FOUND', 'No se encontró la cuenta.');
  return account;
}

/** Movimientos donde la cuenta es origen o destino (sin duplicados). */
async function transactionsOf(accountId: ID): Promise<Transaction[]> {
  const [outgoing, incoming] = await Promise.all([
    db.transactions.where('accountId').equals(accountId).toArray(),
    db.transactions.where('toAccountId').equals(accountId).toArray(),
  ]);
  return [...outgoing, ...incoming];
}

async function assertUniqueName(name: string, exceptId?: ID): Promise<void> {
  const clash = await db.accounts
    .filter((other) => !other.archived && other.id !== exceptId && sameName(other.name, name))
    .first();
  if (clash) {
    fail('DUPLICATE', `Ya tienes una cuenta llamada «${clash.name}». Elige otro nombre.`, {
      field: 'name',
    });
  }
}

function requireType(value: unknown): AccountType {
  if (!ACCOUNT_TYPES.includes(value as AccountType)) {
    fail('VALIDATION', 'El tipo de cuenta no es válido.', { field: 'type' });
  }
  return value as AccountType;
}

/** Valida y normaliza los campos de una cuenta ya combinados (alta o edición). */
function checkAccountFields(fields: {
  name: unknown;
  type: unknown;
  currency: unknown;
  openingBalance: unknown;
  creditLimit: Minor | null | undefined;
  closingDay: number | null | undefined;
  dueDay: number | null | undefined;
  color: unknown;
}): Pick<
  Account,
  'name' | 'type' | 'currency' | 'openingBalance' | 'creditLimit' | 'closingDay' | 'dueDay' | 'color'
> {
  const type = requireType(fields.type);
  const isCard = type === 'credit_card';
  return compact({
    name: requireName(fields.name, 60, 'El nombre de la cuenta'),
    type,
    currency: requireCurrency(fields.currency),
    openingBalance: requireInteger(fields.openingBalance ?? 0, 'El saldo inicial', 'openingBalance'),
    creditLimit:
      isCard && fields.creditLimit != null
        ? requirePositive(fields.creditLimit, 'La línea de crédito', 'creditLimit')
        : undefined,
    closingDay:
      isCard && fields.closingDay != null
        ? requireDayOfMonth(fields.closingDay, 'El día de cierre', 'closingDay')
        : undefined,
    dueDay:
      isCard && fields.dueDay != null
        ? requireDayOfMonth(fields.dueDay, 'El día de vencimiento', 'dueDay')
        : undefined,
    color: requireColor(fields.color),
  });
}

function templateUses(rule: { template: { accountId: ID; toAccountId?: ID } }, accountId: ID): boolean {
  return rule.template.accountId === accountId || rule.template.toAccountId === accountId;
}

async function usageOf(accountId: ID): Promise<AccountUsage> {
  const [outgoing, incoming, goals, recurringRules] = await Promise.all([
    db.transactions.where('accountId').equals(accountId).primaryKeys(),
    db.transactions.where('toAccountId').equals(accountId).primaryKeys(),
    db.goals.where('accountId').equals(accountId).count(),
    db.recurringRules.filter((rule) => templateUses(rule, accountId)).count(),
  ]);
  const transactionIds = [...outgoing, ...incoming];
  const goalContributions =
    transactionIds.length === 0
      ? 0
      : await db.goalContributions.where('transactionId').anyOf(transactionIds).count();
  return { transactions: transactionIds.length, goals, recurringRules, goalContributions };
}

/** Lista cuentas ordenadas por nombre (según locale). */
export async function listAccounts(options?: ListAccountsOptions): Promise<Account[]> {
  const [settings, all] = await Promise.all([readSettings(), db.accounts.toArray()]);
  const collator = nameCollator(settings.locale);
  return all
    .filter((account) => options?.includeArchived === true || !account.archived)
    .sort((a, b) => collator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1));
}

/** Devuelve la cuenta o `undefined` si no existe. */
export async function getAccount(id: ID): Promise<Account | undefined> {
  return db.accounts.get(id);
}

/**
 * Crea una cuenta.
 * @throws DomainError `VALIDATION` (nombre vacío, moneda inválida, color inválido,
 *   días fuera de 1–31, límite ≤ 0, importes no enteros) · `DUPLICATE` (nombre repetido).
 */
export async function createAccount(input: AccountInput): Promise<Account> {
  const fields = checkAccountFields({
    name: input.name,
    type: input.type,
    currency: input.currency,
    openingBalance: input.openingBalance,
    creditLimit: input.creditLimit,
    closingDay: input.closingDay,
    dueDay: input.dueDay,
    color: input.color,
  });
  return db.transaction('rw', db.accounts, async () => {
    await assertUniqueName(fields.name);
    const now = nowIso();
    const account: Account = { id: newId(), ...fields, archived: false, createdAt: now, updatedAt: now };
    await db.accounts.add(account);
    return account;
  });
}

/**
 * Modifica una cuenta. Cambiar `currency` solo se permite si no tiene
 * movimientos, metas vinculadas ni reglas recurrentes. Al dejar de ser
 * `credit_card` se eliminan límite y días.
 * @throws DomainError `NOT_FOUND` · `VALIDATION` · `DUPLICATE` · `IN_USE` (cambio de moneda con datos).
 */
export async function updateAccount(id: ID, patch: AccountPatch): Promise<Account> {
  return db.transaction('rw', [db.accounts, db.transactions, db.goals, db.goalContributions, db.recurringRules], async () => {
    const current = await requireAccount(id);
    const pick = <T>(next: T | undefined, previous: T): T => (next === undefined ? previous : next);
    const fields = checkAccountFields({
      name: pick(patch.name, current.name),
      type: pick(patch.type, current.type),
      currency: pick(patch.currency, current.currency),
      openingBalance: pick(patch.openingBalance, current.openingBalance),
      creditLimit: pick(patch.creditLimit, current.creditLimit),
      closingDay: pick(patch.closingDay, current.closingDay),
      dueDay: pick(patch.dueDay, current.dueDay),
      color: pick(patch.color, current.color),
    });
    if (fields.currency !== current.currency) {
      const usage = await usageOf(id);
      if (usage.transactions + usage.goals + usage.recurringRules > 0) {
        fail(
          'IN_USE',
          'No se puede cambiar la moneda de una cuenta que ya tiene movimientos, metas o movimientos recurrentes.',
          { field: 'currency', usage: { ...usage } },
        );
      }
    }
    if (!current.archived) await assertUniqueName(fields.name, id);
    const next: Account = {
      id: current.id,
      ...fields,
      archived: current.archived,
      createdAt: current.createdAt,
      updatedAt: nowIso(),
    };
    await db.accounts.put(next);
    return next;
  });
}

/**
 * Archiva: la cuenta deja de ofrecerse en formularios pero conserva su
 * historial y sigue contando en patrimonio e informes. Idempotente.
 * Atómico: desactiva además las reglas recurrentes que la usan.
 * @throws DomainError `NOT_FOUND`.
 */
export async function archiveAccount(id: ID): Promise<Account> {
  return db.transaction('rw', [db.accounts, db.recurringRules], async () => {
    const current = await requireAccount(id);
    if (current.archived) return current;
    const next: Account = { ...current, archived: true, updatedAt: nowIso() };
    await db.accounts.put(next);
    await db.recurringRules
      .filter((rule) => rule.active && templateUses(rule, id))
      .modify({ active: false });
    return next;
  });
}

/** Reactiva una cuenta archivada. Idempotente. @throws DomainError `NOT_FOUND` · `DUPLICATE` (nombre ya usado por otra activa). */
export async function unarchiveAccount(id: ID): Promise<Account> {
  return db.transaction('rw', db.accounts, async () => {
    const current = await requireAccount(id);
    if (!current.archived) return current;
    await assertUniqueName(current.name, id);
    const next: Account = { ...current, archived: false, updatedAt: nowIso() };
    await db.accounts.put(next);
    return next;
  });
}

/** Cuenta los registros asociados, para decidir entre archivar y borrar. @throws DomainError `NOT_FOUND`. */
export async function getAccountUsage(id: ID): Promise<AccountUsage> {
  await requireAccount(id);
  return usageOf(id);
}

/**
 * Borra una cuenta según `options.strategy`. Atómico (una transacción `rw`
 * sobre accounts, transactions, goals, goalContributions, debts y recurringRules).
 * @throws DomainError `NOT_FOUND` · `IN_USE` (estrategia `block` con datos asociados).
 */
export async function deleteAccount(id: ID, options?: DeleteAccountOptions): Promise<void> {
  await db.transaction(
    'rw',
    [db.accounts, db.transactions, db.goals, db.goalContributions, db.debts, db.recurringRules],
    async () => {
      const account = await requireAccount(id);
      const usage = await usageOf(id);
      const inUse = usage.transactions + usage.goals + usage.recurringRules > 0;
      if (inUse && options?.strategy !== 'cascade') {
        fail(
          'IN_USE',
          `La cuenta «${account.name}» tiene datos asociados. Puedes archivarla para conservar su historial.`,
          { usage: { ...usage } },
        );
      }
      if (inUse) {
        const doomed = await transactionsOf(id);
        const transactionIds = doomed.map((tx) => tx.id);
        if (transactionIds.length > 0) {
          const debtsBefore = await debtOutstandingBefore(doomed.map((tx) => tx.debtId));
          // El dinero de esas transferencias ya no se movió: sus aportes de meta se van con ellas.
          await db.goalContributions.where('transactionId').anyOf(transactionIds).delete();
          await db.transactions.bulkDelete(transactionIds);
          await reconcileDebtClosure(debtsBefore);
        }
        await db.goals
          .where('accountId')
          .equals(id)
          .modify((goal) => {
            delete goal.accountId;
          });
        const ruleIds = (
          await db.recurringRules.filter((rule) => templateUses(rule, id)).toArray()
        ).map((rule) => rule.id);
        if (ruleIds.length > 0) {
          await db.transactions
            .where('recurringId')
            .anyOf(ruleIds)
            .modify((tx) => {
              delete tx.recurringId;
            });
          await db.recurringRules.bulkDelete(ruleIds);
        }
      }
      await db.accounts.delete(id);
    },
  );
}

/**
 * Saldo derivado de una cuenta a una fecha (inclusive). Sin `asOf` incluye
 * todos los movimientos, también los de fecha futura.
 * @throws DomainError `NOT_FOUND` · `VALIDATION` (fecha mal formada).
 */
export async function getAccountBalance(id: ID, asOf?: ISODate): Promise<Minor> {
  if (asOf !== undefined) requireDate(asOf, 'La fecha', 'asOf');
  const account = await requireAccount(id);
  return computeBalance(account, await transactionsOf(id), asOf);
}

/**
 * Saldos de todas las cuentas a una fecha, con su equivalente en moneda base.
 * Mismo orden que `listAccounts`. Lee cuentas, movimientos y ajustes en una
 * sola pasada (no llama a `getAccountBalance` por cuenta).
 */
export async function getAccountBalances(
  options?: ListAccountsOptions & { asOf?: ISODate },
): Promise<AccountBalance[]> {
  if (options?.asOf !== undefined) requireDate(options.asOf, 'La fecha', 'asOf');
  const [settings, accounts, transactions] = await Promise.all([
    readSettings(),
    listAccounts(options),
    db.transactions.toArray(),
  ]);
  const balances = computeBalances(accounts, transactions, options?.asOf);
  return accounts.map((account) => {
    const balance = balances.get(account.id) ?? account.openingBalance;
    return { account, balance, balanceInBase: convertToBase(balance, account.currency, settings) };
  });
}

/**
 * Patrimonio neto consolidado en moneda base a una fecha. Incluye cuentas
 * archivadas (su dinero sigue existiendo) y el pendiente de las deudas
 * abiertas a esa fecha: lo que debes resta (pasivo) y lo que te deben suma
 * (activo). Así, pedir un préstamo no sube el patrimonio y pagarlo no lo baja.
 */
export async function getNetWorth(asOf?: ISODate): Promise<NetWorthSummary> {
  if (asOf !== undefined) requireDate(asOf, 'La fecha', 'asOf');
  const [settings, accounts, transactions, debts] = await Promise.all([
    readSettings(),
    db.accounts.toArray(),
    db.transactions.toArray(),
    db.debts.toArray(),
  ]);
  const balances = computeBalances(accounts, transactions, asOf);
  const consolidated = consolidateBalances(
    accounts.map((account) => ({
      currency: account.currency,
      balance: balances.get(account.id) ?? account.openingBalance,
    })),
    settings,
  );
  const owing = consolidateDebts(debts, paymentsByDebt(transactions), settings, asOf);
  const assets = addMoney(consolidated.assets, owing.receivable);
  const liabilities = addMoney(consolidated.liabilities, owing.owed);
  return {
    currency: settings.baseCurrency,
    assets,
    liabilities,
    net: assets - liabilities,
    debtsOwed: owing.owed,
    debtsReceivable: owing.receivable,
    missingRates: [...new Set([...consolidated.missingRates, ...owing.missingRates])].sort(),
  };
}

/**
 * Resumen de una tarjeta de crédito respecto a `today` (por defecto, hoy local).
 * @throws DomainError `NOT_FOUND` · `VALIDATION` (la cuenta no es `credit_card`).
 */
export async function getCreditCardSummary(accountId: ID, today?: ISODate): Promise<CreditCardSummary> {
  const reference = today === undefined ? todayISO() : requireDate(today, 'La fecha', 'today');
  const account = await requireAccount(accountId);
  if (account.type !== 'credit_card') {
    fail('VALIDATION', `«${account.name}» no es una tarjeta de crédito.`, { field: 'accountId' });
  }
  return summarizeCreditCard(account, await transactionsOf(accountId), reference);
}

/**
 * Paga una tarjeta: crea una TRANSFERENCIA desde `fromAccountId` hacia la
 * tarjeta (no es un gasto: el gasto ya se registró al usar la tarjeta).
 * Mismas validaciones que `createTransfer`.
 * @throws DomainError `NOT_FOUND` · `VALIDATION` (destino no es tarjeta, importe ≤ 0,
 *   misma cuenta, `toAmount` ausente con monedas distintas) · `ARCHIVED`.
 */
export async function payCreditCard(input: PayCreditCardInput): Promise<Transaction> {
  return db.transaction(
    'rw',
    [db.transactions, db.accounts, db.categories, db.debts, db.goals, db.recurringRules, db.goalContributions],
    async () => {
      const card = await requireAccount(input.cardAccountId);
      if (card.type !== 'credit_card') {
        fail('VALIDATION', `«${card.name}» no es una tarjeta de crédito.`, { field: 'cardAccountId' });
      }
      return createTransfer(
        compact({
          date: input.date,
          amount: input.amount,
          fromAccountId: input.fromAccountId,
          toAccountId: input.cardAccountId,
          toAmount: input.toAmount,
          note: input.note,
        }),
      );
    },
  );
}
