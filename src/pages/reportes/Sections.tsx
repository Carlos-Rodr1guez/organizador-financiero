import type { ReactNode } from 'react';
import { ArrowRight, PiggyBank, Plus } from 'lucide-react';
import {
  bucketAxisLabel,
  bucketFullLabel,
  CashFlowChart,
  CategoryBarChart,
  CategoryDonutChart,
  ComparisonBarChart,
  formatMonthShort,
  formatPct,
  formatRange,
  IncomeExpenseBarChart,
  NetWorthLineChart,
  type ChartEmpty,
} from '@/charts';
import type { CategoryKind, DateRange, Minor } from '@/domain/types';
import { formatDate, formatMonth, monthOf, type Granularity } from '@/lib/dates';
import type { BudgetMonthSummary } from '@/services/budgets';
import type {
  CashFlowSeries,
  CategoryBreakdown,
  CategoryComparison,
  Delta,
  MonthlySeries,
  NetWorthSeries,
  PeriodComparison,
  PeriodSummary,
  ReportFilters,
} from '@/services/reports';
import {
  Badge,
  CategoryIcon,
  cx,
  EmptyState,
  Ledger,
  LedgerRow,
  LedgerTotal,
  LinkButton,
  LoadingBlock,
  Money,
  ProgressBar,
  SegmentedControl,
  Stat,
  StatGroup,
  Table,
  useFormat,
  type StatDelta,
  type TableColumn,
} from '@/ui';
import type { LargestExpense } from './data';
import { allowsDaily, COMPARE_LABELS, movementsUrl, type CompareMode } from './filters';

const NEW_MOVEMENT_URL = '/movimientos?nuevo=1';

const newMovementAction = (
  <LinkButton variant="primary" to={NEW_MOVEMENT_URL} iconLeft={<Plus aria-hidden="true" />}>
    Registrar movimiento
  </LinkButton>
);

function emptyWith(title: string, description: string): ChartEmpty {
  return { title, description, action: newMovementAction };
}

interface SectionProps {
  title: string;
  /** Controles de la sección (a la derecha del título). */
  aside?: ReactNode;
  /** Aclaración bajo el título. */
  note?: ReactNode;
  /**
   * `true` cuando el contenido ya es una tarjeta (cifras de resumen, tabla
   * suelta): la sección no añade panel, para no anidar tarjetas.
   */
  bare?: boolean;
  /**
   * En escritorio ancho (≥ 1280px) la sección ocupa media rejilla y comparte
   * fila con la siguiente `half`. En móvil no cambia nada.
   */
  half?: boolean;
  children: ReactNode;
}

export function Section({ title, aside, note, bare = false, half = false, children }: SectionProps) {
  return (
    <section
      className={cx(bare ? 'section' : 'panel', 'reportes-section', half && 'reportes-section--half')}
    >
      <div className="section-head">
        <h2>{title}</h2>
        {aside && <div className="cluster cluster--end reportes-no-print">{aside}</div>}
      </div>
      {note && <p className="muted text-sm reportes-section__note">{note}</p>}
      {children}
    </section>
  );
}

// ── Resumen ────────────────────────────────────────────────────────────────

function statDelta(delta: Delta, goodWhenUp: boolean, context: string, locale: string): StatDelta {
  const direction = delta.absolute > 0 ? 'up' : delta.absolute < 0 ? 'down' : 'flat';
  const tone =
    direction === 'flat' ? 'neutral' : (direction === 'up') === goodWhenUp ? 'positive' : 'negative';
  return {
    direction,
    tone,
    context,
    label:
      delta.pct === null ? (
        <Money amount={delta.absolute} signDisplay="exceptZero" />
      ) : (
        formatPct(delta.pct, locale, true)
      ),
  };
}

export interface SummarySectionProps {
  summary: PeriodSummary | undefined;
  comparison: PeriodComparison | undefined;
  largest: LargestExpense | null | undefined;
  compare: CompareMode;
  filters: ReportFilters;
}

