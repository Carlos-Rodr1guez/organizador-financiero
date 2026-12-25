/**
 * Integridad de un conjunto completo de datos (una copia de seguridad, o la
 * base tras fusionar una). Función pura: devuelve la lista de problemas en
 * español; vacía si todo cuadra.
 *
 * Además de las referencias entre tablas comprueba las reglas que los
 * servicios imponen al escribir y que una copia editada a mano o dañada podría
 * saltarse: pagos de deuda en la moneda y el sentido de su deuda, aportes
 * ligados a la transferencia de su meta, nombres únicos y fechas coherentes.
 * Todo lo que la app puede generar pasa estas comprobaciones.
 */
import { sameName } from './text';
import type {
  Account,
  Budget,
  Category,
  Debt,
  Goal,
  GoalContribution,
  ID,
  RecurringRule,
  RecurringTemplate,
  Transaction,
} from '@/domain/types';

export interface Dataset {
  accounts: readonly Account[];
  categories: readonly Category[];
  transactions: readonly Transaction[];
  budgets: readonly Budget[];
  goals: readonly Goal[];
  goalContributions: readonly GoalContribution[];
  debts: readonly Debt[];
  recurringRules: readonly RecurringRule[];
}

const TABLE_LABELS: Record<keyof Dataset, string> = {
  accounts: 'cuentas',
  categories: 'categorías',
  transactions: 'movimientos',
  budgets: 'presupuestos',
  goals: 'metas',
  goalContributions: 'aportes',
  debts: 'deudas',
  recurringRules: 'recurrentes',
};

function indexById<T extends { id: ID }>(
  rows: readonly T[],
  table: keyof Dataset,
  issues: string[],
): Map<ID, T> {
  const map = new Map<ID, T>();
  for (const row of rows) {
    if (map.has(row.id)) issues.push(`${TABLE_LABELS[table]}: el identificador ${row.id} está repetido.`);
    map.set(row.id, row);
  }
  return map;
}

