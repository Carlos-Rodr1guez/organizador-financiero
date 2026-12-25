import type { ComponentPropsWithRef, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { cx } from './cx';
import './Button.css';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'ghost-danger';
export type ButtonSize = 'md' | 'sm';

interface ButtonStyleProps {
  /** `primary`: acción principal (una por vista). `secondary`: borde. `ghost`: sin borde. `danger`: destructiva. `ghost-danger`: destructiva de texto, sin relleno. */
  variant?: ButtonVariant;
  /** `md` = 44px de alto (por defecto); `sm` = 36px, solo en barras densas de escritorio. */
  size?: ButtonSize;
  /** Icono (lucide, 16–18px) antes del texto. */
  iconLeft?: ReactNode;
  /** Icono después del texto. */
  iconRight?: ReactNode;
  /** Ocupa todo el ancho disponible. */
  fullWidth?: boolean;
}

export interface ButtonProps extends ButtonStyleProps, ComponentPropsWithRef<'button'> {
  /** Muestra un indicador y bloquea el botón mientras dura la operación. */
  loading?: boolean;
}

function buttonClass(
  { variant = 'secondary', size = 'md', fullWidth = false }: ButtonStyleProps,
  className?: string,
): string {
  return cx(
    'ui-button',
    `ui-button--${variant}`,
    size === 'sm' && 'ui-button--sm',
    fullWidth && 'ui-button--full',
    className,
  );
}

/** Botón de acción. Por defecto `type="button"` (pon `type="submit"` en formularios). */
export function Button({
  variant,
  size,
  iconLeft,
  iconRight,
  fullWidth,
  loading = false,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={buttonClass({ variant, size, fullWidth }, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-loading={loading || undefined}
    >
      {loading ? <span className="ui-spinner" aria-hidden="true" /> : iconLeft}
      <span className="ui-button__label">{children}</span>
      {iconRight}
    </button>
  );
}

export interface LinkButtonProps extends ButtonStyleProps, Omit<LinkProps, 'className'> {
  className?: string;
}

/** Enlace de navegación con aspecto de botón (usa `Link` de react-router). */
export function LinkButton({
  variant,
  size,
  iconLeft,
  iconRight,
  fullWidth,
  className,
  children,
  ...rest
}: LinkButtonProps) {
  return (
    <Link {...rest} className={buttonClass({ variant, size, fullWidth }, className)}>
      {iconLeft}
      <span className="ui-button__label">{children}</span>
      {iconRight}
    </Link>
  );
}

export interface IconButtonProps extends Omit<ComponentPropsWithRef<'button'>, 'aria-label'> {
  /** Nombre accesible (obligatorio): también se muestra como `title`. */
  label: string;
  /** El icono (lucide). */
  children: ReactNode;
  variant?: Exclude<ButtonVariant, 'danger' | 'ghost-danger'>;
  /** `sm` se ve de 36px pero conserva un área táctil de 44px. */
  size?: ButtonSize;
  loading?: boolean;
}

/** Botón solo con icono. Siempre lleva `label`. */
export function IconButton({
  label,
  children,
  variant = 'ghost',
  size = 'md',
  loading = false,
  disabled,
  className,
  type = 'button',
  title,
  ...rest
}: IconButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      aria-label={label}
      title={title ?? label}
      className={cx(
        'ui-button',
        'ui-icon-button',
        `ui-button--${variant}`,
        size === 'sm' && 'ui-icon-button--sm',
        className,
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading ? <span className="ui-spinner" aria-hidden="true" /> : children}
    </button>
  );
}
