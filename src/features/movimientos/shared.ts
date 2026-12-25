import { useMemo } from 'react';
import { isDomainError } from '@/domain/errors';
import type { Account, Category, ID, RecurringRule, TransactionType } from '@/domain/types';
import { useAccounts, useCategories } from '@/hooks/queries';

export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  expense: 'Gasto',
  income: 'Ingreso',
  transfer: 'Transferencia',
};

/** Mensaje apto para mostrar: el del dominio, o uno genérico si el fallo es inesperado. */
export function errorMessage(error: unknown, fallback = 'No se pudo completar la operación.'): string {
  return isDomainError(error) ? error.message : fallback;
}

/** Campo de entrada al que el servicio atribuye el error, si lo indica. */
export function errorField(error: unknown): string | undefined {
  return isDomainError(error) ? error.details.field : undefined;
}

export interface Lookups {
  /** Todas las cuentas, también las archivadas (un movimiento antiguo puede referirlas). */
  accounts: Map<ID, Account>;
  /** Todas las categorías, también las archivadas. */
  categories: Map<ID, Category>;
}

/** Cuentas y categorías indexadas por id, para pintar movimientos. `undefined` mientras carga. */
export function useLookups(): Lookups | undefined {
  const accounts = useAccounts({ includeArchived: true });
  const categories = useCategories({ includeArchived: true });
  return useMemo(() => {
    if (!accounts || !categories) return undefined;
    return {
      accounts: new Map(accounts.map((account) => [account.id, account])),
      categories: new Map(categories.map((category) => [category.id, category])),
    };
  }, [accounts, categories]);
}

/** «Cada mes», «Cada 2 semanas»… */
export function describeFrequency(rule: Pick<RecurringRule, 'frequency' | 'interval'>): string {
  const { frequency, interval } = rule;
  if (frequency === 'biweekly') {
    return interval === 1 ? 'Cada 14 días' : `Cada ${interval * 14} días`;
  }
  const units = {
    weekly: ['Cada semana', 'semanas'],
    monthly: ['Cada mes', 'meses'],
    yearly: ['Cada año', 'años'],
  } as const;
  const [single, plural] = units[frequency];
  return interval === 1 ? single : `Cada ${interval} ${plural}`;
}

/** Texto principal de un movimiento o plantilla: nota, o categoría, o tipo. */
export function movementTitle(
  movement: { type: TransactionType; note: string; categoryId?: ID; accountId: ID; toAccountId?: ID },
  lookups: Lookups,
): string {
  if (movement.note.trim() !== '') return movement.note;
  if (movement.type === 'transfer') {
    const from = lookups.accounts.get(movement.accountId)?.name ?? 'Cuenta eliminada';
    const to =
      (movement.toAccountId !== undefined ? lookups.accounts.get(movement.toAccountId)?.name : undefined) ??
      'Cuenta eliminada';
    return `${from} → ${to}`;
  }
  const category = movement.categoryId !== undefined ? lookups.categories.get(movement.categoryId) : undefined;
  return category?.name ?? TRANSACTION_TYPE_LABELS[movement.type];
}
