import { useState } from 'react';
import { PALETTE, FALLBACK_CATEGORY_ICON } from '@/domain/constants';
import { isDomainError } from '@/domain/errors';
import type { Category, CategoryKind } from '@/domain/types';
import { useCategoryUsage } from '@/hooks/queries';
import { createCategory, updateCategory } from '@/services/categories';
import {
  Button,
  CategoryIcon,
  ColorPicker,
  Dialog,
  Field,
  IconPicker,
  Input,
  SegmentedControl,
  useToast,
} from '@/ui';

export interface CategoryDialogProps {
  /** Categoría a editar; sin ella, el diálogo crea una nueva. */
  category?: Category;
  /** Tipo preseleccionado al crear (la pestaña activa). */
  defaultKind: CategoryKind;
  onClose: () => void;
}

const KIND_OPTIONS = [
  { value: 'expense', label: 'Gasto' },
  { value: 'income', label: 'Ingreso' },
] as const;

const NAME_MAX = 40;

/** Alta y edición de una categoría. Se monta solo mientras está abierto. */
export function CategoryDialog({ category, defaultKind, onClose }: CategoryDialogProps) {
  const toast = useToast();
  const editing = category !== undefined;
  const usage = useCategoryUsage(category?.id);
  const [name, setName] = useState(category?.name ?? '');
  const [kind, setKind] = useState<CategoryKind>(category?.kind ?? defaultKind);
  const [color, setColor] = useState(category?.color ?? PALETTE[0] ?? '#2f6f4f');
  const [icon, setIcon] = useState<string>(category?.icon ?? FALLBACK_CATEGORY_ICON);
  const [nameError, setNameError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const usageTotal = usage ? usage.transactions + usage.budgets + usage.recurringRules : 0;
  const kindLocked = editing && (usage === undefined || usageTotal > 0);

  const submit = async () => {
    const trimmed = name.trim();
    if (trimmed === '') {
      setNameError('Escribe un nombre para la categoría.');
      return;
    }
    if (trimmed.length > NAME_MAX) {
      setNameError(`El nombre no puede superar los ${NAME_MAX} caracteres.`);
      return;
    }
    setSaving(true);
    setNameError(null);
    setFormError(null);
    try {
      if (category) {
        await updateCategory(category.id, { name: trimmed, kind, color, icon });
        toast.success('Categoría actualizada');
      } else {
        await createCategory({ name: trimmed, kind, color, icon });
        toast.success('Categoría creada');
      }
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo guardar la categoría.';
      if (isDomainError(error) && error.details.field === 'name') setNameError(message);
      else setFormError(message);
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={editing ? 'Editar categoría' : 'Nueva categoría'}
      onSubmit={() => void submit()}
      dismissible={!saving}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            {editing ? 'Guardar cambios' : 'Crear categoría'}
          </Button>
        </>
      }
    >
      <div className="stack categorias-form">
        <div className="categorias-preview" aria-hidden="true">
          <CategoryIcon name={icon} color={color} size={24} />
          <span className="categorias-preview__name truncate">{name.trim() || 'Nombre de la categoría'}</span>
        </div>
        <Field label="Nombre" required error={nameError} className="categorias-form__half">
          <Input
            value={name}
            onChange={(event) => {
              setName(event.currentTarget.value);
              setNameError(null);
            }}
            maxLength={NAME_MAX}
            autoComplete="off"
            data-autofocus=""
          />
        </Field>
        <Field
          label="Tipo"
          className="categorias-form__half"
          hint={
            kindLocked && usageTotal > 0
              ? 'No se puede cambiar el tipo porque la categoría ya tiene movimientos, presupuestos o recurrentes.'
              : undefined
          }
        >
          <SegmentedControl
            label="Tipo"
            options={KIND_OPTIONS}
            value={kind}
            onChange={setKind}
            disabled={kindLocked}
            fullWidth
          />
        </Field>
        <Field label="Color">
          <ColorPicker label="Color" value={color} onChange={setColor} />
        </Field>
        <Field label="Icono">
          <IconPicker label="Icono" value={icon} onChange={setIcon} color={color} />
        </Field>
        {formError && (
          <p className="ui-field__error" role="alert">
            {formError}
          </p>
        )}
      </div>
    </Dialog>
  );
}
