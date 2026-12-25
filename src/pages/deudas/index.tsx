import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Landmark, Plus, TriangleAlert } from 'lucide-react';
import type { DebtDirection } from '@/domain/types';
import { useAccounts, useDebtStatuses, useDebtTotals } from '@/hooks/queries';
import { todayISO } from '@/lib/dates';
import { deleteDebt, type DebtStatus } from '@/services/debts';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  LedgerTotal,
  LoadingBlock,
  Money,
  PageHeader,
  Stat,
  StatGroup,
  cx,
  useToast,
} from '@/ui';
import { DebtDialog } from './DebtDialog';
import { DebtItem } from './DebtItem';
import { PaymentDialog } from './PaymentDialog';
import './deudas.css';

type FormState = { status?: DebtStatus; direction: DebtDirection } | null;

const SECTIONS: ReadonlyArray<{
  direction: DebtDirection;
  title: string;
  createLabel: string;
  emptyTitle: string;
  emptyDescription: string;
  totalLabel: string;
}> = [
  {
    direction: 'i_owe',
    title: 'Lo que debo',
    createLabel: 'Añadir deuda',
    emptyTitle: 'No tienes deudas abiertas',
    emptyDescription: 'Registra préstamos o créditos que debas para seguir sus pagos y vencimientos.',
    totalLabel: 'Total que debo',
  },
  {
    direction: 'owed_to_me',
    title: 'Lo que me deben',
    createLabel: 'Añadir préstamo',
    emptyTitle: 'Nadie te debe dinero',
    emptyDescription: 'Registra el dinero que prestaste para seguir los cobros y que no se te olvide.',
    totalLabel: 'Total que me deben',
  },
];

