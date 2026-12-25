/**
 * Tabla de amortización (sistema francés). Función pura.
 */
import { DomainError } from '@/domain/errors';
import { addMonths, isValidISODate } from '@/lib/dates';
import { mulDiv } from '@/lib/money';
import type { ISODate, Minor } from '@/domain/types';

export const MAX_AMORTIZATION_MONTHS = 600;

export interface AmortizationPlanInput {
  principal: Minor;
  annualRatePct: number;
  startDate: ISODate;
  plan: { months: number } | { monthlyPayment: Minor };
}

export interface AmortizationPlanRow {
  number: number;
  date: ISODate;
  payment: Minor;
  interest: Minor;
  principal: Minor;
  balance: Minor;
}

export interface AmortizationPlan {
  rows: AmortizationPlanRow[];
  monthlyPayment: Minor;
  totalInterest: Minor;
  totalPaid: Minor;
  payoffDate: ISODate;
}

function invalid(message: string, field: string): never {
  throw new DomainError('VALIDATION', message, { field });
}

/** Tasa anual en millonésimas de punto porcentual (12.5 % → 12 500 000). */
function rateMicroPct(annualRatePct: number): bigint {
  return BigInt(Math.round(annualRatePct * 1_000_000));
}

/** Interés de un mes sobre `balance`: saldo × (tasa anual ÷ 12), half-even. */
export function monthlyInterest(balance: Minor, annualRatePct: number): Minor {
  return mulDiv(balance, rateMicroPct(annualRatePct), 1_200_000_000n);
}

/**
 * Cuota fija que amortiza `principal` en `months` cuotas. La fórmula
 * P·r ÷ (1 − (1+r)^−n) no es un importe hasta redondearla: se redondea hacia
 * ARRIBA al céntimo para que el plan nunca se alargue; el residuo lo absorbe
 * la última cuota.
 */
export function fixedPayment(principal: Minor, annualRatePct: number, months: number): Minor {
  const monthlyRate = annualRatePct / 1200;
  const raw =
    monthlyRate === 0
      ? principal / months
      : (principal * monthlyRate) / (1 - (1 + monthlyRate) ** -months);
  return Math.max(1, Math.ceil(raw - 1e-9));
}

/**
 * Construye la tabla. Con `{ months }` puede terminar antes si el redondeo de
 * la cuota al céntimo salda el capital antes (importes muy pequeños).
 * @throws DomainError `VALIDATION`.
 */
export function buildAmortizationPlan(input: AmortizationPlanInput): AmortizationPlan {
  const { principal, annualRatePct, startDate, plan } = input;
  if (!Number.isSafeInteger(principal) || principal <= 0) {
    invalid('El capital a amortizar debe ser mayor que cero.', 'principal');
  }
  if (!Number.isFinite(annualRatePct) || annualRatePct < 0 || annualRatePct > 1000) {
    invalid('La tasa anual debe estar entre 0 % y 1000 %.', 'annualRatePct');
  }
  if (!isValidISODate(startDate)) invalid('La fecha de inicio no es válida.', 'startDate');

  let payment: Minor;
  let maxRows: number;
  if ('months' in plan) {
    if (!Number.isInteger(plan.months) || plan.months < 1 || plan.months > MAX_AMORTIZATION_MONTHS) {
      invalid(`El número de cuotas debe estar entre 1 y ${MAX_AMORTIZATION_MONTHS}.`, 'months');
    }
    payment = fixedPayment(principal, annualRatePct, plan.months);
    maxRows = plan.months;
  } else {
    if (!Number.isSafeInteger(plan.monthlyPayment) || plan.monthlyPayment <= 0) {
      invalid('La cuota mensual debe ser mayor que cero.', 'monthlyPayment');
    }
    payment = plan.monthlyPayment;
    if (monthlyInterest(principal, annualRatePct) >= payment) {
      invalid(
        'La cuota no cubre ni los intereses del primer mes: la deuda no se terminaría de pagar.',
        'monthlyPayment',
      );
    }
    maxRows = MAX_AMORTIZATION_MONTHS;
  }

  const fixedMonths = 'months' in plan;
  const rows: AmortizationPlanRow[] = [];
  let balance = principal;
  let totalInterest = 0;
  let totalPaid = 0;
  for (let number = 1; number <= maxRows && balance > 0; number += 1) {
    const interest = monthlyInterest(balance, annualRatePct);
    const isLast = (fixedMonths && number === maxRows) || payment - interest >= balance;
    const principalPart = isLast ? balance : Math.max(0, payment - interest);
    const rowPayment = principalPart + interest;
    balance -= principalPart;
    totalInterest += interest;
    totalPaid += rowPayment;
    rows.push({
      number,
      date: addMonths(startDate, number),
      payment: rowPayment,
      interest,
      principal: principalPart,
      balance,
    });
  }
  if (balance > 0) {
    invalid(
      `Con esa cuota harían falta más de ${MAX_AMORTIZATION_MONTHS} cuotas. Prueba con una cuota mayor.`,
      'monthlyPayment',
    );
  }
  const last = rows[rows.length - 1];
  return {
    rows,
    monthlyPayment: payment,
    totalInterest,
    totalPaid,
    payoffDate: last ? last.date : startDate,
  };
}
