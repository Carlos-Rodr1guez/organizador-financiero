/**
 * Servicio de categorías. CONTRATO: firmas estables; ver docs/CONTRATO.md.
 */
import { db } from '@/db/db';
import { sameName } from '@/domain/calc/text';
import { DEFAULT_CATEGORIES } from '@/domain/constants';
import { newId } from '@/domain/types';
import { addMoney } from '@/lib/money';
import { fail, nameCollator, readSettings, requireColor, requireName } from './_shared';
import type { Category, CategoryKind, ID } from '@/domain/types';

export interface CategoryInput {
  /** Obligatorio, 1–40 caracteres. Único dentro de su `kind` (sin distinguir mayúsculas ni tildes), incluidas archivadas. */
  name: string;
  kind: CategoryKind;
  /** Hex `#rrggbb`. */
  color: string;
  /** Nombre de icono (ver `CATEGORY_ICONS`); cualquier string no vacío es válido. */
  icon: string;
}

export type CategoryPatch = Partial<CategoryInput>;

export interface ListCategoriesOptions {
  kind?: CategoryKind;
  /** Por defecto `false`. */
  includeArchived?: boolean;
}

export interface CategoryUsage {
  transactions: number;
  budgets: number;
  /** Reglas recurrentes cuya plantilla usa la categoría. */
  recurringRules: number;
}

export interface DeleteCategoryOptions {
  /**
   * Categoría del MISMO `kind` a la que pasar todo lo asociado antes de borrar:
   * movimientos, plantillas de reglas recurrentes y presupuestos (si el destino
   * ya tiene presupuesto ese mes, los importes se SUMAN).
   * Si se omite y la categoría tiene datos asociados, se lanza `IN_USE`.
   * Para dejar los movimientos «sin categoría» se pasa `null` explícito: los
   * movimientos y plantillas pierden `categoryId` y sus presupuestos se borran.
   */
  reassignTo?: ID | null;
}

async function requireCategory(id: ID): Promise<Category> {
  const category = typeof id === 'string' ? await db.categories.get(id) : undefined;
  if (!category) fail('NOT_FOUND', 'No se encontró la categoría.');
  return category;
}

function requireKind(value: unknown): CategoryKind {
  if (value !== 'income' && value !== 'expense') {
    fail('VALIDATION', 'El tipo de categoría no es válido.', { field: 'kind' });
  }
  return value;
}

function checkCategoryFields(fields: {
  name: unknown;
  kind: unknown;
  color: unknown;
  icon: unknown;
}): Pick<Category, 'name' | 'kind' | 'color' | 'icon'> {
  return {
    name: requireName(fields.name, 40, 'El nombre de la categoría'),
    kind: requireKind(fields.kind),
    color: requireColor(fields.color),
    icon: requireName(fields.icon, 40, 'El icono', 'icon'),
  };
}

async function assertUniqueName(name: string, kind: CategoryKind, exceptId?: ID): Promise<void> {
  const clash = await db.categories
    .where('kind')
    .equals(kind)
    .filter((other) => other.id !== exceptId && sameName(other.name, name))
    .first();
  if (clash) {
    fail(
      'DUPLICATE',
      clash.archived
        ? `Ya existe una categoría archivada llamada «${clash.name}». Puedes reactivarla.`
        : `Ya existe una categoría llamada «${clash.name}».`,
      { field: 'name' },
    );
  }
}

async function usageOf(id: ID): Promise<CategoryUsage> {
  const [transactions, budgets, recurringRules] = await Promise.all([
    db.transactions.where('categoryId').equals(id).count(),
    db.budgets.where('categoryId').equals(id).count(),
    db.recurringRules.filter((rule) => rule.template.categoryId === id).count(),
  ]);
  return { transactions, budgets, recurringRules };
}

async function setArchived(id: ID, archived: boolean): Promise<Category> {
  return db.transaction('rw', db.categories, async () => {
    const current = await requireCategory(id);
    if (current.archived === archived) return current;
    const next: Category = { ...current, archived };
    await db.categories.put(next);
    return next;
  });
}

/** Lista categorías ordenadas por `kind` y nombre. */
export async function listCategories(options?: ListCategoriesOptions): Promise<Category[]> {
  const [settings, all] = await Promise.all([
    readSettings(),
    options?.kind === undefined
      ? db.categories.toArray()
      : db.categories.where('kind').equals(options.kind).toArray(),
  ]);
  const collator = nameCollator(settings.locale);
  return all
    .filter((category) => options?.includeArchived === true || !category.archived)
    .sort(
      (a, b) =>
        (a.kind === b.kind ? 0 : a.kind === 'expense' ? -1 : 1) ||
        collator.compare(a.name, b.name) ||
        (a.id < b.id ? -1 : 1),
    );
}

export async function getCategory(id: ID): Promise<Category | undefined> {
  return db.categories.get(id);
}

/** @throws DomainError `VALIDATION` · `DUPLICATE`. */
export async function createCategory(input: CategoryInput): Promise<Category> {
  const fields = checkCategoryFields(input);
  return db.transaction('rw', db.categories, async () => {
    await assertUniqueName(fields.name, fields.kind);
    const category: Category = { id: newId(), ...fields, archived: false };
    await db.categories.add(category);
    return category;
  });
}

/**
 * Modifica una categoría. `kind` solo puede cambiar si no tiene movimientos,
 * presupuestos ni reglas asociadas.
 * @throws DomainError `NOT_FOUND` · `VALIDATION` · `DUPLICATE` · `IN_USE` (cambio de `kind` con datos).
 */
