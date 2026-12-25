/**
 * Reglas puras de los movimientos de deuda y del pendiente a una fecha.
 */
import { addMoney, convertToBase, sumMoney, type RateContext } from '@/lib/money';
import type { CurrencyCode, Debt, ID, ISODate, Minor, Transaction } from '@/domain/types';

type DebtLink = Pick<Transaction, 'debtId' | 'debtRole'>;

/** `true` si el movimiento es un PAGO (o cobro) de deuda: lleva `debtId` y no es el desembolso. */
export function isDebtPayment(tx: DebtLink): boolean {
  return tx.debtId !== undefined && tx.debtRole !== 'disbursement';
}

/** `true` si el movimiento es el desembolso inicial de un préstamo. */
export function isDebtDisbursement(tx: DebtLink): boolean {
  return tx.debtId !== undefined && tx.debtRole === 'disbursement';
}

/**
 * `true` si el movimiento cuenta como ingreso o gasto. No cuentan las
 * transferencias ni los movimientos de deuda (desembolso y pagos): pedir
 * prestado no es un ingreso y devolverlo no es un gasto; lo que cambia es el
 * pendiente de la deuda, que ya forma parte del patrimonio.
 */
export function countsAsIncomeOrExpense(tx: Pick<Transaction, 'type' | 'debtId'>): boolean {
  return tx.type !== 'transfer' && tx.debtId === undefined;
}

type DebtCore = Pick<Debt, 'principal' | 'startDate' | 'closed'>;
type Payment = Pick<Transaction, 'amount' | 'date'>;

/**
 * Pendiente de una deuda a una fecha (inclusive), para el patrimonio:
 * - antes de `startDate` la deuda aún no existe → 0;
 * - `principal − Σ pagos con fecha ≤ asOf`, mínimo 0;
 * - una deuda cerrada SIN haberse pagado entera (condonada) no cuenta en
 *   ninguna fecha: no se guarda cuándo se condonó.
 * Sin `asOf` cuentan todos los pagos.
 */
export function debtOutstandingAt(debt: DebtCore, payments: readonly Payment[], asOf?: ISODate): Minor {
  if (asOf !== undefined && debt.startDate > asOf) return 0;
  if (debt.closed && sumMoney(payments.map((p) => p.amount)) < debt.principal) return 0;
  const paid = sumMoney(
    payments.filter((p) => asOf === undefined || p.date <= asOf).map((p) => p.amount),
  );
  return Math.max(0, debt.principal - paid);
}

/** Agrupa por deuda los PAGOS (sin desembolsos) de una lista de movimientos. */
export function paymentsByDebt<T extends DebtLink>(transactions: Iterable<T>): Map<ID, T[]> {
  const byDebt = new Map<ID, T[]>();
  for (const tx of transactions) {
    if (tx.debtId === undefined || !isDebtPayment(tx)) continue;
    const list = byDebt.get(tx.debtId);
    if (list) list.push(tx);
    else byDebt.set(tx.debtId, [tx]);
  }
  return byDebt;
}

export interface ConsolidatedDebts {
  /** Pendiente de lo que debo (`i_owe`), en moneda base. */
  owed: Minor;
  /** Pendiente de lo que me deben (`owed_to_me`), en moneda base. */
  receivable: Minor;
  /** Monedas con pendiente que no se pudieron convertir. */
  missingRates: CurrencyCode[];
}

/** Pendiente de las deudas a una fecha, consolidado en moneda base por sentido. */
export function consolidateDebts(
  debts: Iterable<Pick<Debt, 'id' | 'direction' | 'currency' | 'principal' | 'startDate' | 'closed'>>,
  payments: ReadonlyMap<ID, readonly Payment[]>,
  rates: RateContext,
  asOf?: ISODate,
): ConsolidatedDebts {
  let owed = 0;
  let receivable = 0;
  const missing = new Set<CurrencyCode>();
  for (const debt of debts) {
    const outstanding = debtOutstandingAt(debt, payments.get(debt.id) ?? [], asOf);
    if (outstanding === 0) continue;
    const inBase = convertToBase(outstanding, debt.currency, rates);
    if (inBase === null) {
      missing.add(debt.currency);
      continue;
    }
    if (debt.direction === 'i_owe') owed = addMoney(owed, inBase);
    else receivable = addMoney(receivable, inBase);
  }
  return { owed, receivable, missingRates: [...missing].sort() };
}
