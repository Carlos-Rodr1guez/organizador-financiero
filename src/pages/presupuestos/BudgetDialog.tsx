import { useState } from 'react';
import { isDomainError } from '@/domain/errors';
import type { Budget, Category, CurrencyCode, ID, Minor, YearMonth } from '@/domain/types';
import { formatMonth } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { setBudget } from '@/services/budgets';
import { Button, Dialog, Field, LinkButton, MoneyInput, Select, useFormat, useToast } from '@/ui';

export interface BudgetDialogProps {
  month: YearMonth;
  /** Moneda base (en la que se expresan los presupuestos). */
  currency: CurrencyCode;
  /** Categorías de gasto activas. */
  categories: readonly Category[];
  /** Categorías que ya tienen presupuesto este mes. */
  budgetedIds: ReadonlySet<ID>;
  /** Presupuestos del mes anterior, para sugerir el importe. */
  previousBudgets: readonly Budget[];
  /** Presupuesto a editar (con su categoría); sin él, se crea uno. */
  editing?: { budget: Budget; category: Category };
  /** Categoría preseleccionada al crear. */
  presetCategoryId?: ID;
  onClose: () => void;
}

/** Alta y edición del presupuesto de una categoría en un mes. Se monta solo mientras está abierto. */
export function BudgetDialog({
  month,
  currency,
  categories,
  budgetedIds,
  previousBudgets,
  editing,
  presetCategoryId,
  onClose,
}: BudgetDialogProps) {
  const toast = useToast();
  const { locale } = useFormat();
  const available = categories.filter((category) => !budgetedIds.has(category.id));
  const [categoryId, setCategoryId] = useState<ID>(
    editing?.category.id ??
      (presetCategoryId !== undefined && available.some((category) => category.id === presetCategoryId)
        ? presetCategoryId
        : ''),
  );
  const [amount, setAmount] = useState<Minor | null>(editing?.budget.amount ?? null);
  const [amountInvalid, setAmountInvalid] = useState(false);
  const [errors, setErrors] = useState<{ category?: string; amount?: string; form?: string }>({});
  const [saving, setSaving] = useState(false);

  const monthLabel = formatMonth(month, locale);
  const previous = previousBudgets.find((budget) => budget.categoryId === categoryId);
  const nothingToBudget = !editing && available.length === 0;

  const submit = async () => {
    const next: typeof errors = {};
    if (categoryId === '') next.category = 'Elige la categoría que quieres presupuestar.';
    if (amountInvalid) next.amount = 'Escribe un importe válido, por ejemplo 350,00.';
    else if (amount === null) next.amount = 'Escribe el importe del presupuesto.';
    else if (amount <= 0) next.amount = 'El presupuesto debe ser mayor que cero.';
    setErrors(next);
    if (next.category || next.amount || amount === null) return;

    setSaving(true);
    try {
      await setBudget({ categoryId, month, amount });
      toast.success(editing ? 'Presupuesto actualizado' : 'Presupuesto creado');
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo guardar el presupuesto.';
      const field = isDomainError(error) ? error.details.field : undefined;
      // Al editar no se pinta el campo de categoría: su error va al aviso general.
      if (field === 'categoryId' && !editing) setErrors({ category: message });
      else if (field === 'amount') setErrors({ amount: message });
      else setErrors({ form: message });
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={editing ? `Presupuesto de ${editing.category.name}` : 'Nuevo presupuesto'}
      description={`Tope de gasto para ${monthLabel}, en ${currency}.`}
      onSubmit={() => void submit()}
      dismissible={!saving}
      size="sm"
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" loading={saving} disabled={nothingToBudget}>
            {editing ? 'Guardar cambios' : 'Crear presupuesto'}
          </Button>
        </>
      }
    >
      {nothingToBudget ? (
        <div className="stack">
          <p>
            {categories.length === 0
              ? 'No hay categorías de gasto activas que presupuestar.'
              : `Todas tus categorías de gasto ya tienen presupuesto en ${monthLabel}. Edita uno existente o crea otra categoría.`}
          </p>
          <div>
            <LinkButton to="/categorias">Ir a categorías</LinkButton>
          </div>
        </div>
      ) : (
        <div className="stack">
          {editing ? null : (
            <Field label="Categoría de gasto" required error={errors.category}>
              <Select
                value={categoryId}
                onChange={(event) => {
                  setCategoryId(event.currentTarget.value);
                  setErrors((current) => ({ ...current, category: undefined }));
                }}
                placeholder="Elige una categoría"
                placeholderDisabled
                options={available.map((category) => ({ value: category.id, label: category.name }))}
                data-autofocus={categoryId === '' ? '' : undefined}
              />
            </Field>
          )}
          <Field
            label="Importe del mes"
            required
            error={errors.amount}
            hint={
              previous
                ? `El mes anterior presupuestaste ${formatMoney(previous.amount, currency, locale)}.`
                : undefined
            }
          >
            <MoneyInput
              value={amount}
              onChange={(value) => {
                setAmount(value);
                setErrors((current) => ({ ...current, amount: undefined }));
              }}
              onInvalidChange={setAmountInvalid}
              currency={currency}
              size="lg"
              data-autofocus={editing || categoryId !== '' ? '' : undefined}
            />
          </Field>
          {errors.form && (
            <p className="ui-field__error" role="alert">
              {errors.form}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}
