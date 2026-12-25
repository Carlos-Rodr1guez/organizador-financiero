/**
 * Servicio de deudas y préstamos.
 * CONTRATO: firmas estables; ver docs/CONTRATO.md.
 *
 * - Los pagos son `Transaction` con `debtId`: `expense` si yo debo (`i_owe`),
 *   `income` si me deben (`owed_to_me`). La cuenta del pago debe tener la
 *   moneda de la deuda.
 * - El desembolso inicial (opcional) es un `Transaction` con `debtId` y
 *   `debtRole: 'disbursement'`, de tipo contrario al de los pagos. No reduce
 *   el pendiente.
 * - Los movimientos de deuda NO son ingreso ni gasto en informes, presupuestos
 *   ni totales: mueven dinero de la cuenta y cambian el pendiente, que cuenta
 *   en el patrimonio neto (`getNetWorth`).
 * - Pendiente = `principal − Σ pagos` (mínimo 0). Nunca se guarda.
 * - `closed` se mantiene coherente con los pagos por cualquier camino (pago,
 *   edición, borrado, recurrentes): ver `reconcileDebtClosure`.
 * - El interés es una ESTIMACIÓN informativa (interés simple, base 365 días);
 *   no genera movimientos ni altera el pendiente.
 * - El pago de una tarjeta de crédito NO pasa por aquí: es una transferencia
 *   (`payCreditCard` en accounts).
 */
import { db } from '@/db/db';
import { buildAmortizationPlan } from '@/domain/calc/amortization';
import { isDebtPayment, paymentsByDebt } from '@/domain/calc/debts';
import { computeDebtStatus } from '@/domain/calc/progress';
import { newId, nowIso } from '@/domain/types';
import { todayISO } from '@/lib/dates';
import { addMoney, convertToBase, sumMoney } from '@/lib/money';
import {
  closeSettledDebt,
  compact,
  fail,
  insertMovement,
  movementTables,
  nameCollator,
  optionalText,
  readSettings,
  requireCurrency,
  requireDate,
  requireName,
  requirePositive,
} from './_shared';
import type {
  CurrencyCode,
  Debt,
  DebtDirection,
  ID,
  ISODate,
  Minor,
  Transaction,
} from '@/domain/types';

export interface DebtInput {
  /** Obligatorio, 1–60 caracteres. */
  name: string;
  direction: DebtDirection;
  /** Persona o entidad; puede ir vacío. */
  counterparty?: string;
  /** Entero > 0. */
  principal: Minor;
  currency: CurrencyCode;
  /** Tasa anual nominal en %, 0–1000. Omitida = sin interés. */
  annualRatePct?: number;
  startDate: ISODate;
  /** Si viene, debe ser ≥ `startDate`. */
  dueDate?: ISODate;
  note?: string;
}

export interface CreateDebtOptions {
  /**
   * Registra además el movimiento de dinero inicial, en la misma transacción:
   * `i_owe` → entrada en la cuenta (recibí el préstamo); `owed_to_me` → salida
   * (presté). Importe = `principal`, fecha = `startDate`, en una cuenta de la
   * moneda de la deuda. Queda ligado a la deuda con `debtRole: 'disbursement'`:
   * no es un pago, no reduce el pendiente y no cuenta como ingreso ni gasto.
   */
  recordInitialMovement?: { accountId: ID; categoryId?: ID };
}

/** `null` quita tasa o fecha de vencimiento. `currency` solo cambia si no hay pagos. */
export type DebtPatch = Partial<Omit<DebtInput, 'annualRatePct' | 'dueDate'>> & {
  annualRatePct?: number | null;
  dueDate?: ISODate | null;
};

export interface ListDebtsOptions {
  /** Por defecto `false`. */
  includeClosed?: boolean;
  direction?: DebtDirection;
}

export interface DebtPaymentInput {
  debtId: ID;
  /** Cuenta de la que sale (o a la que entra) el dinero; misma moneda que la deuda. */
  accountId: ID;
  date: ISODate;
  /** Entero > 0. Puede superar el pendiente (el pendiente no baja de 0). */
  amount: Minor;
  categoryId?: ID;
  note?: string;
  /** `true`: marca la deuda como cerrada si tras el pago el pendiente es 0. Por defecto `true`. */
  closeWhenSettled?: boolean;
}