export default function DeudasPage() {
  const toast = useToast();
  const today = todayISO();
  const statuses = useDebtStatuses({ includeClosed: true, today });
  const totals = useDebtTotals();
  const accounts = useAccounts({ includeArchived: true });

  const [form, setForm] = useState<FormState>(null);
  const [payingId, setPayingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<DebtStatus | null>(null);
  const [showClosed, setShowClosed] = useState<Record<DebtDirection, boolean>>({
    i_owe: false,
    owed_to_me: false,
  });

  const loading = statuses === undefined || totals === undefined || accounts === undefined;
  const accountById = new Map((accounts ?? []).map((account) => [account.id, account]));
  // Se busca por id para que el diálogo de pago vea siempre el estado vigente.
  const paying = payingId ? (statuses ?? []).find((status) => status.debt.id === payingId) : undefined;

  const itemProps = {
    accountById,
    today,
    onPay: (status: DebtStatus) => setPayingId(status.debt.id),
    onEdit: (status: DebtStatus) => setForm({ status, direction: status.debt.direction }),
    onDelete: setDeleting,
  };

  return (
    <div className="page">
      <PageHeader
        title="Deudas"
        subtitle="Lo que debes y lo que te deben, con sus pagos, vencimientos e interés estimado."
        actions={
          <Button
            variant="primary"
            iconLeft={<Plus aria-hidden />}
            onClick={() => setForm({ direction: 'i_owe' })}
          >
            Nueva deuda
          </Button>
        }
      />

      {loading ? (
        <LoadingBlock shape="page" label="Cargando deudas…" />
      ) : statuses.length === 0 ? (
        <EmptyState
          icon={Landmark}
          title="Aún no hay deudas ni préstamos"
          description="Lleva la cuenta de lo que debes y de lo que te deben: pendiente, pagos y fechas de vencimiento."
          action={
            <Button
              variant="primary"
              iconLeft={<Plus aria-hidden />}
              onClick={() => setForm({ direction: 'i_owe' })}
            >
              Registrar lo que debo
            </Button>
          }
          secondaryAction={
            <Button onClick={() => setForm({ direction: 'owed_to_me' })}>Registrar lo que me deben</Button>
          }
        />
      ) : (
        <>
          <section className="section" aria-label="Resumen de deudas abiertas">
            <StatGroup label="Resumen de deudas abiertas">
              <Stat
                label="Debo"
                value={<Money amount={totals.iOwe} currency={totals.currency} tone={totals.iOwe > 0 ? 'negative' : 'neutral'} />}
              />
              <Stat
                label="Me deben"
                value={
                  <Money
                    amount={totals.owedToMe}
                    currency={totals.currency}
                    tone={totals.owedToMe > 0 ? 'positive' : 'neutral'}
                  />
                }
              />
              <Stat
                label="Posición neta"
                value={
                  <Money
                    amount={totals.owedToMe - totals.iOwe}
                    currency={totals.currency}
                    tone="auto"
                    signDisplay="exceptZero"
                  />
                }
                hint="Me deben menos lo que debo"
              />
            </StatGroup>
            {totals.missingRates.length > 0 && (
              <p className="notice" role="status">
                <TriangleAlert aria-hidden />
                <span>
                  Falta el tipo de cambio de {totals.missingRates.join(', ')}: las deudas en{' '}
                  {totals.missingRates.length === 1 ? 'esa moneda' : 'esas monedas'} no entran en estos
                  totales. <Link to="/ajustes">Añádelo en Ajustes</Link>.
                </span>
              </p>
            )}
          </section>

          {SECTIONS.map((section) => {
            const ofDirection = statuses.filter((status) => status.debt.direction === section.direction);
            const open = ofDirection.filter((status) => !status.debt.closed);
            const closed = ofDirection.filter((status) => status.debt.closed);
            const closedVisible = showClosed[section.direction];
            const total = section.direction === 'i_owe' ? totals.iOwe : totals.owedToMe;
            return (
              <section className="section" key={section.direction}>
                <div className="section-head">
                  <h2>{section.title}</h2>
                  <Button
                    variant="ghost"
                    iconLeft={<Plus aria-hidden />}
                    onClick={() => setForm({ direction: section.direction })}
                  >
                    {section.createLabel}
                  </Button>
                </div>
                {open.length === 0 ? (
                  <EmptyState
                    size="sm"
                    headingLevel={3}
                    title={section.emptyTitle}
                    description={section.emptyDescription}
                  />
                ) : (
                  <>
                    <ul className="deudas-list" aria-label={`${section.title}: abiertas`}>
                      {open.map((status) => (
                        <DebtItem key={status.debt.id} status={status} {...itemProps} />
                      ))}
                    </ul>
                    <LedgerTotal
                      label={`${section.totalLabel} (en ${totals.currency})`}
                      amount={<Money amount={total} currency={totals.currency} strong />}
                    />
                  </>
                )}
                {closed.length > 0 && (
                  <>
                    <div className="deudas-toggles">
                      <Button
                        variant="ghost"
                        aria-expanded={closedVisible}
                        onClick={() =>
                          setShowClosed((current) => ({
                            ...current,
                            [section.direction]: !current[section.direction],
                          }))
                        }
                        iconRight={
                          <ChevronDown
                            aria-hidden
                            className={cx('deudas-chevron', closedVisible && 'deudas-chevron--open')}
                          />
                        }
                      >
                        Cerradas ({closed.length})
                      </Button>
                    </div>
                    {closedVisible && (
                      <ul className="deudas-list" aria-label={`${section.title}: cerradas`}>
                        {closed.map((status) => (
                          <DebtItem key={status.debt.id} status={status} {...itemProps} />
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </section>
            );
          })}
        </>
      )}

      {form && (
        <DebtDialog
          key={form.status?.debt.id ?? `new-${form.direction}`}
          status={form.status}
          defaultDirection={form.direction}
          onClose={() => setForm(null)}
        />
      )}
      {paying && <PaymentDialog key={paying.debt.id} status={paying} onClose={() => setPayingId(null)} />}

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await deleteDebt(
            deleting.debt.id,
            deleting.paymentsCount > 0 ? { unlinkPayments: true } : undefined,
          );
          toast.success('Deuda eliminada');
        }}
        title={deleting ? `¿Eliminar «${deleting.debt.name}»?` : ''}
        description={
          deleting && deleting.paymentsCount > 0
            ? `Tiene ${deleting.paymentsCount === 1 ? '1 pago registrado, que se conserva como movimiento normal' : `${deleting.paymentsCount} pagos registrados, que se conservan como movimientos normales`}, sin vínculo con la deuda. Si solo quieres darla por terminada, ciérrala en su lugar. Esta acción no se puede deshacer.`
            : 'No tiene pagos registrados. Esta acción no se puede deshacer.'
        }
        confirmLabel="Eliminar deuda"
      />
    </div>
  );
}
