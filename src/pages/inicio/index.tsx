import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeftRight,
  CalendarClock,
  ChartColumn,
  CreditCard,
  HandCoins,
  PieChart,
  Plus,
  ReceiptText,
  Repeat,
  Target,
  TriangleAlert,
  Wallet,
  WalletCards,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartLegend, ChartTooltip } from '@/charts';
import { DEBT_DIRECTION_LABELS } from '@/domain/constants';
import type { ISODate, Transaction, YearMonth } from '@/domain/types';
import { TransactionForm, TransactionRow, movementTitle, useLookups, type Lookups } from '@/features/movimientos';
import {
  useAccountBalances,
  useAccounts,
  useBudgetsForMonth,
  useDebtStatuses,
  useGoalsProgress,
  useNetWorth,
  useRecurringRules,
  useReportCategoryBreakdown,
  useReportComparison,
  useReportMonthlySeries,
  useTransactions,
} from '@/hooks/queries';
import {
  addDays,
  addMonthsToMonth,
  currentMonth,
  diffInDays,
  formatDate,
  formatMonth,
  monthRange,
  nextDayOfMonth,
  todayISO,
} from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { ROUTES, accountPath, budgetsPath } from '@/routes';
import type { Delta } from '@/services/reports';
import {
  Badge,
  Button,
  CategoryIcon,
  EmptyState,
  ErrorBoundary,
  Ledger,
  LedgerRow,
  LinkButton,
  LoadingBlock,
  Money,
  MonthPicker,
  PageHeader,
  ProgressBar,
  Stat,
  StatGroup,
  Table,
  progressState,
  useChartTheme,
  useFormat,
  type StatDelta,
} from '@/ui';
import { ledgerPath } from '../movimientos/filters';
import './inicio.css';

function percentText(pct: number, locale: string): string {
  let formatter: Intl.NumberFormat;
  try {
    formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  } catch {
    formatter = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 1 });
  }
  return `${formatter.format(pct)} %`;
}