export interface DebtStatus {
  debt: Debt;
  currency: CurrencyCode;
  /** Σ pagos. */
  paid: Minor;
  /** `max(0, principal − paid)`. */
  outstanding: Minor;
  /** `paid / principal` en porcentaje con 2 decimales, acotado a 0–100. */
  pct: number;
  paymentsCount: number;
  lastPaymentDate: ISODate | null;
  /**
   * Interés simple estimado sobre el pendiente ACTUAL desde el último pago
   * (o `startDate`) hasta hoy: `outstanding × tasa × días ÷ 365`, half-even.
   * `0` sin tasa.
   */
  estimatedInterest: Minor;
  /** Días hasta `dueDate` (negativo si venció); `null` sin fecha. */
  daysUntilDue: number | null;
  /** `true` si venció, queda pendiente y no está cerrada. */
  overdue: boolean;
}

export interface DebtTotals {
  /** Moneda base. */
  currency: CurrencyCode;
  /** Pendiente total de deudas abiertas `i_owe`. */
  iOwe: Minor;
  /** Pendiente total de deudas abiertas `owed_to_me`. */
  owedToMe: Minor;
  missingRates: CurrencyCode[];
}

export interface AmortizationInput {
  /** Saldo a amortizar, entero > 0. */
  principal: Minor;
  /** Tasa anual nominal en %; 0 = sin interés. */
  annualRatePct: number;
  /** Fecha de referencia; la primera cuota vence un mes después. */
  startDate: ISODate;
  /**
   * Una de las dos formas:
   * - `{ months }`: número de cuotas mensuales (1–600); se calcula la cuota fija.
   * - `{ monthlyPayment }`: cuota fija deseada; se calcula el número de cuotas.
   */
  plan: { months: number } | { monthlyPayment: Minor };
}

export interface AmortizationRow {
  /** Número de cuota, desde 1. */
  number: number;
  date: ISODate;
  payment: Minor;
  interest: Minor;
  principal: Minor;
  /** Saldo tras la cuota. */
  balance: Minor;
}

export interface AmortizationSchedule {
  rows: AmortizationRow[];
  /** Cuota fija (la última puede diferir para cuadrar al céntimo). */
  monthlyPayment: Minor;
  totalInterest: Minor;
  totalPaid: Minor;
  /** Fecha de la última cuota. */
  payoffDate: ISODate;
}

async function requireDebt(id: ID): Promise<Debt> {
  const debt = typeof id === 'string' ? await db.debts.get(id) : undefined;
  if (!debt) fail('NOT_FOUND', 'No se encontró la deuda.');
  return debt;
}

function requireDirection(value: unknown): DebtDirection {
  if (value !== 'i_owe' && value !== 'owed_to_me') {
    fail('VALIDATION', 'Indica si es una deuda que debes o que te deben.', { field: 'direction' });
  }
  return value;
}

function checkDebtFields(fields: {
  name: unknown;
  direction: unknown;
  counterparty: unknown;
  principal: unknown;
  currency: unknown;
  annualRatePct: number | undefined;
  startDate: unknown;
  dueDate: ISODate | undefined;
  note: unknown;
}): Omit<Debt, 'id' | 'closed' | 'createdAt'> {
  const startDate = requireDate(fields.startDate, 'La fecha de inicio', 'startDate');
  let dueDate: ISODate | undefined;
  if (fields.dueDate !== undefined) {
    dueDate = requireDate(fields.dueDate, 'La fecha de vencimiento', 'dueDate');
    if (dueDate < startDate) {
      fail('VALIDATION', 'La fecha de vencimiento no puede ser anterior a la de inicio.', {
        field: 'dueDate',
      });
    }
  }
  let annualRatePct: number | undefined;
  if (fields.annualRatePct !== undefined) {
    const rate = fields.annualRatePct;
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > 1000) {
      fail('VALIDATION', 'La tasa anual debe estar entre 0 % y 1000 %.', { field: 'annualRatePct' });
    }
    annualRatePct = rate;
  }
  return compact({
    name: requireName(fields.name, 60, 'El nombre de la deuda'),
    direction: requireDirection(fields.direction),
    counterparty: optionalText(fields.counterparty, 80, 'El nombre de la otra parte', 'counterparty'),
    principal: requirePositive(fields.principal, 'El importe de la deuda', 'principal'),
    currency: requireCurrency(fields.currency),
    annualRatePct,
    startDate,
    dueDate,
    note: optionalText(fields.note, 280, 'La nota', 'note'),
  });
}

