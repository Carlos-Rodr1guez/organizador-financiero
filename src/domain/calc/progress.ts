/**
 * Progreso de metas y estado de deudas: funciones puras.
 */
import { diffInDays, diffInMonths } from '@/lib/dates';
import { mulDiv, ratioPct, sumMoney } from '@/lib/money';
import type {
  CurrencyCode,
  Debt,
  Goal,
  GoalContribution,
  ISODate,
  Minor,
  Transaction,
} from '@/domain/types';

function clampPct(value: number | null): number {
  if (value === null) return 0;
  return Math.min(100, Math.max(0, value));
}

/** División entera redondeando hacia arriba (para importes positivos). */
export function ceilDiv(amount: Minor, divisor: number): Minor {
  return Number((BigInt(amount) + BigInt(divisor) - 1n) / BigInt(divisor));
}

export interface GoalProgressSnapshot {
  goal: Goal;
  saved: Minor;
  remaining: Minor;
  pct: number;
  completed: boolean;
  contributionsCount: number;
  daysLeft: number | null;
  requiredMonthly: Minor | null;
  overdue: boolean;
  linkedAccountBalance: Minor | null;
  currency: CurrencyCode;
}

export function computeGoalProgress(
  goal: Goal,
  contributions: readonly Pick<GoalContribution, 'amount'>[],
  today: ISODate,
  linkedAccountBalance: Minor | null = null,
): GoalProgressSnapshot {
  const saved = sumMoney(contributions.map((c) => c.amount));
  const remaining = Math.max(0, goal.targetAmount - saved);
  const completed = saved >= goal.targetAmount;
  const daysLeft = goal.targetDate === undefined ? null : diffInDays(today, goal.targetDate);
  const overdue = daysLeft !== null && daysLeft < 0 && !completed;

  let requiredMonthly: Minor | null = null;
  if (completed) requiredMonthly = 0;
  else if (goal.targetDate !== undefined && !overdue) {
    const months = Math.max(1, diffInMonths(today, goal.targetDate));
    requiredMonthly = ceilDiv(remaining, months);
  }

  return {
    goal,
    saved,
    remaining,
    pct: clampPct(ratioPct(saved, goal.targetAmount)),
    completed,
    contributionsCount: contributions.length,
    daysLeft,
    requiredMonthly,
    overdue,
    linkedAccountBalance,
    currency: goal.currency,
  };
}

export interface DebtStatusSnapshot {
  debt: Debt;
  currency: CurrencyCode;
  paid: Minor;
  outstanding: Minor;
  pct: number;
  paymentsCount: number;
  lastPaymentDate: ISODate | null;
  estimatedInterest: Minor;
  daysUntilDue: number | null;
  overdue: boolean;
}

/** Interés simple: `amount × tasa anual × días ÷ 365`, half-even. */
export function simpleInterest(amount: Minor, annualRatePct: number, days: number): Minor {
  if (amount <= 0 || days <= 0 || annualRatePct <= 0) return 0;
  return mulDiv(
    amount,
    BigInt(Math.round(annualRatePct * 1_000_000)) * BigInt(days),
    100_000_000n * 365n,
  );
}

export function computeDebtStatus(
  debt: Debt,
  payments: readonly Pick<Transaction, 'amount' | 'date'>[],
  today: ISODate,
): DebtStatusSnapshot {
  const paid = sumMoney(payments.map((p) => p.amount));
  const outstanding = Math.max(0, debt.principal - paid);
  let lastPaymentDate: ISODate | null = null;
  for (const payment of payments) {
    if (lastPaymentDate === null || payment.date > lastPaymentDate) lastPaymentDate = payment.date;
  }
  const since = lastPaymentDate ?? debt.startDate;
  const daysUntilDue = debt.dueDate === undefined ? null : diffInDays(today, debt.dueDate);
  return {
    debt,
    currency: debt.currency,
    paid,
    outstanding,
    pct: clampPct(ratioPct(paid, debt.principal)),
    paymentsCount: payments.length,
    lastPaymentDate,
    estimatedInterest: simpleInterest(outstanding, debt.annualRatePct ?? 0, diffInDays(since, today)),
    daysUntilDue,
    overdue: daysUntilDue !== null && daysUntilDue < 0 && outstanding > 0 && !debt.closed,
  };
}