export function collectIntegrityIssues(data: Dataset): string[] {
  const issues: string[] = [];
  const accounts = indexById(data.accounts, 'accounts', issues);
  const categories = indexById(data.categories, 'categories', issues);
  const transactions = indexById(data.transactions, 'transactions', issues);
  const goals = indexById(data.goals, 'goals', issues);
  const debts = indexById(data.debts, 'debts', issues);
  const rules = indexById(data.recurringRules, 'recurringRules', issues);
  indexById(data.budgets, 'budgets', issues);
  indexById(data.goalContributions, 'goalContributions', issues);

  // Nombres únicos, con el mismo alcance que aplican los servicios: cuentas
  // entre las no archivadas; categorías dentro de su tipo (también archivadas).
  const activeAccounts = data.accounts.filter((account) => !account.archived);
  activeAccounts.forEach((account, index) => {
    if (activeAccounts.slice(0, index).some((other) => sameName(other.name, account.name))) {
      issues.push(`cuentas: hay más de una cuenta activa llamada «${account.name}».`);
    }
  });
  data.categories.forEach((category, index) => {
    const clash = data.categories
      .slice(0, index)
      .some((other) => other.kind === category.kind && sameName(other.name, category.name));
    if (clash) {
      issues.push(
        `categorías: hay más de una categoría de ${category.kind === 'expense' ? 'gasto' : 'ingreso'} llamada «${category.name}».`,
      );
    }
  });

  /** Reglas comunes a un movimiento y a la plantilla de una regla. */
  const checkMovement = (
    movement: RecurringTemplate & { debtRole?: 'disbursement' },
    where: string,
  ): void => {
    const account = accounts.get(movement.accountId);
    if (!account) issues.push(`${where}: la cuenta ${movement.accountId} no existe.`);
    if (movement.type === 'transfer') {
      if (movement.toAccountId === undefined) {
        issues.push(`${where}: la transferencia no tiene cuenta de destino.`);
      } else {
        const target = accounts.get(movement.toAccountId);
        if (!target) issues.push(`${where}: la cuenta de destino ${movement.toAccountId} no existe.`);
        if (movement.toAccountId === movement.accountId) {
          issues.push(`${where}: la transferencia tiene la misma cuenta en origen y destino.`);
        }
        if (account && target) {
          const crossCurrency = account.currency !== target.currency;
          if (crossCurrency && movement.toAmount === undefined) {
            issues.push(`${where}: falta el importe de destino de una transferencia entre monedas.`);
          }
          if (!crossCurrency && movement.toAmount !== undefined) {
            issues.push(`${where}: sobra el importe de destino en una transferencia de la misma moneda.`);
          }
        }
      }
      if (movement.categoryId !== undefined) issues.push(`${where}: una transferencia no lleva categoría.`);
      if (movement.debtId !== undefined) issues.push(`${where}: una transferencia no puede pagar una deuda.`);
    } else {
      if (movement.toAccountId !== undefined || movement.toAmount !== undefined) {
        issues.push(`${where}: solo las transferencias tienen cuenta o importe de destino.`);
      }
      if (movement.categoryId !== undefined) {
        const category = categories.get(movement.categoryId);
        if (!category) issues.push(`${where}: la categoría ${movement.categoryId} no existe.`);
        else if (category.kind !== movement.type) {
          issues.push(`${where}: la categoría «${category.name}» no es del tipo del movimiento.`);
        }
      }
    }
    if (movement.debtId === undefined) {
      if (movement.debtRole !== undefined) {
        issues.push(`${where}: está marcado como desembolso pero no indica de qué deuda.`);
      }
    } else {
      const debt = debts.get(movement.debtId);
      if (!debt) issues.push(`${where}: la deuda ${movement.debtId} no existe.`);
      else if (movement.type !== 'transfer') {
        // Pago: sale si debo, entra si me deben. El desembolso va al revés.
        const paymentType = debt.direction === 'i_owe' ? 'expense' : 'income';
        const isDisbursement = movement.debtRole === 'disbursement';
        if ((movement.type === paymentType) === isDisbursement) {
          issues.push(
            isDisbursement
              ? `${where}: el desembolso de la deuda «${debt.name}» va en el sentido de un pago.`
              : `${where}: el pago de la deuda «${debt.name}» va en sentido contrario al de la deuda.`,
          );
        }
        if (account && account.currency !== debt.currency) {
          issues.push(
            `${where}: la deuda «${debt.name}» está en ${debt.currency} y la cuenta del movimiento en ${account.currency}.`,
          );
        }
      }
    }
    if (movement.goalId !== undefined && !goals.has(movement.goalId)) {
      issues.push(`${where}: la meta ${movement.goalId} no existe.`);
    }
  };

  for (const tx of data.transactions) {
    const where = `movimiento ${tx.id}`;
    checkMovement(tx, where);
    if (tx.recurringId !== undefined && !rules.has(tx.recurringId)) {
      issues.push(`${where}: el movimiento recurrente ${tx.recurringId} no existe.`);
    }
  }

  const budgetKeys = new Set<string>();
  for (const budget of data.budgets) {
    const where = `presupuesto ${budget.id}`;
    const category = categories.get(budget.categoryId);
    if (!category) issues.push(`${where}: la categoría ${budget.categoryId} no existe.`);
    else if (category.kind !== 'expense') {
      issues.push(`${where}: la categoría «${category.name}» no es de gasto.`);
    }
    const key = `${budget.categoryId}|${budget.month}`;
    if (budgetKeys.has(key)) {
      issues.push(`${where}: ya hay otro presupuesto para esa categoría en ${budget.month}.`);
    }
    budgetKeys.add(key);
  }

  for (const goal of data.goals) {
    if (goal.accountId === undefined) continue;
    const account = accounts.get(goal.accountId);
    if (!account) issues.push(`meta ${goal.id}: la cuenta vinculada ${goal.accountId} no existe.`);
    else if (account.currency !== goal.currency) {
      issues.push(`meta ${goal.id}: la cuenta vinculada tiene otra moneda.`);
    }
  }

  for (const contribution of data.goalContributions) {
    const where = `aporte ${contribution.id}`;
    if (!goals.has(contribution.goalId)) issues.push(`${where}: la meta ${contribution.goalId} no existe.`);
    if (contribution.transactionId !== undefined) {
      const linked = transactions.get(contribution.transactionId);
      if (!linked) issues.push(`${where}: el movimiento ${contribution.transactionId} no existe.`);
      else if (linked.type !== 'transfer' || linked.goalId !== contribution.goalId) {
        issues.push(`${where}: el movimiento ligado no es la transferencia de su meta.`);
      }
    }
  }

  for (const debt of data.debts) {
    if (debt.dueDate !== undefined && debt.dueDate < debt.startDate) {
      issues.push(`deuda ${debt.id}: vence antes de su fecha de inicio.`);
    }
  }

  for (const rule of data.recurringRules) {
    const where = `recurrente ${rule.id}`;
    checkMovement(rule.template, where);
    if (rule.nextDate < rule.startDate) {
      issues.push(`${where}: la próxima fecha es anterior a la de inicio.`);
    }
    if (rule.endDate !== undefined && rule.endDate < rule.startDate) {
      issues.push(`${where}: la fecha de fin es anterior a la de inicio.`);
    }
  }

  return issues;
}
