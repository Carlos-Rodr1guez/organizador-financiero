import { useId, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cx } from './cx';
import './Ledger.css';

// ── Ledger: lista de asientos (movimientos, cuentas, aportes…) ──────────────

export interface LedgerProps {
  /** Nombre accesible de la lista. */
  label?: string;
  /** Filas más compactas (listas largas en escritorio). */
  dense?: boolean;
  className?: string;
  /** Solo `<LedgerRow>`. */
  children: ReactNode;
}

/** Lista tipo libro mayor: filas separadas por reglas finas, cifras a la derecha. */
export function Ledger({ label, dense = false, className, children }: LedgerProps) {
  return (
    <ul className={cx('ui-ledger', dense && 'ui-ledger--dense', className)} aria-label={label}>
      {children}
    </ul>
  );
}

export interface LedgerGroupProps {
  /** Rótulo del grupo (una fecha, un tipo de cuenta…). */
  title: ReactNode;
  /** Cifra o texto a la derecha del rótulo (subtotal del día). */
  aside?: ReactNode;
  dense?: boolean;
  className?: string;
  /** Solo `<LedgerRow>`. */
  children: ReactNode;
}

/** Grupo de filas con rótulo y subtotal. Incluye su propia lista: no lo metas dentro de `<Ledger>`. */
export function LedgerGroup({ title, aside, dense = false, className, children }: LedgerGroupProps) {
  const titleId = useId();
  return (
    <section className={cx('ui-ledger-group', className)} aria-labelledby={titleId}>
      <header className="ui-ledger-group__head">
        <h3 className="ui-ledger-group__title" id={titleId}>
          {title}
        </h3>
        {aside !== undefined && aside !== null && <span className="ui-ledger-group__aside">{aside}</span>}
      </header>
      <ul className={cx('ui-ledger', dense && 'ui-ledger--dense')} aria-labelledby={titleId}>
        {children}
      </ul>
    </section>
  );
}

export interface LedgerRowProps {
  /** Marca inicial: icono de categoría, punto de color… */
  leading?: ReactNode;
  /** Texto principal. */
  title: ReactNode;
  /** Línea secundaria (categoría · cuenta · nota). */
  meta?: ReactNode;
  /** Cifra principal, alineada a la derecha (normalmente `<Money>`). */
  amount?: ReactNode;
  /** Texto bajo la cifra (saldo resultante, moneda original…). */
  amountMeta?: ReactNode;
  /** Hace la fila pulsable (abre el detalle o la edición). */
  onClick?: () => void;
  /** Convierte la fila en enlace de navegación. Tiene prioridad sobre `onClick`. */
  to?: string;
  /** Controles propios de la fila (un `Menu`, un `IconButton`); quedan fuera del área pulsable. */
  actions?: ReactNode;
  /** Fila atenuada (archivada, cerrada). */
  muted?: boolean;
  /** Fila resaltada (seleccionada). */
  selected?: boolean;
  className?: string;
}

/** Una fila del libro: marca · texto · cifra · acciones. */
export function LedgerRow({
  leading,
  title,
  meta,
  amount,
  amountMeta,
  onClick,
  to,
  actions,
  muted = false,
  selected = false,
  className,
}: LedgerRowProps) {
  const content = (
    <>
      {leading && <span className="ui-ledger__leading">{leading}</span>}
      <span className="ui-ledger__text">
        <span className="ui-ledger__title">{title}</span>
        {meta && <span className="ui-ledger__meta">{meta}</span>}
      </span>
      {(amount !== undefined || amountMeta !== undefined) && (
        <span className="ui-ledger__figures">
          {amount !== undefined && <span className="ui-ledger__amount">{amount}</span>}
          {amountMeta !== undefined && <span className="ui-ledger__amount-meta">{amountMeta}</span>}
        </span>
      )}
    </>
  );

  return (
    <li
      className={cx(
        'ui-ledger__row',
        muted && 'ui-ledger__row--muted',
        selected && 'ui-ledger__row--selected',
        className,
      )}
    >
      {to !== undefined ? (
        <Link to={to} className="ui-ledger__main ui-ledger__main--interactive">
          {content}
        </Link>
      ) : onClick ? (
        <button type="button" className="ui-ledger__main ui-ledger__main--interactive" onClick={onClick}>
          {content}
        </button>
      ) : (
        <div className="ui-ledger__main">{content}</div>
      )}
      {actions && <div className="ui-ledger__actions">{actions}</div>}
    </li>
  );
}

