/**
 * Prueba aleatorizada con semilla fija: tras cientos de operaciones al azar
 * (altas, ediciones, borrados, duplicados, transferencias, archivados) los
 * saldos derivados deben coincidir con un modelo independiente llevado a mano.
 */
import { db, resetDatabase } from '@/db/db';
import { addDays } from '@/lib/dates';
import type { ID, Minor } from '@/domain/types';
import {
  archiveAccount,
  createAccount,
  deleteAccount,
  getAccountBalance,
  getAccountBalances,
  getNetWorth,
  unarchiveAccount,
  updateAccount,
} from './accounts';
import { getCashFlow, getNetWorthSeries, getPeriodSummary } from './reports';
import {
  createTransaction,
  createTransfer,
  deleteTransaction,
  deleteTransactions,
  duplicateTransaction,
  getTransactionTotals,
  updateTransaction,
  updateTransfer,
} from './transactions';

beforeEach(() => resetDatabase());

/** Generador determinista (mulberry32). */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

interface ModelTx {
  id: ID;
  type: 'income' | 'expense' | 'transfer';
  amount: Minor;
  accountId: ID;
  toAccountId?: ID;
  date: string;
}

interface ModelAccount {
  id: ID;
  opening: Minor;
  archived: boolean;
}

const START = '2025-01-01';
const END = '2026-12-31';

