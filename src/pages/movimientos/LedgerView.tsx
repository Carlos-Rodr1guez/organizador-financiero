import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Pencil, Plus, Search, SearchX, SlidersHorizontal, Trash2, TriangleAlert, ReceiptText } from 'lucide-react';
import { countsAsIncomeOrExpense } from '@/domain/calc/debts';
import type { ISODate, Minor, Settings, Transaction } from '@/domain/types';
import {
  TransactionRow,
  errorMessage,
  movementTitle,
  useLookups,
  type Lookups,
} from '@/features/movimientos';
import {
  useSettings,
  useTags,
  useTransactionCount,
  useTransactionTotals,
  useTransactions,
} from '@/hooks/queries';
import { addDays, formatDate, todayISO } from '@/lib/dates';
import { convertToBase } from '@/lib/money';
import { deleteTransaction, duplicateTransaction, type TransactionFilters } from '@/services/transactions';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  Input,
  LedgerGroup,
  LedgerHeader,
  LoadingBlock,
  Menu,
  Money,
  Select,
  Stat,
  StatGroup,
  useFormat,
  useToast,
} from '@/ui';
import { FiltersSheet } from './FiltersSheet';
import {
  EMPTY_QUERY,
  PERIOD_OPTIONS,
  countPanelFilters,
  hasAnyFilter,
  toFilters,
  type LedgerQuery,
  type PeriodKey,
} from './filters';

const PAGE_SIZE = 100;

interface LedgerViewProps {
  query: LedgerQuery;
  onQueryChange: (query: LedgerQuery, options?: { replace?: boolean }) => void;
  onEdit: (transaction: Transaction) => void;
  onCreate: () => void;
}

