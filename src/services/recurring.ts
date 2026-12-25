/**
 * Servicio de movimientos recurrentes.
 * CONTRATO: firmas estables; ver docs/CONTRATO.md.
 *
 * - Una regla NO crea movimientos por sí sola: la app lista los vencidos
 *   (`listDueRecurring`) y el usuario los confirma (`materialize…`).
 * - Las fechas de ocurrencia se calculan con `recurrenceDate` /
 *   `nextRecurrenceAfter` de `lib/dates` a partir de `startDate`.
 * - Una regla con `endDate` se desactiva sola cuando su `nextDate` la supera.
 * - Una regla que paga una deuda se pausa sola cuando la deuda queda saldada
 *   (y deja de generar pagos en ese mismo momento).
 */
import { db } from '@/db/db';
import { DomainError } from '@/domain/errors';
import { newId, nowIso } from '@/domain/types';
import { addDays, nextRecurrenceAfter, todayISO } from '@/lib/dates';
import {
  buildTransaction,
  compact,
  debtOutstandingBefore,
  fail,
  movementTables,
  reconcileDebtClosure,
  requireDate,
  validateMovement,
  type CheckedMovement,
  type MovementCheckOptions,
} from './_shared';
import type {
  ID,
  ISODate,
  Minor,
  RecurringFrequency,
  RecurringRule,
  RecurringTemplate,
  Transaction,
} from '@/domain/types';

export interface RecurringRuleInput {
  /**
   * Plantilla del movimiento; se valida con las mismas reglas que un
   * movimiento real (ver transactions.ts), incluidas cuentas no archivadas.
   */
  template: Omit<RecurringTemplate, 'note' | 'tags'> & { note?: string; tags?: string[] };
  frequency: RecurringFrequency;
  /** Entero ≥ 1; 1 si se omite. */
  interval?: number;
  /** Primera ocurrencia. `nextDate` se inicializa con este valor. */
  startDate: ISODate;
  /** Si viene, debe ser ≥ `startDate`. */
  endDate?: ISODate;
  /** `true` si se omite. */
  active?: boolean;
}

/**
 * Cambios parciales. Cambiar `startDate`, `frequency` o `interval` recalcula
 * `nextDate` como la primera ocurrencia del nuevo calendario que sea ≥ la
 * `nextDate` anterior (no se regeneran ocurrencias ya pasadas). `endDate: null` la quita.
 */
export type RecurringRulePatch = Partial<Omit<RecurringRuleInput, 'endDate'>> & {
  endDate?: ISODate | null;
};

export interface ListRecurringOptions {
  /** Por defecto `true`: incluye también las pausadas. */
  includeInactive?: boolean;
}

export interface DueRecurring {
  rule: RecurringRule;
  /**
   * Ocurrencias pendientes con fecha ≤ hoy (y ≤ `endDate`), ascendentes.
   * Se limita a las 60 más antiguas por regla; `hasMore` indica si quedan más.
   */
  dueDates: ISODate[];
  hasMore: boolean;
}

export interface MaterializeResult {
  /** Movimientos creados, con `recurringId` y la fecha de su ocurrencia. */
  created: Transaction[];
  /** Regla tras avanzar `nextDate` (y desactivarse si superó `endDate`). */
  rule: RecurringRule;
}

/** Máximo de ocurrencias que se listan o materializan por regla y llamada. */
const MAX_OCCURRENCES = 60;
const FREQUENCIES: readonly RecurringFrequency[] = ['weekly', 'biweekly', 'monthly', 'yearly'];

type Schedule = Pick<RecurringRule, 'startDate' | 'frequency' | 'interval'>;

async function requireRule(id: ID): Promise<RecurringRule> {
  const rule = typeof id === 'string' ? await db.recurringRules.get(id) : undefined;
  if (!rule) fail('NOT_FOUND', 'No se encontró el movimiento recurrente.');
  return rule;
}

function requireFrequency(value: unknown): RecurringFrequency {
  if (!FREQUENCIES.includes(value as RecurringFrequency)) {
    fail('VALIDATION', 'La frecuencia no es válida.', { field: 'frequency' });
  }
  return value as RecurringFrequency;
}