/** Pagos (o cobros) de la deuda; el desembolso inicial no es un pago. */
async function paymentsOf(debtId: ID): Promise<Transaction[]> {
  return (await db.transactions.where('debtId').equals(debtId).toArray()).filter(isDebtPayment);
}

function compareDebts(collator: Intl.Collator): (a: Debt, b: Debt) => number {
  return (a, b) => {
    if (a.closed !== b.closed) return a.closed ? 1 : -1;
    if (a.dueDate !== b.dueDate) {
      if (a.dueDate === undefined) return 1;
      if (b.dueDate === undefined) return -1;
      return a.dueDate < b.dueDate ? -1 : 1;
    }
    return collator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1);
  };
}

async function setClosed(id: ID, closed: boolean): Promise<Debt> {
  return db.transaction('rw', db.debts, async () => {
    const current = await requireDebt(id);
    if (current.closed === closed) return current;
    const next: Debt = { ...current, closed };
    await db.debts.put(next);
    return next;
  });
}

/** Deudas ordenadas: abiertas primero, luego por vencimiento (sin fecha al final) y nombre. */
export async function listDebts(options?: ListDebtsOptions): Promise<Debt[]> {
  const [settings, all] = await Promise.all([readSettings(), db.debts.toArray()]);
  return all
    .filter(
      (debt) =>
        (options?.includeClosed === true || !debt.closed) &&
        (options?.direction === undefined || debt.direction === options.direction),
    )
    .sort(compareDebts(nameCollator(settings.locale)));
}

export async function getDebt(id: ID): Promise<Debt | undefined> {
  return db.debts.get(id);
}

/**
 * Crea una deuda y, opcionalmente, su movimiento inicial. Atómico.
 * @throws DomainError `VALIDATION` · `NOT_FOUND` / `ARCHIVED` / `CURRENCY_MISMATCH`
 *   (cuenta del movimiento inicial).
 */
export async function createDebt(input: DebtInput, options?: CreateDebtOptions): Promise<Debt> {
  const fields = checkDebtFields({
    name: input.name,
    direction: input.direction,
    counterparty: input.counterparty,
    principal: input.principal,
    currency: input.currency,
    annualRatePct: input.annualRatePct,
    startDate: input.startDate,
    dueDate: input.dueDate,
    note: input.note,
  });
  return db.transaction('rw', movementTables(), async () => {
    const debt: Debt = { id: newId(), ...fields, closed: false, createdAt: nowIso() };
    await db.debts.add(debt);
    const initial = options?.recordInitialMovement;
    if (initial !== undefined) {
      const account =
        typeof initial.accountId === 'string' ? await db.accounts.get(initial.accountId) : undefined;
      if (!account) fail('NOT_FOUND', 'No se encontró la cuenta.', { field: 'accountId' });
      if (account.currency !== debt.currency) {
        fail(
          'CURRENCY_MISMATCH',
          `La deuda está en ${debt.currency} y la cuenta «${account.name}» en ${account.currency}. Usa una cuenta en ${debt.currency}.`,
          { field: 'accountId' },
        );
      }
      await insertMovement(
        {
          // Recibir un préstamo es dinero que entra; prestar es dinero que sale.
          type: debt.direction === 'i_owe' ? 'income' : 'expense',
          amount: debt.principal,
          accountId: account.id,
          categoryId: initial.categoryId,
          note: debt.direction === 'i_owe' ? `Préstamo recibido: ${debt.name}` : `Préstamo entregado: ${debt.name}`,
          debtId: debt.id,
          debtRole: 'disbursement',
        },
        debt.startDate,
      );
    }
    return debt;
  });
}

/**
 * Modifica una deuda. `direction` y `currency` solo cambian si no tiene
 * movimientos ligados (pagos o desembolso). Si al cambiar el importe una deuda
 * saldada vuelve a tener pendiente se reabre, y si deja de tenerlo se cierra.
 * @throws DomainError `NOT_FOUND` · `VALIDATION` · `IN_USE` (cambio de dirección/moneda con movimientos).
 */
