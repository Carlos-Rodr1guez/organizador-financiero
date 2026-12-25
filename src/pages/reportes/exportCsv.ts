/**
 * Exporta a CSV el reporte tal como se ve: las mismas cifras de los servicios,
 * sección por sección. Importes como número plano con punto decimal (sin
 * símbolo ni separador de miles) para que cualquier hoja de cálculo los lea.
 */
import { bucketFullLabel, formatRange } from '@/charts';
import type { CurrencyCode, DateRange, Minor } from '@/domain/types';
import { formatMonth } from '@/lib/dates';
import { minorToDecimalString } from '@/lib/money';
import type { BudgetMonthSummary } from '@/services/budgets';
import { escapeCsvCell } from '@/services/csv';
import type {
  CashFlowSeries,
  CategoryBreakdown,
  Delta,
  MonthlySeries,
  NetWorthSeries,
  PeriodComparison,
  PeriodSummary,
} from '@/services/reports';
import type { LargestExpense } from './data';

export interface ReportCsvInput {
  locale: string;
  range: DateRange;
  /** Periodo con el que se compara. */
  previousRange: DateRange;
  /** Texto de los filtros activos («Todas» si no hay). */
  accountsLabel: string;
  categoriesLabel: string;
  summary?: PeriodSummary | undefined;
  largest?: LargestExpense | null | undefined;
  monthly?: MonthlySeries | undefined;
  breakdown?: CategoryBreakdown | undefined;
  netWorth?: NetWorthSeries | undefined;
  cashFlow?: CashFlowSeries | undefined;
  comparison?: PeriodComparison | undefined;
  budgets?: readonly BudgetMonthSummary[] | undefined;
}

type Cell = { text: string } | { number: string };

const text = (value: string): Cell => ({ text: value });

function money(amount: Minor, currency: CurrencyCode): Cell {
  return { number: minorToDecimalString(amount, currency) };
}

/** Porcentaje ya calculado por el servicio; vacío si no hay referencia. */
function pct(value: number | null): Cell {
  return { number: value === null ? '' : value.toFixed(2) };
}

function count(value: number): Cell {
  return { number: String(value) };
}

function line(cells: readonly Cell[]): string {
  // Los números van sin escapar: un «-12.50» no es una fórmula.
  return cells.map((cell) => ('text' in cell ? escapeCsvCell(cell.text) : cell.number)).join(',');
}

function deltaCells(delta: Delta, currency: CurrencyCode): Cell[] {
  return [money(delta.absolute, currency), pct(delta.pct)];
}