function requireInterval(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 365) {
    fail('VALIDATION', 'El intervalo debe ser un número entero entre 1 y 365.', { field: 'interval' });
  }
  return value;
}

function requireEndDate(endDate: ISODate | undefined, startDate: ISODate): ISODate | undefined {
  if (endDate === undefined) return undefined;
  const valid = requireDate(endDate, 'La fecha de fin', 'endDate');
  if (valid < startDate) {
    fail('VALIDATION', 'La fecha de fin no puede ser anterior a la de inicio.', { field: 'endDate' });
  }
  return valid;
}

/** Ocurrencia siguiente a `date` en el calendario de la regla. */
function occurrenceAfter(schedule: Schedule, date: ISODate): ISODate {
  return nextRecurrenceAfter(schedule.startDate, schedule.frequency, schedule.interval, date);
}

/** Primera ocurrencia del calendario con fecha ≥ `date`. */
function occurrenceOnOrAfter(schedule: Schedule, date: ISODate): ISODate {
  return date <= schedule.startDate ? schedule.startDate : occurrenceAfter(schedule, addDays(date, -1));
}

/**
 * Ocurrencias pendientes desde `nextDate` con fecha ≤ `upTo` (y ≤ `endDate`),
 * como máximo `MAX_OCCURRENCES`. `following` es la ocurrencia que queda
 * después de la última devuelta (el nuevo `nextDate` si se consumen todas).
 */
function pendingOccurrences(
  rule: RecurringRule,
  upTo: ISODate,
): { dates: ISODate[]; hasMore: boolean; following: ISODate } {
  const limit = rule.endDate !== undefined && rule.endDate < upTo ? rule.endDate : upTo;
  const dates: ISODate[] = [];
  let cursor = rule.nextDate;
  while (cursor <= limit && dates.length < MAX_OCCURRENCES) {
    dates.push(cursor);
    cursor = occurrenceAfter(rule, cursor);
  }
  return { dates, hasMore: cursor <= limit, following: cursor };
}

/** Regla tras mover `nextDate`; se desactiva sola si supera `endDate`. */
function advanced(rule: RecurringRule, nextDate: ISODate): RecurringRule {
  const exhausted = rule.endDate !== undefined && nextDate > rule.endDate;
  return { ...rule, nextDate, active: exhausted ? false : rule.active };
}

function templateOf(checked: CheckedMovement): RecurringTemplate {
  const template = { ...checked };
  delete template.recurringId;
  return template;
}

async function checkTemplate(
  template: RecurringRuleInput['template'],
  options: MovementCheckOptions = {},
): Promise<RecurringTemplate> {
  if (typeof template !== 'object' || template === null) {
    fail('VALIDATION', 'Faltan los datos del movimiento recurrente.', { field: 'template' });
  }
  return templateOf(
    await validateMovement(
      {
        type: template.type,
        amount: template.amount,
        accountId: template.accountId,
        toAccountId: template.toAccountId,
        toAmount: template.toAmount,
        categoryId: template.categoryId,
        note: template.note,
        tags: template.tags,
        debtId: template.debtId,
        goalId: template.goalId,
      },
      options,
    ),
  );
}

function assertActive(rule: RecurringRule): void {
  if (!rule.active) {
    fail('VALIDATION', 'Este movimiento recurrente está en pausa. Reanúdalo para registrarlo.', {
      field: 'active',
    });
  }
}

function compareRules(a: RecurringRule, b: RecurringRule): number {
  if (a.active !== b.active) return a.active ? -1 : 1;
  if (a.nextDate !== b.nextDate) return a.nextDate < b.nextDate ? -1 : 1;
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
}

/** Reglas ordenadas por `nextDate` ascendente (inactivas al final). */
export async function listRecurringRules(options?: ListRecurringOptions): Promise<RecurringRule[]> {
  const all = await db.recurringRules.toArray();
  return all.filter((rule) => options?.includeInactive !== false || rule.active).sort(compareRules);
}

export async function getRecurringRule(id: ID): Promise<RecurringRule | undefined> {
  return db.recurringRules.get(id);
}

