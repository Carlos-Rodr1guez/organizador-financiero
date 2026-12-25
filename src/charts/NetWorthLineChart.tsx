import type { ReactNode } from 'react';
import { LineChart as LineIcon } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import type { CurrencyCode, Minor } from '@/domain/types';
import { Money, Table, useChartTheme, useFormat, type TableColumn } from '@/ui';
import { ChartFrame, type ChartEmpty } from './ChartFrame';
import { ChartTooltip } from './ChartTooltip';
import { moneyFormatters } from './format';

export interface NetWorthDatum {
  key: string;
  /** Rótulo corto para el eje. */
  label: string;
  /** Rótulo completo para tabla y tooltip. */
  fullLabel: string;
  assets: Minor;
  liabilities: Minor;
  net: Minor;
}

export interface NetWorthLineChartProps {
  points: readonly NetWorthDatum[];
  currency?: CurrencyCode;
  label?: string;
  summary?: ReactNode;
  empty?: ChartEmpty;
  height?: number;
  tableDefaultOpen?: boolean;
}

/** Alto en escritorio cuando el gráfico ocupa una fila ancha (si no se fija `height`). */
const WIDE_HEIGHT = 320;

const DEFAULT_EMPTY: ChartEmpty = {
  icon: LineIcon,
  title: 'Aún no hay patrimonio que mostrar',
  description: 'Crea una cuenta con su saldo inicial para seguir cómo evoluciona.',
};

/** Con pocos puntos se marcan todos; con muchos, solo el que se señala. */
const MARKERS_UP_TO = 13;

/** Línea del patrimonio neto al cierre de cada intervalo. Una sola serie: sin leyenda. */
export function NetWorthLineChart({
  points,
  currency,
  label = 'Evolución del patrimonio neto',
  summary,
  empty = DEFAULT_EMPTY,
  height,
  tableDefaultOpen,
}: NetWorthLineChartProps) {
  const chart = useChartTheme();
  const format = useFormat();
  const resolvedCurrency = currency ?? format.baseCurrency;
  const money = moneyFormatters(resolvedCurrency, format.locale);
  const crossesZero = points.some((point) => point.net < 0) && points.some((point) => point.net > 0);

  const columns: TableColumn<NetWorthDatum>[] = [
    { id: 'date', header: 'Al cierre de', cell: (row) => row.fullLabel, rowHeader: true },
    {
      id: 'assets',
      header: 'Activos',
      numeric: true,
      hideOnMobile: true,
      cell: (row) => <Money amount={row.assets} currency={resolvedCurrency} />,
    },
    {
      id: 'liabilities',
      header: 'Pasivos',
      numeric: true,
      hideOnMobile: true,
      cell: (row) => <Money amount={row.liabilities} currency={resolvedCurrency} />,
    },
    {
      id: 'net',
      header: 'Patrimonio neto',
      numeric: true,
      cell: (row) => <Money amount={row.net} currency={resolvedCurrency} tone="auto" strong />,
    },
  ];

  return (
    <ChartFrame
      label={label}
      summary={summary}
      isEmpty={points.length === 0}
      empty={empty}
      height={height ?? 280}
      wideHeight={height ?? WIDE_HEIGHT}
      tableDefaultOpen={tableDefaultOpen}
      table={
        <Table
          caption={`${label}: datos`}
          columns={columns}
          rows={points}
          rowKey={(row) => row.key}
          dense
        />
      }
    >
      <LineChart data={[...points]} margin={{ top: 8, right: 40, bottom: 0, left: 0 }}>
        <CartesianGrid {...chart.grid} />
        <XAxis dataKey="label" {...chart.axis} minTickGap={16} />
        <YAxis {...chart.axis} width="auto" tickFormatter={money.axis} domain={['auto', 'auto']} />
        {crossesZero && <ReferenceLine y={0} stroke={chart.colors.muted} strokeWidth={1} />}
        <Tooltip
          cursor={{ stroke: chart.colors.muted, strokeWidth: 1 }}
          isAnimationActive={false}
          content={(props) => <ChartTooltip {...props} formatValue={money.tooltip} />}
        />
        <Line
          type="linear"
          dataKey="net"
          name="Patrimonio neto"
          stroke={chart.colors.accent}
          {...chart.line}
          dot={
            points.length <= MARKERS_UP_TO
              ? { r: 4, fill: chart.colors.accent, stroke: chart.colors.raised, strokeWidth: 2 }
              : false
          }
          activeDot={{ r: 5, fill: chart.colors.accent, stroke: chart.colors.raised, strokeWidth: 2 }}
        />
      </LineChart>
    </ChartFrame>
  );
}
