/**
 * Tarjetas de crédito: fechas de cierre/vencimiento y deuda facturada. Funciones puras.
 */
import { diffInDays, nextDayOfMonth, previousDayOfMonth } from '@/lib/dates';
import { ratioPct } from '@/lib/money';
import type { Account, CurrencyCode, ID, ISODate, Minor, Transaction } from '@/domain/types';
import { computeBalance } from './balances';

export interface CardCycle {
  /** Último cierre con fecha ≤ hoy. */
  lastClosingDate: ISODate | null;
  /** Primer cierre con fecha ≥ hoy. */
  nextClosingDate: ISODate | null;
  /** Primer vencimiento con fecha ≥ hoy. */
  nextDueDate: ISODate | null;
  daysUntilClosing: number | null;
  daysUntilDue: number | null;
}

/**
 * Fechas del ciclo de una tarjeta respecto a `today`. Los días 29–31 se
 * recortan al último día en meses cortos (día 31 → 28/29 feb, 30 abr…).
 */
export function cardCycle(
  closingDay: number | undefined,
  dueDay: number | undefined,
  today: ISODate,
): CardCycle {
  const nextClosingDate = closingDay === undefined ? null : nextDayOfMonth(closingDay, today);
  const nextDueDate = dueDay === undefined ? null : nextDayOfMonth(dueDay, today);
  return {
    lastClosingDate: closingDay === undefined ? null : previousDayOfMonth(closingDay, today),
    nextClosingDate,
    nextDueDate,
    daysUntilClosing: nextClosingDate === null ? null : diffInDays(today, nextClosingDate),
    daysUntilDue: nextDueDate === null ? null : diffInDays(today, nextDueDate),
  };
}

export interface CreditCardSnapshot {
  accountId: ID;
  currency: CurrencyCode;
  balance: Minor;
  debt: Minor;
  creditLimit: Minor | null;
  availableCredit: Minor | null;
  utilizationPct: number | null;
  nextClosingDate: ISODate | null;
  nextDueDate: ISODate | null;
  daysUntilClosing: number | null;
  daysUntilDue: number | null;
  statementBalance: Minor | null;
}

/**
 * Resumen de una tarjeta a partir de sus movimientos (los que la tienen como
 * origen o destino). Saldo negativo = deuda.
 */
export function summarizeCreditCard(
  account: Account,
  transactions: readonly Transaction[],
  today: ISODate,
): CreditCardSnapshot {
  const balance = computeBalance(account, transactions);
  const debt = Math.max(0, -balance);
  const creditLimit = account.creditLimit ?? null;
  const cycle = cardCycle(account.closingDay, account.dueDay, today);

  let statementBalance: Minor | null = null;
  if (cycle.lastClosingDate !== null) {
    const closing = cycle.lastClosingDate;
    const debtAtClosing = Math.max(0, -computeBalance(account, transactions, closing));
    let paidSince = 0;
    for (const tx of transactions) {
      if (
        tx.type === 'transfer' &&
        tx.toAccountId === account.id &&
        tx.date > closing &&
        tx.date <= today
      ) {
        paidSince += tx.toAmount ?? tx.amount;
      }
    }
    statementBalance = Math.max(0, debtAtClosing - paidSince);
  }

  return {
    accountId: account.id,
    currency: account.currency,
    balance,
    debt,
    creditLimit,
    availableCredit: creditLimit === null ? null : creditLimit - debt,
    utilizationPct: creditLimit === null ? null : ratioPct(debt, creditLimit),
    nextClosingDate: cycle.nextClosingDate,
    nextDueDate: cycle.nextDueDate,
    daysUntilClosing: cycle.daysUntilClosing,
    daysUntilDue: cycle.daysUntilDue,
    statementBalance,
  };
}
