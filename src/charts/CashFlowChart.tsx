import type { ReactNode } from 'react';
import { TrendingUp } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import type { CurrencyCode, Minor } from '@/domain/types';
import { Money, Table, useChartTheme, useFormat, type TableColumn } from '@/ui';
import { ChartFrame, type ChartEmpty } from './ChartFrame';
import { ChartTooltip } from './ChartTooltip';
import { moneyFormatters } from './format';

export interface CashFlowDatum {
  key: string;
  label: string;
  fullLabel: string;
  inflow: Minor;
  outflow: Minor;
  net: Minor;
  cumulative: Minor;
}

export interface CashFlowChartProps {
  points: readonly CashFlowDatum[];
  /** Totales del periodo (del servicio) para el pie de la tabla. */
  totals?: { inflow: Minor; outflow: Minor; net: Minor };
  currency?: CurrencyCode;
  label?: string;
  /** Rótulo de la primera columna de la tabla («Semana», «Mes»…). */
  periodHeader?: string;
  summary?: ReactNode;
  empty?: ChartEmpty;
  height?: number;
  tableDefaultOpen?: boolean;
}

/** Alto en escritorio cuando el gráfico ocupa una fila ancha (si no se fija `height`). */
const WIDE_HEIGHT = 320;

const DEFAULT_EMPTY: ChartEmpty = {
  icon: TrendingUp,
  title: 'Sin entradas ni salidas en este periodo',
  description: 'El flujo de caja aparece cuando hay movimientos en las cuentas elegidas.',
};

/**
 * Flujo de caja acumulado: cuánto dinero neto ha entrado (o salido) desde el
 * inicio del periodo. Área de una sola serie con la línea del cero marcada.
 */
export function CashFlowChart({
  points,
  totals,
  currency,
  label = 'Flujo de caja acumulado',
  periodHeader = 'Periodo',
  summary,
  empty = DEFAULT_EMPTY,
  height,
  tableDefaultOpen,
}: CashFlowChartProps) {
  const chart = useChartTheme();
  const format = useFormat();
  const resolvedCurrency = currency ?? format.baseCurrency;
  const money = moneyFormatters(resolvedCurrency, format.locale);
  const isEmpty = points.length === 0 || points.every((point) => point.inflow === 0 && point.outflow === 0);

  const columns: TableColumn<CashFlowDatum>[] = [
    {
      id: 'period',
      header: periodHeader,
      cell: (row) => row.fullLabel,
      rowHeader: true,
      footer: totals ? 'Total del periodo' : undefined,
    },
    {
      id: 'inflow',
      header: 'Entradas',
      numeric: true,
      hideOnMobile: true,
      cell: (row) => <Money amount={row.inflow} currency={resolvedCurrency} />,
      footer: totals ? <Money amount={totals.inflow} currency={resolvedCurrency} strong /> : undefined,
    },
    {
      id: 'outflow',
      header: 'Salidas',
      numeric: true,
      hideOnMobile: true,
      cell: (row) => <Money amount={row.outflow} currency={resolvedCurrency} />,
      footer: totals ? <Money amount={totals.outflow} currency={resolvedCurrency} strong /> : undefined,
    },
    {
      id: 'net',
      header: 'Neto',
      numeric: true,
      cell: (row) => (
        <Money amount={row.net} currency={resolvedCurrency} tone="auto" signDisplay="exceptZero" />
      ),
      footer: totals ? (
        <Money amount={totals.net} currency={resolvedCurrency} tone="auto" signDisplay="exceptZero" strong />
      ) : undefined,
    },
    {
      id: 'cumulative',
      header: 'Acumulado',
      numeric: true,
      cell: (row) => (
        <Money amount={row.cumulative} currency={resolvedCurrency} tone="auto" signDisplay="exceptZero" />
      ),
      footer: totals ? '' : undefined,
    },
  ];

  return (
    <ChartFrame
      label={label}
      summary={summary}
      isEmpty={isEmpty}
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
      <AreaChart data={[...points]} margin={{ top: 8, right: 40, bottom: 0, left: 0 }}>
        <CartesianGrid {...chart.grid} />
        <XAxis dataKey="label" {...chart.axis} minTickGap={16} />
        <YAxis {...chart.axis} width="auto" tickFormatter={money.axis} />
        <ReferenceLine y={0} stroke={chart.colors.muted} strokeWidth={1} />
        <Tooltip
          cursor={{ stroke: chart.colors.muted, strokeWidth: 1 }}
          isAnimationActive={false}
          content={(props) => <ChartTooltip {...props} formatValue={money.tooltip} />}
        />
        <Area
          type="linear"
          dataKey="cumulative"
          name="Acumulado"
          stroke={chart.colors.accent}
          fill={chart.colors.accent}
          fillOpacity={0.12}
          {...chart.line}
          activeDot={{ r: 5, fill: chart.colors.accent, stroke: chart.colors.raised, strokeWidth: 2 }}
        />
      </AreaChart>
    </ChartFrame>
  );
}
