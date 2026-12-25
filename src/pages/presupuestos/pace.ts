/**
 * Ritmo esperado de gasto dentro de un mes: funciones puras.
 * «Ritmo uniforme» = repartir el presupuesto a partes iguales entre los días
 * del mes; al día D de N se espera llevar gastado `presupuesto × D ÷ N`.
 */
import type { ID, ISODate, Minor, YearMonth } from '@/domain/types';
import { daysInMonth, monthOf, monthRange } from '@/lib/dates';
import { mulDiv } from '@/lib/money';
import { ledgerPath } from '../movimientos/filters';

export interface MonthPace {
  /** `past`: mes cerrado · `current`: mes en curso · `future`: aún no empieza. */
  phase: 'past' | 'current' | 'future';
  /** Días transcurridos contando hoy (0 en un mes futuro, todos en uno pasado). */
  day: number;
  /** Días del mes. */
  days: number;
  /** Días que quedan contando hoy (0 en un mes pasado). */
  daysLeft: number;
}

export function monthPace(month: YearMonth, today: ISODate): MonthPace {
  const days = daysInMonth(month);
  const thisMonth = monthOf(today);
  if (month < thisMonth) return { phase: 'past', day: days, days, daysLeft: 0 };
  if (month > thisMonth) return { phase: 'future', day: 0, days, daysLeft: days };
  const day = Number(today.slice(8, 10));
  return { phase: 'current', day, days, daysLeft: days - day + 1 };
}

/** Gasto esperado a día de hoy para un presupuesto, a ritmo uniforme. */
export function expectedSpend(budget: Minor, pace: MonthPace): Minor {
  if (budget <= 0 || pace.day <= 0) return 0;
  if (pace.day >= pace.days) return budget;
  return mulDiv(budget, BigInt(pace.day), BigInt(pace.days));
}

/** Lo que se puede gastar al día sin pasarse, repartiendo el restante entre los días que quedan (hacia abajo). */
export function dailyAllowance(remaining: Minor, pace: MonthPace): Minor | null {
  if (pace.daysLeft <= 0 || remaining <= 0) return null;
  return Number(BigInt(remaining) / BigInt(pace.daysLeft));
}

/**
 * Enlace a la lista de movimientos filtrada por los gastos del mes en una
 * categoría (`null` = gastos sin categoría). Los filtros viajan en la URL.
 */
export function movementsLink(month: YearMonth, categoryId: ID | null): string {
  const range = monthRange(month);
  return ledgerPath({
    period: 'custom',
    from: range.from,
    to: range.to,
    types: ['expense'],
    categoryIds: categoryId === null ? [] : [categoryId],
    uncategorized: categoryId === null,
  });
}
