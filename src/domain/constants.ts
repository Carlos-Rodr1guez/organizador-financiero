import type { AccountType, Category, DebtDirection, RecurringFrequency, Settings } from './types';

/** Ajustes iniciales. `updatedAt` se rellena al sembrar. */
export const DEFAULT_SETTINGS: Omit<Settings, 'updatedAt'> = {
  id: 'app',
  baseCurrency: 'PEN',
  locale: 'es-PE',
  theme: 'system',
  exchangeRates: {},
  onboardingDone: false,
  lastBackupAt: null,
};

/** Monedas ofrecidas en los selectores (se admite cualquier ISO 4217 válido). */
export const COMMON_CURRENCIES: ReadonlyArray<{ code: string; name: string }> = [
  { code: 'PEN', name: 'Sol peruano' },
  { code: 'USD', name: 'Dólar estadounidense' },
  { code: 'EUR', name: 'Euro' },
  { code: 'MXN', name: 'Peso mexicano' },
  { code: 'COP', name: 'Peso colombiano' },
  { code: 'CLP', name: 'Peso chileno' },
  { code: 'ARS', name: 'Peso argentino' },
  { code: 'BOB', name: 'Boliviano' },
  { code: 'BRL', name: 'Real brasileño' },
  { code: 'UYU', name: 'Peso uruguayo' },
  { code: 'GBP', name: 'Libra esterlina' },
  { code: 'CAD', name: 'Dólar canadiense' },
  { code: 'JPY', name: 'Yen japonés' },
  { code: 'CHF', name: 'Franco suizo' },
];

/** Locales ofrecidos en ajustes. */
export const COMMON_LOCALES: ReadonlyArray<{ code: string; name: string }> = [
  { code: 'es-PE', name: 'Español (Perú)' },
  { code: 'es-MX', name: 'Español (México)' },
  { code: 'es-CO', name: 'Español (Colombia)' },
  { code: 'es-CL', name: 'Español (Chile)' },
  { code: 'es-AR', name: 'Español (Argentina)' },
  { code: 'es-ES', name: 'Español (España)' },
  { code: 'es-US', name: 'Español (Estados Unidos)' },
];

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: 'Efectivo',
  bank: 'Cuenta bancaria',
  savings: 'Ahorros',
  credit_card: 'Tarjeta de crédito',
  investment: 'Inversión',
  other: 'Otra',
};

export const DEBT_DIRECTION_LABELS: Record<DebtDirection, string> = {
  i_owe: 'Yo debo',
  owed_to_me: 'Me deben',
};

export const FREQUENCY_LABELS: Record<RecurringFrequency, string> = {
  weekly: 'Semanal',
  biweekly: 'Quincenal (cada 14 días)',
  monthly: 'Mensual',
  yearly: 'Anual',
};

/** Paleta para cuentas, categorías y metas. Colores con contraste suficiente sobre claro y oscuro. */
export const PALETTE: readonly string[] = [
  '#2f6f4f',
  '#3d8b8b',
  '#3566a8',
  '#6a5acd',
  '#a0508f',
  '#c2504a',
  '#d07a2d',
  '#b8962e',
  '#6b8e23',
  '#5f6b7a',
  '#8a5a44',
  '#2e8b6e',
];

/**
 * Iconos de categoría admitidos: nombres de lucide en kebab-case.
 * La interfaz mantiene el mapa nombre → componente; si un nombre guardado
 * no está en el mapa debe caer en `tag`.
 */
export const CATEGORY_ICONS = [
  'tag',
  'utensils',
  'shopping-cart',
  'coffee',
  'house',
  'zap',
  'wifi',
  'smartphone',
  'bus',
  'car',
  'fuel',
  'plane',
  'heart-pulse',
  'pill',
  'dumbbell',
  'graduation-cap',
  'book-open',
  'clapperboard',
  'gamepad-2',
  'music',
  'shirt',
  'scissors',
  'gift',
  'paw-print',
  'baby',
  'wrench',
  'shield',
  'receipt',
  'landmark',
  'credit-card',
  'wallet',
  'piggy-bank',
  'banknote',
  'briefcase',
  'laptop',
  'trending-up',
  'hand-coins',
  'store',
  'repeat',
  'circle-ellipsis',
] as const;
export type CategoryIconName = (typeof CATEGORY_ICONS)[number];
export const FALLBACK_CATEGORY_ICON: CategoryIconName = 'tag';

