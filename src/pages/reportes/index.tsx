import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarRange, CircleAlert, Download, Printer, Wallet } from 'lucide-react';
import { formatRange } from '@/charts';
import type { Account, Category, CategoryKind, DateRange } from '@/domain/types';
import { isDomainError } from '@/domain/errors';
import {
  useAccounts,
  useCategories,
  useReportCashFlow,
  useReportCategoryBreakdown,
  useReportComparison,
  useReportMonthlySeries,
  useReportNetWorthSeries,
  useReportSummary,
} from '@/hooks/queries';
import { monthsInRange, type Granularity } from '@/lib/dates';
import type { ReportFilters } from '@/services/reports';
import { Button, EmptyState, LinkButton, LoadingBlock, PageHeader, useFormat, useToast } from '@/ui';
import { useBudgetMonths, useLargestExpense } from './data';
import { buildReportCsv, downloadCsv, reportCsvFilename } from './exportCsv';
import { FilterBar } from './FilterBar';
import {
  allowsDaily,
  autoGranularity,
  comparisonRange,
  DEFAULT_STATE,
  hasScopeFilters,
  parseReportState,
  PERIOD_LABELS,
  resolveRange,
  serializeReportState,
  type ReportState,
} from './filters';
import {
  BudgetsSection,
  CashFlowSection,
  CategorySection,
  ComparisonSection,
  MonthlySection,
  NetWorthSection,
  SummarySection,
  type CategoryView,
} from './Sections';
import './reportes.css';

/** Máximo de meses en la sección de presupuestos (los más recientes del periodo). */
const BUDGET_MONTHS_MAX = 24;

/**
 * Imprime con el tema claro: los gráficos leen sus colores del tema activo y
 * en oscuro saldrían en tonos pastel sobre papel blanco. Se restaura al terminar.
 */
function printReport(): void {
  const root = document.documentElement;
  const previous = root.dataset.theme;
  const restore = () => {
    window.removeEventListener('afterprint', restore);
    if (previous === undefined) delete root.dataset.theme;
    else root.dataset.theme = previous;
  };
  window.addEventListener('afterprint', restore);
  root.dataset.theme = 'light';
  // Dos fotogramas: uno para que el tema de gráficos se recalcule y otro para pintarlo.
  requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
}

function namesOf(ids: readonly string[], items: ReadonlyArray<{ id: string; name: string }> | undefined) {
  return ids.map((id) => items?.find((item) => item.id === id)?.name ?? id);
}

interface ReportViewProps {
  state: ReportState;
  range: DateRange;
  accounts: Account[] | undefined;
  categories: Category[] | undefined;
  onChange: (patch: Partial<ReportState>) => void;
  onReset: () => void;
}

