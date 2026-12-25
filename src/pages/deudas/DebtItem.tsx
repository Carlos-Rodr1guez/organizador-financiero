import { useId, useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, CircleCheck, HandCoins, Pencil, RotateCcw, Trash2, TriangleAlert } from 'lucide-react';
import type { Account, ID, ISODate, Transaction } from '@/domain/types';
import { useDebtPayments } from '@/hooks/queries';
import { formatDate } from '@/lib/dates';
import { formatNumber } from '@/lib/money';
import {
  buildAmortizationSchedule,
  closeDebt,
  reopenDebt,
  type AmortizationRow,
  type AmortizationSchedule,
  type DebtStatus,
} from '@/services/debts';
import { deleteTransaction } from '@/services/transactions';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  Ledger,
  LedgerRow,
  LoadingBlock,
  Menu,
  Money,
  ProgressBar,
  Table,
  cx,
  useFormat,
  useToast,
  type MenuItem,
  type TableColumn,
} from '@/ui';
import { formatRatePct, monthsUntil, parseMonths } from './rate';

export interface DebtItemProps {
  status: DebtStatus;
  accountById: ReadonlyMap<ID, Account>;
  today: ISODate;
  onPay: (status: DebtStatus) => void;
  onEdit: (status: DebtStatus) => void;
  onDelete: (status: DebtStatus) => void;
}

/** Filas de la tabla de amortización visibles antes de «Ver todas». */
const PREVIEW_ROWS = 12;