/**
 * Categorías sembradas en la primera apertura. Son configuración editable,
 * no datos de demostración. Sus IDs son estables a propósito.
 */
export const DEFAULT_CATEGORIES: readonly Category[] = [
  { id: 'default-expense-alimentacion', name: 'Alimentación', kind: 'expense', color: '#2f6f4f', icon: 'utensils', archived: false },
  { id: 'default-expense-supermercado', name: 'Supermercado', kind: 'expense', color: '#6b8e23', icon: 'shopping-cart', archived: false },
  { id: 'default-expense-vivienda', name: 'Vivienda', kind: 'expense', color: '#8a5a44', icon: 'house', archived: false },
  { id: 'default-expense-servicios', name: 'Servicios', kind: 'expense', color: '#b8962e', icon: 'zap', archived: false },
  { id: 'default-expense-telefono-internet', name: 'Teléfono e internet', kind: 'expense', color: '#3566a8', icon: 'wifi', archived: false },
  { id: 'default-expense-transporte', name: 'Transporte', kind: 'expense', color: '#3d8b8b', icon: 'bus', archived: false },
  { id: 'default-expense-salud', name: 'Salud', kind: 'expense', color: '#c2504a', icon: 'heart-pulse', archived: false },
  { id: 'default-expense-educacion', name: 'Educación', kind: 'expense', color: '#6a5acd', icon: 'graduation-cap', archived: false },
  { id: 'default-expense-ocio', name: 'Ocio', kind: 'expense', color: '#a0508f', icon: 'clapperboard', archived: false },
  { id: 'default-expense-ropa', name: 'Ropa', kind: 'expense', color: '#d07a2d', icon: 'shirt', archived: false },
  { id: 'default-expense-suscripciones', name: 'Suscripciones', kind: 'expense', color: '#5f6b7a', icon: 'repeat', archived: false },
  { id: 'default-expense-impuestos-comisiones', name: 'Impuestos y comisiones', kind: 'expense', color: '#5f6b7a', icon: 'landmark', archived: false },
  { id: 'default-expense-regalos', name: 'Regalos y donaciones', kind: 'expense', color: '#a0508f', icon: 'gift', archived: false },
  { id: 'default-expense-otros', name: 'Otros gastos', kind: 'expense', color: '#5f6b7a', icon: 'circle-ellipsis', archived: false },
  { id: 'default-income-sueldo', name: 'Sueldo', kind: 'income', color: '#2f6f4f', icon: 'briefcase', archived: false },
  { id: 'default-income-independiente', name: 'Trabajo independiente', kind: 'income', color: '#3d8b8b', icon: 'laptop', archived: false },
  { id: 'default-income-inversiones', name: 'Intereses e inversiones', kind: 'income', color: '#b8962e', icon: 'trending-up', archived: false },
  { id: 'default-income-ventas', name: 'Ventas', kind: 'income', color: '#d07a2d', icon: 'store', archived: false },
  { id: 'default-income-regalos', name: 'Regalos recibidos', kind: 'income', color: '#a0508f', icon: 'gift', archived: false },
  { id: 'default-income-otros', name: 'Otros ingresos', kind: 'income', color: '#5f6b7a', icon: 'circle-ellipsis', archived: false },
];

/**
 * Tope de cualquier importe guardado, en unidad mínima y en valor absoluto
 * (10^13 céntimos = cien mil millones de unidades). Muy por encima de
 * cualquier uso personal y lo bastante bajo para que las sumas de saldos y
 * totales no se salgan del rango entero seguro de JavaScript (~9·10^15).
 */
export const MAX_AMOUNT_MINOR = 10_000_000_000_000;

/** Formato regional al que se recurre cuando el guardado no es una etiqueta BCP 47 válida. */
export const FALLBACK_LOCALE = 'es-PE';

/**
 * Etiqueta BCP 47 canónica que `Intl` acepta, o `null` si no lo es
 * (`"zz_bad!!"`, `"es_PE"`…). Único punto de validación del formato regional.
 */
export function canonicalLocale(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  try {
    const canonical = Intl.getCanonicalLocales(value)[0];
    if (canonical === undefined || canonical.length > 35) return null;
    // Comprueba además que los formateadores lo aceptan sin lanzar.
    new Intl.NumberFormat(canonical);
    return canonical;
  } catch {
    return null;
  }
}
