/**
 * Modelo de dominio del Organizador financiero.
 *
 * Reglas transversales (ver docs/CONTRATO.md):
 * - Los importes son SIEMPRE enteros en la unidad mínima de la moneda (céntimos).
 * - Los saldos no se guardan: se derivan de los movimientos.
 * - Las fechas de negocio son strings `YYYY-MM-DD` en hora local; los meses, `YYYY-MM`.
 * - Los IDs se generan con `crypto.randomUUID()` (ver `newId`). Única excepción:
 *   las categorías por defecto usan IDs estables (`default-…`) para que la fusión
 *   de copias de seguridad no las duplique.
 */

/** Identificador opaco (UUID v4, o `default-…` en categorías sembradas). */
export type ID = string;
/** Código ISO 4217 en mayúsculas, p. ej. `PEN`, `USD`, `EUR`. */
export type CurrencyCode = string;
/** Importe entero en unidad mínima de su moneda (céntimos). Nunca float. */
export type Minor = number;
/** Fecha local `YYYY-MM-DD`, sin zona horaria. */
export type ISODate = string;
/** Mes `YYYY-MM`. */
export type YearMonth = string;
/** Instante ISO 8601 completo (`Date.prototype.toISOString`). Solo para auditoría. */
export type ISODateTime = string;

/**
 * Tipo de cambio como STRING DECIMAL (p. ej. `"3.75"`), nunca float.
 * Significa: «1 unidad mayor de la moneda = N unidades mayores de la moneda base».
 * Máximo 8 decimales, estrictamente positivo. Se opera con BigInt en `lib/money.ts`.
 */
export type RateString = string;
/** Mapa moneda → tipo de cambio hacia la moneda base. La base no necesita entrada (vale 1). */
export type ExchangeRates = Record<CurrencyCode, RateString>;

export type ThemePreference = 'system' | 'light' | 'dark';

/** Fila única de ajustes; su clave primaria es siempre `SETTINGS_ID`. */
export interface Settings {
  id: 'app';
  baseCurrency: CurrencyCode;
  /** Etiqueta BCP 47 para formato de números y fechas, p. ej. `es-PE`. */
  locale: string;
  theme: ThemePreference;
  exchangeRates: ExchangeRates;
  onboardingDone: boolean;
  /**
   * Momento de la última exportación de copia de seguridad, o `null` si nunca.
   * Se anota cuando la descarga se inició sin error; la app no puede saber si
   * el archivo llegó a guardarse.
   */
  lastBackupAt: ISODateTime | null;
  updatedAt: ISODateTime;
}

