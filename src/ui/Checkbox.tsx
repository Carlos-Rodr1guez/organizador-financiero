import type { ComponentPropsWithRef, ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cx } from './cx';
import './Checkbox.css';

export interface CheckboxProps extends Omit<ComponentPropsWithRef<'input'>, 'type' | 'children'> {
  /** Texto visible. Si no hay, pasa `aria-label`. */
  label?: ReactNode;
  /** Aclaración bajo la etiqueta. */
  description?: ReactNode;
  /** Atajo de `onChange` que entrega directamente el booleano. */
  onCheckedChange?: (checked: boolean) => void;
}

/** Casilla de verificación con etiqueta. Toda la fila es pulsable (≥ 44px). */
export function Checkbox({
  label,
  description,
  onCheckedChange,
  onChange,
  className,
  ...rest
}: CheckboxProps) {
  return (
    <label className={cx('ui-check', className)} data-disabled={rest.disabled || undefined}>
      <input
        {...rest}
        type="checkbox"
        className="ui-check__input"
        onChange={(event) => {
          onChange?.(event);
          onCheckedChange?.(event.currentTarget.checked);
        }}
      />
      <span className="ui-check__box" aria-hidden="true">
        <Check />
      </span>
      {(label || description) && (
        <span className="ui-check__text">
          {label && <span className="ui-check__label">{label}</span>}
          {description && <span className="ui-check__description">{description}</span>}
        </span>
      )}
    </label>
  );
}