export interface LedgerTotalProps {
  label: ReactNode;
  /** Cifra total (normalmente `<Money strong>`). */
  amount: ReactNode;
  /** `final` usa la doble regla contable; `subtotal`, una regla de tinta. */
  kind?: 'final' | 'subtotal';
  className?: string;
}

/** Fila de total al pie de un `Ledger`. */
export function LedgerTotal({ label, amount, kind = 'final', className }: LedgerTotalProps) {
  return (
    <div className={cx('ui-ledger-total', `ui-ledger-total--${kind}`, className)}>
      <span className="ui-ledger-total__label">{label}</span>
      <span className="ui-ledger-total__amount">{amount}</span>
    </div>
  );
}

// ── Table: datos tabulares con varias columnas de cifras ────────────────────

export interface TableColumn<Row> {
  /** Identificador estable de la columna. */
  id: string;
  /** Rótulo de la cabecera. */
  header: ReactNode;
  /** Contenido de la celda. */
  cell: (row: Row, index: number) => ReactNode;
  /** Columna de cifras: monoespaciada tabular y alineada a la derecha. */
  numeric?: boolean;
  /** Alineación para columnas no numéricas. */
  align?: 'start' | 'end';
  /** Ancho CSS de la columna (p. ej. `8rem`, `30%`). */
  width?: string;
  /** Oculta la columna por debajo de 640px. */
  hideOnMobile?: boolean;
  /** Celda del pie (totales). Si alguna columna la define se pinta el pie con doble regla. */
  footer?: ReactNode;
  /** Marca esta columna como cabecera de fila (`<th scope="row">`). */
  rowHeader?: boolean;
}

export interface TableProps<Row> {
  /** Título de la tabla para lectores de pantalla (y visible si `captionVisible`). */
  caption: string;
  captionVisible?: boolean;
  columns: ReadonlyArray<TableColumn<Row>>;
  rows: readonly Row[];
  rowKey: (row: Row, index: number) => string;
  /** Hace las filas pulsables (también con Intro y Espacio). */
  onRowClick?: (row: Row) => void;
  dense?: boolean;
  className?: string;
}

/**
 * Tabla de libro mayor para comparar varias cifras por fila (presupuesto /
 * gastado / restante, cuadro de amortización). Se desplaza en horizontal si no
 * cabe. Para listas de una sola cifra usa `Ledger`.
 */
export function Table<Row>({
  caption,
  captionVisible = false,
  columns,
  rows,
  rowKey,
  onRowClick,
  dense = false,
  className,
}: TableProps<Row>) {
  const hasFooter = columns.some((column) => column.footer !== undefined);
  const cellClass = (column: TableColumn<Row>) =>
    cx(
      column.numeric && 'ui-table__cell--numeric',
      !column.numeric && column.align === 'end' && 'ui-table__cell--end',
      column.hideOnMobile && 'ui-table__cell--hide-mobile',
    );

  const onRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, row: Row) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onRowClick?.(row);
    }
  };

  return (
    <div className={cx('ui-table-wrap', className)}>
      <table className={cx('ui-table', dense && 'ui-table--dense')}>
        <caption className={captionVisible ? 'ui-table__caption' : 'sr-only'}>{caption}</caption>
        <colgroup>
          {columns.map((column) => (
            <col
              key={column.id}
              className={column.hideOnMobile ? 'ui-table__cell--hide-mobile' : undefined}
              style={column.width ? { width: column.width } : undefined}
            />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.id} scope="col" className={cellClass(column)}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={rowKey(row, index)}
              className={onRowClick ? 'ui-table__row--interactive' : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onKeyDown={onRowClick ? (event) => onRowKeyDown(event, row) : undefined}
            >
              {columns.map((column) =>
                column.rowHeader ? (
                  <th key={column.id} scope="row" className={cellClass(column)}>
                    {column.cell(row, index)}
                  </th>
                ) : (
                  <td key={column.id} className={cellClass(column)}>
                    {column.cell(row, index)}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
        {hasFooter && (
          <tfoot>
            <tr>
              {columns.map((column) => (
                <td key={column.id} className={cellClass(column)}>
                  {column.footer}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