export function SummarySection({ summary, comparison, largest, compare, filters }: SummarySectionProps) {
  const { locale } = useFormat();
  const context = compare === 'ano' ? 'vs. año pasado' : 'vs. periodo anterior';

  return (
    <Section
      title="Resumen"
      bare
      aside={
        <LinkButton
          variant="ghost"
          size="sm"
          to={movementsUrl({
            range: filters.range,
            accountIds: filters.accountIds,
            categoryIds: filters.categoryIds,
            uncategorized: filters.uncategorized,
          })}
          iconRight={<ArrowRight aria-hidden="true" />}
        >
          Ver movimientos
        </LinkButton>
      }
    >
      {summary === undefined ? (
        <LoadingBlock shape="stats" label="Calculando el resumen…" />
      ) : (
        <>
          <StatGroup label="Resumen del periodo">
            <Stat
              size="lg"
              label="Neto"
              value={<Money amount={summary.net} currency={summary.currency} tone="auto" signDisplay="exceptZero" />}
              delta={comparison ? statDelta(comparison.net, true, context, locale) : undefined}
            />
            <Stat
              label="Ingresos"
              value={<Money amount={summary.income} currency={summary.currency} />}
              delta={comparison ? statDelta(comparison.income, true, context, locale) : undefined}
            />
            <Stat
              label="Gastos"
              value={<Money amount={summary.expense} currency={summary.currency} />}
              delta={comparison ? statDelta(comparison.expense, false, context, locale) : undefined}
            />
            <Stat
              label="Tasa de ahorro"
              value={
                summary.savingsRatePct === null ? (
                  <span aria-label="Sin dato">—</span>
                ) : (
                  <span className={summary.savingsRatePct < 0 ? 'text-negative' : undefined}>
                    {formatPct(summary.savingsRatePct, locale)}
                  </span>
                )
              }
              hint={
                summary.savingsRatePct === null
                  ? 'No hubo ingresos en el periodo'
                  : 'Parte de los ingresos que no se gastó'
              }
            />
            <Stat
              label="Gasto diario promedio"
              value={<Money amount={summary.averageDailyExpense} currency={summary.currency} />}
              hint="Gastos repartidos entre los días del periodo"
            />
            <Stat
              label="Mayor gasto"
              value={
                largest === undefined ? (
                  <span aria-label="Cargando">…</span>
                ) : largest === null ? (
                  <span aria-label="Sin dato">—</span>
                ) : (
                  <Money amount={largest.transaction.amount} currency={largest.currency} />
                )
              }
              hint={
                largest === undefined
                  ? undefined
                  : largest === null
                    ? 'No hay gastos en el periodo'
                    : [
                        largest.transaction.note || largest.categoryName || 'Sin categoría',
                        formatDate(largest.transaction.date, locale),
                      ].join(' · ')
              }
            />
          </StatGroup>
          {summary.transactionCount === 0 && (
            <EmptyState
              size="sm"
              headingLevel={3}
              title="Sin ingresos ni gastos en este periodo"
              description="Prueba con otro periodo o registra tu primer movimiento."
              action={newMovementAction}
            />
          )}
        </>
      )}
    </Section>
  );
}

// ── Ingresos vs gastos por mes ─────────────────────────────────────────────