/** @throws DomainError `VALIDATION` · `NOT_FOUND` · `ARCHIVED` · `CURRENCY_MISMATCH` (plantilla inválida). */
export async function createRecurringRule(input: RecurringRuleInput): Promise<RecurringRule> {
  const frequency = requireFrequency(input.frequency);
  const interval = requireInterval(input.interval ?? 1);
  const startDate = requireDate(input.startDate, 'La fecha de inicio', 'startDate');
  const endDate = requireEndDate(input.endDate, startDate);
  return db.transaction('rw', movementTables(), async () => {
    const rule: RecurringRule = compact({
      id: newId(),
      template: await checkTemplate(input.template),
      frequency,
      interval,
      startDate,
      nextDate: startDate,
      endDate,
      active: input.active !== false,
      createdAt: nowIso(),
    });
    await db.recurringRules.add(rule);
    return rule;
  });
}

/**
 * Crea una regla y registra ya su primera ocurrencia (el movimiento de
 * `startDate`), todo en UNA transacción `rw`: o quedan la regla y su primer
 * movimiento, o no queda nada. Es lo que usa «Repetir este movimiento» del
 * formulario. La regla se crea siempre activa.
 * @throws DomainError `VALIDATION` · `NOT_FOUND` · `ARCHIVED` · `CURRENCY_MISMATCH`.
 */
export async function createRecurringWithFirstOccurrence(
  input: Omit<RecurringRuleInput, 'active'>,
): Promise<MaterializeResult> {
  return db.transaction('rw', movementTables(), async () => {
    const rule = await createRecurringRule({ ...input, active: true });
    return materializeNextOccurrence(rule.id);
  });
}

/**
 * Modifica una regla. Cambiar `startDate`, `frequency` o `interval` recalcula
 * `nextDate` como la primera ocurrencia del nuevo calendario que sea ≥ la
 * `nextDate` anterior. Si `nextDate` queda después de `endDate`, la regla se
 * desactiva.
 * @throws DomainError `NOT_FOUND` · `VALIDATION` · `ARCHIVED` · `CURRENCY_MISMATCH`.
 */
export async function updateRecurringRule(id: ID, patch: RecurringRulePatch): Promise<RecurringRule> {
  return db.transaction('rw', movementTables(), async () => {
    const current = await requireRule(id);
    const frequency = requireFrequency(patch.frequency ?? current.frequency);
    const interval = requireInterval(patch.interval ?? current.interval);
    const startDate = requireDate(patch.startDate ?? current.startDate, 'La fecha de inicio', 'startDate');
    const endDate = requireEndDate(
      patch.endDate === undefined ? current.endDate : (patch.endDate ?? undefined),
      startDate,
    );
    const template =
      patch.template === undefined
        ? current.template
        : await checkTemplate(patch.template, {
            allowArchivedAccounts: new Set(
              [current.template.accountId, current.template.toAccountId].filter(
                (accountId) => accountId !== undefined,
              ),
            ),
            allowClosedDebtId: current.template.debtId,
          });
    const scheduleChanged =
      frequency !== current.frequency || interval !== current.interval || startDate !== current.startDate;
    const nextDate = scheduleChanged
      ? occurrenceOnOrAfter({ startDate, frequency, interval }, current.nextDate)
      : current.nextDate;
    const next = advanced(
      compact({
        id: current.id,
        template,
        frequency,
        interval,
        startDate,
        nextDate,
        endDate,
        active: patch.active ?? current.active,
        createdAt: current.createdAt,
      }),
      nextDate,
    );
    await db.recurringRules.put(next);
    return next;
  });
}

/**
 * Pausa o reanuda una regla. Al reanudar NO se generan las ocurrencias
 * saltadas durante la pausa: `nextDate` avanza a la primera ocurrencia ≥ hoy.
 * Reanudar una regla que ya está activa no cambia nada.
 * @throws DomainError `NOT_FOUND` · `ARCHIVED` (reanudar con una cuenta archivada) ·
 *   `VALIDATION` (reanudar una regla cuya `endDate` ya pasó).
 */
