import type { ReactNode } from 'react';
import { PieChart as PieIcon } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Pie, PieChart, Tooltip, XAxis, YAxis } from 'recharts';
import type { CurrencyCode, Minor } from '@/domain/types';
import { Money, Table, seriesColor, useChartTheme, useFormat, type TableColumn } from '@/ui';
import { ChartFrame, type ChartEmpty } from './ChartFrame';
import { ChartTooltip } from './ChartTooltip';
import { formatPct, moneyFormatters, truncateLabel } from './format';

export interface CategoryDatum {
  /** Clave estable (id de categoría, o un literal para «sin categoría»). */
  key: string;
  name: string;
  /** Color propio de la categoría (hex). */
  color: string;
  amount: Minor;
  /** Porcentaje del total, ya calculado por el servicio. */
  pct: number;
}

interface CategoryChartProps {
  /** De mayor a menor importe. */
  data: readonly CategoryDatum[];
  currency?: CurrencyCode;
  label?: string;
  summary?: ReactNode;
  empty?: ChartEmpty;
  /** Tabla alternativa propia (p. ej. una lista con enlaces). Si se omite se genera una. */
  table?: ReactNode;
  /** `false` omite la tabla (cuando la página ya muestra la lista al lado). */
  withTable?: boolean;
}

const DEFAULT_EMPTY: ChartEmpty = {
  icon: PieIcon,
  title: 'Sin importes por categoría en este periodo',
  description: 'Asigna categorías a tus movimientos para ver en qué se va el dinero.',
};

/** Máximo de porciones con color propio en el anillo; el resto se pinta atenuado. */
const DONUT_COLORED = 7;
/** Máximo de barras: más filas dejan de leerse; el resto queda en la tabla. */
const BARS_MAX = 12;

interface ChartRow extends CategoryDatum {
  label: string;
  fullLabel: string;
  /** Solo en el anillo: Recharts pinta cada porción con el `fill` de su dato. */
  fill?: string;
}

function useCategoryChart(props: CategoryChartProps, limit: number | null, mutedAfter: number | null) {
  // `mutedAfter === null` = barras de una sola tinta (sin color por categoría).
  const chart = useChartTheme();
  const format = useFormat();
  const currency = props.currency ?? format.baseCurrency;
  const money = moneyFormatters(currency, format.locale);
  const visible = limit === null ? props.data : props.data.slice(0, limit);
  const rows: ChartRow[] = visible.map((datum, index) => ({
    ...datum,
    label: truncateLabel(datum.name),
    fullLabel: `${datum.name} · ${formatPct(datum.pct, format.locale)}`,
    ...(mutedAfter === null
      ? {}
      : { fill: index >= mutedAfter ? chart.colors.faint : seriesColor(datum.color, chart) }),
  }));

  const columns: TableColumn<CategoryDatum>[] = [
    { id: 'name', header: 'Categoría', cell: (row) => row.name, rowHeader: true },
    {
      id: 'amount',
      header: 'Importe',
      numeric: true,
      cell: (row) => <Money amount={row.amount} currency={currency} />,
    },
    {
      id: 'pct',
      header: '% del total',
      numeric: true,
      cell: (row) => formatPct(row.pct, format.locale),
    },
  ];
  const table =
    props.withTable === false
      ? undefined
      : (props.table ?? (
          <Table
            caption={`${props.label ?? 'Importe por categoría'}: datos`}
            columns={columns}
            rows={props.data}
            rowKey={(row) => row.key}
            dense
          />
        ));

  return { chart, money, rows, table, hidden: props.data.length - visible.length };
}

/**
 * Barras horizontales por categoría, de mayor a menor. Es la forma preferida
 * para comparar importes: una sola tinta, longitud = importe.
 */
export function CategoryBarChart(props: CategoryChartProps) {
  const { chart, money, rows, table, hidden } = useCategoryChart(props, BARS_MAX, null);
  const label = props.label ?? 'Importe por categoría';
  const corner = chart.bar.radius[0];

  return (
    <ChartFrame
      label={label}
      summary={
        <>
          {props.summary}
          {hidden > 0 && (
            <>
              {props.summary ? ' ' : ''}
              Se dibujan las {BARS_MAX} categorías con más importe; las {hidden} restantes están en la
              lista.
            </>
          )}
        </>
      }
      isEmpty={props.data.length === 0}
      empty={props.empty ?? DEFAULT_EMPTY}
      height={Math.max(120, rows.length * 34 + 36)}
      table={table}
    >
      <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 12, bottom: 0, left: 0 }}>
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
          content={(tooltipProps) => <ChartTooltip {...tooltipProps} formatValue={money.tooltip} />}
        />
        <Bar
          dataKey="amount"
          name="Importe"
          fill={chart.colors.accent}
          {...chart.bar}
          radius={[0, corner, corner, 0]}
          maxBarSize={22}
        />
      </BarChart>
    </ChartFrame>
  );
}

/**
 * Anillo de reparto por categoría, con el color propio de cada una. Las
 * porciones más pequeñas (a partir de la octava) se pintan atenuadas, cada una
 * con su importe real. Va siempre junto a la lista con nombres y cifras.
 */
export function CategoryDonutChart(props: CategoryChartProps) {
  const { chart, money, rows, table } = useCategoryChart(props, null, DONUT_COLORED);
  const label = props.label ?? 'Reparto por categoría';
  const muted = rows.length - DONUT_COLORED;

  return (
    <ChartFrame
      label={label}
      summary={
        <>
          {props.summary}
          {muted > 0 && (
            <>
              {props.summary ? ' ' : ''}
              Las {muted} categorías más pequeñas van en gris; sus nombres e importes están en la lista.
            </>
          )}
        </>
      }
      isEmpty={props.data.length === 0}
      empty={props.empty ?? DEFAULT_EMPTY}
      height={260}
      table={table}
    >
      <PieChart>
        <Tooltip
          isAnimationActive={false}
          content={(tooltipProps) => <ChartTooltip {...tooltipProps} formatValue={money.tooltip} />}
        />
        <Pie
          data={rows}
          dataKey="amount"
          nameKey="name"
          startAngle={90}
          endAngle={-270}
          {...chart.pie}
        />
      </PieChart>
    </ChartFrame>
  );
}