export function MonthlySection({
  monthly,
  summary,
}: {
  monthly: MonthlySeries | undefined;
  summary: PeriodSummary | undefined;
}) {
  const { locale } = useFormat();
  return (
    <Section title="Ingresos y gastos por mes" half>
      {monthly === undefined ? (
        <LoadingBlock label="Calculando la serie mensual…" rows={4} />
      ) : (
        <IncomeExpenseBarChart
          currency={monthly.currency}
          points={monthly.points.map((point) => ({
            key: point.month,
            label: formatMonthShort(point.month, locale),
            fullLabel: formatMonth(point.month, locale),
            income: point.income,
            expense: point.expense,
            net: point.net,
          }))}
          summary={
            summary && (
              <>
                En el periodo: ingresos de <Money amount={summary.income} currency={summary.currency} />, gastos
                de <Money amount={summary.expense} currency={summary.currency} /> y un neto de{' '}
                <Money amount={summary.net} currency={summary.currency} signDisplay="exceptZero" />.
              </>
            )
          }
          empty={emptyWith(
            'Sin ingresos ni gastos en este periodo',
            'Cuando registres movimientos verás cada mes con sus ingresos y gastos.',
          )}
          tableDefaultOpen={monthly.points.length <= 6}
        />
      )}
    </Section>
  );
}

// ── Por categoría ──────────────────────────────────────────────────────────

export type CategoryView = 'barras' | 'anillo';

export interface CategorySectionProps {
  breakdown: CategoryBreakdown | undefined;
  kind: CategoryKind;
  onKindChange: (kind: CategoryKind) => void;
  view: CategoryView;
  onViewChange: (view: CategoryView) => void;
  filters: ReportFilters;
}

const UNCATEGORIZED_KEY = '__sin_categoria__';

export function CategorySection({
  breakdown,
  kind,
  onKindChange,
  view,
  onViewChange,
  filters,
}: CategorySectionProps) {
  const { locale } = useFormat();
  const noun = kind === 'income' ? 'Ingreso' : 'Gasto';
  const Chart = view === 'anillo' ? CategoryDonutChart : CategoryBarChart;
  const top = breakdown?.slices[0];

  return (
    <Section
      title={`${noun} por categoría`}
      half
      aside={
        <>
          <SegmentedControl<CategoryKind>
            label="Tipo de movimiento"
            size="sm"
            value={kind}
            onChange={onKindChange}
            options={[
              { value: 'expense', label: 'Gastos' },
              { value: 'income', label: 'Ingresos' },
            ]}
          />
          <SegmentedControl<CategoryView>
            label="Tipo de gráfico"
            size="sm"
            value={view}
            onChange={onViewChange}
            options={[
              { value: 'barras', label: 'Barras' },
              { value: 'anillo', label: 'Anillo' },
            ]}
          />
        </>
      }
    >
      {breakdown === undefined ? (
        <LoadingBlock label="Calculando el reparto por categoría…" />
      ) : breakdown.slices.length === 0 ? (
        <EmptyState
          size="sm"
          headingLevel={3}
          title={kind === 'income' ? 'Sin ingresos en este periodo' : 'Sin gastos en este periodo'}
          description="Aquí verás cuánto corresponde a cada categoría y su peso en el total."
          action={newMovementAction}
        />
      ) : (
        <div className="reportes-split" data-view={view}>
          <Chart
            label={`${noun} por categoría`}
            currency={breakdown.currency}
            withTable={false}
            data={breakdown.slices.map((slice) => ({
              key: slice.categoryId ?? UNCATEGORIZED_KEY,
              name: slice.name,
              color: slice.color,
              amount: slice.amount,
              pct: slice.pct,
            }))}
            summary={
              top && (
                <>
                  La mayor es {top.name}: <Money amount={top.amount} currency={breakdown.currency} />, el{' '}
                  {formatPct(top.pct, locale)} del total.
                </>
              )
            }
          />
          <div className="reportes-split__list">
            <Ledger label={`${noun} por categoría: pulsa una para ver sus movimientos`} dense>
              {breakdown.slices.map((slice) => (
                <LedgerRow
                  key={slice.categoryId ?? UNCATEGORIZED_KEY}
                  leading={<CategoryIcon name={slice.icon} color={slice.color} />}
                  title={slice.name}
                  meta={`${slice.transactionCount} ${slice.transactionCount === 1 ? 'movimiento' : 'movimientos'}`}
                  amount={<Money amount={slice.amount} currency={breakdown.currency} />}
                  amountMeta={formatPct(slice.pct, locale)}
                  to={movementsUrl({
                    range: filters.range,
                    accountIds: filters.accountIds,
                    categoryId: slice.categoryId,
                    type: kind,
                  })}
                />
              ))}
            </Ledger>
            <LedgerTotal
              label={kind === 'income' ? 'Total de ingresos' : 'Total de gastos'}
              amount={<Money amount={breakdown.total} currency={breakdown.currency} strong />}
            />
          </div>
        </div>
      )}
    </Section>
  );
}