export async function updateDebt(id: ID, patch: DebtPatch): Promise<Debt> {
  return db.transaction('rw', [db.debts, db.transactions, db.recurringRules], async () => {
    const current = await requireDebt(id);
    const fields = checkDebtFields({
      name: patch.name ?? current.name,
      direction: patch.direction ?? current.direction,
      counterparty: patch.counterparty ?? current.counterparty,
      principal: patch.principal ?? current.principal,
      currency: patch.currency ?? current.currency,
      annualRatePct:
        patch.annualRatePct === undefined ? current.annualRatePct : (patch.annualRatePct ?? undefined),
      startDate: patch.startDate ?? current.startDate,
      dueDate: patch.dueDate === undefined ? current.dueDate : (patch.dueDate ?? undefined),
      note: patch.note ?? current.note,
    });
    if (fields.direction !== current.direction || fields.currency !== current.currency) {
      const payments = await db.transactions.where('debtId').equals(id).count();
      if (payments > 0) {
        fail(
          'IN_USE',
          'No se puede cambiar el sentido ni la moneda de una deuda que ya tiene movimientos registrados.',
          {
            field: fields.currency !== current.currency ? 'currency' : 'direction',
            usage: { transactions: payments },
          },
        );
      }
    }
    const next: Debt = { id: current.id, ...fields, closed: current.closed, createdAt: current.createdAt };
    if (next.principal !== current.principal) {
      const paid = sumMoney((await paymentsOf(id)).map((payment) => payment.amount));
      const wasSettled = paid >= current.principal;
      const isSettled = paid >= next.principal;
      if (current.closed && wasSettled && !isSettled) next.closed = false;
      if (!current.closed && !wasSettled && isSettled) next.closed = true;
    }
    await db.debts.put(next);
    if (next.closed && !current.closed) await closeSettledDebt(id);
    return next;
  });
}

/** Marca la deuda como cerrada (saldada o condonada); deja de admitir pagos. Idempotente. @throws DomainError `NOT_FOUND`. */
export async function closeDebt(id: ID): Promise<Debt> {
  return setClosed(id, true);
}

/** Reabre una deuda cerrada. Idempotente. @throws DomainError `NOT_FOUND`. */
export async function reopenDebt(id: ID): Promise<Debt> {
  return setClosed(id, false);
}

/**
 * Borra una deuda. Atómico (debts, transactions, recurringRules).
 * - Sin pagos: se borra sin más (las plantillas recurrentes que la citaran
 *   pierden el vínculo; el desembolso inicial, si lo hay, se conserva como
 *   movimiento normal).
 * - Con pagos y sin opciones: lanza `IN_USE` con `details.usage.transactions`.
 * - Con `unlinkPayments: true`: los pagos se CONSERVAN como movimientos
 *   normales sin `debtId` y las plantillas recurrentes pierden el vínculo.
 * @throws DomainError `NOT_FOUND` · `IN_USE`.
 */
export async function deleteDebt(id: ID, options?: { unlinkPayments?: boolean }): Promise<void> {
  await db.transaction('rw', [db.debts, db.transactions, db.recurringRules], async () => {
    const debt = await requireDebt(id);
    const payments = (await paymentsOf(id)).length;
    if (payments > 0 && options?.unlinkPayments !== true) {
      fail(
        'IN_USE',
        `La deuda «${debt.name}» tiene pagos registrados. Puedes cerrarla, o borrarla conservando los pagos como movimientos normales.`,
        { usage: { transactions: payments } },
      );
    }
    await db.transactions
      .where('debtId')
      .equals(id)
      .modify((tx) => {
        delete tx.debtId;
        delete tx.debtRole;
      });
    await db.recurringRules
      .filter((rule) => rule.template.debtId === id)
      .modify((rule) => {
        delete rule.template.debtId;
      });
    await db.debts.delete(id);
  });
}

/** Pagos de una deuda, del más reciente al más antiguo. @throws DomainError `NOT_FOUND`. */
export async function listDebtPayments(debtId: ID): Promise<Transaction[]> {
  await requireDebt(debtId);
  const payments = await paymentsOf(debtId);
  return payments.sort((a, b) =>
    a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1,
  );
}

/**
 * Registra un pago (o cobro): crea el movimiento con `debtId` y, si procede,
 * cierra la deuda. Atómico.
 * @throws DomainError `NOT_FOUND` · `ARCHIVED` (deuda cerrada o cuenta archivada) ·
 *   `VALIDATION` · `CURRENCY_MISMATCH`.
 */
