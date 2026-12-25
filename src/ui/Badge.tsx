import type { ReactNode } from 'react';
import { cx } from './cx';
import './Badge.css';

export type BadgeTone = 'neutral' | 'accent' | 'positive' | 'negative' | 'warning';

export interface BadgeProps {
  tone?: BadgeTone;
  /** Icono opcional (lucide) antes del texto. */
  icon?: ReactNode;
  className?: string;
  children: ReactNode;
}

/** Etiqueta de estado corta: «Archivada», «Vencida», «Excedido», «Recurrente». No es pulsable. */
export function Badge({ tone = 'neutral', icon, className, children }: BadgeProps) {
  return (
    <span className={cx('ui-badge', `ui-badge--${tone}`, className)}>
      {icon}
      {children}
    </span>
  );
}