// ── Patrimonio neto ────────────────────────────────────────────────────────

const GRANULARITY_HEADERS: Record<Granularity, string> = { day: 'Día', week: 'Semana', month: 'Mes' };

export function NetWorthSection({
  netWorth,
  granularity,
  categoryFilterActive,
  accountFilterActive,
}: {
  netWorth: NetWorthSeries | undefined;
  granularity: Granularity;
  categoryFilterActive: boolean;
  /** Con filtro de cuentas la serie es solo el saldo de esas cuentas, sin deudas. */
  accountFilterActive: boolean;
}) {
  const { locale } = useFormat();
  const first = netWorth?.points[0];
  const last = netWorth?.points[netWorth.points.length - 1];
  return (
    <Section
      title="Evolución del patrimonio neto"
      note={
        [
          accountFilterActive
            ? 'Con filtro de cuentas se muestra solo el saldo de esas cuentas, sin el pendiente de deudas y préstamos.'
            : 'Saldos de tus cuentas menos lo que debes y más lo que te deben (deudas y préstamos abiertos).',
          categoryFilterActive ? 'El filtro de categorías no se aplica aquí.' : null,
        ]
          .filter((part) => part !== null)
          .join(' ')
      }
    >
      {netWorth === undefined ? (
        <LoadingBlock label="Calculando el patrimonio…" rows={4} />
      ) : (
        <NetWorthLineChart
          currency={netWorth.currency}
          points={netWorth.points.map((point) => ({
            key: point.date,
            label:
              granularity === 'month'
                ? formatMonthShort(monthOf(point.date), locale)
                : bucketAxisLabel({ from: point.date, to: point.date }, 'day', locale),
            fullLabel: formatDate(point.date, locale),
            assets: point.assets,
            liabilities: point.liabilities,
            net: point.net,
          }))}
          summary={
            first &&
            last && (
              <>
                Del {formatDate(first.date, locale)} al {formatDate(last.date, locale)}: de{' '}
                <Money amount={first.net} currency={netWorth.currency} /> a{' '}
                <Money amount={last.net} currency={netWorth.currency} />. Al cierre, activos por{' '}
                <Money amount={last.assets} currency={netWorth.currency} /> y pasivos por{' '}
                <Money amount={last.liabilities} currency={netWorth.currency} />.
              </>
            )
          }
          empty={{
            title: 'Aún no hay patrimonio que mostrar',
            description: 'Crea una cuenta con su saldo inicial para seguir cómo evoluciona.',
            action: (
              <LinkButton variant="primary" to="/cuentas">
                Ir a Cuentas
              </LinkButton>
            ),
          }}
        />
      )}
    </Section>
  );
}

// ── Flujo de caja ──────────────────────────────────────────────────────────