export async function setRecurringActive(id: ID, active: boolean, today?: ISODate): Promise<RecurringRule> {
  const reference = today === undefined ? todayISO() : requireDate(today, 'La fecha', 'today');
  return db.transaction('rw', [db.recurringRules, db.accounts], async () => {
    const current = await requireRule(id);
    if (current.active === active) return current;
    if (!active) {
      const paused: RecurringRule = { ...current, active: false };
      await db.recurringRules.put(paused);
      return paused;
    }
    for (const accountId of [current.template.accountId, current.template.toAccountId]) {
      if (accountId === undefined) continue;
      const account = await db.accounts.get(accountId);
      if (!account) fail('NOT_FOUND', 'La cuenta de este movimiento recurrente ya no existe.');
      if (account.archived) {
        fail('ARCHIVED', `La cuenta «${account.name}» está archivada. Reactívala antes de reanudar.`, {
          field: 'accountId',
        });
      }
    }
    const firstFromToday = occurrenceOnOrAfter(current, reference);
    const nextDate = firstFromToday > current.nextDate ? firstFromToday : current.nextDate;
    if (current.endDate !== undefined && nextDate > current.endDate) {
      fail(
        'VALIDATION',
        'Este movimiento recurrente ya terminó. Cambia su fecha de fin para reanudarlo.',
        { field: 'endDate' },
      );
    }
    const resumed: RecurringRule = { ...current, nextDate, active: true };
    await db.recurringRules.put(resumed);
    return resumed;
  });
}

/**
 * Borra una regla. Atómico: los movimientos que generó se CONSERVAN y pierden
 * `recurringId` (no quedan referencias huérfanas).
 * @throws DomainError `NOT_FOUND`.
 */
export async function deleteRecurringRule(id: ID): Promise<void> {
  await db.transaction('rw', [db.recurringRules, db.transactions], async () => {
    await requireRule(id);
    await db.transactions
      .where('recurringId')
      .equals(id)
      .modify((tx) => {
        delete tx.recurringId;
      });
    await db.recurringRules.delete(id);
  });
}

/**
 * Reglas ACTIVAS con ocurrencias vencidas (`nextDate <= today`), ordenadas por
 * la ocurrencia más antigua. `today` por defecto es hoy local.
 */
export async function listDueRecurring(today?: ISODate): Promise<DueRecurring[]> {
  const reference = today === undefined ? todayISO() : requireDate(today, 'La fecha', 'today');
  const candidates = await db.recurringRules.where('nextDate').belowOrEqual(reference).toArray();
  const due: DueRecurring[] = [];
  for (const rule of candidates) {
    if (!rule.active) continue;
    const { dates, hasMore } = pendingOccurrences(rule, reference);
    if (dates.length > 0) due.push({ rule, dueDates: dates, hasMore });
  }
  return due.sort((a, b) => compareRules(a.rule, b.rule));
}

/**
 * Materializa ocurrencias vencidas de UNA regla: crea un movimiento por cada
 * ocurrencia con fecha ≤ `upTo` (por defecto hoy; como máximo 60 por llamada)
 * y avanza `nextDate`. Atómico: movimientos y regla en una transacción `rw`.
 * Si la regla paga una deuda, deja de crear pagos cuando la deuda queda
 * saldada: la cierra y la regla queda en pausa.
 * Si la plantilla ya no es válida (cuenta archivada o borrada…) no crea nada
 * y lanza el error correspondiente.
 * @throws DomainError `NOT_FOUND` · `ARCHIVED` · `VALIDATION` (regla inactiva).
 */
