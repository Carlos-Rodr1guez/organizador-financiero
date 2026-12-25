import type { CSSProperties } from 'react';
import { cx } from './cx';
import './ProgressBar.css';

export interface ProgressBarProps {
  /** Valor actual (p. ej. gastado o ahorrado, en unidad mínima). */
  value: number;
  /** Valor de referencia (presupuesto o meta). */
  max: number;
  /** Nombre accesible: qué mide la barra («Gasto en Alimentación»). */
  label: string;
  /**
   * `limit` (por defecto): tope que no conviene superar. Pasa a ocre al
   * acercarse (`warnAt`) y a teja con marca del tope si se excede.
   * `goal`: objetivo que se quiere alcanzar; al llegar se muestra completo.
   */
  mode?: 'limit' | 'goal';
  /** Proporción desde la que un `limit` avisa. Por defecto 0.85. */
  warnAt?: number;
  size?: 'sm' | 'md';
  className?: string;
}

export type ProgressState = 'empty' | 'normal' | 'warning' | 'exceeded' | 'complete';

/** Estado de una barra, para reutilizar su criterio en textos y `Badge`. */
export function progressState(
  value: number,
  max: number,
  mode: 'limit' | 'goal' = 'limit',
  warnAt = 0.85,
): ProgressState {
  if (value <= 0) return 'empty';
  if (mode === 'goal') return max > 0 && value < max ? 'normal' : 'complete';
  if (max <= 0 || value > max) return 'exceeded';
  return value >= max * warnAt ? 'warning' : 'normal';
}

/**
 * Barra de avance de presupuestos y metas. Solo es una proporción visual:
 * acompáñala siempre de las cifras con `<Money>`.
 */
export function ProgressBar({
  value,
  max,
  label,
  mode = 'limit',
  warnAt = 0.85,
  size = 'md',
  className,
}: ProgressBarProps) {
  const state = progressState(value, max, mode, warnAt);
  const safeValue = Math.max(0, value);
  const ratio = max > 0 ? safeValue / max : safeValue > 0 ? Number.POSITIVE_INFINITY : 0;
  const percent = Number.isFinite(ratio) ? Math.round(ratio * 100) : null;
  const fill = Math.min(1, ratio);
  // Excedido: la barra se llena y una marca indica dónde quedaba el tope.
  const limitMark = state === 'exceeded' && Number.isFinite(ratio) && ratio > 0 ? 1 / ratio : null;

  const valueText =
    state === 'exceeded'
      ? percent === null
        ? 'Excedido, sin tope definido'
        : `${percent} %, excedido`
      : state === 'complete'
        ? 'Completado'
        : `${percent ?? 0} %`;

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.min(100, percent ?? 100)}
      aria-valuetext={valueText}
      className={cx('ui-progress', `ui-progress--${state}`, size === 'sm' && 'ui-progress--sm', className)}
    >
      <span className="ui-progress__fill" style={{ '--progress': fill } as CSSProperties} />
      {limitMark !== null && (
        <span className="ui-progress__limit" style={{ insetInlineStart: `${limitMark * 100}%` }} />
      )}
    </div>
  );
}