export function CashFlowSection({
  cashFlow,
  range,
  granularity,
  onGranularityChange,
}: {
  cashFlow: CashFlowSeries | undefined;
  range: DateRange;
  granularity: Granularity;
  onGranularityChange: (granularity: Granularity) => void;
}) {
  const { locale } = useFormat();
  const last = cashFlow?.points[cashFlow.points.length - 1];
  return (
    <Section
      title="Flujo de caja acumulado"
      note="Entradas menos salidas, sumadas desde el inicio del periodo. Con filtro de cuentas, las transferencias que entran o salen de ellas también cuentan."
      aside={
        <SegmentedControl<Granularity>
          label="Intervalo del flujo de caja"
          size="sm"
          value={granularity}
          onChange={onGranularityChange}
          options={[
            { value: 'day', label: 'Día', disabled: !allowsDaily(range) },
            { value: 'week', label: 'Semana' },
            { value: 'month', label: 'Mes' },
          ]}
        />
      }
    >
      {cashFlow === undefined ? (
        <LoadingBlock label="Calculando el flujo de caja…" rows={4} />
      ) : (
        <CashFlowChart
          currency={cashFlow.currency}
          periodHeader={GRANULARITY_HEADERS[cashFlow.granularity]}
          points={cashFlow.points.map((point) => ({
            key: point.from,
            label: bucketAxisLabel(point, cashFlow.granularity, locale),
            fullLabel: bucketFullLabel(point, cashFlow.granularity, locale),
            inflow: point.inflow,
            outflow: point.outflow,
            net: point.net,
            cumulative: point.cumulative,
          }))}
          totals={
            last && { inflow: cashFlow.totalInflow, outflow: cashFlow.totalOutflow, net: last.cumulative }
          }
          summary={
            last && (
              <>
                Entraron <Money amount={cashFlow.totalInflow} currency={cashFlow.currency} /> y salieron{' '}
                <Money amount={cashFlow.totalOutflow} currency={cashFlow.currency} />; el acumulado al final
                del periodo es{' '}
                <Money amount={last.cumulative} currency={cashFlow.currency} signDisplay="exceptZero" />.
              </>
            )
          }
          empty={emptyWith(
            'Sin entradas ni salidas en este periodo',
            'El flujo de caja aparece cuando hay movimientos en las cuentas elegidas.',
          )}
        />
      )}
    </Section>
  );
}

// ── Comparación de periodos ────────────────────────────────────────────────

interface TotalRow {
  id: string;
  label: string;
  current: Minor;
  previous: Minor;
  delta: Delta;
  /** Que suba es bueno (ingresos, neto) o malo (gastos). */
  goodWhenUp: boolean;
}

function DeltaMoney({ delta, goodWhenUp }: { delta: Delta; goodWhenUp: boolean }) {
  const tone =
    delta.absolute === 0 ? 'neutral' : delta.absolute > 0 === goodWhenUp ? 'positive' : 'negative';
  return <Money amount={delta.absolute} signDisplay="exceptZero" tone={tone} />;
}

function DeltaPct({ delta, current, locale }: { delta: Delta; current: Minor; locale: string }) {
  if (delta.pct !== null) return <>{formatPct(delta.pct, locale, true)}</>;
  if (current !== 0) return <span title="No había importe en el periodo de comparación">nuevo</span>;
  return <span aria-label="Sin variación">—</span>;
}

export interface ComparisonSectionProps {
  comparison: PeriodComparison | undefined;
  range: DateRange;
  previousRange: DateRange;
  compare: CompareMode;
  onCompareChange: (mode: CompareMode) => void;
}

