/**
 * Proyección de la fecha en que se alcanzará una meta según el ritmo REAL de
 * ahorro: lo ahorrado hasta hoy dividido entre los días transcurridos desde
 * el primer aporte. Función pura; todo en enteros.
 */
import type { ISODate, Minor } from '@/domain/types';
import { addDays, diffInDays } from '@/lib/dates';
import { mulDiv } from '@/lib/money';

/** Historial mínimo (días desde el primer aporte) para que el ritmo sea representativo. */
export const MIN_HISTORY_DAYS = 7;
/** Más allá de esto la proyección no aporta nada (100 años). */
const MAX_PROJECTION_DAYS = 36_500;

export type GoalProjection =
  | { kind: 'completed' }
  /** No hay ritmo que proyectar: sin aportes, historial demasiado corto o ahorro neto ≤ 0. */
  | { kind: 'no_pace'; reason: 'no_contributions' | 'short_history' | 'not_saving' }
  /** A este ritmo faltan más de 100 años. */
  | { kind: 'too_far'; monthlyPace: Minor }
  | {
      kind: 'projected';
      /** Fecha estimada en que se completa. */
      date: ISODate;
      /** Días que faltan a este ritmo. */
      daysNeeded: number;
      /** Ritmo real, expresado al mes (media de 365 ÷ 12 días). */
      monthlyPace: Minor;
      /** Días respecto a la fecha objetivo: > 0 llega tarde, < 0 llega antes; `null` sin fecha. */
      deltaDays: number | null;
    };

export interface ProjectionInput {
  targetAmount: Minor;
  targetDate?: ISODate | undefined;
  /** Σ aportes (retiros en negativo). */
  saved: Minor;
  /** Fecha del aporte más antiguo, o `null` si no hay aportes. */
  firstContributionDate: ISODate | null;
  today: ISODate;
}

export function projectGoal(input: ProjectionInput): GoalProjection {
  const { targetAmount, targetDate, saved, firstContributionDate, today } = input;
  if (saved >= targetAmount) return { kind: 'completed' };
  if (firstContributionDate === null) return { kind: 'no_pace', reason: 'no_contributions' };
  if (saved <= 0) return { kind: 'no_pace', reason: 'not_saving' };
  const elapsed = diffInDays(firstContributionDate, today);
  if (elapsed < MIN_HISTORY_DAYS) return { kind: 'no_pace', reason: 'short_history' };

  const monthlyPace = mulDiv(saved, 365n, BigInt(elapsed) * 12n);
  const remaining = BigInt(targetAmount - saved);
  const needed = (remaining * BigInt(elapsed) + BigInt(saved) - 1n) / BigInt(saved);
  if (needed > BigInt(MAX_PROJECTION_DAYS)) return { kind: 'too_far', monthlyPace };

  const daysNeeded = Number(needed);
  const date = addDays(today, daysNeeded);
  return {
    kind: 'projected',
    date,
    daysNeeded,
    monthlyPace,
    deltaDays: targetDate === undefined ? null : diffInDays(targetDate, date),
  };
}

/** Fecha del aporte más antiguo de una lista, o `null` si está vacía. */
export function firstDate(contributions: ReadonlyArray<{ date: ISODate }>): ISODate | null {
  let first: ISODate | null = null;
  for (const contribution of contributions) {
    if (first === null || contribution.date < first) first = contribution.date;
  }
  return first;
}
