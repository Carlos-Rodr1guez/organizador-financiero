import { useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { Check } from 'lucide-react';
import { PALETTE } from '@/domain/constants';
import { cx } from './cx';
import './ColorPicker.css';

export interface ColorPickerProps {
  /** Nombre accesible del grupo. Dentro de un `Field` usa el mismo texto que la etiqueta. */
  label: string;
  /** Color seleccionado (hex). */
  value: string;
  onChange: (color: string) => void;
  /** Colores ofrecidos. Por defecto, `PALETTE` del dominio. */
  colors?: readonly string[];
  disabled?: boolean;
  className?: string;
}

const COLOR_NAMES: Record<string, string> = {
  '#2f6f4f': 'Verde',
  '#3d8b8b': 'Turquesa',
  '#3566a8': 'Azul',
  '#6a5acd': 'Violeta',
  '#a0508f': 'Ciruela',
  '#c2504a': 'Rojo',
  '#d07a2d': 'Naranja',
  '#b8962e': 'Mostaza',
  '#6b8e23': 'Oliva',
  '#5f6b7a': 'Gris azulado',
  '#8a5a44': 'Marrón',
  '#2e8b6e': 'Esmeralda',
};

/**
 * Selector de color de una paleta cerrada (cuentas, categorías, metas).
 * Grupo de radios: flechas para moverse, una sola parada de tabulación.
 */
export function ColorPicker({
  label,
  value,
  onChange,
  colors = PALETTE,
  disabled = false,
  className,
}: ColorPickerProps) {
  const groupRef = useRef<HTMLDivElement | null>(null);
  // Un color guardado que ya no está en la paleta se sigue ofreciendo.
  const normalized = value.toLowerCase();
  const options = colors.some((color) => color.toLowerCase() === normalized) || value === ''
    ? colors
    : [...colors, value];
  const hasSelection = options.some((color) => color.toLowerCase() === normalized);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    if (step === 0) return;
    event.preventDefault();
    const current = options.findIndex((color) => color.toLowerCase() === normalized);
    const nextIndex = (Math.max(current, 0) + step + options.length) % options.length;
    const next = options[nextIndex];
    if (next === undefined) return;
    onChange(next);
    groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[nextIndex]?.focus();
  };

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      className={cx('ui-color-picker', className)}
      onKeyDown={onKeyDown}
    >
      {options.map((color, index) => {
        const checked = color.toLowerCase() === normalized;
        return (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={COLOR_NAMES[color.toLowerCase()] ?? `Color ${color}`}
            title={COLOR_NAMES[color.toLowerCase()] ?? color}
            tabIndex={checked || (!hasSelection && index === 0) ? 0 : -1}
            disabled={disabled}
            className="ui-color-picker__swatch"
            style={{ '--swatch': color } as CSSProperties}
            onClick={() => onChange(color)}
          >
            <Check aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