async function runScenario(seed: number, steps: number): Promise<void> {
  const random = createRandom(seed);
  const int = (min: number, max: number): number => min + Math.floor(random() * (max - min + 1));
  const pick = <T>(items: readonly T[]): T => {
    const item = items[int(0, items.length - 1)];
    if (item === undefined) throw new Error('lista vacía');
    return item;
  };
  // Importes con céntimos «incómodos»: 1 céntimo, 99, importes grandes…
  const amount = (): Minor => pick([1, 99, 101, int(1, 999), int(1_000, 99_999), int(100_000, 9_999_999)]);
  const date = (): string => addDays(START, int(0, 729));

  const accounts = new Map<ID, ModelAccount>();
  const txs = new Map<ID, ModelTx>();
  let accountCounter = 0;

  const addAccount = async (): Promise<void> => {
    accountCounter += 1;
    const opening = pick([0, 0, int(-50_000, 500_000), 1, -1]);
    const type = pick(['cash', 'bank', 'savings', 'credit_card'] as const);
    const created = await createAccount({
      name: `Cuenta ${seed}-${accountCounter}`,
      type,
      currency: 'PEN',
      openingBalance: opening,
      color: '#2f6f4f',
      ...(type === 'credit_card' ? { closingDay: int(1, 31), dueDay: int(1, 31) } : {}),
    });
    accounts.set(created.id, { id: created.id, opening, archived: false });
  };
  const activeAccounts = (): ModelAccount[] => [...accounts.values()].filter((account) => !account.archived);
  const txsOf = (type: 'entry' | 'transfer'): ModelTx[] =>
    [...txs.values()].filter((tx) => (type === 'transfer' ? tx.type === 'transfer' : tx.type !== 'transfer'));

  for (let index = 0; index < 3; index += 1) await addAccount();

  for (let step = 0; step < steps; step += 1) {
    const roll = random();
    const active = activeAccounts();
    if (roll < 0.3 && active.length > 0) {
      const type = pick(['income', 'expense'] as const);
      const input = { type, date: date(), amount: amount(), accountId: pick(active).id };
      const created = await createTransaction(input);
      txs.set(created.id, { id: created.id, ...input });
    } else if (roll < 0.45 && active.length >= 2) {
      const from = pick(active);
      const to = pick(active.filter((account) => account.id !== from.id));
      const input = { date: date(), amount: amount() };
      const created = await createTransfer({ ...input, fromAccountId: from.id, toAccountId: to.id });
      txs.set(created.id, { id: created.id, type: 'transfer', accountId: from.id, toAccountId: to.id, ...input });
    } else if (roll < 0.57 && txsOf('entry').length > 0) {
      // Edición: importe, fecha, tipo y/o cuenta.
      const target = pick(txsOf('entry'));
      const next: ModelTx = { ...target };
      if (random() < 0.7) next.amount = amount();
      if (random() < 0.4) next.date = date();
      if (random() < 0.3) next.type = next.type === 'income' ? 'expense' : 'income';
      if (random() < 0.3 && active.length > 0) next.accountId = pick(active).id;
      const currentAccount = accounts.get(next.accountId);
      if (currentAccount?.archived && next.accountId !== target.accountId) continue;
      if (next.type === 'transfer') continue;
      await updateTransaction(target.id, { amount: next.amount, date: next.date, type: next.type, accountId: next.accountId });
      txs.set(target.id, next);
    } else if (roll < 0.63 && txsOf('transfer').length > 0 && active.length >= 2) {
      const target = pick(txsOf('transfer'));
      const from = pick(active);
      const to = pick(active.filter((account) => account.id !== from.id));
      const next: ModelTx = { ...target, amount: amount(), accountId: from.id, toAccountId: to.id };
      await updateTransfer(target.id, { amount: next.amount, fromAccountId: from.id, toAccountId: to.id });
      txs.set(target.id, next);
    } else if (roll < 0.73 && txs.size > 0) {
      const target = pick([...txs.values()]);
      await deleteTransaction(target.id);
      txs.delete(target.id);
    } else if (roll < 0.76 && txs.size > 3) {
      const victims = [pick([...txs.values()]), pick([...txs.values()]), pick([...txs.values()])];
      const ids = [...new Set(victims.map((tx) => tx.id))];
      expect(await deleteTransactions(ids)).toBe(ids.length);
      for (const id of ids) txs.delete(id);
    } else if (roll < 0.83 && txs.size > 0) {
      const target = pick([...txs.values()]);
      const involved = [target.accountId, target.toAccountId].filter((id): id is ID => id !== undefined);
      if (involved.some((id) => accounts.get(id)?.archived)) continue;
      const newDate = date();
      const copy = await duplicateTransaction(target.id, newDate);
      txs.set(copy.id, { ...target, id: copy.id, date: newDate });
    } else if (roll < 0.87) {
      await addAccount();
    } else if (roll < 0.9 && active.length > 2) {
      const target = pick(active);
      await archiveAccount(target.id);
      target.archived = true;
    } else if (roll < 0.92) {
      const archived = [...accounts.values()].filter((account) => account.archived);
      if (archived.length === 0) continue;
      const target = pick(archived);
      await unarchiveAccount(target.id);
      target.archived = false;
    } else if (roll < 0.95 && accounts.size > 0) {
      const target = pick([...accounts.values()]);
      const opening = int(-10_000, 10_000);
      await updateAccount(target.id, { openingBalance: opening });
      target.opening = opening;
    } else if (roll < 0.97 && accounts.size > 3) {
      // Borrado en cascada: desaparecen la cuenta y TODOS sus movimientos.
      const target = pick([...accounts.values()]);
      await deleteAccount(target.id, { strategy: 'cascade' });
      accounts.delete(target.id);
      for (const tx of [...txs.values()]) {
        if (tx.accountId === target.id || tx.toAccountId === target.id) txs.delete(tx.id);
      }
    }
  }

  // ── Modelo independiente ────────────────────────────────────────────────
  const expected = new Map<ID, Minor>();
  for (const account of accounts.values()) expected.set(account.id, account.opening);
  let incomes = 0;
  let expenses = 0;
  for (const tx of txs.values()) {
    const bump = (id: ID, delta: Minor): void => void expected.set(id, (expected.get(id) ?? 0) + delta);
    if (tx.type === 'income') {
      incomes += tx.amount;
      bump(tx.accountId, tx.amount);
    } else if (tx.type === 'expense') {
      expenses += tx.amount;
      bump(tx.accountId, -tx.amount);
    } else {
      bump(tx.accountId, -tx.amount);
      if (tx.toAccountId !== undefined) bump(tx.toAccountId, tx.amount);
    }
  }
  const openings = [...accounts.values()].reduce((sum, account) => sum + account.opening, 0);

  // ── Comprobaciones ──────────────────────────────────────────────────────
  expect(await db.transactions.count()).toBe(txs.size);
  expect(await db.accounts.count()).toBe(accounts.size);

  const balances = await getAccountBalances({ includeArchived: true });
  expect(balances).toHaveLength(accounts.size);
  for (const { account, balance, balanceInBase } of balances) {
    expect(balance).toBe(expected.get(account.id));
    expect(balanceInBase).toBe(balance);
    expect(await getAccountBalance(account.id)).toBe(balance);
    expect(Number.isSafeInteger(balance)).toBe(true);
  }
  const total = balances.reduce((sum, item) => sum + item.balance, 0);
  // La invariante: suma de saldos = saldos iniciales + ingresos − gastos.
  expect(total).toBe(openings + incomes - expenses);

  const netWorth = await getNetWorth();
  expect(netWorth.net).toBe(total);
  expect(netWorth.assets - netWorth.liabilities).toBe(total);
  expect(netWorth.assets).toBe(balances.reduce((sum, item) => sum + Math.max(item.balance, 0), 0));
  expect(netWorth.missingRates).toEqual([]);

  const totals = await getTransactionTotals();
  expect(totals).toMatchObject({ income: incomes, expense: expenses, net: incomes - expenses, count: txs.size });
  const range = { from: START, to: END };
  expect(await getPeriodSummary({ range })).toMatchObject({ income: incomes, expense: expenses, net: incomes - expenses });
  const flow = await getCashFlow({ range }, 'month');
  expect(flow.totalInflow).toBe(incomes);
  expect(flow.totalOutflow).toBe(expenses);
  expect(flow.points.at(-1)?.cumulative).toBe(incomes - expenses);
  const series = await getNetWorthSeries({ range }, 'month');
  expect(series.points).toHaveLength(24);
  expect(series.points.at(-1)?.net).toBe(total);

  // Saldo a una fecha intermedia = modelo solo con movimientos hasta esa fecha.
  const cut = '2025-12-31';
  const atCut = await getAccountBalances({ includeArchived: true, asOf: cut });
  const expectedAtCut =
    openings +
    [...txs.values()]
      .filter((tx) => tx.date <= cut)
      .reduce((sum, tx) => sum + (tx.type === 'income' ? tx.amount : tx.type === 'expense' ? -tx.amount : 0), 0);
  expect(atCut.reduce((sum, item) => sum + item.balance, 0)).toBe(expectedAtCut);
  expect((await getNetWorth(cut)).net).toBe(expectedAtCut);

  // Sin huérfanos: todo movimiento apunta a cuentas que existen.
  const ids = new Set(accounts.keys());
  for (const tx of await db.transactions.toArray()) {
    expect(ids.has(tx.accountId)).toBe(true);
    if (tx.toAccountId !== undefined) expect(ids.has(tx.toAccountId)).toBe(true);
    expect(Number.isInteger(tx.amount) && tx.amount > 0).toBe(true);
  }
}

describe('propiedad: suma de saldos = saldos iniciales + ingresos − gastos', () => {
  it.each([20_260_101, 7, 987_654_321, 42])('semilla %i', async (seed) => {
    await runScenario(seed, 350);
  }, 60_000);

  it('el generador es determinista', () => {
    const a = createRandom(123);
    const b = createRandom(123);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});
