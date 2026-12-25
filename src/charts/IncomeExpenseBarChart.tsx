import { useId, type ReactNode } from 'react';
import { BarChart3 } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import type { CurrencyCode, Minor } from '@/domain/types';
import { Money, Table, useChartTheme, useFormat, type TableColumn } from '@/ui';
import { ChartFrame, ChartLegend, type ChartEmpty } from './ChartFrame';
import { ChartTooltip } from './ChartTooltip';
import { moneyFormatters } from './format';

export interface IncomeExpensePoint {
  /** Clave estable (p. ej. el mes `YYYY-MM`). */
  key: string;
  /** Rótulo corto para el eje. */
  label: string;
  /** Rótulo completo para tabla y tooltip. */
  fullLabel: string;
  income: Minor;
  expense: Minor;
  net: Minor;
}

export interface IncomeExpenseBarChartProps {
  points: readonly IncomeExpensePoint[];
  /** Moneda de los importes; por defecto, la base. */
  currency?: CurrencyCode;
  /** Nombre accesible del gráfico. */
  label?: string;
  /** Rótulo de la primera columna de la tabla («Mes»). */
  periodHeader?: string;
  summary?: ReactNode;
  empty?: ChartEmpty;
  height?: number;
  tableDefaultOpen?: boolean;
}

/** Alto en escritorio cuando el gráfico ocupa una fila ancha (si no se fija `height`). */
const WIDE_HEIGHT = 320;

const DEFAULT_EMPTY: ChartEmpty = {
  icon: BarChart3,
  title: 'Sin ingresos ni gastos en este periodo',
  description: 'Cuando registres movimientos aquí verás cada mes comparado.',
};

const INCOME = 'Ingresos';
const EXPENSE = 'Gastos';

/**
 * Barras agrupadas de ingresos y gastos por periodo. Los gastos llevan además
 * una trama diagonal: el verde y el rojo coral se parecen para quien no
 * distingue rojo de verde, así que la serie nunca depende solo del color.
 */
export function IncomeExpenseBarChart({
  points,
  currency,
  label = 'Ingresos y gastos por mes',
  periodHeader = 'Mes',
  summary,
  empty = DEFAULT_EMPTY,
  height,
  tableDefaultOpen,
}: IncomeExpenseBarChartProps) {
  const chart = useChartTheme();
  const format = useFormat();
  const resolvedCurrency = currency ?? format.baseCurrency;
  const money = moneyFormatters(resolvedCurrency, format.locale);
  const patternId = `hatch-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const isEmpty = points.length === 0 || points.every((point) => point.income === 0 && point.expense === 0);

  const columns: TableColumn<IncomeExpensePoint>[] = [
    { id: 'period', header: periodHeader, cell: (row) => row.fullLabel, rowHeader: true },
    {
      id: 'income',
      header: INCOME,
      numeric: true,
      cell: (row) => <Money amount={row.income} currency={resolvedCurrency} />,
    },
    {
      id: 'expense',
      header: EXPENSE,
      numeric: true,
      cell: (row) => <Money amount={row.expense} currency={resolvedCurrency} />,
    },
    {
      id: 'net',
      header: 'Neto',
      numeric: true,
      cell: (row) => (
        <Money amount={row.net} currency={resolvedCurrency} tone="auto" signDisplay="exceptZero" />
      ),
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
      legend={
        <ChartLegend
          items={[
            { label: INCOME, color: chart.colors.positive },
            { label: EXPENSE, color: chart.colors.negative, hatched: true },
          ]}
        />
      }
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
      <BarChart data={[...points]} margin={{ top: 8, right: 28, bottom: 0, left: 0 }} barGap={2}>
        <defs>
          <pattern
            id={patternId}
            width={5}
            height={5}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width={5} height={5} fill={chart.colors.negative} fillOpacity={0.28} />
            <rect width={2} height={5} fill={chart.colors.negative} />
          </pattern>
        </defs>
        <CartesianGrid {...chart.grid} />
        <XAxis dataKey="label" {...chart.axis} minTickGap={12} />
        <YAxis {...chart.axis} width="auto" tickFormatter={money.axis} />
        <Tooltip
          cursor={chart.tooltip.cursor}
          isAnimationActive={false}
          content={(props) => (
            <ChartTooltip
              {...props}
              formatValue={money.tooltip}
              colors={{ [EXPENSE]: chart.colors.negative }}
            />
          )}
        />
        <Bar dataKey="income" name={INCOME} fill={chart.colors.positive} {...chart.bar} />
        <Bar
          dataKey="expense"
          name={EXPENSE}
          fill={`url(#${patternId})`}
          stroke={chart.colors.negative}
          strokeWidth={1}
          {...chart.bar}
        />
      </BarChart>
    </ChartFrame>
  );
}