export async function registerDebtPayment(input: DebtPaymentInput): Promise<Transaction> {
  return db.transaction('rw', movementTables(), async () => {
    const debt = await requireDebt(input.debtId);
    const payment = await insertMovement(
      {
        type: debt.direction === 'i_owe' ? 'expense' : 'income',
        amount: input.amount,
        accountId: input.accountId,
        categoryId: input.categoryId,
        note: input.note,
        debtId: debt.id,
      },
      input.date,
      { settleDebt: false },
    );
    if (input.closeWhenSettled !== false) {
      const status = computeDebtStatus(debt, await paymentsOf(debt.id), payment.date);
      if (status.outstanding === 0) await closeSettledDebt(debt.id);
    }
    return payment;
  });
}

/** Estado de una deuda respecto a `today` (por defecto, hoy local). @throws DomainError `NOT_FOUND`. */
export async function getDebtStatus(debtId: ID, today?: ISODate): Promise<DebtStatus> {
  const reference = today === undefined ? todayISO() : requireDate(today, 'La fecha', 'today');
  const debt = await requireDebt(debtId);
  return computeDebtStatus(debt, await paymentsOf(debtId), reference);
}

/** Estado de todas las deudas, en el orden de `listDebts`. */
export async function listDebtStatuses(
  options?: ListDebtsOptions & { today?: ISODate },
): Promise<DebtStatus[]> {
  const reference =
    options?.today === undefined ? todayISO() : requireDate(options.today, 'La fecha', 'today');
  const debts = await listDebts(options);
  if (debts.length === 0) return [];
  const payments = await db.transactions
    .where('debtId')
    .anyOf(debts.map((debt) => debt.id))
    .toArray();
  const byDebt = paymentsByDebt(payments);
  return debts.map((debt) => computeDebtStatus(debt, byDebt.get(debt.id) ?? [], reference));
}

/** Pendiente total de las deudas abiertas por dirección, consolidado en moneda base. */
export async function getDebtTotals(): Promise<DebtTotals> {
  const [settings, statuses] = await Promise.all([readSettings(), listDebtStatuses()]);
  const missing = new Set<CurrencyCode>();
  let iOwe = 0;
  let owedToMe = 0;
  for (const status of statuses) {
    if (status.outstanding === 0) continue;
    const amount = convertToBase(status.outstanding, status.currency, settings);
    if (amount === null) {
      missing.add(status.currency);
      continue;
    }
    if (status.debt.direction === 'i_owe') iOwe = addMoney(iOwe, amount);
    else owedToMe = addMoney(owedToMe, amount);
  }
  return { currency: settings.baseCurrency, iOwe, owedToMe, missingRates: [...missing].sort() };
}

/**
 * Tabla de amortización simple (sistema francés: cuota fija mensual, tasa
 * mensual = anual ÷ 12). FUNCIÓN PURA y síncrona: no lee la base.
 * Interés de cada cuota = saldo × tasa mensual, half-even; la última cuota
 * absorbe el residuo para que el saldo final sea exactamente 0.
 * @throws DomainError `VALIDATION` (principal ≤ 0, tasa negativa, meses fuera de
 *   1–600, o cuota que no cubre ni el interés del primer mes).
 */
export function buildAmortizationSchedule(input: AmortizationInput): AmortizationSchedule {
  return buildAmortizationPlan(input);
}

/**
 * Tabla de amortización del pendiente actual de una deuda, desde hoy, con su
 * tasa (0 si no tiene).
 * @throws DomainError `NOT_FOUND` · `VALIDATION` (pendiente 0 o plan inválido).
 */
export async function getDebtAmortization(
  debtId: ID,
  plan: AmortizationInput['plan'],
  today?: ISODate,
): Promise<AmortizationSchedule> {
  const status = await getDebtStatus(debtId, today);
  if (status.outstanding === 0) {
    fail('VALIDATION', 'Esta deuda ya no tiene nada pendiente que amortizar.', { field: 'debtId' });
  }
  return buildAmortizationPlan({
    principal: status.outstanding,
    annualRatePct: status.debt.annualRatePct ?? 0,
    startDate: today ?? todayISO(),
    plan,
  });
}
