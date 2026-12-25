import { useId, type ReactNode } from 'react';
import { cx } from '@/ui';

interface SettingsSectionProps {
  title: string;
  /** Una o dos frases sobre para qué sirve la sección. */
  description?: ReactNode;
  /** Variante de zona de peligro (regla y título en teja). */
  danger?: boolean;
  children: ReactNode;
}

/**
 * Sección de ajustes: el título va en el margen (columna izquierda en
 * escritorio), el contenido a la derecha, separadas por una regla de tinta.
 */
export function SettingsSection({ title, description, danger = false, children }: SettingsSectionProps) {
  const titleId = useId();
  return (
    <section className={cx('ajustes-section', danger && 'ajustes-section--danger')} aria-labelledby={titleId}>
      <header className="ajustes-section__head">
        <h2 className="ajustes-section__title" id={titleId}>
          {title}
        </h2>
        {description && <p className="ajustes-section__description">{description}</p>}
      </header>
      <div className="ajustes-section__body">{children}</div>
    </section>
  );
}

interface SettingRowProps {
  /** Qué se ajusta o qué se informa. */
  label: ReactNode;
  /** Aclaración bajo el rótulo. */
  description?: ReactNode;
  /** Control o valor, a la derecha (debajo en móvil). */
  children?: ReactNode;
}

/** Fila rótulo + control separada de la siguiente por una regla fina. */
export function SettingRow({ label, description, children }: SettingRowProps) {
  return (
    <div className="ajustes-row">
      <div className="ajustes-row__text">
        <p className="ajustes-row__label">{label}</p>
        {description && <p className="ajustes-row__description">{description}</p>}
      </div>
      {children !== undefined && <div className="ajustes-row__control">{children}</div>}
    </div>
  );
}
