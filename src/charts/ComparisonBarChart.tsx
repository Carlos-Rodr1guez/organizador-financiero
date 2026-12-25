import type { ReactNode } from 'react';
import { GitCompareArrows } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import type { CurrencyCode, Minor } from '@/domain/types';
import { useChartTheme, useFormat } from '@/ui';
import { ChartFrame, ChartLegend, type ChartEmpty } from './ChartFrame';
import { ChartTooltip } from './ChartTooltip';
import { moneyFormatters, truncateLabel } from './format';

export interface ComparisonDatum {
  key: string;
  name: string;
  current: Minor;
  previous: Minor;
}

export interface ComparisonBarChartProps {
  /** En el orden en que deben leerse (p. ej. por mayor variación). */
  data: readonly ComparisonDatum[];
  /** Nombre de cada serie en leyenda y tooltip. */
  currentLabel: string;
  previousLabel: string;
  currency?: CurrencyCode;
  label?: string;
  summary?: ReactNode;
  empty?: ChartEmpty;
  /** Máximo de filas dibujadas. Por defecto 8. */
  max?: number;
  /** Tabla con los mismos datos (la página suele aportar la suya, con variaciones). */
  table?: ReactNode;
}

const DEFAULT_EMPTY: ChartEmpty = {
  icon: GitCompareArrows,
  title: 'No hay gastos que comparar',
  description: 'Ninguno de los dos periodos tiene gastos con los filtros actuales.',
};

/**
 * Barras comparativas: periodo actual (acento) frente al anterior (gris), por
 * categoría. El gris es deliberado: el anterior es contexto, no protagonista.
 */
export function ComparisonBarChart({
  data,
  currentLabel,
  previousLabel,
  currency,
  label = 'Comparación de gasto por categoría',
  summary,
  empty = DEFAULT_EMPTY,
  max = 8,
  table,
}: ComparisonBarChartProps) {
  const chart = useChartTheme();
  const format = useFormat();
  const money = moneyFormatters(currency ?? format.baseCurrency, format.locale);
  const rows = data.slice(0, max).map((datum) => ({
    ...datum,
    label: truncateLabel(datum.name),
    fullLabel: datum.name,
  }));
  const hidden = data.length - rows.length;
  const corner = chart.bar.radius[0];
  const previousColor = chart.colors.faint;

  return (
    <ChartFrame
      label={label}
      summary={
        <>
          {summary}
          {hidden > 0 && (
            <>
              {summary ? ' ' : ''}
              Se dibujan las {rows.length} categorías que más cambian; todas están en la tabla.
            </>
          )}
        </>
      }
      isEmpty={data.length === 0}
      empty={empty}
      height={Math.max(140, rows.length * 48 + 36)}
      legend={
        <ChartLegend
          items={[
            { label: currentLabel, color: chart.colors.accent },
            { label: previousLabel, color: previousColor },
          ]}
        />
      }
      table={table}
      tableDefaultOpen
    >
      <BarChart
        data={rows}
        layout="vertical"
        margin={{ top: 0, right: 12, bottom: 0, left: 0 }}
        barGap={2}
        barCategoryGap="22%"
      >
        <CartesianGrid {...chart.grid} vertical horizontal={false} />
        <XAxis type="number" {...chart.axis} tickFormatter={money.axis} minTickGap={16} />
        <YAxis
          type="category"
          dataKey="label"
          {...chart.axis}
          tick={{ ...chart.axis.tick, fontFamily: chart.fontFamily }}
          width="auto"
          interval={0}
        />
        <Tooltip
          cursor={chart.tooltip.cursor}
          isAnimationActive={false}
          content={(props) => <ChartTooltip {...props} formatValue={money.tooltip} />}
        />
        <Bar
          dataKey="current"
          name={currentLabel}
          fill={chart.colors.accent}
          {...chart.bar}
          radius={[0, corner, corner, 0]}
          maxBarSize={16}
        />
        <Bar
          dataKey="previous"
          name={previousLabel}
          fill={previousColor}
          {...chart.bar}
          radius={[0, corner, corner, 0]}
          maxBarSize={16}
        />
      </BarChart>
    </ChartFrame>
  );
}
