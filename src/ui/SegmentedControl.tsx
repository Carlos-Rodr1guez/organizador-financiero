import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cx } from './cx';
import './SegmentedControl.css';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  /** Icono opcional (lucide) antes del texto. */
  icon?: ReactNode;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string> {
  /** Nombre accesible del grupo (p. ej. «Tipo de movimiento»). */
  label: string;
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  /** Reparte el ancho disponible entre las opciones. */
  fullWidth?: boolean;
  size?: 'md' | 'sm';
  disabled?: boolean;
  className?: string;
}

/**
 * Elección excluyente entre 2–4 opciones cortas (gasto/ingreso/transferencia,
 * semana/mes/año). Es un grupo de radios: flechas para moverse, una sola
 * parada de tabulación.
 */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  fullWidth = false,
  size = 'md',
  disabled = false,
  className,
}: SegmentedControlProps<T>) {
  const groupRef = useRef<HTMLDivElement | null>(null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    if (step === 0) return;
    event.preventDefault();
    const enabled = options.filter((option) => !option.disabled);
    const current = enabled.findIndex((option) => option.value === value);
    const next = enabled[(current + step + enabled.length) % enabled.length];
    if (!next) return;
    onChange(next.value);
    Array.from(groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [])
      .find((button) => button.dataset.value === next.value)
      ?.focus();
  };

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      className={cx(
        'ui-segmented',
        fullWidth && 'ui-segmented--full',
        size === 'sm' && 'ui-segmented--sm',
        className,
      )}
      onKeyDown={onKeyDown}
    >
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={checked}
            data-value={option.value}
            tabIndex={checked ? 0 : -1}
            disabled={disabled || option.disabled}
            className="ui-segmented__option"
            onClick={() => {
              if (!checked) onChange(option.value);
            }}
          >
            {option.icon}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