export function ComparisonSection({
  comparison,
  range,
  previousRange,
  compare,
  onCompareChange,
}: ComparisonSectionProps) {
  const { locale } = useFormat();
  const currentLabel = 'Periodo actual';
  const previousLabel = compare === 'ano' ? 'Año pasado' : 'Periodo anterior';

  const totals: TotalRow[] = comparison
    ? [
        {
          id: 'income',
          label: 'Ingresos',
          current: comparison.current.income,
          previous: comparison.previous.income,
          delta: comparison.income,
          goodWhenUp: true,
        },
        {
          id: 'expense',
          label: 'Gastos',
          current: comparison.current.expense,
          previous: comparison.previous.expense,
          delta: comparison.expense,
          goodWhenUp: false,
        },
        {
          id: 'net',
          label: 'Neto',
          current: comparison.current.net,
          previous: comparison.previous.net,
          delta: comparison.net,
          goodWhenUp: true,
        },
      ]
    : [];

  const totalColumns: TableColumn<TotalRow>[] = [
    { id: 'label', header: 'Concepto', cell: (row) => row.label, rowHeader: true },
    { id: 'current', header: currentLabel, numeric: true, cell: (row) => <Money amount={row.current} /> },
    {
      id: 'previous',
      header: previousLabel,
      numeric: true,
      hideOnMobile: true,
      cell: (row) => <Money amount={row.previous} tone="muted" />,
    },
    {
      id: 'delta',
      header: 'Diferencia',
      numeric: true,
      cell: (row) => <DeltaMoney delta={row.delta} goodWhenUp={row.goodWhenUp} />,
    },
    {
      id: 'pct',
      header: 'Variación',
      numeric: true,
      cell: (row) => <DeltaPct delta={row.delta} current={row.current} locale={locale} />,
    },
  ];

  const categoryColumns: TableColumn<CategoryComparison>[] = [
    {
      id: 'name',
      header: 'Categoría',
      rowHeader: true,
      cell: (row) => (
        <span className="reportes-category-cell">
          <CategoryIcon name={row.icon} color={row.color} size={16} />
          {row.name}
        </span>
      ),
      footer: 'Total de gastos',
    },
    {
      id: 'current',
      header: currentLabel,
      numeric: true,
      cell: (row) => <Money amount={row.current} />,
      footer: comparison && <Money amount={comparison.current.expense} strong />,
    },
    {
      id: 'previous',
      header: previousLabel,
      numeric: true,
      hideOnMobile: true,
      cell: (row) => <Money amount={row.previous} tone="muted" />,
      footer: comparison && <Money amount={comparison.previous.expense} tone="muted" />,
    },
    {
      id: 'delta',
      header: 'Diferencia',
      numeric: true,
      cell: (row) => <DeltaMoney delta={row.delta} goodWhenUp={false} />,
      footer: comparison && <DeltaMoney delta={comparison.expense} goodWhenUp={false} />,
    },
    {
      id: 'pct',
      header: 'Variación',
      numeric: true,
      cell: (row) => <DeltaPct delta={row.delta} current={row.current} locale={locale} />,
      footer: comparison && (
        <DeltaPct delta={comparison.expense} current={comparison.current.expense} locale={locale} />
      ),
    },
  ];

  const nothingToCompare =
    comparison !== undefined &&
    comparison.current.transactionCount === 0 &&
    comparison.previous.transactionCount === 0;

  return (
    <Section
      title="Comparación de periodos"
      note={
        <>
          {formatRange(range, locale)} frente a {formatRange(previousRange, locale)}.
        </>
      }
      aside={
        <SegmentedControl<CompareMode>
          label="Comparar con"
          size="sm"
          value={compare}
          onChange={onCompareChange}
          options={[
            { value: 'anterior', label: 'Periodo anterior' },
            { value: 'ano', label: 'Año pasado' },
          ]}
        />
      }
    >
      {comparison === undefined ? (
        <LoadingBlock label="Comparando periodos…" />
      ) : nothingToCompare ? (
        <EmptyState
          size="sm"
          headingLevel={3}
          title="No hay movimientos que comparar"
          description={`Ni este periodo ni el de comparación (${COMPARE_LABELS[compare].toLowerCase()}) tienen ingresos o gastos con los filtros actuales.`}
          action={newMovementAction}
        />
      ) : (
        <div className="stack stack--loose">
          <Table
            caption="Totales del periodo actual frente al de comparación"
            columns={totalColumns}
            rows={totals}
            rowKey={(row) => row.id}
            className="reportes-totals"
          />
          <div className="stack">
            <h3 className="eyebrow">Gasto por categoría, de mayor a menor cambio</h3>
            <ComparisonBarChart
              currency={comparison.currency}
              currentLabel={currentLabel}
              previousLabel={previousLabel}
              data={comparison.expenseByCategory.map((row) => ({
                key: row.categoryId ?? UNCATEGORIZED_KEY,
                name: row.name,
                current: row.current,
                previous: row.previous,
              }))}
              table={
                <Table
                  caption="Gasto por categoría en ambos periodos, con diferencia y variación"
                  columns={categoryColumns}
                  rows={comparison.expenseByCategory}
                  rowKey={(row) => row.categoryId ?? UNCATEGORIZED_KEY}
                  dense
                />
              }
            />
          </div>
        </div>
      )}
    </Section>
  );
}

