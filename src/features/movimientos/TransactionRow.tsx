import type { ReactNode } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { balanceDelta } from '@/domain/calc/balances';
import type { ID, Transaction } from '@/domain/types';
import { formatDate } from '@/lib/dates';
import { CategoryIcon, LedgerRow, Money, useFormat } from '@/ui';
import { TRANSACTION_TYPE_LABELS, movementTitle, type Lookups } from './shared';

export interface TransactionRowProps {
  transaction: Transaction;
  lookups: Lookups;
  /**
   * Cuenta desde la que se mira el movimiento (detalle de cuenta): el importe
   * se muestra con el signo de su efecto sobre ESA cuenta y se omite su nombre.
   */
  perspectiveAccountId?: ID;
  /** Muestra la fecha bajo el importe (listas que no están agrupadas por día). */
  showDate?: boolean;
  onClick?: () => void;
  actions?: ReactNode;
}

/** Fila de libro para un movimiento: icono de categoría, concepto, contexto e importe con signo. */
export function TransactionRow({
  transaction: tx,
  lookups,
  perspectiveAccountId,
  showDate = false,
  onClick,
  actions,
}: TransactionRowProps) {
  const { locale } = useFormat();
  const account = lookups.accounts.get(tx.accountId);
  const target = tx.toAccountId !== undefined ? lookups.accounts.get(tx.toAccountId) : undefined;
  const category = tx.categoryId !== undefined ? lookups.categories.get(tx.categoryId) : undefined;
  const title = movementTitle(tx, lookups);
  const hasNote = tx.note.trim() !== '';

  const meta: string[] = [];
  if (tx.type === 'transfer') {
    meta.push(
      hasNote
        ? `${account?.name ?? 'Cuenta eliminada'} → ${target?.name ?? 'Cuenta eliminada'}`
        : TRANSACTION_TYPE_LABELS.transfer,
    );
  } else {
    if (hasNote || !category) meta.push(category?.name ?? 'Sin categoría');
    if (perspectiveAccountId === undefined) meta.push(account?.name ?? 'Cuenta eliminada');
  }
  if (tx.recurringId !== undefined) meta.push('Recurrente');
  for (const tag of tx.tags) meta.push(`#${tag}`);

  let amount: ReactNode;
  let amountMeta: ReactNode;
  if (perspectiveAccountId !== undefined) {
    const delta = balanceDelta(tx, perspectiveAccountId);
    const currency = lookups.accounts.get(perspectiveAccountId)?.currency;
    amount = (
      <Money
        amount={delta}
        currency={currency}
        signDisplay="exceptZero"
        tone={delta > 0 ? 'positive' : 'neutral'}
      />
    );
  } else if (tx.type === 'transfer') {
    amount = <Money amount={tx.amount} currency={account?.currency} tone="muted" />;
    if (tx.toAmount !== undefined && target) {
      amountMeta = (
        <>
          entran <Money amount={tx.toAmount} currency={target.currency} />
        </>
      );
    }
  } else if (tx.type === 'income') {
    amount = <Money amount={tx.amount} currency={account?.currency} signDisplay="always" tone="positive" />;
  } else {
    amount = <Money amount={-tx.amount} currency={account?.currency} />;
  }
  if (showDate) amountMeta = formatDate(tx.date, locale, 'medium');

  const leading =
    tx.type === 'transfer' ? (
      <ArrowLeftRight aria-hidden="true" />
    ) : (
      <CategoryIcon name={category?.icon} color={category?.color} />
    );

  return (
    <LedgerRow
      leading={leading}
      title={title}
      meta={meta.join(' · ')}
      amount={amount}
      amountMeta={amountMeta}
      onClick={onClick}
      actions={actions}
    />
  );
}
