import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cx } from './cx';
import './EmptyState.css';

export interface EmptyStateProps {
  /** Componente de icono de lucide (sin instanciar): `icon={Wallet}`. */
  icon?: LucideIcon;
  /** Qué falta, en positivo: «Aún no hay cuentas». */
  title: string;
  /** Para qué sirve crear el primero, en una frase. */
  description?: ReactNode;
  /** Acción principal para crear (un `Button` o `LinkButton` primario). */
  action?: ReactNode;
  /** Acción alternativa (importar, restaurar copia…). */
  secondaryAction?: ReactNode;
  /** `sm` para huecos dentro de una sección; `md` (por defecto) para una página vacía. */
  size?: 'md' | 'sm';
  /** Nivel del encabezado según dónde se inserte. Por defecto 2. */
  headingLevel?: 2 | 3 | 4;
  className?: string;
}

/**
 * Estado vacío: nunca datos de ejemplo. Dice qué falta y ofrece la acción
 * para crearlo. También sirve para «sin resultados» de un filtro (con la
 * acción «Quitar filtros»).
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  secondaryAction,
  size = 'md',
  headingLevel = 2,
  className,
}: EmptyStateProps) {
  const Heading = `h${headingLevel}` as const;
  return (
    <div className={cx('ui-empty', size === 'sm' && 'ui-empty--sm', className)}>
      {Icon && <Icon className="ui-empty__icon" aria-hidden="true" />}
      <Heading className="ui-empty__title">{title}</Heading>
      {description && <p className="ui-empty__description">{description}</p>}
      {(action || secondaryAction) && (
        <div className="ui-empty__actions">
          {action}
          {secondaryAction}
        </div>
      )}
    </div>
  );
}
