/**
 * Gráficos reutilizables (Recharts sobre `useChartTheme`). Cada uno incluye su
 * estado vacío, un resumen en texto y la tabla alternativa con los mismos
 * datos. Reciben los importes YA calculados por los servicios (enteros en
 * unidad mínima) y no hacen cuentas: solo dibujan y rotulan.
 */
export { ChartFrame, ChartLegend } from './ChartFrame';
export type { ChartEmpty, ChartFrameProps, ChartLegendItem } from './ChartFrame';
export { ChartTooltip } from './ChartTooltip';
export type { ChartTooltipProps } from './ChartTooltip';
export { IncomeExpenseBarChart } from './IncomeExpenseBarChart';
export type { IncomeExpenseBarChartProps, IncomeExpensePoint } from './IncomeExpenseBarChart';
export { CategoryBarChart, CategoryDonutChart } from './CategoryCharts';
export type { CategoryDatum } from './CategoryCharts';
export { NetWorthLineChart } from './NetWorthLineChart';
export type { NetWorthDatum, NetWorthLineChartProps } from './NetWorthLineChart';
export { CashFlowChart } from './CashFlowChart';
export type { CashFlowChartProps, CashFlowDatum } from './CashFlowChart';
export { ComparisonBarChart } from './ComparisonBarChart';
export type { ComparisonBarChartProps, ComparisonDatum } from './ComparisonBarChart';
export {
  bucketAxisLabel,
  bucketFullLabel,
  formatDayShort,
  formatMonthShort,
  formatPct,
  formatRange,
  moneyFormatters,
  truncateLabel,
} from './format';
export type { MoneyFormatters } from './format';
