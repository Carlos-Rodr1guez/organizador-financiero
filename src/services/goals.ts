/**
 * Servicio de metas de ahorro y sus aportes.
 * CONTRATO: firmas estables; ver docs/CONTRATO.md.
 *
 * - Ahorrado = Σ `GoalContribution.amount` de la meta (negativo = retiro), en
 *   la moneda de la meta. Nunca se guarda.
 * - Una meta puede vincularse a una cuenta (`accountId`) de su MISMA moneda.
 *   El vínculo es informativo salvo al aportar «con transferencia».
 */
import { db } from '@/db/db';
import { computeBalance, computeBalances } from '@/domain/calc/balances';
import { computeGoalProgress } from '@/domain/calc/progress';
import { normalizeNote } from '@/domain/calc/text';
import { newId, nowIso, type Account } from '@/domain/types';
import { todayISO } from '@/lib/dates';
import {
  compact,
  fail,
  insertMovement,
  movementTables,
  nameCollator,
  readSettings,
  requireColor,
  requireCurrency,
  requireDate,
  requireInteger,
  requireName,
  requirePositive,
} from './_shared';
import type {
  CurrencyCode,
  Goal,
  GoalContribution,
  ID,
  ISODate,
  Minor,
  Transaction,
} from '@/domain/types';

export interface GoalInput {
  /** Obligatorio, 1–60 caracteres. */
  name: string;
  /** Entero > 0. */
  targetAmount: Minor;
  currency: CurrencyCode;
  targetDate?: ISODate;
  /** Cuenta vinculada; debe existir, no estar archivada y tener la moneda de la meta. */
  accountId?: ID;
  color: string;
}

/** `null` quita la fecha objetivo o la cuenta vinculada. */
export type GoalPatch = Partial<Omit<GoalInput, 'targetDate' | 'accountId'>> & {
  targetDate?: ISODate | null;
  accountId?: ID | null;
};

export interface ListGoalsOptions {
  /** Por defecto `false`. */
  includeArchived?: boolean;
}

export interface ContributionInput {
  goalId: ID;
  date: ISODate;
  /** Entero ≠ 0 en la moneda de la meta. Negativo = retiro. */
  amount: Minor;
  note?: string;
  /**
   * Si se indica, además del aporte se crea una TRANSFERENCIA real entre la
   * cuenta indicada y la cuenta vinculada a la meta (que debe existir):
   * aporte positivo → de `counterAccountId` a la cuenta de la meta;
   * retiro → de la cuenta de la meta a `counterAccountId`.
   * La transferencia lleva `goalId` y el aporte guarda su `transactionId`.
   */
  transfer?: {
    counterAccountId: ID;
    /**
     * Importe en la moneda de `counterAccountId`; obligatorio (> 0) si su
     * moneda difiere de la de la meta.
     */
    counterAmount?: Minor;
  };
}

export interface ContributionPatch {
  date?: ISODate;
  amount?: Minor;
  note?: string;
}

export interface ContributionResult {
  contribution: GoalContribution;
  /** La transferencia creada, si se pidió. */
  transaction?: Transaction;
}

export interface GoalProgress {
  goal: Goal;
  /** Σ aportes (puede ser negativo si hay más retiros que aportes). */
  saved: Minor;
  /** `max(0, targetAmount − saved)`. */
  remaining: Minor;
  /** `saved / targetAmount` en porcentaje con 2 decimales, acotado a 0–100. */
  pct: number;
  completed: boolean;
  contributionsCount: number;
  /** Días hasta `targetDate` (negativo si ya pasó); `null` sin fecha. */
  daysLeft: number | null;
  /**
   * Aporte mensual necesario para llegar a tiempo:
   * `remaining ÷ meses restantes` (meses completos de hoy a `targetDate`,
   * mínimo 1), redondeado hacia ARRIBA al céntimo. `0` si ya se completó;
   * `null` sin fecha objetivo o si la fecha ya pasó sin completarse.
   */
  requiredMonthly: Minor | null;
  /** `true` si `targetDate` ya pasó y la meta no está completa. */
  overdue: boolean;
  /** Saldo actual de la cuenta vinculada (misma moneda), si la hay; informativo. */
  linkedAccountBalance: Minor | null;
  currency: CurrencyCode;
}

