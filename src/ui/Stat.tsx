import type { ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { cx } from './cx';
import './Stat.css';

export interface StatDelta {
  /** Texto de la variación: «+12 %», `<Money signDisplay="always" />`… */
  label: ReactNode;
  /** Sentido de la flecha. */
  direction: 'up' | 'down' | 'flat';
  /**
   * Valoración, independiente del sentido: que el gasto suba es `negative`.
   * Por defecto `neutral`.
   */
  tone?: 'positive' | 'negative' | 'neutral';
  /** Con qué se compara: «vs. mes anterior». */
  context?: string;
}

export interface StatProps {
  /** Rótulo en versalitas. */
  label: string;
  /** La cifra (normalmente `<Money>`), o un texto corto. */
  value: ReactNode;
  delta?: StatDelta;
  /** Aclaración bajo la cifra. */
  hint?: ReactNode;
  /** `lg` para la cifra principal de una página (una sola); `md` para el resto. */
  size?: 'md' | 'lg';
  className?: string;
}

const DIRECTION_ICONS = { up: ArrowUpRight, down: ArrowDownRight, flat: Minus } as const;
const DIRECTION_WORDS = { up: 'Sube', down: 'Baja', flat: 'Sin cambio' } as const;

/**
 * Cifra destacada con rótulo y variación. Sin caja: se separa de sus vecinas
 * con reglas (coloca varias dentro de `<StatGroup>`).
 */
export function Stat({ label, value, delta, hint, size = 'md', className }: StatProps) {
  const DeltaIcon = delta ? DIRECTION_ICONS[delta.direction] : null;
  return (
    <div className={cx('ui-stat', size === 'lg' && 'ui-stat--lg', className)}>
      <dt className="ui-stat__label">{label}</dt>
      <dd className="ui-stat__body">
        <span className="ui-stat__value">{value}</span>
        {delta && DeltaIcon && (
          <span className={cx('ui-stat__delta', `ui-stat__delta--${delta.tone ?? 'neutral'}`)}>
            <DeltaIcon aria-hidden="true" />
            <span className="sr-only">{DIRECTION_WORDS[delta.direction]}: </span>
            <span className="ui-stat__delta-label">{delta.label}</span>
            {delta.context && <span className="ui-stat__delta-context">{delta.context}</span>}
          </span>
        )}
        {hint && <span className="ui-stat__hint">{hint}</span>}
      </dd>
    </div>
  );
}

export interface StatGroupProps {
  /** Nombre accesible del conjunto («Resumen del mes»). */
  label?: string;
  className?: string;
  /** Solo `<Stat>`. */
  children: ReactNode;
}

/** Fila de cifras separadas por reglas; las que no caben bajan a otra línea (en móvil se apilan). */
export function StatGroup({ label, className, children }: StatGroupProps) {
  return (
    <div className={cx('ui-stat-group', className)}>
      <dl className="ui-stat-group__list" aria-label={label}>
        {children}
      </dl>
    </div>
  );
}
