/**
 * Utilidades SOLO para tests de servicios (no se importan desde la app).
 */
import { expect } from 'vitest';
import { db } from '@/db/db';
import type { DomainErrorCode } from '@/domain/errors';
import type { Account, AccountType, CurrencyCode, Minor } from '@/domain/types';
import { createAccount } from './accounts';

/** Espera que la promesa falle con un `DomainError` del código indicado. */
export async function expectCode(promise: Promise<unknown>, code: DomainErrorCode): Promise<void> {
  await expect(promise).rejects.toMatchObject({ name: 'DomainError', code });
}

let counter = 0;

/** Crea una cuenta con nombre único. */
export function makeAccount(
  overrides: {
    name?: string;
    type?: AccountType;
    currency?: CurrencyCode;
    openingBalance?: Minor;
    creditLimit?: Minor;
    closingDay?: number;
    dueDay?: number;
  } = {},
): Promise<Account> {
  counter += 1;
  return createAccount({
    name: `Cuenta ${counter}`,
    type: 'bank',
    currency: 'PEN',
    color: '#2f6f4f',
    ...overrides,
  });
}

/** Recuento de filas de todas las tablas de datos, para comprobar que nada cambió. */
export async function tableCounts(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of db.tables) counts[table.name] = await table.count();
  return counts;
}

/** Volcado completo y ordenado de la base, para comparar estados. */
export async function snapshot(): Promise<Record<string, unknown[]>> {
  const dump: Record<string, unknown[]> = {};
  for (const table of db.tables) dump[table.name] = await table.toArray();
  return dump;
}

export const FOOD = 'default-expense-alimentacion';
export const RENT = 'default-expense-vivienda';
export const SALARY = 'default-income-sueldo';
