import type { ComponentPropsWithRef, ReactNode } from 'react';
import { cx } from './cx';
import './Switch.css';

export interface SwitchProps
  extends Omit<ComponentPropsWithRef<'input'>, 'type' | 'children' | 'role' | 'checked' | 'onChange'> {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** Texto visible. Si no hay, pasa `aria-label`. */
  label?: ReactNode;
  /** Aclaración bajo la etiqueta. */
  description?: ReactNode;
  /** `between` (por defecto): texto a la izquierda e interruptor al borde derecho, para filas de ajustes. */
  layout?: 'between' | 'inline';
}

/** Interruptor para opciones que se aplican al instante (sin botón «Guardar»). */
export function Switch({
  checked,
  onCheckedChange,
  label,
  description,
  layout = 'between',
  className,
  ...rest
}: SwitchProps) {
  return (
    <label
      className={cx('ui-switch', layout === 'inline' && 'ui-switch--inline', className)}
      data-disabled={rest.disabled || undefined}
    >
      {(label || description) && (
        <span className="ui-switch__text">
          {label && <span className="ui-switch__label">{label}</span>}
          {description && <span className="ui-switch__description">{description}</span>}
        </span>
      )}
      <input
        {...rest}
        type="checkbox"
        role="switch"
        className="ui-switch__input"
        checked={checked}
        onChange={(event) => onCheckedChange(event.currentTarget.checked)}
      />
      <span className="ui-switch__track" aria-hidden="true">
        <span className="ui-switch__thumb" />
      </span>
    </label>
  );
}