/** Variación frente al mes anterior. `goodWhenUp`: si subir es buena noticia (ingresos, ahorro). */
function monthDelta(delta: Delta, hasData: boolean, goodWhenUp: boolean, locale: string): StatDelta | undefined {
  if (!hasData) return undefined;
  const context = 'vs. mes anterior';
  if (delta.absolute === 0) return { label: 'Sin cambio', direction: 'flat', context };
  const up = delta.absolute > 0;
  return {
    label:
      delta.pct !== null ? (
        `${up ? '+' : '−'}${percentText(Math.abs(delta.pct), locale)}`
      ) : (
        <Money amount={delta.absolute} signDisplay="always" />
      ),
    direction: up ? 'up' : 'down',
    tone: up === goodWhenUp ? 'positive' : 'negative',
    context,
  };
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

interface BlockProps {
  id: string;
  title: string;
  /** Enlace a la sección completa. */
  to: string;
  linkLabel: string;
  children: ReactNode;
}

function Block({ id, title, to, linkLabel, children }: BlockProps) {
  return (
    <section className="panel" aria-labelledby={id}>
      <div className="section-head">
        <h2 id={id}>{title}</h2>
        <Link to={to}>{linkLabel}</Link>
      </div>
      {children}
    </section>
  );
}

export default function InicioPage() {
  const { locale } = useFormat();
  const today = todayISO();
  const thisMonth = currentMonth();
  const [month, setMonth] = useState<YearMonth>(thisMonth);
  const [creating, setCreating] = useState(false);
  const accounts = useAccounts({ includeArchived: true });

  const isCurrent = month === thisMonth;
  const range = monthRange(month);
  const asOf = isCurrent ? today : range.to;
  const monthName = formatMonth(month, locale, 'long');

  return (
    <div className="page">
      <PageHeader
        title="Inicio"
        subtitle={capitalize(formatDate(today, locale, 'long'))}
      >
        <MonthPicker value={month} onChange={setMonth} max={thisMonth} label="Mes del resumen" />
      </PageHeader>

      {accounts === undefined ? (
        <LoadingBlock shape="page" label="Cargando resumen…" />
      ) : accounts.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="Empieza por crear una cuenta"
          description="Con una cuenta (efectivo, banco o tarjeta) ya puedes registrar movimientos, y este resumen se calculará con tus datos."
          action={
            <LinkButton variant="primary" to={ROUTES.cuentas} iconLeft={<Plus aria-hidden="true" />}>
              Crear mi primera cuenta
            </LinkButton>
          }
        />
      ) : (
        <>
          <Summary month={month} asOf={asOf} monthName={monthName} />
          <div className="inicio-board">
            <div className="cols-main-aside inicio-layout">
              <div className="stack">
                <MonthlyChart month={month} />
                <CategorySpending month={month} monthName={monthName} />
                <RecentTransactions today={today} onCreate={() => setCreating(true)} />
              </div>
              <div className="stack">
                <BudgetStatusBlock month={month} monthName={monthName} />
                <Upcoming today={today} />
                <Goals />
              </div>
            </div>
          </div>
        </>
      )}

      <TransactionForm open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

// ── Cifras del mes ──────────────────────────────────────────────────────────

function Summary({ month, asOf, monthName }: { month: YearMonth; asOf: ISODate; monthName: string }) {
  const { locale } = useFormat();
  const netWorth = useNetWorth(asOf);
  const comparison = useReportComparison(monthRange(month));

  if (!netWorth || !comparison) return <LoadingBlock shape="stats" label="Calculando el resumen del mes…" />;

  const { current, previous } = comparison;
  const hasIncome = current.income !== 0 || previous.income !== 0;
  const hasExpense = current.expense !== 0 || previous.expense !== 0;
  const missing = [...new Set([...netWorth.missingRates, ...comparison.missingRates])].sort();

  return (
    <section className="section inicio-summary" aria-label={`Resumen de ${monthName}`}>
      <StatGroup label={`Resumen de ${monthName}`}>
        <Stat
          size="lg"
          tone="hero"
          label="Patrimonio neto"
          value={<Money amount={netWorth.net} currency={netWorth.currency} tone={netWorth.net < 0 ? 'negative' : 'neutral'} />}
          hint={
            <>
              Al {formatDate(asOf, locale, 'medium')} · <Link to={ROUTES.cuentas}>Ver cuentas</Link>
              {(netWorth.debtsOwed > 0 || netWorth.debtsReceivable > 0) && (
                <>
                  <br />
                  Cuentas{' '}
                  <Money
                    amount={netWorth.net + netWorth.debtsOwed - netWorth.debtsReceivable}
                    currency={netWorth.currency}
                  />
                  {netWorth.debtsOwed > 0 && (
                    <>
                      {' '}
                      − debes <Money amount={netWorth.debtsOwed} currency={netWorth.currency} />
                    </>
                  )}
                  {netWorth.debtsReceivable > 0 && (
                    <>
                      {' '}
                      + te deben <Money amount={netWorth.debtsReceivable} currency={netWorth.currency} />
                    </>
                  )}{' '}
                  · <Link to={ROUTES.deudas}>Ver deudas</Link>
                </>
              )}
            </>
          }
        />
        <Stat
          label="Ingresos del mes"
          value={<Money amount={current.income} currency={comparison.currency} />}
          delta={monthDelta(comparison.income, hasIncome, true, locale)}
        />
        <Stat
          label="Gastos del mes"
          value={<Money amount={current.expense} currency={comparison.currency} />}
          delta={monthDelta(comparison.expense, hasExpense, false, locale)}
        />
        <Stat
          label="Ahorro del mes"
          value={<Money amount={current.net} currency={comparison.currency} tone="auto" signDisplay="exceptZero" />}
          delta={monthDelta(comparison.net, hasIncome || hasExpense, true, locale)}
          hint={
            current.savingsRatePct !== null
              ? `${percentText(current.savingsRatePct, locale)} de lo ingresado`
              : 'Ingresos menos gastos'
          }
        />
      </StatGroup>
      {missing.length > 0 && (
        <p className="notice">
          <TriangleAlert aria-hidden="true" size={18} />
          <span>
            Estas cifras no incluyen lo que está en {missing.join(', ')} porque falta su tipo de cambio.{' '}
            <Link to={ROUTES.ajustes}>Añádelo en Ajustes</Link>.
          </span>
        </p>
      )}
    </section>
  );
}

// ── Ingresos vs gastos, 6 meses ─────────────────────────────────────────────

function MonthlyChart({ month }: { month: YearMonth }) {
  const { locale } = useFormat();
  const chart = useChartTheme();
  const patternId = `inicio-trama-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const series = useReportMonthlySeries({
    range: { from: monthRange(addMonthsToMonth(month, -5)).from, to: monthRange(month).to },
  });

  const hasData = series?.points.some((point) => point.income !== 0 || point.expense !== 0) ?? false;
  const money = (value: number, compact = false) =>
    formatMoney(Math.round(value), series?.currency ?? 'PEN', locale, { compact });

  return (
    <Block id="inicio-seis-meses" title="Ingresos y gastos, últimos 6 meses" to={ROUTES.reportes} linkLabel="Ver reportes">
      {series === undefined ? (
        <LoadingBlock shape="text" rows={6} />
      ) : !hasData ? (
        <EmptyState
          icon={ChartColumn}
          size="sm"
          headingLevel={3}
          title="Sin ingresos ni gastos en estos meses"
          description="Cuando registres movimientos verás aquí la comparación mes a mes."
          action={<LinkButton to="/movimientos?nuevo=1">Registrar un movimiento</LinkButton>}
        />
      ) : (
        <>
          {/* Mismo lenguaje que el gráfico de Reportes: los gastos llevan trama
              diagonal, así las dos series se distinguen también sin color. */}
          <ChartLegend
            items={[
              { label: 'Ingresos', color: chart.colors.positive },
              { label: 'Gastos', color: chart.colors.negative, hatched: true },
            ]}
          />
          <ErrorBoundary>
            <div className="inicio-chart">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={series.points.map((point) => ({
                    label: formatMonth(point.month, locale, 'short'),
                    income: point.income,
                    expense: point.expense,
                  }))}
                  margin={{ top: 8, right: 28, bottom: 0, left: 0 }}
                  barGap={2}
                >
                  <defs>
                    <pattern id={patternId} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                      <rect width={5} height={5} fill={chart.colors.negative} fillOpacity={0.28} />
                      <rect width={2} height={5} fill={chart.colors.negative} />
                    </pattern>
                  </defs>
                  <CartesianGrid {...chart.grid} />
                  <XAxis dataKey="label" {...chart.axis} />
                  <YAxis {...chart.axis} width={96} tickFormatter={(value: number) => money(value, true)} />
                  <Tooltip
                    cursor={chart.tooltip.cursor}
                    isAnimationActive={false}
                    content={(props) => (
                      <ChartTooltip
                        {...props}
                        formatValue={(value) => money(Number(value))}
                        colors={{ Gastos: chart.colors.negative }}
                      />
                    )}
                  />
                  <Bar dataKey="income" name="Ingresos" fill={chart.colors.positive} {...chart.bar} />
                  <Bar
                    dataKey="expense"
                    name="Gastos"
                    fill={`url(#${patternId})`}
                    stroke={chart.colors.negative}
                    strokeWidth={1}
                    {...chart.bar}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ErrorBoundary>
          <details className="inicio-details">
            <summary>Ver las cifras del gráfico</summary>
            <Table
              caption="Ingresos, gastos y ahorro por mes"
              dense
              rows={series.points}
              rowKey={(point) => point.month}
              columns={[
                { id: 'month', header: 'Mes', rowHeader: true, cell: (point) => capitalize(formatMonth(point.month, locale, 'short')) },
                { id: 'income', header: 'Ingresos', numeric: true, cell: (point) => <Money amount={point.income} currency={series.currency} /> },
                { id: 'expense', header: 'Gastos', numeric: true, cell: (point) => <Money amount={point.expense} currency={series.currency} /> },
                {
                  id: 'net',
                  header: 'Ahorro',
                  numeric: true,
                  cell: (point) => <Money amount={point.net} currency={series.currency} tone="auto" signDisplay="exceptZero" />,
                },
              ]}
            />
          </details>
        </>
      )}
    </Block>
  );
}

