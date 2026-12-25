/**
 * Saldos derivados: funciones puras. Un saldo NUNCA se guarda; siempre es
 *   apertura + ingresos − gastos − transferencias salientes + transferencias entrantes.
 */
import { addMoney, convertToBase, type RateContext } from '@/lib/money';
import type { Account, CurrencyCode, ID, ISODate, Minor, Transaction } from '@/domain/types';

type BalanceTx = Pick<Transaction, 'type' | 'amount' | 'accountId' | 'toAccountId' | 'toAmount' | 'date'>;

/** Efecto (con signo) de un movimiento sobre el saldo de una cuenta concreta. */
export function balanceDelta(tx: BalanceTx, accountId: ID): Minor {
  let delta = 0;
  if (tx.accountId === accountId) {
    delta += tx.type === 'income' ? tx.amount : -tx.amount;
  }
  if (tx.type === 'transfer' && tx.toAccountId === accountId) {
    delta += tx.toAmount ?? tx.amount;
  }
  return delta;
}

/** Saldo de una cuenta a partir de SUS movimientos (los ajenos se ignoran). */
export function computeBalance(
  account: Pick<Account, 'id' | 'openingBalance'>,
  transactions: Iterable<BalanceTx>,
  asOf?: ISODate,
): Minor {
  let balance = account.openingBalance;
  for (const tx of transactions) {
    if (asOf !== undefined && tx.date > asOf) continue;
    balance = addMoney(balance, balanceDelta(tx, account.id));
  }
  return balance;
}

/** Saldos de varias cuentas en una sola pasada por los movimientos. */
export function computeBalances(
  accounts: Iterable<Pick<Account, 'id' | 'openingBalance'>>,
  transactions: Iterable<BalanceTx>,
  asOf?: ISODate,
): Map<ID, Minor> {
  const balances = new Map<ID, Minor>();
  for (const account of accounts) balances.set(account.id, account.openingBalance);
  for (const tx of transactions) {
    if (asOf !== undefined && tx.date > asOf) continue;
    applyToBalances(balances, tx);
  }
  return balances;
}

/** Aplica un movimiento a un mapa de saldos (solo a las cuentas presentes en el mapa). */
export function applyToBalances(balances: Map<ID, Minor>, tx: BalanceTx): void {
  const from = balances.get(tx.accountId);
  if (from !== undefined) {
    balances.set(tx.accountId, addMoney(from, tx.type === 'income' ? tx.amount : -tx.amount));
  }
  if (tx.type === 'transfer' && tx.toAccountId !== undefined) {
    const to = balances.get(tx.toAccountId);
    if (to !== undefined) balances.set(tx.toAccountId, addMoney(to, tx.toAmount ?? tx.amount));
  }
}

export interface ConsolidatedBalances {
  /** Suma de saldos positivos, en moneda base. */
  assets: Minor;
  /** Suma de saldos negativos, en positivo y en moneda base. */
  liabilities: Minor;
  net: Minor;
  /** Monedas con saldo distinto de 0 que no se pudieron convertir. */
  missingRates: CurrencyCode[];
}

/** Consolida saldos de varias monedas en la moneda base; lo no convertible queda fuera y se informa. */
export function consolidateBalances(
  items: Iterable<{ currency: CurrencyCode; balance: Minor }>,
  rates: RateContext,
): ConsolidatedBalances {
  let assets = 0;
  let liabilities = 0;
  const missing = new Set<CurrencyCode>();
  for (const { currency, balance } of items) {
    if (balance === 0) continue;
    const inBase = convertToBase(balance, currency, rates);
    if (inBase === null) {
      missing.add(currency);
      continue;
    }
    if (inBase >= 0) assets = addMoney(assets, inBase);
    else liabilities = addMoney(liabilities, -inBase);
  }
  return { assets, liabilities, net: assets - liabilities, missingRates: [...missing].sort() };
}