async function requireGoal(id: ID): Promise<Goal> {
  const goal = typeof id === 'string' ? await db.goals.get(id) : undefined;
  if (!goal) fail('NOT_FOUND', 'No se encontró la meta.');
  return goal;
}

async function requireContribution(id: ID): Promise<GoalContribution> {
  const contribution = typeof id === 'string' ? await db.goalContributions.get(id) : undefined;
  if (!contribution) fail('NOT_FOUND', 'No se encontró el aporte.');
  return contribution;
}

function requireContributionAmount(value: unknown): Minor {
  const amount = requireInteger(value, 'El importe del aporte');
  if (amount === 0) fail('VALIDATION', 'El importe del aporte no puede ser cero.', { field: 'amount' });
  return amount;
}

/** Comprueba la cuenta vinculada: existe, misma moneda y (si es nueva) no archivada. */
async function checkLinkedAccount(
  accountId: ID,
  currency: CurrencyCode,
  allowArchived: boolean,
): Promise<Account> {
  const account = typeof accountId === 'string' ? await db.accounts.get(accountId) : undefined;
  if (!account) fail('NOT_FOUND', 'No se encontró la cuenta vinculada.', { field: 'accountId' });
  if (account.archived && !allowArchived) {
    fail('ARCHIVED', `La cuenta «${account.name}» está archivada.`, { field: 'accountId' });
  }
  if (account.currency !== currency) {
    fail(
      'CURRENCY_MISMATCH',
      `La meta está en ${currency} y la cuenta «${account.name}» en ${account.currency}. Vincula una cuenta en ${currency}.`,
      { field: 'accountId' },
    );
  }
  return account;
}

function checkGoalFields(fields: {
  name: unknown;
  targetAmount: unknown;
  currency: unknown;
  targetDate?: ISODate | undefined;
  color: unknown;
}): Pick<Goal, 'name' | 'targetAmount' | 'currency' | 'targetDate' | 'color'> {
  return compact({
    name: requireName(fields.name, 60, 'El nombre de la meta'),
    targetAmount: requirePositive(fields.targetAmount, 'El importe objetivo', 'targetAmount'),
    currency: requireCurrency(fields.currency),
    targetDate:
      fields.targetDate === undefined
        ? undefined
        : requireDate(fields.targetDate, 'La fecha objetivo', 'targetDate'),
    color: requireColor(fields.color),
  });
}

function compareGoals(collator: Intl.Collator): (a: Goal, b: Goal) => number {
  return (a, b) => {
    if (a.targetDate !== b.targetDate) {
      if (a.targetDate === undefined) return 1;
      if (b.targetDate === undefined) return -1;
      return a.targetDate < b.targetDate ? -1 : 1;
    }
    return collator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1);
  };
}

async function setArchived(id: ID, archived: boolean): Promise<Goal> {
  return db.transaction('rw', db.goals, async () => {
    const current = await requireGoal(id);
    if (current.archived === archived) return current;
    const next: Goal = { ...current, archived };
    await db.goals.put(next);
    return next;
  });
}

/** Metas ordenadas por fecha objetivo (sin fecha al final) y nombre. */
export async function listGoals(options?: ListGoalsOptions): Promise<Goal[]> {
  const [settings, all] = await Promise.all([readSettings(), db.goals.toArray()]);
  return all
    .filter((goal) => options?.includeArchived === true || !goal.archived)
    .sort(compareGoals(nameCollator(settings.locale)));
}

export async function getGoal(id: ID): Promise<Goal | undefined> {
  return db.goals.get(id);
}