// ── Gasto por categoría ─────────────────────────────────────────────────────

const MAX_SLICES = 6;

function CategorySpending({ month, monthName }: { month: YearMonth; monthName: string }) {
  const { locale } = useFormat();
  const range = monthRange(month);
  const breakdown = useReportCategoryBreakdown({ range }, 'expense');

  const top = breakdown?.slices.slice(0, MAX_SLICES) ?? [];
  const rest = breakdown?.slices.slice(MAX_SLICES) ?? [];
  const restAmount = rest.reduce((total, slice) => total + slice.amount, 0);
  const largest = top[0]?.amount ?? 0;

  return (
    <Block
      id="inicio-categorias"
      title={`Gasto por categoría en ${monthName}`}
      to={ledgerPath({ period: 'custom', from: range.from, to: range.to, types: ['expense'] })}
      linkLabel="Ver gastos"
    >
      {breakdown === undefined ? (
        <LoadingBlock shape="ledger" rows={4} />
      ) : breakdown.slices.length === 0 ? (
        <EmptyState
          icon={PieChart}
          size="sm"
          headingLevel={3}
          title="Sin gastos este mes"
          description="Los gastos que registres se repartirán aquí por categoría."
          action={<LinkButton to="/movimientos?nuevo=1">Registrar un gasto</LinkButton>}
        />
      ) : (
        <>
          <ul className="inicio-bars" aria-label={`Gasto por categoría en ${monthName}`}>
            {top.map((slice) => (
              <li key={slice.categoryId ?? 'sin-categoria'}>
                <Link
                  className="inicio-bar"
                  to={ledgerPath({
                    period: 'custom',
                    from: range.from,
                    to: range.to,
                    types: ['expense'],
                    ...(slice.categoryId === null ? { uncategorized: true } : { categoryIds: [slice.categoryId] }),
                  })}
                >
                  <span className="inicio-bar__head">
                    <CategoryIcon name={slice.icon} color={slice.color} size={18} />
                    <span className="inicio-bar__name truncate">{slice.name}</span>
                    <span className="num muted text-sm">{percentText(slice.pct, locale)}</span>
                    <Money amount={slice.amount} currency={breakdown.currency} />
                  </span>
                  <span className="inicio-bar__track" aria-hidden="true">
                    <span
                      className="inicio-bar__fill"
                      style={
                        {
                          '--swatch': slice.color,
                          '--progress': largest > 0 ? slice.amount / largest : 0,
                        } as CSSProperties
                      }
                    />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {rest.length > 0 && (
            <p className="split text-sm muted">
              <span>
                {rest.length === 1 ? 'Otra categoría' : `Otras ${rest.length} categorías`}
              </span>
              <Money amount={restAmount} currency={breakdown.currency} />
            </p>
          )}
          <p className="split rule-top inicio-total">
            <span className="eyebrow">Total gastado</span>
            <Money amount={breakdown.total} currency={breakdown.currency} strong />
          </p>
        </>
      )}
    </Block>
  );
}

// ── Últimos movimientos ─────────────────────────────────────────────────────

function RecentTransactions({ today, onCreate }: { today: ISODate; onCreate: () => void }) {
  const lookups = useLookups();
  const recent = useTransactions({ to: today }, { limit: 6 });
  const [editing, setEditing] = useState<Transaction | null>(null);

  return (
    <Block id="inicio-ultimos" title="Últimos movimientos" to={ROUTES.movimientos} linkLabel="Ver el libro">
      {!recent || !lookups ? (
        <LoadingBlock shape="ledger" rows={4} />
      ) : recent.length === 0 ? (
        <EmptyState
          icon={ReceiptText}
          size="sm"
          headingLevel={3}
          title="Aún no hay movimientos"
          description="Registra tu primer ingreso o gasto."
          action={
            <Button variant="primary" iconLeft={<Plus aria-hidden="true" />} onClick={onCreate}>
              Nuevo movimiento
            </Button>
          }
        />
      ) : (
        <Ledger label="Últimos movimientos">
          {recent.map((tx) => (
            <TransactionRow key={tx.id} transaction={tx} lookups={lookups} showDate onClick={() => setEditing(tx)} />
          ))}
        </Ledger>
      )}
      <TransactionForm open={editing !== null} transaction={editing} onClose={() => setEditing(null)} />
    </Block>
  );
}

// ── Presupuestos ────────────────────────────────────────────────────────────

function BudgetStatusBlock({ month, monthName }: { month: YearMonth; monthName: string }) {
  const summary = useBudgetsForMonth(month);
  const closest = summary ? [...summary.items].sort((a, b) => b.pct - a.pct).slice(0, 4) : [];

  return (
    <Block id="inicio-presupuestos" title="Presupuestos" to={budgetsPath(month)} linkLabel="Ver todos">
      {summary === undefined ? (
        <LoadingBlock shape="ledger" rows={3} />
      ) : summary.items.length === 0 ? (
        <EmptyState
          icon={WalletCards}
          size="sm"
          headingLevel={3}
          title={`Sin presupuestos en ${monthName}`}
          description="Pon un tope a las categorías que quieras vigilar."
          action={<LinkButton to={budgetsPath(month)}>Crear presupuesto</LinkButton>}
        />
      ) : (
        <>
          <ul className="inicio-meters">
            {closest.map((item) => {
              const state = progressState(item.spent, item.budget.amount, 'limit');
              return (
                <li key={item.budget.id} className="inicio-meter">
                  <p className="split">
                    <span className="inicio-meter__name truncate">
                      <CategoryIcon name={item.category.icon} color={item.category.color} size={18} />
                      <span className="truncate">{item.category.name}</span>
                    </span>
                    {state === 'exceeded' ? (
                      <Badge tone="negative">Excedido</Badge>
                    ) : state === 'warning' ? (
                      <Badge tone="warning">Cerca del tope</Badge>
                    ) : null}
                  </p>
                  <ProgressBar value={item.spent} max={item.budget.amount} label={`Gasto en ${item.category.name}`} size="sm" />
                  <p className="split text-sm muted">
                    <span>
                      <Money amount={item.spent} currency={summary.currency} /> de{' '}
                      <Money amount={item.budget.amount} currency={summary.currency} />
                    </span>
                    <span>
                      {item.remaining < 0 ? 'Te pasaste por ' : 'Quedan '}
                      <Money amount={Math.abs(item.remaining)} currency={summary.currency} tone={item.remaining < 0 ? 'negative' : 'neutral'} />
                    </span>
                  </p>
                </li>
              );
            })}
          </ul>
          {summary.items.length > closest.length && (
            <p className="text-sm muted">
              Se muestran los {closest.length} más cercanos al tope, de {summary.items.length}.
            </p>
          )}
        </>
      )}
    </Block>
  );
}

// ── Próximos vencimientos ───────────────────────────────────────────────────

interface UpcomingItem {
  key: string;
  date: ISODate;
  icon: ReactNode;
  title: string;
  kind: string;
  amount: ReactNode;
  to: string;
}

const UPCOMING_DAYS = 30;
const UPCOMING_MAX = 8;

function whenText(date: ISODate, today: ISODate, locale: string): string {
  const days = diffInDays(today, date);
  const text = formatDate(date, locale, 'medium').replace(/\s\d{4}$/, '');
  if (days === 0) return `Hoy, ${text}`;
  if (days === 1) return `Mañana, ${text}`;
  if (days < 0) return `${text} · hace ${-days === 1 ? '1 día' : `${-days} días`}`;
  return `${text} · en ${days} días`;
}

function templateAmount(
  template: { type: string; amount: number; accountId: string },
  lookups: Lookups,
): ReactNode {
  const currency = lookups.accounts.get(template.accountId)?.currency;
  if (template.type === 'income') return <Money amount={template.amount} currency={currency} signDisplay="always" tone="positive" />;
  if (template.type === 'expense') return <Money amount={-template.amount} currency={currency} />;
  return <Money amount={template.amount} currency={currency} tone="muted" />;
}

function Upcoming({ today }: { today: ISODate }) {
  const { locale } = useFormat();
  const lookups = useLookups();
  const balances = useAccountBalances();
  const debts = useDebtStatuses({ today });
  const rules = useRecurringRules({ includeInactive: false });
  const loading = !lookups || !balances || !debts || !rules;
  const horizon = addDays(today, UPCOMING_DAYS);

  const items: UpcomingItem[] = [];
  if (!loading) {
    for (const { account, balance } of balances) {
      if (account.type !== 'credit_card' || account.dueDay === undefined || balance >= 0) continue;
      items.push({
        key: `card-${account.id}`,
        date: nextDayOfMonth(account.dueDay, today),
        icon: <CreditCard aria-hidden="true" />,
        title: `Pago de ${account.name}`,
        kind: 'Tarjeta · deuda actual',
        amount: <Money amount={-balance} currency={account.currency} />,
        to: accountPath(account.id),
      });
    }
    for (const status of debts) {
      if (status.debt.dueDate === undefined || status.outstanding <= 0) continue;
      items.push({
        key: `debt-${status.debt.id}`,
        date: status.debt.dueDate,
        icon: <HandCoins aria-hidden="true" />,
        title: status.debt.name,
        kind: `Deuda · ${DEBT_DIRECTION_LABELS[status.debt.direction].toLowerCase()}`,
        amount: <Money amount={status.outstanding} currency={status.currency} />,
        to: ROUTES.deudas,
      });
    }
    for (const rule of rules) {
      if (rule.endDate !== undefined && rule.nextDate > rule.endDate) continue;
      items.push({
        key: `rule-${rule.id}`,
        date: rule.nextDate,
        icon: rule.template.type === 'transfer' ? <ArrowLeftRight aria-hidden="true" /> : <Repeat aria-hidden="true" />,
        title: movementTitle(rule.template, lookups),
        kind: rule.nextDate <= today ? 'Recurrente · pendiente de registrar' : 'Recurrente',
        amount: templateAmount(rule.template, lookups),
        to: rule.nextDate <= today ? '/movimientos?pendientes=1' : '/movimientos?vista=recurrentes',
      });
    }
  }
  const visible = items
    .filter((item) => item.date <= horizon)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.title.localeCompare(b.title, 'es')));
  const shown = visible.slice(0, UPCOMING_MAX);

  return (
    <Block id="inicio-vencimientos" title="Próximos vencimientos" to="/movimientos?vista=recurrentes" linkLabel="Ver recurrentes">
      {loading ? (
        <LoadingBlock shape="ledger" rows={3} />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          size="sm"
          headingLevel={3}
          title={`Nada vence en los próximos ${UPCOMING_DAYS} días`}
          description="Aquí verás los pagos de tarjetas, las deudas con fecha y tus movimientos recurrentes."
          action={<LinkButton to={ROUTES.deudas}>Registrar una deuda</LinkButton>}
        />
      ) : (
        <>
          <Ledger label="Próximos vencimientos" dense>
            {shown.map((item) => (
              <LedgerRow
                key={item.key}
                to={item.to}
                leading={item.icon}
                title={item.title}
                meta={
                  <>
                    {item.date < today && <span className="text-negative">Vencido · </span>}
                    {item.kind}
                  </>
                }
                amount={item.amount}
                amountMeta={whenText(item.date, today, locale)}
              />
            ))}
          </Ledger>
          {visible.length > shown.length && (
            <p className="text-sm muted">Y {visible.length - shown.length} más en los próximos {UPCOMING_DAYS} días.</p>
          )}
        </>
      )}
    </Block>
  );
}

// ── Metas ───────────────────────────────────────────────────────────────────

function Goals() {
  const { locale } = useFormat();
  const goals = useGoalsProgress();
  const shown = goals
    ? [...goals].sort((a, b) => Number(a.completed) - Number(b.completed) || b.pct - a.pct).slice(0, 3)
    : [];

  return (
    <Block id="inicio-metas" title="Metas" to={ROUTES.metas} linkLabel="Ver todas">
      {goals === undefined ? (
        <LoadingBlock shape="ledger" rows={2} />
      ) : goals.length === 0 ? (
        <EmptyState
          icon={Target}
          size="sm"
          headingLevel={3}
          title="Aún no hay metas"
          description="Ponle nombre e importe a lo que quieres ahorrar y sigue su avance."
          action={<LinkButton to={ROUTES.metas}>Crear una meta</LinkButton>}
        />
      ) : (
        <ul className="inicio-meters">
          {shown.map((progress) => (
            <li key={progress.goal.id} className="inicio-meter">
              <p className="split">
                <span className="inicio-meter__name truncate">
                  <span className="swatch-dot" style={{ '--swatch': progress.goal.color } as CSSProperties} />
                  <span className="truncate">{progress.goal.name}</span>
                </span>
                {progress.completed ? (
                  <Badge tone="positive">Completada</Badge>
                ) : progress.overdue ? (
                  <Badge tone="warning">Fecha pasada</Badge>
                ) : (
                  <span className="num text-sm muted">{percentText(progress.pct, locale)}</span>
                )}
              </p>
              <ProgressBar
                value={progress.saved}
                max={progress.goal.targetAmount}
                mode="goal"
                size="sm"
                label={`Avance de ${progress.goal.name}`}
              />
              <p className="split text-sm muted">
                <span>
                  <Money amount={progress.saved} currency={progress.currency} /> de{' '}
                  <Money amount={progress.goal.targetAmount} currency={progress.currency} />
                </span>
                {progress.goal.targetDate !== undefined && !progress.completed && (
                  <span>Para el {formatDate(progress.goal.targetDate, locale, 'medium')}</span>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}