function ReportView({ state, range, accounts, categories, onChange, onReset }: ReportViewProps) {
  const { locale } = useFormat();
  const toast = useToast();
  const [kind, setKind] = useState<CategoryKind>('expense');
  const [categoryView, setCategoryView] = useState<CategoryView>('barras');
  const [cashFlowChoice, setCashFlowChoice] = useState<Granularity | null>(null);

  const filters: ReportFilters = {
    range,
    accountIds: state.accountIds,
    categoryIds: state.categoryIds,
    uncategorized: state.uncategorized,
  };
  const scope = {
    accountIds: state.accountIds,
    categoryIds: state.categoryIds,
    uncategorized: state.uncategorized,
  };
  const previousRange = comparisonRange(range, state.compare);
  const netWorthGranularity = autoGranularity(range);
  const cashFlowGranularity =
    cashFlowChoice === null || (cashFlowChoice === 'day' && !allowsDaily(range))
      ? autoGranularity(range)
      : cashFlowChoice;
  const allMonths = monthsInRange(range);
  const budgetMonths = allMonths.slice(-BUDGET_MONTHS_MAX);

  // Todas las cifras de la página salen de estas lecturas (servicios de informes y presupuestos).
  const summary = useReportSummary(filters);
  const monthly = useReportMonthlySeries(filters);
  const breakdown = useReportCategoryBreakdown(filters, kind);
  const netWorth = useReportNetWorthSeries({ range, accountIds: state.accountIds }, netWorthGranularity);
  const cashFlow = useReportCashFlow(filters, cashFlowGranularity);
  const comparison = useReportComparison(range, previousRange, scope);
  const largest = useLargestExpense(filters);
  const budgets = useBudgetMonths(budgetMonths);

  const missingRates = [
    ...new Set([
      ...(summary?.missingRates ?? []),
      ...(netWorth?.missingRates ?? []),
      ...(cashFlow?.missingRates ?? []),
      ...(comparison?.missingRates ?? []),
      ...(budgets?.flatMap((month) => month.missingRates) ?? []),
    ]),
  ].sort();

  const accountsLabel =
    state.accountIds.length === 0 ? 'Todas' : namesOf(state.accountIds, accounts).join(', ');
  const categoryNames = [
    ...namesOf(state.categoryIds, categories),
    ...(state.uncategorized ? ['Sin categoría'] : []),
  ];
  const categoriesLabel = categoryNames.length === 0 ? 'Todas' : categoryNames.join(', ');
  const periodLabel =
    state.period === 'personalizado'
      ? formatRange(range, locale)
      : `${PERIOD_LABELS[state.period]} · ${formatRange(range, locale)}`;
  const ready = summary !== undefined;

  const exportCsv = () => {
    try {
      const csv = buildReportCsv({
        locale,
        range,
        previousRange,
        accountsLabel,
        categoriesLabel,
        summary,
        largest,
        monthly,
        breakdown,
        netWorth,
        cashFlow,
        comparison,
        budgets,
      });
      const filename = reportCsvFilename(range);
      downloadCsv(filename, csv);
      toast.success('Reporte exportado', { description: filename });
    } catch (error) {
      toast.error(
        isDomainError(error) || error instanceof Error
          ? `No se pudo exportar el reporte: ${error.message}`
          : 'No se pudo exportar el reporte.',
      );
    }
  };

  return (
    <div className="page reportes">
      <PageHeader
        title="Reportes"
        subtitle={periodLabel}
        actions={
          <div className="cluster reportes-no-print">
            <Button iconLeft={<Printer aria-hidden="true" />} onClick={printReport}>
              Imprimir
            </Button>
            <Button iconLeft={<Download aria-hidden="true" />} disabled={!ready} onClick={exportCsv}>
              Exportar CSV
            </Button>
          </div>
        }
      />
      {/* Hermana de la cabecera (no hija): así puede quedarse pegada arriba al
          desplazar la página en escritorio. El orden de lectura es el mismo. */}
      <FilterBar
        state={state}
        resolved={{ ok: true, range }}
        accounts={accounts}
        categories={categories}
        onChange={onChange}
        onReset={onReset}
      />

      <dl className="reportes-print-only reportes-print-context">
        <div>
          <dt>Cuentas</dt>
          <dd>{accountsLabel}</dd>
        </div>
        <div>
          <dt>Categorías</dt>
          <dd>{categoriesLabel}</dd>
        </div>
      </dl>

      {missingRates.length > 0 && (
        <div className="notice" role="status">
          <CircleAlert aria-hidden="true" />
          <p>
            Falta el tipo de cambio de {missingRates.join(', ')}: los movimientos en{' '}
            {missingRates.length === 1 ? 'esa moneda' : 'esas monedas'} no están incluidos en las
            cifras. <Link to="/ajustes">Añadir tipo de cambio en Ajustes</Link>
          </p>
        </div>
      )}

      <SummarySection
        summary={summary}
        comparison={comparison}
        largest={largest}
        compare={state.compare}
        filters={filters}
      />
      <div className="reportes-grid">
        <MonthlySection monthly={monthly} summary={summary} />
        <CategorySection
          breakdown={breakdown}
          kind={kind}
          onKindChange={setKind}
          view={categoryView}
          onViewChange={setCategoryView}
          filters={filters}
        />
        <NetWorthSection
          netWorth={netWorth}
          granularity={netWorthGranularity}
          categoryFilterActive={state.categoryIds.length > 0 || state.uncategorized}
          accountFilterActive={state.accountIds.length > 0}
        />
        <CashFlowSection
          cashFlow={cashFlow}
          range={range}
          granularity={cashFlowGranularity}
          onGranularityChange={setCashFlowChoice}
        />
        <ComparisonSection
          comparison={comparison}
          range={range}
          previousRange={previousRange}
          compare={state.compare}
          onCompareChange={(compare) => onChange({ compare })}
        />
        <BudgetsSection
          budgets={budgets}
          truncated={allMonths.length > BUDGET_MONTHS_MAX}
          scopeFiltersActive={hasScopeFilters(state)}
        />
      </div>
    </div>
  );
}

export default function ReportesPage() {
  const [params, setParams] = useSearchParams();
  const accounts = useAccounts({ includeArchived: true });
  const categories = useCategories({ includeArchived: true });

  // Los ids de la URL que ya no existen (cuenta o categoría borrada) se descartan.
  const state = useMemo(() => {
    const parsed = parseReportState(params);
    return {
      ...parsed,
      accountIds: accounts
        ? parsed.accountIds.filter((id) => accounts.some((account) => account.id === id))
        : parsed.accountIds,
      categoryIds: categories
        ? parsed.categoryIds.filter((id) => categories.some((category) => category.id === id))
        : parsed.categoryIds,
    };
  }, [params, accounts, categories]);
  const resolved = resolveRange(state);

  const onChange = (patch: Partial<ReportState>) =>
    setParams(serializeReportState({ ...state, ...patch }), { replace: true });
  const onReset = () =>
    setParams(
      serializeReportState({
        ...state,
        accountIds: DEFAULT_STATE.accountIds,
        categoryIds: DEFAULT_STATE.categoryIds,
        uncategorized: DEFAULT_STATE.uncategorized,
      }),
      { replace: true },
    );

  if (accounts === undefined) {
    return (
      <div className="page reportes">
        <PageHeader title="Reportes" />
        <LoadingBlock shape="page" label="Cargando reportes…" />
      </div>
    );
  }

  if (accounts.length === 0) {
    return (
      <div className="page reportes">
        <PageHeader title="Reportes" subtitle="Análisis de tus ingresos, gastos y patrimonio" />
        <EmptyState
          icon={Wallet}
          title="Aún no hay nada que analizar"
          description="Crea tu primera cuenta y registra movimientos: aquí verás en qué se va tu dinero y cómo evoluciona tu patrimonio."
          action={
            <LinkButton variant="primary" to="/cuentas">
              Crear una cuenta
            </LinkButton>
          }
        />
      </div>
    );
  }

  if (!resolved.ok) {
    return (
      <div className="page reportes">
        <PageHeader title="Reportes" subtitle="Periodo personalizado" />
        <FilterBar
          state={state}
          resolved={resolved}
          accounts={accounts}
          categories={categories}
          onChange={onChange}
          onReset={onReset}
        />
        <EmptyState
          icon={CalendarRange}
          title="Elige un periodo válido"
          description={resolved.message}
          action={
            <Button variant="primary" onClick={() => onChange({ period: DEFAULT_STATE.period })}>
              Ver los últimos 6 meses
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <ReportView
      state={state}
      range={resolved.range}
      accounts={accounts}
      categories={categories}
      onChange={onChange}
      onReset={onReset}
    />
  );
}