/** @throws DomainError `VALIDATION` · `NOT_FOUND` (cuenta) · `ARCHIVED` (cuenta) · `CURRENCY_MISMATCH` (cuenta de otra moneda). */
export async function createGoal(input: GoalInput): Promise<Goal> {
  const fields = checkGoalFields(input);
  return db.transaction('rw', [db.goals, db.accounts], async () => {
    if (input.accountId !== undefined) {
      await checkLinkedAccount(input.accountId, fields.currency, false);
    }
    const goal: Goal = compact({
      id: newId(),
      ...fields,
      accountId: input.accountId,
      archived: false,
      createdAt: nowIso(),
    });
    await db.goals.add(goal);
    return goal;
  });
}

/**
 * Modifica una meta. Cambiar `currency` solo se permite si no tiene aportes.
 * @throws DomainError `NOT_FOUND` · `VALIDATION` · `IN_USE` (cambio de moneda con aportes) ·
 *   `ARCHIVED` · `CURRENCY_MISMATCH`.
 */
export async function updateGoal(id: ID, patch: GoalPatch): Promise<Goal> {
  return db.transaction('rw', [db.goals, db.accounts, db.goalContributions], async () => {
    const current = await requireGoal(id);
    const fields = checkGoalFields({
      name: patch.name ?? current.name,
      targetAmount: patch.targetAmount ?? current.targetAmount,
      currency: patch.currency ?? current.currency,
      targetDate:
        patch.targetDate === undefined ? current.targetDate : (patch.targetDate ?? undefined),
      color: patch.color ?? current.color,
    });
    if (fields.currency !== current.currency) {
      const contributions = await db.goalContributions.where('goalId').equals(id).count();
      if (contributions > 0) {
        fail('IN_USE', 'No se puede cambiar la moneda de una meta que ya tiene aportes.', {
          field: 'currency',
          usage: { goalContributions: contributions },
        });
      }
    }
    const accountId =
      patch.accountId === undefined ? current.accountId : (patch.accountId ?? undefined);
    if (accountId !== undefined) {
      await checkLinkedAccount(accountId, fields.currency, accountId === current.accountId);
    }
    const next: Goal = compact({
      id: current.id,
      ...fields,
      accountId,
      archived: current.archived,
      createdAt: current.createdAt,
    });
    await db.goals.put(next);
    return next;
  });
}

/** Idempotente. @throws DomainError `NOT_FOUND`. */
export async function archiveGoal(id: ID): Promise<Goal> {
  return setArchived(id, true);
}

/** Idempotente. @throws DomainError `NOT_FOUND`. */
export async function unarchiveGoal(id: ID): Promise<Goal> {
  return setArchived(id, false);
}

/**
 * Borra una meta. Atómico (transacción `rw` sobre goals, goalContributions,
 * transactions y recurringRules): se borran sus aportes (son parte de la
 * meta); los movimientos y plantillas recurrentes ligados se CONSERVAN pero
 * pierden `goalId` (el dinero sí se movió).
 * @throws DomainError `NOT_FOUND`.
 */
export async function deleteGoal(id: ID): Promise<void> {
  await db.transaction(
    'rw',
    [db.goals, db.goalContributions, db.transactions, db.recurringRules],
    async () => {
      await requireGoal(id);
      await db.goalContributions.where('goalId').equals(id).delete();
      await db.transactions
        .where('goalId')
        .equals(id)
        .modify((tx) => {
          delete tx.goalId;
        });
      await db.recurringRules
        .filter((rule) => rule.template.goalId === id)
        .modify((rule) => {
          delete rule.template.goalId;
        });
      await db.goals.delete(id);
    },
  );
}

/** Aportes de una meta, del más reciente al más antiguo. @throws DomainError `NOT_FOUND`. */
export async function listContributions(goalId: ID): Promise<GoalContribution[]> {
  await requireGoal(goalId);
  const rows = await db.goalContributions.where('goalId').equals(goalId).toArray();
  return rows.sort((a, b) =>
    a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.id < b.id ? 1 : -1,
  );
}

/**
 * Registra un aporte o retiro y, opcionalmente, la transferencia real.
 * Atómico: aporte y transferencia se escriben en una transacción `rw`.
 * @throws DomainError `NOT_FOUND` (meta o cuenta) · `ARCHIVED` (meta o cuenta archivada) ·
 *   `VALIDATION` (importe 0, fecha inválida, se pidió transferencia y la meta no
 *   tiene cuenta vinculada, la contracuenta es la propia cuenta de la meta,
 *   falta `counterAmount` con monedas distintas).
 */