/** Construye el CSV completo (sin BOM). Función pura. */
export function buildReportCsv(input: ReportCsvInput): string {
  const { locale } = input;
  const lines: string[] = [];
  const section = (title: string, header: readonly string[], rows: readonly (readonly Cell[])[]) => {
    if (lines.length > 0) lines.push('');
    lines.push(line([text(title)]));
    lines.push(line(header.map(text)));
    for (const row of rows) lines.push(line(row));
  };

  const currency =
    input.summary?.currency ?? input.monthly?.currency ?? input.comparison?.currency ?? '';
  lines.push(line([text('Reporte financiero')]));
  lines.push(line([text('Periodo'), text(formatRange(input.range, locale))]));
  lines.push(line([text('Desde'), text(input.range.from), text('Hasta'), text(input.range.to)]));
  lines.push(line([text('Cuentas'), text(input.accountsLabel)]));
  lines.push(line([text('Categorías'), text(input.categoriesLabel)]));
  if (currency) lines.push(line([text('Moneda de los importes'), text(currency)]));

  const { summary, largest } = input;
  if (summary) {
    const rows: Cell[][] = [
      [text('Ingresos'), money(summary.income, summary.currency)],
      [text('Gastos'), money(summary.expense, summary.currency)],
      [text('Neto'), money(summary.net, summary.currency)],
      [text('Tasa de ahorro (%)'), pct(summary.savingsRatePct)],
      [text('Promedio diario de gasto'), money(summary.averageDailyExpense, summary.currency)],
      [text('Movimientos contados'), count(summary.transactionCount)],
    ];
    if (largest) {
      rows.push([
        text('Mayor gasto'),
        money(largest.transaction.amount, largest.currency),
        text(largest.currency),
        text(largest.transaction.date),
        text(largest.categoryName ?? 'Sin categoría'),
        text(largest.transaction.note),
      ]);
    }
    if (summary.missingRates.length > 0) {
      rows.push([text('Monedas excluidas (sin tipo de cambio)'), text(summary.missingRates.join(' '))]);
    }
    section('Resumen', ['Concepto', 'Valor'], rows);
  }

  if (input.monthly) {
    const { currency: c, points } = input.monthly;
    section(
      'Ingresos y gastos por mes',
      ['Mes', 'Ingresos', 'Gastos', 'Neto'],
      points.map((point) => [
        text(point.month),
        money(point.income, c),
        money(point.expense, c),
        money(point.net, c),
      ]),
    );
  }

  if (input.breakdown) {
    const { currency: c, slices, total, kind } = input.breakdown;
    section(
      kind === 'income' ? 'Ingreso por categoría' : 'Gasto por categoría',
      ['Categoría', 'Importe', '% del total', 'Movimientos'],
      [
        ...slices.map((slice) => [
          text(slice.name),
          money(slice.amount, c),
          pct(slice.pct),
          count(slice.transactionCount),
        ]),
        [text('Total'), money(total, c)],
      ],
    );
  }

  if (input.netWorth) {
    const { currency: c, points } = input.netWorth;
    section(
      'Evolución del patrimonio neto',
      ['Al cierre de', 'Activos', 'Pasivos', 'Patrimonio neto'],
      points.map((point) => [
        text(point.date),
        money(point.assets, c),
        money(point.liabilities, c),
        money(point.net, c),
      ]),
    );
  }

  if (input.cashFlow) {
    const { currency: c, points, granularity, totalInflow, totalOutflow } = input.cashFlow;
    const last = points[points.length - 1];
    section(
      'Flujo de caja acumulado',
      ['Periodo', 'Desde', 'Hasta', 'Entradas', 'Salidas', 'Neto', 'Acumulado'],
      [
        ...points.map((point) => [
          text(bucketFullLabel(point, granularity, locale)),
          text(point.from),
          text(point.to),
          money(point.inflow, c),
          money(point.outflow, c),
          money(point.net, c),
          money(point.cumulative, c),
        ]),
        [
          text('Total'),
          text(''),
          text(''),
          money(totalInflow, c),
          money(totalOutflow, c),
          ...(last ? [money(last.cumulative, c)] : []),
        ],
      ],
    );
  }

  if (input.comparison) {
    const cmp = input.comparison;
    const c = cmp.currency;
    section(
      `Comparación: ${formatRange(input.range, locale)} frente a ${formatRange(input.previousRange, locale)}`,
      ['Concepto', 'Periodo actual', 'Periodo de comparación', 'Diferencia', 'Variación (%)'],
      [
        [text('Ingresos'), money(cmp.current.income, c), money(cmp.previous.income, c), ...deltaCells(cmp.income, c)],
        [text('Gastos'), money(cmp.current.expense, c), money(cmp.previous.expense, c), ...deltaCells(cmp.expense, c)],
        [text('Neto'), money(cmp.current.net, c), money(cmp.previous.net, c), ...deltaCells(cmp.net, c)],
        ...cmp.expenseByCategory.map((row) => [
          text(`Gasto · ${row.name}`),
          money(row.current, c),
          money(row.previous, c),
          ...deltaCells(row.delta, c),
        ]),
      ],
    );
  }

  const budgets = input.budgets?.filter((month) => month.items.length > 0) ?? [];
  if (budgets.length > 0) {
    section(
      'Cumplimiento de presupuestos',
      ['Mes', 'Categoría', 'Presupuestado', 'Gastado', 'Restante', 'Usado (%)', 'Excedido'],
      budgets.flatMap((month) => [
        ...month.items.map((item) => [
          text(month.month),
          text(item.category.name),
          money(item.budget.amount, month.currency),
          money(item.spent, month.currency),
          money(item.remaining, month.currency),
          pct(item.pct),
          text(item.overspent ? 'Sí' : 'No'),
        ]),
        [
          text(month.month),
          text(`Total de ${formatMonth(month.month, locale)}`),
          money(month.totalBudgeted, month.currency),
          money(month.totalSpent, month.currency),
          money(month.totalRemaining, month.currency),
        ],
      ]),
    );
  }

  return lines.join('\r\n');
}

/** Nombre de archivo: `reporte_2026-01-01_2026-03-31.csv`. */
export function reportCsvFilename(range: DateRange): string {
  return `reporte_${range.from}_${range.to}.csv`;
}

/** Descarga el CSV como archivo local (con BOM para Excel). No usa la red. */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