/** Libro de movimientos: buscador, periodo, filtros, totales del filtro y lista agrupada por día. */
export function LedgerView({ query, onQueryChange, onEdit, onCreate }: LedgerViewProps) {
  const today = todayISO();
  const filters = toFilters(query, today);
  const lookups = useLookups();
  const tags = useTags();
  const settings = useSettings();
  const totals = useTransactionTotals(filters);
  const overall = useTransactionCount();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const panelCount = countPanelFilters(query);

  const changePeriod = (period: PeriodKey) => {
    if (period === 'custom') {
      onQueryChange({ ...query, period });
      setFiltersOpen(true);
    } else {
      onQueryChange({ ...query, period, from: '', to: '' });
    }
  };

  return (
    <div className="stack movs-view">
      <div className="movs-toolbar">
        <Input
          type="search"
          wrapperClassName="movs-toolbar__search"
          aria-label="Buscar en notas y etiquetas"
          placeholder="Buscar en notas y etiquetas"
          leading={<Search size={18} />}
          value={query.text}
          onChange={(event) => onQueryChange({ ...query, text: event.currentTarget.value }, { replace: true })}
          enterKeyHint="search"
        />
        <Select
          wrapperClassName="movs-toolbar__period"
          aria-label="Periodo"
          value={query.period}
          onChange={(event) => changePeriod(event.currentTarget.value as PeriodKey)}
          options={PERIOD_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
        />
        <Button
          iconLeft={<SlidersHorizontal aria-hidden="true" size={18} />}
          onClick={() => setFiltersOpen(true)}
          aria-haspopup="dialog"
        >
          {panelCount === 0 ? 'Filtros' : `Filtros (${panelCount})`}
        </Button>
        {hasAnyFilter(query) && (
          <Button variant="ghost" onClick={() => onQueryChange(EMPTY_QUERY)}>
            Quitar filtros
          </Button>
        )}
      </div>

      {query.period === 'custom' && (query.from !== '' || query.to !== '') && (
        <p className="text-sm muted">
          {filters.from !== undefined ? `Desde el ${formatDate(filters.from, settings?.locale, 'medium')}` : 'Desde el inicio'}
          {filters.to !== undefined ? ` hasta el ${formatDate(filters.to, settings?.locale, 'medium')}` : ' hasta hoy y en adelante'}
          .
        </p>
      )}

      {totals === undefined ? (
        <LoadingBlock shape="stats" label="Calculando totales…" />
      ) : (
        totals.count > 0 && (
          <section className="section" aria-label="Totales del filtro">
            <StatGroup label="Totales del filtro">
              <Stat label="Ingresos" value={<Money amount={totals.income} currency={totals.currency} tone="positive" />} />
              <Stat label="Gastos" value={<Money amount={totals.expense} currency={totals.currency} />} />
              <Stat
                label="Neto"
                value={
                  <Money amount={totals.net} currency={totals.currency} tone="auto" signDisplay="exceptZero" strong />
                }
                hint={totals.count === 1 ? '1 movimiento' : `${totals.count} movimientos`}
              />
            </StatGroup>
            {totals.missingRates.length > 0 && (
              <p className="notice">
                <TriangleAlert aria-hidden="true" size={18} />
                <span>
                  Los totales no incluyen los movimientos en {totals.missingRates.join(', ')} porque falta su tipo
                  de cambio. <Link to="/ajustes">Añádelo en Ajustes</Link>.
                </span>
              </p>
            )}
          </section>
        )
      )}

      {!lookups || !settings || totals === undefined || overall === undefined ? (
        <LoadingBlock shape="ledger" rows={8} label="Cargando movimientos…" />
      ) : overall === 0 ? (
        <EmptyState
          icon={ReceiptText}
          title="Aún no hay movimientos"
          description="Registra tu primer ingreso, gasto o transferencia para empezar a llevar el libro."
          action={
            <Button variant="primary" iconLeft={<Plus aria-hidden="true" />} onClick={onCreate}>
              Nuevo movimiento
            </Button>
          }
        />
      ) : totals.count === 0 ? (
        <EmptyState
          icon={SearchX}
          title="Ningún movimiento coincide"
          description="Prueba con otro periodo o quita algún filtro."
          action={
            <Button onClick={() => onQueryChange({ ...EMPTY_QUERY, period: 'all' })}>Ver todo el historial</Button>
          }
          secondaryAction={
            <Button variant="ghost" iconLeft={<Plus aria-hidden="true" />} onClick={onCreate}>
              Nuevo movimiento
            </Button>
          }
        />
      ) : (
        <LedgerList
          key={JSON.stringify(filters)}
          filters={filters}
          total={totals.count}
          lookups={lookups}
          settings={settings}
          today={today}
          onEdit={onEdit}
        />
      )}

      <FiltersSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        query={query}
        onChange={(next) => onQueryChange(next, { replace: true })}
        accounts={lookups ? [...lookups.accounts.values()] : []}
        categories={lookups ? [...lookups.categories.values()] : []}
        tags={tags ?? []}
        resultCount={totals?.count}
      />
    </div>
  );
}

interface DayGroup {
  date: ISODate;
  items: Transaction[];
}

function groupByDay(rows: readonly Transaction[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && last.date === row.date) last.items.push(row);
    else groups.push({ date: row.date, items: [row] });
  }
  return groups;
}

/** Neto del día (ingresos − gastos) en moneda base; `null` si el día solo tiene transferencias o movimientos de deuda. */
function dayNet(items: readonly Transaction[], lookups: Lookups, settings: Settings): Minor | null {
  let net = 0;
  let counted = false;
  for (const tx of items) {
    if (!countsAsIncomeOrExpense(tx)) continue;
    const currency = lookups.accounts.get(tx.accountId)?.currency;
    if (currency === undefined) continue;
    const inBase = convertToBase(tx.amount, currency, settings);
    if (inBase === null) continue;
    net += tx.type === 'income' ? inBase : -inBase;
    counted = true;
  }
  return counted ? net : null;
}

interface LedgerListProps {
  filters: TransactionFilters;
  total: number;
  lookups: Lookups;
  settings: Settings;
  today: ISODate;
  onEdit: (transaction: Transaction) => void;
}