export async function addContribution(input: ContributionInput): Promise<ContributionResult> {
  const date = requireDate(input.date);
  const amount = requireContributionAmount(input.amount);
  const note = normalizeNote(input.note);
  return db.transaction('rw', movementTables(), async () => {
    const goal = await requireGoal(input.goalId);
    if (goal.archived) {
      fail('ARCHIVED', `La meta «${goal.name}» está archivada. Reactívala para registrar aportes.`, {
        field: 'goalId',
      });
    }
    const contributionId = newId();
    let transaction: Transaction | undefined;
    if (input.transfer !== undefined) {
      if (goal.accountId === undefined) {
        fail(
          'VALIDATION',
          'La meta no tiene una cuenta vinculada: vincúlala para mover el dinero con una transferencia.',
          { field: 'transfer' },
        );
      }
      const { counterAccountId, counterAmount } = input.transfer;
      if (counterAccountId === goal.accountId) {
        fail('VALIDATION', 'Elige una cuenta distinta de la cuenta vinculada a la meta.', {
          field: 'counterAccountId',
        });
      }
      const counter =
        typeof counterAccountId === 'string' ? await db.accounts.get(counterAccountId) : undefined;
      if (!counter) fail('NOT_FOUND', 'No se encontró la cuenta.', { field: 'counterAccountId' });
      const goalSide = Math.abs(amount);
      const crossCurrency = counter.currency !== goal.currency;
      let counterSide = goalSide;
      if (crossCurrency) {
        if (counterAmount === undefined) {
          fail(
            'VALIDATION',
            `La cuenta «${counter.name}» está en ${counter.currency}: indica el importe en esa moneda.`,
            { field: 'counterAmount' },
          );
        }
        counterSide = requirePositive(counterAmount, 'El importe en la otra cuenta', 'counterAmount');
      } else if (counterAmount !== undefined && counterAmount !== goalSide) {
        fail('VALIDATION', 'Las cuentas usan la misma moneda: el importe debe coincidir con el aporte.', {
          field: 'counterAmount',
        });
      }
      const deposit = amount > 0;
      transaction = await insertMovement(
        {
          type: 'transfer',
          accountId: deposit ? counter.id : goal.accountId,
          toAccountId: deposit ? goal.accountId : counter.id,
          amount: deposit ? counterSide : goalSide,
          toAmount: crossCurrency ? (deposit ? goalSide : counterSide) : undefined,
          note,
          goalId: goal.id,
        },
        date,
      );
    }
    const contribution: GoalContribution = compact({
      id: contributionId,
      goalId: goal.id,
      date,
      amount,
      note,
      transactionId: transaction?.id,
    });
    await db.goalContributions.add(contribution);
    return compact({ contribution, transaction });
  });
}

/**
 * Modifica un aporte. Atómico: si tiene transferencia ligada, se actualizan
 * su fecha e importe a la vez. No se permite cambiar el SIGNO de un aporte
 * con transferencia ligada, ni su importe si la transferencia es entre
 * monedas distintas (habría que recalcular el contravalor: se borra y se
 * crea de nuevo).
 * @throws DomainError `NOT_FOUND` · `VALIDATION`.
 */