// ── Presupuestos ───────────────────────────────────────────────────────────

export function BudgetsSection({
  budgets,
  truncated,
  scopeFiltersActive,
}: {
  budgets: readonly BudgetMonthSummary[] | undefined;
  /** El periodo tiene más meses de los que se muestran. */
  truncated: boolean;
  scopeFiltersActive: boolean;
}) {
  const { locale } = useFormat();
  const months = budgets?.filter((month) => month.items.length > 0) ?? [];

  const columns: TableColumn<BudgetMonthSummary>[] = [
    { id: 'month', header: 'Mes', rowHeader: true, cell: (row) => formatMonth(row.month, locale) },
    {
      id: 'budgeted',
      header: 'Presupuestado',
      numeric: true,
      hideOnMobile: true,
      cell: (row) => <Money amount={row.totalBudgeted} currency={row.currency} />,
    },
    {
      id: 'spent',
      header: 'Gastado',
      numeric: true,
      cell: (row) => <Money amount={row.totalSpent} currency={row.currency} />,
    },
    {
      id: 'remaining',
      header: 'Restante',
      numeric: true,
      cell: (row) => (
        <Money amount={row.totalRemaining} currency={row.currency} tone={row.totalRemaining < 0 ? 'negative' : 'neutral'} />
      ),
    },
    {
      id: 'progress',
      header: 'Avance',
      width: '9rem',
      hideOnMobile: true,
      cell: (row) => (
        <ProgressBar
          size="sm"
          value={row.totalSpent}
          max={row.totalBudgeted}
          label={`Gasto frente al presupuesto de ${formatMonth(row.month, locale)}`}
        />
      ),
    },
    {
      id: 'status',
      header: 'Categorías',
      align: 'end',
      cell: (row) => {
        const over = row.items.filter((item) => item.overspent).length;
        return over === 0 ? (
          <Badge tone="positive">{row.items.length} en regla</Badge>
        ) : (
          <Badge tone="negative">
            {over} de {row.items.length} excedidas
          </Badge>
        );
      },
    },
  ];

  return (
    <Section
      title="Cumplimiento de presupuestos por mes"
      bare
      note={
        <>
          Cada mes compara lo presupuestado con lo gastado en esas categorías.
          {scopeFiltersActive && ' Los presupuestos son de todas las cuentas: los filtros de cuentas y categorías no se aplican aquí.'}
          {truncated && ' Se muestran los 24 meses más recientes del periodo.'}
        </>
      }
    >
      {budgets === undefined ? (
        <LoadingBlock label="Calculando presupuestos…" rows={4} />
      ) : months.length === 0 ? (
        <EmptyState
          size="sm"
          headingLevel={3}
          icon={PiggyBank}
          title="No hay presupuestos en este periodo"
          description="Define un tope mensual por categoría para ver aquí si lo cumples."
          action={
            <LinkButton variant="primary" to="/presupuestos">
              Definir presupuestos
            </LinkButton>
          }
        />
      ) : (
        <Table
          caption="Presupuesto y gasto por mes"
          columns={columns}
          rows={months}
          rowKey={(row) => row.month}
        />
      )}
    </Section>
  );
}
