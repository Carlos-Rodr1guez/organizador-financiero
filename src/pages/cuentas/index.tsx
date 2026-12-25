import { useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import {
  Archive,
  ArchiveRestore,
  CreditCard,
  Pencil,
  Plus,
  Scale,
  Trash2,
  TriangleAlert,
  Wallet,
} from 'lucide-react';
import { ACCOUNT_TYPE_LABELS } from '@/domain/constants';
import type { AccountType, Minor } from '@/domain/types';
import { errorMessage } from '@/features/movimientos';
import { useAccountBalances, useNetWorth, useTransactionCount } from '@/hooks/queries';
import { addDays, formatDate, todayISO } from '@/lib/dates';
import { ROUTES, accountPath } from '@/routes';
import { unarchiveAccount, type AccountBalance } from '@/services/accounts';
import {
  Badge,
  Button,
  EmptyState,
  LedgerGroup,
  LedgerRow,
  LoadingBlock,
  Menu,
  Money,
  PageHeader,
  Stat,
  StatGroup,
  useFormat,
  useToast,
  type MenuItem,
} from '@/ui';
import { AccountDialogs, type AccountAction } from './AccountDialogs';
import './cuentas.css';

const TYPE_ORDER: readonly AccountType[] = ['cash', 'bank', 'savings', 'investment', 'credit_card', 'other'];
const TYPE_GROUP_LABELS: Record<AccountType, string> = {
  cash: 'Efectivo',
  bank: 'Cuentas bancarias',
  savings: 'Ahorros',
  investment: 'Inversiones',
  credit_card: 'Tarjetas de crédito',
  other: 'Otras cuentas',
};

/** Subtotal del grupo en moneda base; `null` si alguna cuenta no se pudo convertir. */
function groupTotal(items: readonly AccountBalance[]): Minor | null {
  let total = 0;
  for (const item of items) {
    if (item.balanceInBase === null) {
      if (item.balance !== 0) return null;
      continue;
    }
    total += item.balanceInBase;
  }
  return total;
}

export default function CuentasPage() {
  const toast = useToast();
  const { locale } = useFormat();
  // Mismo criterio que Inicio: saldos y patrimonio A HOY. Los movimientos con
  // fecha futura aún no han ocurrido; se avisa de cuántos hay.
  const today = todayISO();
  const balances = useAccountBalances({ includeArchived: true, asOf: today });
  const netWorth = useNetWorth(today);
  const upcoming = useTransactionCount({ from: addDays(today, 1) }) ?? 0;
  const [action, setAction] = useState<AccountAction | null>(null);

  const openCreate = () => setAction({ kind: 'create' });

  const reactivate = async (item: AccountBalance) => {
    try {
      await unarchiveAccount(item.account.id);
      toast.success('Cuenta reactivada');
    } catch (error) {
      toast.error(errorMessage(error, 'No se pudo reactivar la cuenta.'));
    }
  };

  const active = balances?.filter((item) => !item.account.archived) ?? [];
  const archived = balances?.filter((item) => item.account.archived) ?? [];

  const row = (item: AccountBalance) => {
    const { account, balance, balanceInBase } = item;
    const isCard = account.type === 'credit_card';
    const foreign = netWorth !== undefined && account.currency !== netWorth.currency;
    const items: MenuItem[] = account.archived
      ? [
          {
            id: 'unarchive',
            label: 'Reactivar',
            icon: <ArchiveRestore aria-hidden="true" />,
            onSelect: () => void reactivate(item),
          },
          {
            id: 'delete',
            label: 'Eliminar',
            icon: <Trash2 aria-hidden="true" />,
            danger: true,
            separatorBefore: true,
            onSelect: () => setAction({ kind: 'delete', account }),
          },
        ]
      : [
          { id: 'edit', label: 'Editar', icon: <Pencil aria-hidden="true" />, onSelect: () => setAction({ kind: 'edit', account }) },
          {
            id: 'adjust',
            label: 'Ajustar saldo',
            icon: <Scale aria-hidden="true" />,
            onSelect: () => setAction({ kind: 'adjust', account }),
          },
          ...(isCard
            ? [
                {
                  id: 'pay',
                  label: 'Pagar tarjeta',
                  icon: <CreditCard aria-hidden="true" />,
                  onSelect: () => setAction({ kind: 'pay', account }),
                },
              ]
            : []),
          {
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

    const meta: string[] = [account.archived ? ACCOUNT_TYPE_LABELS[account.type] : account.currency];
    if (account.archived) meta.push(account.currency);
    if (isCard && balance < 0) meta.push('deuda');
    if (isCard && balance > 0) meta.push('saldo a favor');

    return (
      <LedgerRow
        key={account.id}
        to={accountPath(account.id)}
        muted={account.archived}
        leading={<span className="swatch-dot" style={{ '--swatch': account.color } as CSSProperties} />}
        title={
          <>
            {account.name} {account.archived && <Badge>Archivada</Badge>}
          </>
        }
        meta={meta.join(' · ')}
        amount={<Money amount={balance} currency={account.currency} tone={balance < 0 ? 'negative' : 'neutral'} />}
        amountMeta={
          !foreign ? undefined : balanceInBase === null ? (
            'Sin tipo de cambio'
          ) : (
            <>
              ≈ <Money amount={balanceInBase} currency={netWorth.currency} />
            </>
          )
        }
        actions={<Menu label={`Acciones de ${account.name}`} items={items} />}
      />
    );
  };

  return (
    <div className="page">
      <PageHeader
        title="Cuentas"
        subtitle={`Saldos al ${formatDate(today, locale, 'medium')}, calculados a partir de tus movimientos`}
        actions={
          <Button variant="primary" iconLeft={<Plus aria-hidden="true" />} onClick={openCreate}>
            Nueva cuenta
          </Button>
        }
      />

      {balances === undefined || netWorth === undefined ? (
        <LoadingBlock shape="page" label="Cargando cuentas…" />
      ) : balances.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="Aún no hay cuentas"
          description="Crea tu primera cuenta (efectivo, banco, tarjeta…) para registrar movimientos y ver tu saldo."
          action={
            <Button variant="primary" iconLeft={<Plus aria-hidden="true" />} onClick={openCreate}>
              Crear cuenta
            </Button>
          }
        />
      ) : (
        <>
          <section className="section cuentas-summary" aria-label="Patrimonio">
            <StatGroup label={`Patrimonio en ${netWorth.currency}`}>
              <Stat
                size="lg"
                label="Patrimonio neto"
                value={<Money amount={netWorth.net} currency={netWorth.currency} tone={netWorth.net < 0 ? 'negative' : 'neutral'} />}
                hint={`Activos menos pasivos al ${formatDate(today, locale, 'medium')}, en ${netWorth.currency}`}
              />
              <Stat
                label="Activos"
                value={<Money amount={netWorth.assets} currency={netWorth.currency} />}
                hint={
                  netWorth.debtsReceivable > 0 ? (
                    <>
                      Cuentas <Money amount={netWorth.assets - netWorth.debtsReceivable} currency={netWorth.currency} /> +
                      te deben <Money amount={netWorth.debtsReceivable} currency={netWorth.currency} />
                    </>
                  ) : (
                    'Lo que tienes'
                  )
                }
              />
              <Stat
                label="Pasivos"
                value={<Money amount={netWorth.liabilities} currency={netWorth.currency} />}
                hint={
                  netWorth.debtsOwed > 0 ? (
                    <>
                      Tarjetas y saldos negativos{' '}
                      <Money amount={netWorth.liabilities - netWorth.debtsOwed} currency={netWorth.currency} /> + deudas{' '}
                      <Money amount={netWorth.debtsOwed} currency={netWorth.currency} />
                    </>
                  ) : (
                    'Lo que debes (tarjetas, saldos negativos y deudas)'
                  )
                }
              />
            </StatGroup>
            {netWorth.missingRates.length > 0 && (
              <p className="notice">
                <TriangleAlert aria-hidden="true" size={18} />
                <span>
                  El patrimonio no incluye las cuentas ni las deudas en {netWorth.missingRates.join(', ')} porque falta
                  su tipo de cambio. <Link to="/ajustes">Añádelo en Ajustes</Link>.
                </span>
              </p>
            )}
            {(netWorth.debtsOwed > 0 || netWorth.debtsReceivable > 0) && (
              <p className="text-sm muted">
                El patrimonio incluye el pendiente de tus deudas y préstamos abiertos.{' '}
                <Link to={ROUTES.deudas}>Ver deudas</Link>
              </p>
            )}
            {upcoming > 0 && (
              <p className="text-sm muted">
                {upcoming === 1
                  ? 'Hay 1 movimiento con fecha futura que aún no cuenta en estos saldos.'
                  : `Hay ${upcoming} movimientos con fecha futura que aún no cuentan en estos saldos.`}
              </p>
            )}
          </section>

          {active.length === 0 ? (
            <EmptyState
              icon={Wallet}
              size="sm"
              title="No hay cuentas activas"
              description="Todas tus cuentas están archivadas. Reactiva una o crea otra para registrar movimientos."
              action={
                <Button variant="primary" iconLeft={<Plus aria-hidden="true" />} onClick={openCreate}>
                  Nueva cuenta
                </Button>
              }
            />
          ) : (
            <div className="cuentas-groups">
              {TYPE_ORDER.map((type) => {
                const items = active.filter((item) => item.account.type === type);
                if (items.length === 0) return null;
                const total = groupTotal(items);
                return (
                  <LedgerGroup
                    key={type}
                    title={TYPE_GROUP_LABELS[type]}
                    aside={
                      total === null ? (
                        <span className="text-xs">Subtotal no disponible</span>
                      ) : (
                        <>
                          <span className="sr-only">Subtotal: </span>
                          <Money amount={total} currency={netWorth.currency} />
                        </>
                      )
                    }
                  >
                    {items.map(row)}
                  </LedgerGroup>
                );
              })}
            </div>
          )}

          {archived.length > 0 && (
            <div className="cuentas-groups">
              <LedgerGroup title="Archivadas" aside={<span className="num">{archived.length}</span>}>
                {archived.map(row)}
              </LedgerGroup>
            </div>
          )}
        </>
      )}

      <AccountDialogs action={action} onClose={() => setAction(null)} accountCount={balances?.length ?? 0} />
    </div>
  );
}