export const ACCOUNT_TYPES = [
  'cash',
  'bank',
  'savings',
  'credit_card',
  'investment',
  'other',
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export interface Account {
  id: ID;
  name: string;
  type: AccountType;
  currency: CurrencyCode;
  /**
   * Saldo inicial en céntimos, con signo. En tarjetas de crédito un valor
   * negativo es deuda preexistente.
   */
  openingBalance: Minor;
  /** Solo `credit_card`: línea de crédito (> 0). */
  creditLimit?: Minor;
  /** Solo `credit_card`: día de cierre de facturación (1–31; se recorta al último día del mes). */
  closingDay?: number;
  /** Solo `credit_card`: día de vencimiento del pago (1–31; se recorta al último día del mes). */
  dueDay?: number;
  /** Color CSS en hex `#rrggbb`. */
  color: string;
  archived: boolean;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export type CategoryKind = 'income' | 'expense';

export interface Category {
  id: ID;
  name: string;
  kind: CategoryKind;
  /** Color CSS en hex `#rrggbb`. */
  color: string;
  /** Nombre de icono de lucide en kebab-case (ver `CATEGORY_ICONS`). */
  icon: string;
  archived: boolean;
}

export type TransactionType = 'income' | 'expense' | 'transfer';

/**
 * Movimiento.
 * - `income` / `expense`: afectan a `accountId`; `amount` va en la moneda de esa cuenta.
 * - `transfer`: sale de `accountId` (origen) y entra en `toAccountId` (destino).
 *   `amount` va en la moneda de origen. Si las monedas difieren, `toAmount` (> 0)
 *   es lo que entra en destino, en la moneda de destino; si coinciden, `toAmount`
 *   NO se guarda (queda `undefined`) y entra `amount`.
 * - `categoryId` solo aplica a `income` / `expense` (opcional = sin categoría).
 */
export interface Transaction {
  id: ID;
  date: ISODate;
  type: TransactionType;
  /** Siempre > 0. El signo lo da `type`. */
  amount: Minor;
  accountId: ID;
  toAccountId?: ID;
  toAmount?: Minor;
  categoryId?: ID;
  note: string;
  /** Etiquetas normalizadas: sin espacios extremos, minúsculas, sin duplicados. */
  tags: string[];
  /** Movimiento de una deuda (ver `Debt`): un pago o, con `debtRole`, su desembolso inicial. */
  debtId?: ID;
  /**
   * Solo con `debtId`. `'disbursement'` marca el dinero inicial del préstamo
   * (entra si yo debo, sale si me deben): NO es un pago y no reduce el pendiente.
   * Los movimientos con `debtId` (desembolso y pagos) son movimientos de
   * capital: cambian el saldo de la cuenta y el pendiente de la deuda, pero no
   * cuentan como ingreso ni gasto en informes, presupuestos ni totales.
   */
  debtRole?: 'disbursement';
  /** Movimiento asociado a una meta (lo crea `addContribution` con transferencia). */
  goalId?: ID;
  /** Regla recurrente que lo generó. */
  recurringId?: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

/** Presupuesto mensual de una categoría de gasto. Único por `categoryId` + `month`. */
export interface Budget {
  id: ID;
  categoryId: ID;
  month: YearMonth;
  /** Importe > 0 en la MONEDA BASE vigente. */
  amount: Minor;
}

export interface Goal {
  id: ID;
  name: string;
  /** > 0, en `currency`. */
  targetAmount: Minor;
  currency: CurrencyCode;
  targetDate?: ISODate;
  /** Cuenta vinculada donde se guarda el dinero; debe tener la misma moneda que la meta. */
  accountId?: ID;
  color: string;
  archived: boolean;
  createdAt: ISODateTime;
}

export interface GoalContribution {
  id: ID;
  goalId: ID;
  date: ISODate;
  /** En la moneda de la meta. Distinto de 0; negativo = retiro. */
  amount: Minor;
  note: string;
  /** Transferencia creada junto al aporte, si la hubo. */
  transactionId?: ID;
}

/** `i_owe`: yo debo. `owed_to_me`: me deben. */
export type DebtDirection = 'i_owe' | 'owed_to_me';

/**
 * Deuda o préstamo. Los pagos son `Transaction` con `debtId`:
 * - `i_owe` → pagos de tipo `expense`.
 * - `owed_to_me` → cobros de tipo `income`.
 * El desembolso inicial, si se registró, lleva además `debtRole: 'disbursement'`
 * y el tipo contrario al de los pagos.
 * La cuenta del pago debe tener la misma moneda que la deuda.
 * Pendiente = `principal` − suma de pagos (nunca se guarda). El pendiente de
 * las deudas abiertas forma parte del patrimonio neto.
 */
export interface Debt {
  id: ID;
  name: string;
  direction: DebtDirection;
  /** Persona o entidad con la que se tiene la deuda. */
  counterparty: string;
  /** Capital original, > 0, en `currency`. */
  principal: Minor;
  currency: CurrencyCode;
  /** Tasa anual nominal en porcentaje (12.5 = 12,5 %). No es un importe. */
  annualRatePct?: number;
  startDate: ISODate;
  dueDate?: ISODate;
  note: string;
  closed: boolean;
  createdAt: ISODateTime;
}

export type RecurringFrequency = 'weekly' | 'biweekly' | 'monthly' | 'yearly';

/** Plantilla del movimiento que genera una regla recurrente (mismas reglas que `Transaction`). */
export interface RecurringTemplate {
  type: TransactionType;
  amount: Minor;
  accountId: ID;
  toAccountId?: ID;
  toAmount?: Minor;
  categoryId?: ID;
  note: string;
  tags: string[];
  debtId?: ID;
  goalId?: ID;
}

/**
 * Regla recurrente. Las ocurrencias se calculan SIEMPRE desde `startDate`
 * (ocurrencia k = startDate + k × interval × frecuencia) para que un día 31
 * no se «desplace» tras pasar por meses cortos. `biweekly` = cada 14 días.
 * Nada se materializa solo: el usuario confirma los vencidos.
 */
export interface RecurringRule {
  id: ID;
  template: RecurringTemplate;
  frequency: RecurringFrequency;
  /** Cada cuántas unidades de `frequency` (entero ≥ 1). */
  interval: number;
  /** Fecha de la primera ocurrencia; ancla del calendario de la regla. */
  startDate: ISODate;
  /** Próxima ocurrencia pendiente de materializar. */
  nextDate: ISODate;
  /** Última fecha admitida (inclusive). Pasada esta, la regla queda inactiva. */
  endDate?: ISODate;
  active: boolean;
  createdAt: ISODateTime;
}

/** Rango de fechas inclusivo por ambos extremos. */
export interface DateRange {
  from: ISODate;
  to: ISODate;
}

export const SETTINGS_ID = 'app' as const;

/** Genera un ID nuevo. Único punto de creación de identificadores. */
export function newId(): ID {
  return crypto.randomUUID();
}

/** Instante actual en ISO 8601, para `createdAt` / `updatedAt`. */
export function nowIso(): ISODateTime {
  return new Date().toISOString();
}