export async function updateCategory(id: ID, patch: CategoryPatch): Promise<Category> {
  return db.transaction(
    'rw',
    [db.categories, db.transactions, db.budgets, db.recurringRules],
    async () => {
      const current = await requireCategory(id);
      const fields = checkCategoryFields({
        name: patch.name ?? current.name,
        kind: patch.kind ?? current.kind,
        color: patch.color ?? current.color,
        icon: patch.icon ?? current.icon,
      });
      if (fields.kind !== current.kind) {
        const usage = await usageOf(id);
        if (usage.transactions + usage.budgets + usage.recurringRules > 0) {
          fail(
            'IN_USE',
            'No se puede cambiar el tipo de una categoría que ya tiene movimientos, presupuestos o movimientos recurrentes.',
            { field: 'kind', usage: { ...usage } },
          );
        }
      }
      await assertUniqueName(fields.name, fields.kind, id);
      const next: Category = { id: current.id, ...fields, archived: current.archived };
      await db.categories.put(next);
      return next;
    },
  );
}

/** Archiva: deja de ofrecerse en formularios; el historial y sus presupuestos se conservan. Idempotente. @throws DomainError `NOT_FOUND`. */
export async function archiveCategory(id: ID): Promise<Category> {
  return setArchived(id, true);
}

/** Idempotente. @throws DomainError `NOT_FOUND`. */
export async function unarchiveCategory(id: ID): Promise<Category> {
  return setArchived(id, false);
}

/** @throws DomainError `NOT_FOUND`. */
export async function getCategoryUsage(id: ID): Promise<CategoryUsage> {
  await requireCategory(id);
  return usageOf(id);
}

/**
 * Borra una categoría tratando explícitamente lo asociado (ver
 * `DeleteCategoryOptions`). Atómico: transacción `rw` sobre categories,
 * transactions, budgets y recurringRules.
 * @throws DomainError `NOT_FOUND` · `IN_USE` (con datos y sin `reassignTo`) ·
 *   `VALIDATION` (destino inexistente, de otro `kind` o la misma categoría).
 */
export async function deleteCategory(id: ID, options?: DeleteCategoryOptions): Promise<void> {
  await db.transaction(
    'rw',
    [db.categories, db.transactions, db.budgets, db.recurringRules],
    async () => {
      const category = await requireCategory(id);
      const reassignTo = options?.reassignTo;
      if (typeof reassignTo === 'string') {
        if (reassignTo === id) {
          fail('VALIDATION', 'Elige una categoría distinta de la que vas a borrar.', {
            field: 'reassignTo',
          });
        }
        const target = await db.categories.get(reassignTo);
        if (!target) {
          fail('VALIDATION', 'La categoría de destino no existe.', { field: 'reassignTo' });
        }
        if (target.kind !== category.kind) {
          fail('VALIDATION', 'La categoría de destino debe ser del mismo tipo (ingreso o gasto).', {
            field: 'reassignTo',
          });
        }
      }
      const usage = await usageOf(id);
      const inUse = usage.transactions + usage.budgets + usage.recurringRules > 0;
      if (inUse && reassignTo === undefined) {
        fail(
          'IN_USE',
          `La categoría «${category.name}» tiene datos asociados. Archívala o pásalos a otra categoría antes de borrarla.`,
          { usage: { ...usage } },
        );
      }
      if (inUse) {
        const target = typeof reassignTo === 'string' ? reassignTo : undefined;
        await db.transactions
          .where('categoryId')
          .equals(id)
          .modify((tx) => {
            if (target === undefined) delete tx.categoryId;
            else tx.categoryId = target;
          });
        await db.recurringRules
          .filter((rule) => rule.template.categoryId === id)
          .modify((rule) => {
            if (target === undefined) delete rule.template.categoryId;
            else rule.template.categoryId = target;
          });
        const budgets = await db.budgets.where('categoryId').equals(id).toArray();
        for (const budget of budgets) {
          if (target === undefined) {
            await db.budgets.delete(budget.id);
            continue;
          }
          const existing = await db.budgets
            .where('[categoryId+month]')
            .equals([target, budget.month])
            .first();
          if (existing) {
            await db.budgets.update(existing.id, { amount: addMoney(existing.amount, budget.amount) });
            await db.budgets.delete(budget.id);
          } else {
            await db.budgets.update(budget.id, { categoryId: target });
          }
        }
      }
      await db.categories.delete(id);
    },
  );
}

/**
 * Vuelve a crear las categorías por defecto que falten (por ID estable) y
 * desarchiva las que existan archivadas. No toca las personalizadas: si ya
 * hay una categoría propia con el mismo nombre y tipo, la de fábrica no se
 * recrea (no se duplican nombres).
 * @returns cuántas se crearon o desarchivaron.
 */
export async function restoreDefaultCategories(): Promise<number> {
  return db.transaction('rw', db.categories, async () => {
    const existing = await db.categories.toArray();
    const byId = new Map(existing.map((category) => [category.id, category]));
    let restored = 0;
    for (const preset of DEFAULT_CATEGORIES) {
      const current = byId.get(preset.id);
      if (current) {
        if (current.archived) {
          await db.categories.update(preset.id, { archived: false });
          restored += 1;
        }
        continue;
      }
      const nameTaken = existing.some(
        (other) => other.kind === preset.kind && sameName(other.name, preset.name),
      );
      if (nameTaken) continue;
      await db.categories.add({ ...preset });
      restored += 1;
    }
    return restored;
  });
}
