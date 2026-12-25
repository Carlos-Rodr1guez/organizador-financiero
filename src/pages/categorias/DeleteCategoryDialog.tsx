import { useState } from 'react';
import type { Category } from '@/domain/types';
import { useCategories, useCategoryUsage } from '@/hooks/queries';
import { archiveCategory, deleteCategory } from '@/services/categories';
import { Button, ConfirmDialog, Field, Select, useToast } from '@/ui';
import { plural } from './text';

export interface DeleteCategoryDialogProps {
  category: Category;
  onClose: () => void;
}

type Strategy = 'reassign' | 'uncategorize';

/**
 * Borrado de una categoría. Si tiene datos asociados obliga a decidir qué
 * pasa con ellos: pasarlos a otra categoría del mismo tipo o dejarlos sin
 * categoría (o, como alternativa, archivarla en vez de borrarla).
 */
export function DeleteCategoryDialog({ category, onClose }: DeleteCategoryDialogProps) {
  const toast = useToast();
  const usage = useCategoryUsage(category.id);
  const siblings = useCategories({ kind: category.kind });
  const [strategy, setStrategy] = useState<Strategy>('reassign');
  const [target, setTarget] = useState('');
  const [archiving, setArchiving] = useState(false);

  const targets = (siblings ?? []).filter((other) => other.id !== category.id);
  const loading = usage === undefined || siblings === undefined;
  const inUse =
    usage !== undefined && usage !== null && usage.transactions + usage.budgets + usage.recurringRules > 0;
  const effectiveStrategy: Strategy = targets.length === 0 ? 'uncategorize' : strategy;
  const targetName = targets.find((other) => other.id === target)?.name;

  const associated: string[] = [];
  if (usage) {
    if (usage.transactions > 0) associated.push(plural(usage.transactions, 'movimiento', 'movimientos'));
    if (usage.budgets > 0) associated.push(plural(usage.budgets, 'presupuesto', 'presupuestos'));
    if (usage.recurringRules > 0) {
      associated.push(plural(usage.recurringRules, 'movimiento recurrente', 'movimientos recurrentes'));
    }
  }

  const confirm = async () => {
    if (inUse) {
      await deleteCategory(category.id, {
        reassignTo: effectiveStrategy === 'reassign' ? target : null,
      });
    } else {
      await deleteCategory(category.id);
    }
    toast.success(
      'Categoría eliminada',
      inUse
        ? {
            description:
              effectiveStrategy === 'reassign' && targetName
                ? `Sus datos pasaron a «${targetName}».`
                : 'Sus movimientos quedaron sin categoría.',
          }
        : undefined,
    );
  };

  const archiveInstead = async () => {
    setArchiving(true);
    try {
      await archiveCategory(category.id);
      toast.success('Categoría archivada', {
        description: 'Ya no se ofrece al registrar movimientos; su historial se conserva.',
      });
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo archivar la categoría.');
      setArchiving(false);
    }
  };

  const description = loading
    ? 'Comprobando si la categoría tiene datos asociados…'
    : inUse
      ? `Tiene ${associated.join(', ')}. Elige qué hacer con ellos antes de eliminarla. Esta acción no se puede deshacer.`
      : 'No tiene movimientos ni presupuestos asociados. Esta acción no se puede deshacer.';

  return (
    <ConfirmDialog
      open
      onClose={onClose}
      onConfirm={confirm}
      title={`¿Eliminar la categoría «${category.name}»?`}
      description={description}
      confirmLabel="Eliminar categoría"
      confirmDisabled={loading || archiving || (inUse && effectiveStrategy === 'reassign' && target === '')}
    >
      {inUse && (
        <div className="stack">
          <Field label="Qué hacer con sus datos">
            <Select
              value={effectiveStrategy}
              onChange={(event) => setStrategy(event.currentTarget.value as Strategy)}
              options={[
                {
                  value: 'reassign',
                  label: 'Pasarlos a otra categoría',
                  disabled: targets.length === 0,
                },
                { value: 'uncategorize', label: 'Dejarlos sin categoría' },
              ]}
            />
          </Field>
          {effectiveStrategy === 'reassign' ? (
            <Field
              label="Categoría de destino"
              required
              hint="Si el destino ya tiene presupuesto en un mes, los importes se suman."
            >
              <Select
                value={target}
                onChange={(event) => setTarget(event.currentTarget.value)}
                placeholder="Elige una categoría"
                placeholderDisabled
                options={targets.map((other) => ({ value: other.id, label: other.name }))}
              />
            </Field>
          ) : (
            <p className="text-sm muted">
              Los movimientos y recurrentes quedarán sin categoría y sus presupuestos se eliminarán.
              {targets.length === 0 &&
                ` No hay otra categoría de ${category.kind === 'expense' ? 'gasto' : 'ingreso'} activa a la que pasarlos.`}
            </p>
          )}
          {!category.archived && (
            <div className="categorias-alternative">
              <p className="text-sm muted">
                Si solo quieres dejar de usarla, archívala: conserva su historial y sus presupuestos.
              </p>
              <Button variant="ghost" onClick={() => void archiveInstead()} loading={archiving}>
                Archivar en su lugar
              </Button>
            </div>
          )}
        </div>
      )}
    </ConfirmDialog>
  );
}
