import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Archive,
  ArchiveRestore,
  CreditCard,
  Pencil,
  Plus,
  ReceiptText,
  Scale,
  SearchX,
  Trash2,
} from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { balanceDelta } from '@/domain/calc/balances';
import { ACCOUNT_TYPE_LABELS } from '@/domain/constants';
import type { Account, ISODate, Minor, Transaction } from '@/domain/types';
import { TransactionForm, TransactionRow, errorMessage, useLookups } from '@/features/movimientos';
import {
  useAccount,
  useAccountBalances,
  useCreditCardSummary,
  useSettings,
  useTransactions,
} from '@/hooks/queries';
import { addDays, addMonths, formatDate, todayISO, weekRange } from '@/lib/dates';
import { addMoney, convertToBase, formatMoney } from '@/lib/money';
import { ROUTES } from '@/routes';
import { unarchiveAccount, type CreditCardSummary } from '@/services/accounts';
import {
  Badge,
  Button,
  EmptyState,
  ErrorBoundary,
  Ledger,
  LinkButton,
  LoadingBlock,
  Menu,
  Money,
  PageHeader,
  ProgressBar,
  SegmentedControl,
  Stat,
  StatGroup,
  Table,
  seriesColor,
  useChartTheme,
  useFormat,
  useToast,
  type MenuItem,
} from '@/ui';
import { ledgerPath } from '../movimientos/filters';
import { AccountDialogs, type AccountAction } from './AccountDialogs';
import './cuentas.css';

const PAGE_SIZE = 50;

type Span = '30d' | '90d' | '12m';
const SPAN_OPTIONS: ReadonlyArray<{ value: Span; label: string }> = [
  { value: '30d', label: '30 días' },
  { value: '90d', label: '3 meses' },
  { value: '12m', label: '12 meses' },
];

interface BalancePoint {
  date: ISODate;
  balance: Minor;
}

/** Fechas de muestreo: diarias en 30 y 90 días; fin de cada semana (y hoy) en 12 meses. */
function sampleDates(span: Span, today: ISODate): ISODate[] {
  if (span !== '12m') {
    const days = span === '30d' ? 30 : 90;
    return Array.from({ length: days }, (_, index) => addDays(today, index - (days - 1)));
  }
  const dates: ISODate[] = [];
  let cursor = weekRange(addMonths(today, -12)).to;
  while (cursor < today) {
    dates.push(cursor);
    cursor = addDays(cursor, 7);
  }
  dates.push(today);
  return dates;
}

/** Saldo al cierre de cada fecha, en una sola pasada por los movimientos (ascendentes). */
function balanceSeries(account: Account, ascending: readonly Transaction[], dates: readonly ISODate[]): BalancePoint[] {
  const points: BalancePoint[] = [];
  let balance = account.openingBalance;
  let index = 0;
  for (const date of dates) {
    while (index < ascending.length) {
      const tx = ascending[index];
      if (!tx || tx.date > date) break;
      balance = addMoney(balance, balanceDelta(tx, account.id));
      index += 1;
    }
    points.push({ date, balance });
  }
  return points;
}

export default function CuentaDetallePage() {
  const { id } = useParams();
  const account = useAccount(id);

  if (account === undefined) {
    return (
      <div className="page">
        <LoadingBlock shape="page" label="Cargando cuenta…" />
      </div>
    );
  }
  if (account === null) {
    return (
      <div className="page">
        <PageHeader title="Cuenta no encontrada" backTo={ROUTES.cuentas} backLabel="Cuentas" />
        <EmptyState
          icon={SearchX}
          title="Esta cuenta ya no existe"
          description="Puede que se haya eliminado. Vuelve a la lista para ver tus cuentas."
          action={
            <LinkButton variant="primary" to={ROUTES.cuentas}>
              Ver cuentas
            </LinkButton>
          }
        />
      </div>
    );
  }
  return <AccountDetail key={account.id} account={account} />;
}

