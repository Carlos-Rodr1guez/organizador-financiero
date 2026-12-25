import { useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { CATEGORY_ICONS, FALLBACK_CATEGORY_ICON, type CategoryIconName } from '@/domain/constants';
import { CATEGORY_ICON_COMPONENTS, CATEGORY_ICON_LABELS } from './categoryIcons';
import { cx } from './cx';
import './IconPicker.css';

export interface IconPickerProps {
  /** Nombre accesible del grupo. Dentro de un `Field` usa el mismo texto que la etiqueta. */
  label: string;
  /** Nombre del icono seleccionado (kebab-case de lucide). */
  value: string;
  onChange: (icon: CategoryIconName) => void;
  /** Color con el que se pinta el icono elegido (el de la categoría). */
  color?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Selector de icono para categorías, limitado a `CATEGORY_ICONS`. Grupo de
 * radios en rejilla: flechas para moverse, una sola parada de tabulación.
 */
export function IconPicker({ label, value, onChange, color, disabled = false, className }: IconPickerProps) {
  const groupRef = useRef<HTMLDivElement | null>(null);
  const selected: CategoryIconName = (CATEGORY_ICONS as readonly string[]).includes(value)
    ? (value as CategoryIconName)
    : FALLBACK_CATEGORY_ICON;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(
      groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [],
    );
    const current = CATEGORY_ICONS.indexOf(selected);
    let nextIndex: number;
    if (event.key === 'ArrowRight') nextIndex = current + 1;
    else if (event.key === 'ArrowLeft') nextIndex = current - 1;
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      // Las columnas dependen del ancho: se calculan con la primera fila real.
      const firstTop = buttons[0]?.offsetTop ?? 0;
      const columns = Math.max(1, buttons.filter((button) => button.offsetTop === firstTop).length);
      nextIndex = current + (event.key === 'ArrowDown' ? columns : -columns);
    } else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = CATEGORY_ICONS.length - 1;
    else return;
    event.preventDefault();
    const next = CATEGORY_ICONS[nextIndex];
    if (next === undefined) return;
    onChange(next);
    buttons[nextIndex]?.focus();
  };

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      className={cx('ui-icon-picker', className)}
      style={color !== undefined ? ({ '--swatch': color } as CSSProperties) : undefined}
      onKeyDown={onKeyDown}
    >
      {CATEGORY_ICONS.map((name) => {
        const Icon = CATEGORY_ICON_COMPONENTS[name];
        const checked = name === selected;
        return (
          <button
            key={name}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={CATEGORY_ICON_LABELS[name]}
            title={CATEGORY_ICON_LABELS[name]}
            tabIndex={checked ? 0 : -1}
            disabled={disabled}
            className="ui-icon-picker__option"
            onClick={() => onChange(name)}
          >
            <Icon aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