export async function updateContribution(id: ID, patch: ContributionPatch): Promise<GoalContribution> {
  return db.transaction('rw', [db.goalContributions, db.transactions], async () => {
    const current = await requireContribution(id);
    const date = patch.date === undefined ? current.date : requireDate(patch.date);
    const amount = patch.amount === undefined ? current.amount : requireContributionAmount(patch.amount);
    const note = patch.note === undefined ? current.note : normalizeNote(patch.note);
    const linked =
      current.transactionId === undefined ? undefined : await db.transactions.get(current.transactionId);
    if (linked) {
      if (amount > 0 !== current.amount > 0) {
        fail(
          'VALIDATION',
          'Este aporte tiene una transferencia asociada: no se puede convertir un aporte en retiro ni al revés. Bórralo y créalo de nuevo.',
          { field: 'amount' },
        );
      }
      if (amount !== current.amount && linked.toAmount !== undefined) {
        fail(
          'VALIDATION',
          'Este aporte movió dinero entre monedas distintas: para cambiar el importe, bórralo y créalo de nuevo.',
          { field: 'amount' },
        );
      }
      await db.transactions.update(linked.id, {
        date,
        ...(linked.toAmount === undefined ? { amount: Math.abs(amount) } : {}),
        updatedAt: nowIso(),
      });
    }
    const next: GoalContribution = { ...current, date, amount, note };
    await db.goalContributions.put(next);
    return next;
  });
}

/**
 * Borra un aporte. Atómico. Si tiene transferencia ligada:
 * `deleteTransaction: true` la borra también; `false` (por defecto) la
 * conserva quitándole `goalId`.
 * @throws DomainError `NOT_FOUND`.
 */
export async function deleteContribution(
  id: ID,
  options?: { deleteTransaction?: boolean },
): Promise<void> {
  await db.transaction('rw', [db.goalContributions, db.transactions], async () => {
    const current = await requireContribution(id);
    if (current.transactionId !== undefined) {
      if (options?.deleteTransaction === true) {
        await db.transactions.delete(current.transactionId);
      } else {
        await db.transactions
          .where('id')
          .equals(current.transactionId)
          .modify((tx) => {
            delete tx.goalId;
          });
      }
    }
    await db.goalContributions.delete(id);
  });
}

/** Progreso de una meta respecto a `today` (por defecto, hoy local). @throws DomainError `NOT_FOUND`. */
export async function getGoalProgress(goalId: ID, today?: ISODate): Promise<GoalProgress> {
  const reference = today === undefined ? todayISO() : requireDate(today, 'La fecha', 'today');
  const goal = await requireGoal(goalId);
  const contributions = await db.goalContributions.where('goalId').equals(goalId).toArray();
  let linkedBalance: Minor | null = null;
  if (goal.accountId !== undefined) {
    const account = await db.accounts.get(goal.accountId);
    if (account && account.currency === goal.currency) {
      const [outgoing, incoming] = await Promise.all([
        db.transactions.where('accountId').equals(account.id).toArray(),
        db.transactions.where('toAccountId').equals(account.id).toArray(),
      ]);
      linkedBalance = computeBalance(account, [...outgoing, ...incoming]);
    }
  }
  return computeGoalProgress(goal, contributions, reference, linkedBalance);
}

/** Progreso de todas las metas, en el orden de `listGoals`. */
export async function listGoalProgress(
  options?: ListGoalsOptions & { today?: ISODate },
): Promise<GoalProgress[]> {
  const reference =
    options?.today === undefined ? todayISO() : requireDate(options.today, 'La fecha', 'today');
  const [goals, contributions, accounts] = await Promise.all([
    listGoals(options),
    db.goalContributions.toArray(),
    db.accounts.toArray(),
  ]);
  const byGoal = new Map<ID, GoalContribution[]>();
  for (const contribution of contributions) {
    const list = byGoal.get(contribution.goalId);
    if (list) list.push(contribution);
    else byGoal.set(contribution.goalId, [contribution]);
  }
  const linkedIds = new Set(goals.map((goal) => goal.accountId).filter((id) => id !== undefined));
  const linkedAccounts = accounts.filter((account) => linkedIds.has(account.id));
  const balances =
    linkedAccounts.length === 0
      ? new Map<ID, Minor>()
      : computeBalances(linkedAccounts, await db.transactions.toArray());
  const currencyOf = new Map(accounts.map((account) => [account.id, account.currency]));
  return goals.map((goal) => {
    const linked =
      goal.accountId !== undefined && currencyOf.get(goal.accountId) === goal.currency
        ? (balances.get(goal.accountId) ?? null)
        : null;
    return computeGoalProgress(goal, byGoal.get(goal.id) ?? [], reference, linked);
  });
}