function LedgerList({ filters, total, lookups, settings, today, onEdit }: LedgerListProps) {
  const toast = useToast();
  const { locale } = useFormat();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [deleting, setDeleting] = useState<Transaction | null>(null);
  const rows = useTransactions(filters, { limit });
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const loaded = rows?.length ?? 0;
  const hasMore = rows !== undefined && loaded < total;
  // La página pedida ya llegó entera: se puede pedir la siguiente.
  const ready = rows !== undefined && loaded >= Math.min(limit, total);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore || !ready || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setLimit((current) => current + PAGE_SIZE);
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, ready, limit]);

  if (rows === undefined) return <LoadingBlock shape="ledger" rows={8} label="Cargando movimientos…" />;

  let groups = groupByDay(rows);
  // El último día cargado puede estar incompleto: se muestra con la página siguiente.
  let lastDayPartial = false;
  if (hasMore) {
    if (groups.length > 1) groups = groups.slice(0, -1);
    else lastDayPartial = true;
  }
  const shown = groups.reduce((count, group) => count + group.items.length, 0);

  const duplicate = async (tx: Transaction) => {
    try {
      const copy = await duplicateTransaction(tx.id);
      toast.success('Movimiento duplicado con fecha de hoy', {
        action: { label: 'Editar', onClick: () => onEdit(copy) },
      });
    } catch (error) {
      toast.error(errorMessage(error, 'No se pudo duplicar el movimiento.'));
    }
  };

  const dayTitle = (date: ISODate): string => {
    const text = formatDate(date, locale, 'long');
    if (date === today) return `Hoy · ${text}`;
    if (date === addDays(today, -1)) return `Ayer · ${text}`;
    return text;
  };

  return (
    <div className="movs-list">
      {/* Rótulos de columna: solo se ven cuando las filas se reparten en columnas (escritorio). */}
      <LedgerHeader sticky leading actions title="Descripción" details={['Categoría', 'Cuenta']} amount="Importe" />
      {groups.map((group, index) => {
        const partial = lastDayPartial && index === groups.length - 1;
        const net = partial ? null : dayNet(group.items, lookups, settings);
        return (
          <LedgerGroup
            key={group.date}
            title={dayTitle(group.date)}
            aside={
              net === null ? undefined : (
                <>
                  <span className="sr-only">Neto del día: </span>
                  <Money amount={net} currency={settings.baseCurrency} signDisplay="exceptZero" />
                </>
              )
            }
          >
            {group.items.map((tx) => {
              const name = movementTitle(tx, lookups);
              return (
                <TransactionRow
                  key={tx.id}
                  transaction={tx}
                  lookups={lookups}
                  onClick={() => onEdit(tx)}
                  actions={
                    <Menu
                      label={`Acciones de ${name}`}
                      items={[
                        { id: 'edit', label: 'Editar', icon: <Pencil aria-hidden="true" />, onSelect: () => onEdit(tx) },
                        {
                          id: 'duplicate',
                          label: 'Duplicar con fecha de hoy',
                          icon: <Copy aria-hidden="true" />,
                          onSelect: () => void duplicate(tx),
                        },
                        {
                          id: 'delete',
                          label: 'Eliminar',
                          icon: <Trash2 aria-hidden="true" />,
                          danger: true,
                          separatorBefore: true,
                          onSelect: () => setDeleting(tx),
                        },
                      ]}
                    />
                  }
                />
              );
            })}
          </LedgerGroup>
        );
      })}

      <div className="movs-list__foot" ref={sentinelRef}>
        <p className="text-sm muted" role="status">
          {hasMore ? `Mostrando ${shown} de ${total} movimientos` : total === 1 ? '1 movimiento' : `${total} movimientos`}
        </p>
        {hasMore && (
          <Button onClick={() => setLimit((current) => current + PAGE_SIZE)} loading={!ready}>
            Mostrar más
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={deleting ? `¿Eliminar «${movementTitle(deleting, lookups)}»?` : ''}
        description={
          deleting?.type === 'transfer'
            ? 'Se borra la transferencia y cambian los saldos de las dos cuentas. Si era el aporte a una meta, el aporte se borra también. No se puede deshacer.'
            : deleting?.debtId !== undefined
              ? 'Se borra el movimiento, cambia el saldo de la cuenta y deja de contar como pago de la deuda. No se puede deshacer.'
              : 'Se borra el movimiento y cambia el saldo de la cuenta. No se puede deshacer.'
        }
        onConfirm={async () => {
          if (!deleting) return;
          await deleteTransaction(deleting.id);
          toast.success('Movimiento eliminado');
        }}
      />
    </div>
  );
}