function days(count: number): string {
  return count === 1 ? '1 día' : `${count} días`;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="deudas-fact">
      <dt className="eyebrow">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

// ── Pagos registrados ───────────────────────────────────────────────────────

function DebtPayments({ status, accountById, onPay }: Pick<DebtItemProps, 'status' | 'accountById' | 'onPay'>) {
  const toast = useToast();
  const { locale } = useFormat();
  const { debt, currency } = status;
  const iOwe = debt.direction === 'i_owe';
  const payments = useDebtPayments(debt.id);
  const [removing, setRemoving] = useState<Transaction | null>(null);
  const noun = iOwe ? 'pago' : 'cobro';

  if (payments === undefined || payments === null) {
    return <LoadingBlock shape="ledger" rows={3} label={`Cargando ${noun}s…`} />;
  }

  return (
    <>
      {payments.length === 0 ? (
        <EmptyState
          size="sm"
          headingLevel={4}
          title={iOwe ? 'Aún no hay pagos' : 'Aún no hay cobros'}
          description={`Cada ${noun} crea un movimiento en la cuenta que elijas y reduce el pendiente.`}
          action={
            !debt.closed && status.outstanding > 0 ? (
              <Button variant="primary" onClick={() => onPay(status)}>
                {iOwe ? 'Registrar pago' : 'Registrar cobro'}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Ledger label={iOwe ? `Pagos de ${debt.name}` : `Cobros de ${debt.name}`} dense>
          {payments.map((payment) => {
            const meta = [accountById.get(payment.accountId)?.name ?? '', payment.note].filter(
              (part) => part !== '',
            );
            return (
              <LedgerRow
                key={payment.id}
                title={formatDate(payment.date, locale)}
                meta={meta.length > 0 ? meta.join(' · ') : undefined}
                amount={<Money amount={payment.amount} currency={currency} />}
                actions={
                  <IconButton
                    label={`Eliminar ${noun} del ${formatDate(payment.date, locale)}`}
                    onClick={() => setRemoving(payment)}
                  >
                    <Trash2 aria-hidden />
                  </IconButton>
                }
              />
            );
          })}
        </Ledger>
      )}
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          await deleteTransaction(removing.id);
          toast.success(iOwe ? 'Pago eliminado' : 'Cobro eliminado');
        }}
        title={removing ? `¿Eliminar el ${noun} del ${formatDate(removing.date, locale)}?` : ''}
        description={`Se borra el movimiento de la cuenta${
          removing && accountById.get(removing.accountId)
            ? ` «${accountById.get(removing.accountId)?.name ?? ''}»`
            : ''
        } y el pendiente de la deuda vuelve a subir. Esta acción no se puede deshacer.`}
        confirmLabel={iOwe ? 'Eliminar pago' : 'Eliminar cobro'}
      />
    </>
  );
}

// ── Tabla de amortización ───────────────────────────────────────────────────

function DebtAmortization({ status, today }: Pick<DebtItemProps, 'status' | 'today'>) {
  const { locale } = useFormat();
  const { debt, outstanding, currency } = status;
  const rate = debt.annualRatePct ?? 0;
  const suggested = monthsUntil(today, debt.dueDate);
  const [monthsText, setMonthsText] = useState(suggested === null ? '' : String(suggested));
  const [showAll, setShowAll] = useState(false);
  const months = parseMonths(monthsText);

  const result = useMemo<{ schedule: AmortizationSchedule | null; error: string | null }>(() => {
    if (months === null) return { schedule: null, error: null };
    try {
      return {
        schedule: buildAmortizationSchedule({
          principal: outstanding,
          annualRatePct: rate,
          startDate: today,
          plan: { months },
        }),
        error: null,
      };
    } catch (error) {
      return {
        schedule: null,
        error: error instanceof Error ? error.message : 'No se pudo calcular la tabla.',
      };
    }
  }, [months, outstanding, rate, today]);

  const schedule = result.schedule;
  const rows = schedule ? (showAll ? schedule.rows : schedule.rows.slice(0, PREVIEW_ROWS)) : [];
  const money = (amount: number) => <Money amount={amount} currency={currency} />;
  const columns: TableColumn<AmortizationRow>[] = [
    { id: 'number', header: 'N.º', cell: (row) => row.number, numeric: true, width: '3.5rem' },
    { id: 'date', header: 'Fecha', cell: (row) => formatDate(row.date, locale), rowHeader: true, footer: 'Total' },
    {
      id: 'payment',
      header: 'Cuota',
      cell: (row) => money(row.payment),
      numeric: true,
      footer: schedule ? <Money amount={schedule.totalPaid} currency={currency} strong /> : undefined,
    },
    {
      id: 'interest',
      header: 'Interés',
      cell: (row) => money(row.interest),
      numeric: true,
      hideOnMobile: true,
      footer: schedule ? <Money amount={schedule.totalInterest} currency={currency} strong /> : undefined,
    },
    {
      id: 'principal',
      header: 'Capital',
      cell: (row) => money(row.principal),
      numeric: true,
      hideOnMobile: true,
      footer: <Money amount={outstanding} currency={currency} strong />,
    },
    { id: 'balance', header: 'Saldo', cell: (row) => money(row.balance), numeric: true, footer: '' },
  ];

  const monthsError =
    monthsText.trim() !== '' && months === null ? 'Escribe un número de cuotas entre 1 y 600.' : result.error;

  return (
    <div className="stack deudas-amortization">
      <div className="stack deudas-amortization__setup">
        <p className="text-sm muted">
          Simulación con cuota fija mensual sobre el pendiente actual (
          <Money amount={outstanding} currency={currency} />) al {formatRatePct(rate, locale)} anual, empezando
          hoy. Es orientativa: no crea movimientos ni cambia la deuda.
        </p>
        <div className="deudas-months">
          <Field
            label="Cuotas mensuales"
            required
            error={monthsError}
            hint={
              suggested !== null
                ? `Hasta el vencimiento caben ${suggested === 1 ? '1 cuota' : `${suggested} cuotas`}.`
                : debt.dueDate === undefined
                  ? 'La deuda no tiene vencimiento: indica en cuántas cuotas quieres pagarla.'
                  : 'El vencimiento ya pasó: indica en cuántas cuotas quieres pagarla.'
            }
          >
            <Input
              value={monthsText}
              onChange={(event) => {
                setMonthsText(event.currentTarget.value);
                setShowAll(false);
              }}
              inputMode="numeric"
              autoComplete="off"
              numeric
              maxLength={3}
            />
          </Field>
        </div>
        {schedule && (
          /* No es un `StatGroup`: va dentro de la tarjeta de la deuda y una
             tarjeta no contiene otras. */
          <dl className="deudas-facts deudas-facts--figures" aria-label="Resumen de la simulación">
            <Fact label="Cuota mensual">{money(schedule.monthlyPayment)}</Fact>
            <Fact label="Interés total">{money(schedule.totalInterest)}</Fact>
            <Fact label="Total a pagar">{money(schedule.totalPaid)}</Fact>
            <Fact label="Última cuota">
              <span className="num">{formatDate(schedule.payoffDate, locale)}</span>
            </Fact>
          </dl>
        )}
      </div>
      {schedule && (
        <div className="stack deudas-amortization__table">
          <Table
            caption={`Tabla de amortización de ${debt.name}`}
            columns={columns}
            rows={rows}
            rowKey={(row) => String(row.number)}
            dense
          />
          {schedule.rows.length > PREVIEW_ROWS && (
            <div className="deudas-toggles">
              <Button variant="ghost" onClick={() => setShowAll((current) => !current)} aria-expanded={showAll}>
                {showAll ? `Ver solo las primeras ${PREVIEW_ROWS}` : `Ver las ${schedule.rows.length} cuotas`}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Deuda ───────────────────────────────────────────────────────────────────

type Panel = 'none' | 'payments' | 'amortization';

/** Una deuda: pendiente, avance, vencimiento, interés estimado, pagos y amortización. */
export function DebtItem({ status, accountById, today, onPay, onEdit, onDelete }: DebtItemProps) {
  const toast = useToast();
  const { locale } = useFormat();
  const panelId = useId();
  const { debt, outstanding, paid, currency } = status;
  const iOwe = debt.direction === 'i_owe';
  const [panel, setPanel] = useState<Panel>('none');
  const [confirmClose, setConfirmClose] = useState(false);

  const canPay = !debt.closed && outstanding > 0;
  const hasRate = debt.annualRatePct !== undefined;
  const canAmortize = hasRate && canPay;
  const activePanel: Panel = panel === 'amortization' && !canAmortize ? 'none' : panel;
  const dueSoon =
    !debt.closed && outstanding > 0 && status.daysUntilDue !== null && status.daysUntilDue >= 0 && status.daysUntilDue <= 7;

  const reopen = async () => {
    try {
      await reopenDebt(debt.id);
      toast.success(`«${debt.name}» vuelve a estar abierta`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo reabrir la deuda.');
    }
  };

  const close = async () => {
    await closeDebt(debt.id);
    toast.success(`«${debt.name}» cerrada`);
  };

  const requestClose = () => {
    if (outstanding > 0) {
      setConfirmClose(true);
      return;
    }
    close().catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : 'No se pudo cerrar la deuda.');
    });
  };

  const items: MenuItem[] = [
    { id: 'edit', label: 'Editar', icon: <Pencil aria-hidden />, onSelect: () => onEdit(status) },
    debt.closed
      ? { id: 'reopen', label: 'Reabrir', icon: <RotateCcw aria-hidden />, onSelect: () => void reopen() }
      : { id: 'close', label: 'Cerrar deuda', icon: <CircleCheck aria-hidden />, onSelect: requestClose },
    {
      id: 'delete',
      label: 'Eliminar',
      icon: <Trash2 aria-hidden />,
      danger: true,
      separatorBefore: true,
      onSelect: () => onDelete(status),
    },
  ];

  let dueFact: ReactNode = <span className="muted">Sin fecha</span>;
  if (debt.dueDate !== undefined && status.daysUntilDue !== null) {
    const left = status.daysUntilDue;
    dueFact = (
      <>
        {formatDate(debt.dueDate, locale)}
        {!debt.closed && outstanding > 0 && (
          <span className={cx('deudas-fact__note', status.overdue && 'text-negative', dueSoon && 'text-warning')}>
            {left === 0 ? 'Vence hoy' : left > 0 ? `Faltan ${days(left)}` : `Venció hace ${days(-left)}`}
          </span>
        )}
      </>
    );
  }

  const toggle = (target: Panel) => setPanel((current) => (current === target ? 'none' : target));
  const paymentsLabel = iOwe ? 'Pagos' : 'Cobros';

  return (
    <li
      className={cx(
        'panel deudas-item',
        debt.closed && 'deudas-item--closed',
        // La tabla de amortización pide la fila entera de la rejilla de escritorio.
        activePanel === 'amortization' && 'deudas-item--wide',
      )}
    >
      <div className="deudas-item__head">
        <div className="deudas-item__title">
          <h3 className="deudas-item__name">
            <span className="truncate">{debt.name}</span>
            {debt.closed && <Badge>Cerrada</Badge>}
            {status.overdue && <Badge tone="negative">Vencida</Badge>}
            {dueSoon && <Badge tone="warning">{status.daysUntilDue === 0 ? 'Vence hoy' : 'Vence pronto'}</Badge>}
            {!debt.closed && outstanding === 0 && <Badge tone="positive">Saldada</Badge>}
          </h3>
          {debt.counterparty !== '' && (
            <p className="text-sm muted">
              {iOwe ? 'Le debo a' : 'Me debe'} {debt.counterparty}
            </p>
          )}
        </div>
        <div className="deudas-item__actions">
          {canPay && (
            <Button iconLeft={<HandCoins aria-hidden />} onClick={() => onPay(status)}>
              {iOwe ? 'Registrar pago' : 'Registrar cobro'}
            </Button>
          )}
          <Menu label={`Acciones de ${debt.name}`} items={items} />
        </div>
      </div>

      {status.overdue && (
        <p className="notice notice--negative" role="status">
          <TriangleAlert aria-hidden />
          <span>
            Venció el {debt.dueDate !== undefined ? formatDate(debt.dueDate, locale) : ''} y aún quedan{' '}
            <Money amount={outstanding} currency={currency} strong /> pendientes.
          </span>
        </p>
      )}

      <div className="split split--wrap">
        <span>
          <Money amount={outstanding} currency={currency} size="lg" strong />
          <span className="muted"> pendiente de </span>
          <Money amount={debt.principal} currency={currency} tone="muted" />
        </span>
        <span className="num muted">
          {formatNumber(Math.floor(status.pct), locale, { maximumFractionDigits: 0 })} %{' '}
          {iOwe ? 'pagado' : 'cobrado'}
        </span>
      </div>
      <ProgressBar
        value={paid}
        max={debt.principal}
        label={iOwe ? `Pagado de ${debt.name}` : `Cobrado de ${debt.name}`}
        mode="goal"
      />

      <dl className="deudas-facts">
        <Fact label={iOwe ? 'Pagado' : 'Cobrado'}>
          <Money amount={paid} currency={currency} />
          <span className="deudas-fact__note">
            {status.paymentsCount === 0
              ? iOwe
                ? 'Sin pagos'
                : 'Sin cobros'
              : `${status.paymentsCount} ${
                  status.paymentsCount === 1 ? (iOwe ? 'pago' : 'cobro') : iOwe ? 'pagos' : 'cobros'
                }${status.lastPaymentDate ? ` · último el ${formatDate(status.lastPaymentDate, locale)}` : ''}`}
          </span>
        </Fact>
        <Fact label="Vencimiento">{dueFact}</Fact>
        <Fact label="Interés">
          {debt.annualRatePct !== undefined && debt.annualRatePct > 0 ? (
            <>
              <span className="num">{formatRatePct(debt.annualRatePct, locale)} anual</span>
              {canPay && (
                <span className="deudas-fact__note">
                  Estimado desde {status.lastPaymentDate ? 'el último pago' : 'el inicio'}:{' '}
                  <Money amount={status.estimatedInterest} currency={currency} />
                </span>
              )}
            </>
          ) : (
            <span className="muted">Sin interés</span>
          )}
        </Fact>
        <Fact label="Inicio">{formatDate(debt.startDate, locale)}</Fact>
      </dl>

      {debt.note !== '' && <p className="text-sm muted">{debt.note}</p>}

      <div className="cluster deudas-toggles">
        <Button
          variant="ghost"
          aria-expanded={activePanel === 'payments'}
          aria-controls={panelId}
          onClick={() => toggle('payments')}
          iconRight={
            <ChevronDown
              aria-hidden
              className={cx('deudas-chevron', activePanel === 'payments' && 'deudas-chevron--open')}
            />
          }
        >
          {paymentsLabel} ({status.paymentsCount})
        </Button>
        {canAmortize && (
          <Button
            variant="ghost"
            aria-expanded={activePanel === 'amortization'}
            aria-controls={panelId}
            onClick={() => toggle('amortization')}
            iconRight={
              <ChevronDown
                aria-hidden
                className={cx('deudas-chevron', activePanel === 'amortization' && 'deudas-chevron--open')}
              />
            }
          >
            Tabla de amortización
          </Button>
        )}
      </div>
      <div id={panelId} className="deudas-detail" hidden={activePanel === 'none'}>
        {activePanel === 'payments' && <DebtPayments status={status} accountById={accountById} onPay={onPay} />}
        {activePanel === 'amortization' && (
          <DebtAmortization key={`${outstanding}-${debt.dueDate ?? ''}`} status={status} today={today} />
        )}
      </div>

      <ConfirmDialog
        open={confirmClose}
        onClose={() => setConfirmClose(false)}
        onConfirm={close}
        tone="default"
        title={`¿Cerrar «${debt.name}» con saldo pendiente?`}
        description={
          <>
            Aún quedan <Money amount={outstanding} currency={currency} strong /> pendientes. Al cerrarla se da
            por terminada (saldada por otra vía o condonada): deja de contar en los totales y no admite más{' '}
            {iOwe ? 'pagos' : 'cobros'}. Puedes reabrirla cuando quieras.
          </>
        }
        confirmLabel="Cerrar deuda"
      />
    </li>
  );
}
