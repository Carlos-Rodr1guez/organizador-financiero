import { Fragment } from 'react';

/** Subconjunto de lo que Recharts entrega al contenido de un tooltip. */
export interface ChartTooltipProps {
  active?: boolean;
  label?: unknown;
  payload?: ReadonlyArray<{
    name?: unknown;
    value?: unknown;
    color?: string | undefined;
    payload?: unknown;
  }>;
  /** Formatea el valor crudo de cada serie. */
  formatValue: (value: unknown) => string;
  /** Clave del dato con el rótulo completo (por defecto `fullLabel`). */
  labelKey?: string;
  /** Color de la muestra por nombre de serie, si no vale el de Recharts (p. ej. tramas). */
  colors?: Readonly<Record<string, string>>;
}

function readLabel(datum: unknown, key: string): string | null {
  if (typeof datum !== 'object' || datum === null) return null;
  const value = (datum as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : null;
}

/** Tooltip común: rótulo del punto y una fila por serie, cifras tabulares a la derecha. */
export function ChartTooltip({
  active,
  label,
  payload,
  formatValue,
  labelKey = 'fullLabel',
  colors,
}: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const title = readLabel(payload[0]?.payload, labelKey) ?? (label === undefined ? '' : String(label));
  return (
    <div className="chart-tooltip">
      {title && <p className="chart-tooltip__label">{title}</p>}
      <dl className="chart-tooltip__rows">
        {payload.map((entry, index) => {
          const name = entry.name === undefined ? '' : String(entry.name);
          return (
            <Fragment key={`${name}-${index}`}>
              <span
                className="chart-tooltip__key"
                style={{ color: colors?.[name] ?? entry.color }}
                aria-hidden="true"
              />
              <dt className="chart-tooltip__name">{name}</dt>
              <dd className="chart-tooltip__value">{formatValue(entry.value)}</dd>
            </Fragment>
          );
        })}
      </dl>
    </div>
  );
}
