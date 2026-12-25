import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { cx } from './cx';
import './PageHeader.css';

export interface PageHeaderProps {
  /** Título de la página: se pinta como el único `<h1>`. */
  title: string;
  /** Una línea de contexto bajo el título. */
  subtitle?: ReactNode;
  /** Ruta de vuelta (páginas de detalle): muestra un enlace sobre el título. */
  backTo?: string;
  /** Texto del enlace de vuelta. Por defecto «Volver». */
  backLabel?: string;
  /** Acciones de la página (botones) a la derecha; en móvil bajan bajo el título. */
  actions?: ReactNode;
  /** Barra bajo la cabecera: `MonthPicker`, `Tabs`, filtros. */
  children?: ReactNode;
  className?: string;
}

/** Cabecera de página: título serif, contexto, acciones y regla de tinta. Una por página. */
export function PageHeader({
  title,
  subtitle,
  backTo,
  backLabel = 'Volver',
  actions,
  children,
  className,
}: PageHeaderProps) {
  return (
    <header className={cx('ui-page-header', className)}>
      {backTo !== undefined && (
        <Link to={backTo} className="ui-page-header__back">
          <ArrowLeft aria-hidden="true" />
          {backLabel}
        </Link>
      )}
      <div className="ui-page-header__row">
        <div className="ui-page-header__titles">
          <h1 className="ui-page-header__title">{title}</h1>
          {subtitle && <p className="ui-page-header__subtitle">{subtitle}</p>}
        </div>
        {actions && <div className="ui-page-header__actions">{actions}</div>}
      </div>
      {children && <div className="ui-page-header__toolbar">{children}</div>}
    </header>
  );
}
