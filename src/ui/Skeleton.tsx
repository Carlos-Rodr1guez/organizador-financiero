import type { CSSProperties } from 'react';
import { cx } from './cx';
import './Skeleton.css';

export interface SkeletonProps {
  /** Ancho CSS (`'40%'`, `'8rem'`). Por defecto 100 %. */
  width?: string;
  /** Alto CSS. Por defecto, una línea de texto. */
  height?: string;
  className?: string;
}

/** Bloque de reserva mientras carga un dato. Decorativo: anúncialo con `LoadingBlock`. */
export function Skeleton({ width, height, className }: SkeletonProps) {
  const style: CSSProperties = {};
  if (width !== undefined) style.width = width;
  if (height !== undefined) style.height = height;
  return <span className={cx('ui-skeleton', className)} style={style} aria-hidden="true" />;
}

export interface LoadingBlockProps {
  /** Qué se está cargando, para lectores de pantalla. Por defecto «Cargando…». */
  label?: string;
  /**
   * Forma de la reserva: `ledger` (filas de lista), `stats` (fila de cifras),
   * `text` (párrafo) o `page` (cabecera + cifras + filas).
   */
  shape?: 'ledger' | 'stats' | 'text' | 'page';
  /** Número de filas o líneas. Por defecto 5. */
  rows?: number;
  className?: string;
}

const ROW_WIDTHS = ['46%', '62%', '38%', '54%', '70%', '42%'] as const;

function LedgerRows({ rows }: { rows: number }) {
  return (
    <div className="ui-skeleton-ledger">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="ui-skeleton-ledger__row">
          <Skeleton width="1.25rem" height="1.25rem" />
          <Skeleton width={ROW_WIDTHS[index % ROW_WIDTHS.length]} />
          <Skeleton width="5.5rem" className="ui-skeleton-ledger__amount" />
        </div>
      ))}
    </div>
  );
}

function StatsRow() {
  return (
    <div className="ui-skeleton-stats">
      {[0, 1, 2].map((index) => (
        <div key={index} className="ui-skeleton-stats__item">
          <Skeleton width="5rem" height="0.6875rem" />
          <Skeleton width="8.5rem" height="1.75rem" />
        </div>
      ))}
    </div>
  );
}

/**
 * Estado de carga de una sección mientras un hook devuelve `undefined`.
 * Reserva el espacio con la forma del contenido final para que no salte.
 */
export function LoadingBlock({
  label = 'Cargando…',
  shape = 'ledger',
  rows = 5,
  className,
}: LoadingBlockProps) {
  return (
    <div className={cx('ui-loading', className)} role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      {shape === 'page' && (
        <>
          <div className="ui-skeleton-heading">
            <Skeleton width="14rem" height="2.25rem" />
            <Skeleton width="20rem" />
          </div>
          <StatsRow />
          <LedgerRows rows={rows} />
        </>
      )}
      {shape === 'stats' && <StatsRow />}
      {shape === 'ledger' && <LedgerRows rows={rows} />}
      {shape === 'text' && (
        <div className="ui-skeleton-text">
          {Array.from({ length: rows }, (_, index) => (
            <Skeleton key={index} width={index === rows - 1 ? '60%' : '100%'} />
          ))}
        </div>
      )}
    </div>
  );
}