function AccountDetail({ account }: { account: Account }) {
  const toast = useToast();
  const navigate = useNavigate();
  const { locale } = useFormat();
  const today = todayISO();
  const settings = useSettings();
  const lookups = useLookups();
  const accountCount = useAccountBalances({ includeArchived: true })?.length ?? 0;
  const transactions = useTransactions({ accountIds: [account.id] });
  const isCard = account.type === 'credit_card';
  const card = useCreditCardSummary(isCard ? account.id : undefined, today);

  const [action, setAction] = useState<AccountAction | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [span, setSpan] = useState<Span>('90d');
  const [limit, setLimit] = useState(PAGE_SIZE);

  const ascending = useMemo(() => (transactions ? [...transactions].reverse() : undefined), [transactions]);
  const series = useMemo(
    () => (ascending ? balanceSeries(account, ascending, sampleDates(span, today)) : undefined),
    [account, ascending, span, today],
  );
  // Saldo A HOY (igual que la lista de cuentas e Inicio): los movimientos con
  // fecha futura aún no han ocurrido y se avisan aparte.
  const balance = useMemo(
    () =>
      ascending?.reduce(
        (total, tx) => (tx.date > today ? total : addMoney(total, balanceDelta(tx, account.id))),
        account.openingBalance,
      ),
    [account, ascending, today],
  );
  const upcoming = transactions?.filter((tx) => tx.date > today).length ?? 0;
  const inBase =
    balance !== undefined && settings && account.currency !== settings.baseCurrency
      ? convertToBase(balance, account.currency, settings)
      : undefined;

  const reactivate = async () => {
    try {
      await unarchiveAccount(account.id);
      toast.success('Cuenta reactivada');
    } catch (error) {
      toast.error(errorMessage(error, 'No se pudo reactivar la cuenta.'));
    }
  };

  const menuItems: MenuItem[] = [
    { id: 'edit', label: 'Editar cuenta', icon: <Pencil aria-hidden="true" />, onSelect: () => setAction({ kind: 'edit', account }) },
    ...(account.archived
      ? []
      : [
          {
            id: 'adjust',
            label: 'Ajustar saldo',
            icon: <Scale aria-hidden="true" />,
            onSelect: () => setAction({ kind: 'adjust', account }),
          },
        ]),
    account.archived
      ? { id: 'unarchive', label: 'Reactivar', icon: <ArchiveRestore aria-hidden="true" />, separatorBefore: true, onSelect: () => void reactivate() }
      : {
          id: 'archive',
          label: 'Archivar',
          icon: <Archive aria-hidden="true" />,
          separatorBefore: true,
          onSelect: () => setAction({ kind: 'archive', account }),
        },
    {
      id: 'delete',
      label: 'Eliminar',
      icon: <Trash2 aria-hidden="true" />,
      danger: true,
      onSelect: () => setAction({ kind: 'delete', account }),
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title={account.name}
        subtitle={
          <>
            {ACCOUNT_TYPE_LABELS[account.type]} · {account.currency} {account.archived && <Badge>Archivada</Badge>}
          </>
        }
        backTo={ROUTES.cuentas}
        backLabel="Cuentas"
        actions={
          <>
            {!account.archived && isCard && (
              <Button
                variant="primary"
                iconLeft={<CreditCard aria-hidden="true" />}
                onClick={() => setAction({ kind: 'pay', account })}
              >
                Pagar tarjeta
              </Button>
            )}
            {!account.archived && (
              <Button
                variant={isCard ? 'secondary' : 'primary'}
                iconLeft={<Plus aria-hidden="true" />}
                onClick={() => setCreating(true)}
              >
                Nuevo movimiento
              </Button>
            )}
            <Menu label={`Más acciones de ${account.name}`} items={menuItems} />
          </>
        }
      />

      {account.archived && (
        <p className="notice notice--info">
          <Archive aria-hidden="true" size={18} />
          <span>Esta cuenta está archivada: conserva su historial, pero no admite movimientos nuevos.</span>
        </p>
      )}

      <section className="section" aria-label="Saldo">
        {balance === undefined || (isCard && card === undefined) ? (
          <LoadingBlock shape="stats" />
        ) : (
          <>
            <StatGroup label="Saldo de la cuenta">
              <Stat
                size="lg"
                label={isCard ? (balance > 0 ? 'Saldo a favor' : 'Deuda actual') : 'Saldo actual'}
                value={
                  isCard ? (
                    <Money amount={Math.abs(balance)} currency={account.currency} tone={balance < 0 ? 'negative' : 'neutral'} />
                  ) : (
                    <Money amount={balance} currency={account.currency} tone={balance < 0 ? 'negative' : 'neutral'} />
                  )
                }
                hint={
                  <>
                    {inBase !== undefined &&
                      (inBase === null ? (
                        <>Sin tipo de cambio para {account.currency}. </>
                      ) : (
                        <>
                          ≈ <Money amount={isCard ? Math.abs(inBase) : inBase} /> ·{' '}
                        </>
                      ))}
                    {upcoming > 0
                      ? `Sin contar ${upcoming === 1 ? '1 movimiento' : `${upcoming} movimientos`} con fecha futura`
                      : `Saldo inicial: ${formatMoney(account.openingBalance, account.currency, locale)}`}
                  </>
                }
              />
              {isCard && card && <CardStats card={card} locale={locale} />}
            </StatGroup>
            {isCard && card && card.creditLimit !== null && (
              <div className="panel">
                <ProgressBar value={card.debt} max={card.creditLimit} label="Uso de la línea de crédito" />
                <p className="split text-sm muted">
                  <span>
                    Usado <Money amount={card.debt} currency={card.currency} /> de{' '}
                    <Money amount={card.creditLimit} currency={card.currency} />
                  </span>
                  {card.utilizationPct !== null && (
                    <span className="num">{formatPercent(card.utilizationPct, locale)}</span>
                  )}
                </p>
              </div>
            )}
            {isCard && card && card.creditLimit === null && card.nextClosingDate === null && card.nextDueDate === null && (
              <p className="notice notice--info">
                <CreditCard aria-hidden="true" size={18} />
                <span>
                  Añade la línea de crédito y los días de cierre y vencimiento para ver el crédito disponible y
                  las próximas fechas.{' '}
                  <button type="button" className="cuentas-inline-action" onClick={() => setAction({ kind: 'edit', account })}>
                    Editar cuenta
                  </button>
                </span>
              </p>
            )}
          </>
        )}
      </section>

      <div className="grid-12 cuentas-detail">
        <section className="section col-7 aside-sticky cuentas-evolution" aria-labelledby="cuenta-evolucion">
          <div className="section-head">
            <h2 id="cuenta-evolucion">Evolución del saldo</h2>
          </div>
          <SegmentedControl label="Periodo del gráfico" options={SPAN_OPTIONS} value={span} onChange={setSpan} />
          {series === undefined ? (
            <LoadingBlock shape="text" rows={6} />
          ) : transactions && transactions.length === 0 ? (
            <EmptyState
              icon={ReceiptText}
              size="sm"
              headingLevel={3}
              title="Sin movimientos todavía"
              description="El saldo se dibuja a partir de los movimientos de la cuenta."
              action={
                account.archived ? undefined : (
                  <Button variant="primary" iconLeft={<Plus aria-hidden="true" />} onClick={() => setCreating(true)}>
                    Nuevo movimiento
                  </Button>
                )
              }
            />
          ) : (
            <ErrorBoundary>
              <BalanceChart account={account} points={series} />
            </ErrorBoundary>
          )}
        </section>

        <section className="section col-5" aria-labelledby="cuenta-movimientos">
          <div className="section-head">
            <h2 id="cuenta-movimientos">Movimientos</h2>
            {transactions && transactions.length > 0 && (
              <Link to={ledgerPath({ accountIds: [account.id], period: 'all' })}>Ver en el libro</Link>
            )}
          </div>
          {!transactions || !lookups ? (
            <LoadingBlock shape="ledger" />
          ) : transactions.length === 0 ? (
            <EmptyState
              icon={ReceiptText}
              size="sm"
              headingLevel={3}
              title="Esta cuenta no tiene movimientos"
              description="Registra un ingreso, un gasto o una transferencia para verlo aquí."
              action={
                account.archived ? undefined : (
                  <Button iconLeft={<Plus aria-hidden="true" />} onClick={() => setCreating(true)}>
                    Nuevo movimiento
                  </Button>
                )
              }
            />
          ) : (
            <>
              <Ledger label={`Movimientos de ${account.name}`}>
                {transactions.slice(0, limit).map((tx) => (
                  <TransactionRow
                    key={tx.id}
                    transaction={tx}
                    lookups={lookups}
                    perspectiveAccountId={account.id}
                    showDate
                    onClick={() => setEditing(tx)}
                  />
                ))}
              </Ledger>
              <div className="cluster cluster--between">
                <p className="text-sm muted" role="status">
                  {transactions.length > limit
                    ? `Mostrando ${limit} de ${transactions.length} movimientos`
                    : transactions.length === 1
                      ? '1 movimiento'
                      : `${transactions.length} movimientos`}
                </p>
                {transactions.length > limit && (
                  <Button onClick={() => setLimit((current) => current + PAGE_SIZE)}>Mostrar más</Button>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      <AccountDialogs
        action={action}
        onClose={() => setAction(null)}
        accountCount={accountCount}
        onDeleted={() => navigate(ROUTES.cuentas, { replace: true })}
      />
      <TransactionForm
        open={creating || editing !== null}
        transaction={editing}
        defaults={{ accountId: account.id }}
        onClose={() => {
          setCreating(false);
          setEditing(null);
        }}
      />
    </div>
  );
}

function formatPercent(pct: number, locale: string): string {
  let formatter: Intl.NumberFormat;
  try {
    formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  } catch {
    formatter = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 1 });
  }
  return `${formatter.format(pct)} %`;
}

function daysText(days: number | null): string | undefined {
  if (days === null) return undefined;
  if (days === 0) return 'Hoy';
  if (days === 1) return 'Mañana';
  return `En ${days} días`;
}

function CardStats({ card, locale }: { card: CreditCardSummary; locale: string }) {
  return (
    <>
      {card.availableCredit !== null && (
        <Stat
          label="Crédito disponible"
          value={
            <Money amount={card.availableCredit} currency={card.currency} tone={card.availableCredit < 0 ? 'negative' : 'neutral'} />
          }
          hint={card.availableCredit < 0 ? 'Línea de crédito excedida' : undefined}
        />
      )}
      {card.statementBalance !== null && (
        <Stat
          label="Facturado pendiente"
          value={<Money amount={card.statementBalance} currency={card.currency} />}
          hint="Deuda al último cierre menos los pagos posteriores"
        />
      )}
      {card.nextClosingDate !== null && (
        <Stat
          label="Próximo cierre"
          value={<span className="cuentas-stat-date">{formatDate(card.nextClosingDate, locale, 'medium')}</span>}
          hint={daysText(card.daysUntilClosing)}
        />
      )}
      {card.nextDueDate !== null && (
        <Stat
          label="Vencimiento del pago"
          value={<span className="cuentas-stat-date">{formatDate(card.nextDueDate, locale, 'medium')}</span>}
          hint={daysText(card.daysUntilDue)}
        />
      )}
    </>
  );
}

function BalanceChart({ account, points }: { account: Account; points: readonly BalancePoint[] }) {
  const chart = useChartTheme();
  const { locale } = useFormat();
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;

  let min = first;
  let max = first;
  for (const point of points) {
    if (point.balance < min.balance) min = point;
    if (point.balance > max.balance) max = point;
  }
  const change = last.balance - first.balance;
  const crossesZero = min.balance < 0 && max.balance > 0;
  const shortDate = (date: ISODate) => formatDate(date, locale, 'medium').replace(/\s\d{4}$/, '');
  const money = (value: Minor, compact = false) => formatMoney(value, account.currency, locale, { compact });
  const data = points.map((point) => ({ date: point.date, balance: point.balance }));

  return (
    <div className="stack">
      <div className="panel">
        <div className="cuentas-chart" role="img" aria-label={`Saldo de ${account.name} del ${formatDate(first.date, locale, 'medium')} al ${formatDate(last.date, locale, 'medium')}: de ${money(first.balance)} a ${money(last.balance)}.`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 40, bottom: 0, left: 0 }}>
              <CartesianGrid {...chart.grid} />
              <XAxis dataKey="date" {...chart.axis} tickFormatter={(value: string) => shortDate(value)} minTickGap={48} />
              <YAxis
                {...chart.axis}
                width={96}
                domain={['auto', 'auto']}
                tickFormatter={(value: number) => money(Math.round(value), true)}
              />
              <Tooltip
                {...chart.tooltip}
                labelFormatter={(label) => (typeof label === 'string' ? formatDate(label, locale, 'medium') : '')}
                formatter={(value) => [money(Math.round(Number(value))), 'Saldo']}
              />
              {crossesZero && <ReferenceLine y={0} stroke={chart.colors.rule} />}
              <Line
                type="stepAfter"
                dataKey="balance"
                name="Saldo"
                stroke={seriesColor(account.color, chart)}
                {...chart.line}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <StatGroup label="Resumen del periodo">
        <Stat
          label="Variación"
          value={<Money amount={change} currency={account.currency} signDisplay="exceptZero" tone="auto" />}
          hint={`Desde el ${formatDate(first.date, locale, 'medium')}`}
        />
        <Stat
          label="Mínimo"
          value={<Money amount={min.balance} currency={account.currency} />}
          hint={formatDate(min.date, locale, 'medium')}
        />
        <Stat
          label="Máximo"
          value={<Money amount={max.balance} currency={account.currency} />}
          hint={formatDate(max.date, locale, 'medium')}
        />
      </StatGroup>

      <details className="cuentas-details">
        <summary>Ver las cifras del gráfico</summary>
        <Table
          caption={`Saldo de ${account.name} por fecha`}
          dense
          rows={[...points].reverse()}
          rowKey={(point) => point.date}
          columns={[
            { id: 'date', header: 'Fecha', rowHeader: true, cell: (point) => formatDate(point.date, locale, 'medium') },
            {
              id: 'balance',
              header: 'Saldo al cierre del día',
              numeric: true,
              cell: (point) => <Money amount={point.balance} currency={account.currency} />,
            },
          ]}
        />
      </details>
    </div>
  );
}
