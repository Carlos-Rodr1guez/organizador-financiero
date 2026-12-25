/**
 * Esquemas zod de las entidades PERSISTIDAS. Validan forma y rangos básicos
 * de cada fila (lo que entra por una copia de seguridad); la integridad entre
 * tablas (referencias, monedas coherentes, unicidad) la comprueba el servicio
 * que importa. Los campos desconocidos se descartan.
 */
import { z } from 'zod';
import { isValidISODate, isValidYearMonth } from '@/lib/dates';
import { isValidCurrencyCode, isValidRate } from '@/lib/money';
import { FALLBACK_LOCALE, MAX_AMOUNT_MINOR, canonicalLocale } from './constants';
import { ACCOUNT_TYPES } from './types';
import type {
  Account,
  Budget,
  Category,
  Debt,
  Goal,
  GoalContribution,
  RecurringRule,
  RecurringTemplate,
  Settings,
  Transaction,
} from './types';

const id = z.string().min(1).max(100);
const minor = z
  .number()
  .int()
  .refine(
    (value) => Number.isSafeInteger(value) && Math.abs(value) <= MAX_AMOUNT_MINOR,
    'Importe fuera de rango',
  );
/** Nombre visible: con contenido real (no solo espacios) y longitud máxima. */
const name = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((value) => value.trim() !== '', 'El nombre no puede estar vacío');
/**
 * Formato regional: una etiqueta que `Intl` no acepte (copia editada a mano o
 * dañada) se sustituye por el formato por defecto en vez de invalidar la copia
 * entera; así ninguna pantalla recibe un locale que haga lanzar a `Intl`.
 */
const locale = z
  .string()
  .max(100)
  .transform((value) => canonicalLocale(value) ?? FALLBACK_LOCALE);
const positiveMinor = minor.refine((value) => value > 0, 'El importe debe ser mayor que cero');
const isoDate = z.string().refine(isValidISODate, 'Fecha no válida (YYYY-MM-DD)');
const yearMonth = z.string().refine(isValidYearMonth, 'Mes no válido (YYYY-MM)');
const isoDateTime = z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'Instante no válido');
const currency = z.string().refine(isValidCurrencyCode, 'Moneda no válida (ISO 4217)');
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color no válido (#rrggbb)');
const dayOfMonth = z.number().int().min(1).max(31);
const tags = z.array(z.string().min(1).max(40)).max(10);
const transactionType = z.enum(['income', 'expense', 'transfer']);

export const settingsSchema: z.ZodType<Settings> = z.object({
  id: z.literal('app'),
  baseCurrency: currency,
  locale,
  theme: z.enum(['system', 'light', 'dark']),
  exchangeRates: z.record(currency, z.string().refine(isValidRate, 'Tipo de cambio no válido')),
  onboardingDone: z.boolean(),
  lastBackupAt: isoDateTime.nullable(),
  updatedAt: isoDateTime,
});

export const accountSchema: z.ZodType<Account> = z.object({
  id,
  name: name(60),
  type: z.enum(ACCOUNT_TYPES),
  currency,
  openingBalance: minor,
  creditLimit: positiveMinor.optional(),
  closingDay: dayOfMonth.optional(),
  dueDay: dayOfMonth.optional(),
  color,
  archived: z.boolean(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
});

export const categorySchema: z.ZodType<Category> = z.object({
  id,
  name: name(40),
  kind: z.enum(['income', 'expense']),
  color,
  icon: z.string().min(1).max(40),
  archived: z.boolean(),
});

export const transactionSchema: z.ZodType<Transaction> = z.object({
  id,
  date: isoDate,
  type: transactionType,
  amount: positiveMinor,
  accountId: id,
  toAccountId: id.optional(),
  toAmount: positiveMinor.optional(),
  categoryId: id.optional(),
  note: z.string().max(280),
  tags,
  debtId: id.optional(),
  debtRole: z.literal('disbursement').optional(),
  goalId: id.optional(),
  recurringId: id.optional(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
});

export const budgetSchema: z.ZodType<Budget> = z.object({
  id,
  categoryId: id,
  month: yearMonth,
  amount: positiveMinor,
});

export const goalSchema: z.ZodType<Goal> = z.object({
  id,
  name: name(60),
  targetAmount: positiveMinor,
  currency,
  targetDate: isoDate.optional(),
  accountId: id.optional(),
  color,
  archived: z.boolean(),
  createdAt: isoDateTime,
});

export const goalContributionSchema: z.ZodType<GoalContribution> = z.object({
  id,
  goalId: id,
  date: isoDate,
  amount: minor.refine((value) => value !== 0, 'El aporte no puede ser cero'),
  note: z.string().max(280),
  transactionId: id.optional(),
});

export const debtSchema: z.ZodType<Debt> = z.object({
  id,
  name: name(60),
  direction: z.enum(['i_owe', 'owed_to_me']),
  counterparty: z.string().max(80),
  principal: positiveMinor,
  currency,
  annualRatePct: z.number().min(0).max(1000).optional(),
  startDate: isoDate,
  dueDate: isoDate.optional(),
  note: z.string().max(280),
  closed: z.boolean(),
  createdAt: isoDateTime,
});

export const recurringTemplateSchema: z.ZodType<RecurringTemplate> = z.object({
  type: transactionType,
  amount: positiveMinor,
  accountId: id,
  toAccountId: id.optional(),
  toAmount: positiveMinor.optional(),
  categoryId: id.optional(),
  note: z.string().max(280),
  tags,
  debtId: id.optional(),
  goalId: id.optional(),
});

export const recurringRuleSchema: z.ZodType<RecurringRule> = z.object({
  id,
  template: recurringTemplateSchema,
  frequency: z.enum(['weekly', 'biweekly', 'monthly', 'yearly']),
  interval: z.number().int().min(1).max(365),
  startDate: isoDate,
  nextDate: isoDate,
  endDate: isoDate.optional(),
  active: z.boolean(),
  createdAt: isoDateTime,
});
