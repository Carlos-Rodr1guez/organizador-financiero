import Dexie, { type EntityTable, type Table } from 'dexie';
import { DEFAULT_CATEGORIES, DEFAULT_SETTINGS } from '@/domain/constants';
import type {
  Account,
  Budget,
  Category,
  Debt,
  Goal,
  GoalContribution,
  RecurringRule,
  Settings,
  Transaction,
} from '@/domain/types';

export const DB_NAME = 'organizador-financiero';

/**
 * Base de datos local (IndexedDB vía Dexie).
 *
 * Índices (versión 1). Recordatorio: IndexedDB NO indexa booleanos, por eso
 * `archived`, `closed` y `active` se filtran en memoria.
 *
 * - settings:           id
 * - accounts:           id, type, currency, name
 * - categories:         id, kind, name
 * - transactions:       id, date, type, accountId, toAccountId, categoryId, debtId,
 *                       goalId, recurringId, *tags,
 *                       [accountId+date], [toAccountId+date], [categoryId+date]
 * - budgets:            id, &[categoryId+month] (único), month, categoryId
 * - goals:              id, accountId
 * - goalContributions:  id, goalId, date, transactionId
 * - debts:              id, direction
 * - recurringRules:     id, nextDate
 *
 * Cualquier cambio de esquema exige una nueva `version(n)` con su `upgrade`;
 * nunca se edita una versión ya publicada.
 */
export class FinanceDB extends Dexie {
  settings!: Table<Settings, Settings['id']>;
  accounts!: EntityTable<Account, 'id'>;
  categories!: EntityTable<Category, 'id'>;
  transactions!: EntityTable<Transaction, 'id'>;
  budgets!: EntityTable<Budget, 'id'>;
  goals!: EntityTable<Goal, 'id'>;
  goalContributions!: EntityTable<GoalContribution, 'id'>;
  debts!: EntityTable<Debt, 'id'>;
  recurringRules!: EntityTable<RecurringRule, 'id'>;

  constructor(name: string = DB_NAME) {
    super(name);

    this.version(1).stores({
      settings: 'id',
      accounts: 'id, type, currency, name',
      categories: 'id, kind, name',
      transactions:
        'id, date, type, accountId, toAccountId, categoryId, debtId, goalId, recurringId, *tags, [accountId+date], [toAccountId+date], [categoryId+date]',
      budgets: 'id, &[categoryId+month], month, categoryId',
      goals: 'id, accountId',
      goalContributions: 'id, goalId, date, transactionId',
      debts: 'id, direction',
      recurringRules: 'id, nextDate',
    });

    // Solo se ejecuta al crear la base por primera vez (dentro de la
    // transacción de creación): configuración inicial, nunca datos de ejemplo.
    this.on('populate', (tx) => {
      void tx.table<Settings, Settings['id']>('settings').add(buildDefaultSettings());
      void tx.table<Category, string>('categories').bulkAdd(DEFAULT_CATEGORIES.map((c) => ({ ...c })));
    });
  }
}

/** Ajustes por defecto con marca de tiempo actual. */
export function buildDefaultSettings(): Settings {
  return { ...DEFAULT_SETTINGS, exchangeRates: {}, updatedAt: new Date().toISOString() };
}

export const db = new FinanceDB();

/** Todas las tablas de datos, en un orden estable (útil para transacciones globales). */
export function allTables(): Table[] {
  return [
    db.settings,
    db.accounts,
    db.categories,
    db.transactions,
    db.budgets,
    db.goals,
    db.goalContributions,
    db.debts,
    db.recurringRules,
  ];
}

/**
 * Deja la base como recién instalada: borra todo y vuelve a sembrar ajustes y
 * categorías por defecto, en una sola transacción. Pensado para tests y como
 * base de «borrar todos los datos».
 */
export async function resetDatabase(): Promise<void> {
  if (!db.isOpen()) await db.open();
  await db.transaction('rw', allTables(), async () => {
    await Promise.all(allTables().map((table) => table.clear()));
    await db.settings.add(buildDefaultSettings());
    await db.categories.bulkAdd(DEFAULT_CATEGORIES.map((c) => ({ ...c })));
  });
}
