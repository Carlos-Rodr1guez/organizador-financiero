import { useId, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ResponsiveContainer } from 'recharts';
import { Button, EmptyState, ErrorBoundary } from '@/ui';
import './charts.css';

export interface ChartEmpty {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  icon?: LucideIcon;
}

export interface ChartFrameProps {
  /** Qué muestra el gráfico; es su nombre accesible. */
  label: string;
  /**
   * Resumen en una frase de lo que se ve (visible bajo el gráfico): quien no
   * pueda leer el gráfico se queda con la conclusión.
   */
  summary?: ReactNode;
  /** Sin datos: se muestra `empty` en lugar del gráfico y de la tabla. */
  isEmpty: boolean;
  empty: ChartEmpty;
  /** Alto del gráfico en píxeles. */
  height?: number;
  /** Leyenda propia (`<ChartLegend>`), sobre el gráfico. */
  legend?: ReactNode;
  /** Los mismos datos en una `<Table>`; se despliega con un botón y se imprime siempre. */
  table?: ReactNode;
  /** Muestra la tabla abierta de entrada. */
  tableDefaultOpen?: boolean;
  /** El gráfico de Recharts (sin `ResponsiveContainer`: lo pone el marco). */
  children: ReactNode;
}

/**
 * Marco común de los gráficos: nombre accesible, leyenda, estado vacío,
 * resumen en texto y tabla alternativa con los mismos datos. Aísla los fallos
 * de Recharts para que un gráfico roto no tumbe la página.
 */
export function ChartFrame({
  label,
  summary,
  isEmpty,
  empty,
  height = 280,
  legend,
  table,
  tableDefaultOpen = false,
  children,
}: ChartFrameProps) {
  const [tableOpen, setTableOpen] = useState(tableDefaultOpen);
  const tableId = useId();

  if (isEmpty) {
    return (
      <EmptyState
        size="sm"
        headingLevel={3}
        icon={empty.icon}
        title={empty.title}
        description={empty.description}
        action={empty.action}
      />
    );
  }

  const ToggleIcon = tableOpen ? ChevronDown : ChevronRight;

  return (
    <figure className="chart-frame">
      {legend}
      <div className="chart-frame__plot" role="img" aria-label={label} style={{ height }}>
        <ErrorBoundary
          fallback={
            <p className="chart-frame__failed muted text-sm">
              No se pudo dibujar este gráfico. Los datos siguen disponibles en la tabla.
            </p>
          }
        >
          <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
            {children}
          </ResponsiveContainer>
        </ErrorBoundary>
      </div>
      {summary && <figcaption className="chart-frame__summary">{summary}</figcaption>}
      {table && (
        <div className="chart-frame__data">
          <Button
            variant="ghost"
            size="sm"
            className="chart-frame__toggle"
            aria-expanded={tableOpen}
            aria-controls={tableId}
            iconLeft={<ToggleIcon aria-hidden="true" />}
            onClick={() => setTableOpen((open) => !open)}
          >
            {tableOpen ? 'Ocultar tabla de datos' : 'Ver tabla de datos'}
          </Button>
          <div id={tableId} className="chart-frame__table" data-open={tableOpen}>
            {table}
          </div>
        </div>
      )}
    </figure>
  );
}

export interface ChartLegendItem {
  label: string;
  color: string;
  /** Dibuja la muestra con trama diagonal (misma codificación que la serie). */
  hatched?: boolean;
  /** Muestra como línea en lugar de cuadro. */
  line?: boolean;
}

/** Leyenda en HTML: texto en tinta, la muestra de color solo identifica. */
export function ChartLegend({ items }: { items: readonly ChartLegendItem[] }) {
  return (
    <ul className="chart-legend" aria-label="Leyenda">
      {items.map((item) => (
        <li key={item.label} className="chart-legend__item">
          <span
            className="chart-legend__swatch"
            data-hatched={item.hatched || undefined}
            data-line={item.line || undefined}
            style={{ color: item.color }}
            aria-hidden="true"
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
