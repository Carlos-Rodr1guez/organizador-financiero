/**
 * Punto de entrada de la capa de datos. La interfaz importa de aquí
 * (`import { accounts, transactions } from '@/services'`) o del archivo
 * concreto (`import { createTransfer } from '@/services/transactions'`).
 * Las lecturas reactivas van por `@/hooks/queries`.
 */
export * as accounts from './accounts';
export * as backup from './backup';
export * as budgets from './budgets';
export * as categories from './categories';
export * as csv from './csv';
export * as debts from './debts';
export * as goals from './goals';
export * as recurring from './recurring';
export * as reports from './reports';
export * as settings from './settings';
export * as transactions from './transactions';
export { DomainError, isDomainError } from '@/domain/errors';
export type { DomainErrorCode, DomainErrorDetails } from '@/domain/errors';