export async function materializeRecurring(ruleId: ID, upTo?: ISODate): Promise<MaterializeResult> {
  const limit = upTo === undefined ? todayISO() : requireDate(upTo, 'La fecha', 'upTo');
  return db.transaction('rw', movementTables(), async () => {
    const rule = await requireRule(ruleId);
    assertActive(rule);
    const { dates, following } = pendingOccurrences(rule, limit);
    if (dates.length === 0) return { created: [], rule };
    const checked = await validateMovement({ ...rule.template, recurringId: rule.id });
    if (checked.debtId === undefined) {
      const created = dates.map((date) => buildTransaction(checked, date));
      await db.transactions.bulkAdd(created);
      const next = advanced(rule, following);
      await db.recurringRules.put(next);
      return { created, rule: next };
    }
    // Pagos de una deuda: de uno en uno, y se detiene en cuanto queda saldada
    // (no se registran pagos por encima de lo que se debe).
    const created: Transaction[] = [];
    let cursor = rule.nextDate;
    for (const date of dates) {
      const before = await debtOutstandingBefore([checked.debtId]);
      const payment = buildTransaction(checked, date);
      await db.transactions.add(payment);
      created.push(payment);
      cursor = occurrenceAfter(rule, date);
      await reconcileDebtClosure(before);
      if ((await db.debts.get(checked.debtId))?.closed === true) break;
    }
    // La regla se relee: saldar la deuda la deja en pausa.
    const next = advanced(await requireRule(rule.id), cursor);
    await db.recurringRules.put(next);
    return { created, rule: next };
  });
}

/**
 * Materializa SOLO la próxima ocurrencia de una regla, permitiendo ajustar
 * el importe o la fecha reales de esta vez (p. ej. un recibo variable).
 * Atómico. Funciona aunque la ocurrencia aún no haya vencido (pago adelantado).
 * @throws DomainError `NOT_FOUND` · `ARCHIVED` · `VALIDATION` (regla inactiva o ya terminada).
 */
export async function materializeNextOccurrence(
  ruleId: ID,
  overrides?: { amount?: Minor; toAmount?: Minor; date?: ISODate; note?: string },
): Promise<MaterializeResult> {
  return db.transaction('rw', movementTables(), async () => {
    const rule = await requireRule(ruleId);
    assertActive(rule);
    if (rule.endDate !== undefined && rule.nextDate > rule.endDate) {
      fail('VALIDATION', 'Este movimiento recurrente ya no tiene más fechas pendientes.', {
        field: 'endDate',
      });
    }
    const date =
      overrides?.date === undefined ? rule.nextDate : requireDate(overrides.date, 'La fecha', 'date');
    const checked = await validateMovement({
      ...rule.template,
      amount: overrides?.amount ?? rule.template.amount,
      toAmount: overrides?.toAmount ?? rule.template.toAmount,
      note: overrides?.note ?? rule.template.note,
      recurringId: rule.id,
    });
    const debtsBefore = await debtOutstandingBefore([checked.debtId]);
    const transaction = buildTransaction(checked, date);
    await db.transactions.add(transaction);
    await reconcileDebtClosure(debtsBefore);
    // La regla se relee: si el pago saldó la deuda, ha quedado en pausa.
    const next = advanced(await requireRule(rule.id), occurrenceAfter(rule, rule.nextDate));
    await db.recurringRules.put(next);
    return { created: [transaction], rule: next };
  });
}

/**
 * Salta la próxima ocurrencia sin crear movimiento (avanza `nextDate`).
 * @throws DomainError `NOT_FOUND` · `VALIDATION` (regla inactiva).
 */
export async function skipNextOccurrence(ruleId: ID): Promise<RecurringRule> {
  return db.transaction('rw', db.recurringRules, async () => {
    const rule = await requireRule(ruleId);
    assertActive(rule);
    const next = advanced(rule, occurrenceAfter(rule, rule.nextDate));
    await db.recurringRules.put(next);
    return next;
  });
}

/**
 * Materializa todas las reglas vencidas. Cada regla es atómica por separado:
 * si una falla, las demás se procesan igual y el fallo se informa en `failed`.
 */
export async function materializeAllDue(today?: ISODate): Promise<{
  created: Transaction[];
  failed: Array<{ ruleId: ID; message: string }>;
}> {
  const reference = today === undefined ? todayISO() : requireDate(today, 'La fecha', 'today');
  const created: Transaction[] = [];
  const failed: Array<{ ruleId: ID; message: string }> = [];
  for (const { rule } of await listDueRecurring(reference)) {
    try {
      const result = await materializeRecurring(rule.id, reference);
      created.push(...result.created);
    } catch (error) {
      failed.push({
        ruleId: rule.id,
        message:
          error instanceof DomainError
            ? error.message
            : 'No se pudo registrar este movimiento recurrente por un error inesperado.',
      });
    }
  }
  return { created, failed };
}
