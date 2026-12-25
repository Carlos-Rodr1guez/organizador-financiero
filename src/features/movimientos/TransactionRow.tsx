import type { ReactNode } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { balanceDelta } from '@/domain/calc/balances';
import type { ID, Transaction } from '@/domain/types';
import { formatDate } from '@/lib/dates';
import { CategoryIcon, LedgerRow, Money, useFormat, type LedgerDetail } from '@/ui';
import { TRANSACTION_TYPE_LABELS, movementTitle, type Lookups } from './shared';
import './movimientos-feature.css';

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

  // Datos secundarios. En móvil se leen en una línea («Categoría · Cuenta ·
  // #etiqueta»); cuando la fila es ancha, cada uno es una columna. Un dato que
  // en la línea de móvil sería redundante con el título (la categoría de un
  // gasto sin nota) solo se muestra como columna: `wideOnly`.
  const wideOnly = (text: string): LedgerDetail => ({
    content: text,
    only: 'columns',
  });
  const details: Array<ReactNode | LedgerDetail> = [];
  if (tx.type === 'transfer') {
    const route = `${account?.name ?? 'Cuenta eliminada'} → ${target?.name ?? 'Cuenta eliminada'}`;
    if (perspectiveAccountId !== undefined) {
      details.push(hasNote ? route : TRANSACTION_TYPE_LABELS.transfer);
    } else if (hasNote) {
      details.push(wideOnly(TRANSACTION_TYPE_LABELS.transfer), route);
    } else {
      details.push(TRANSACTION_TYPE_LABELS.transfer, wideOnly(account?.name ?? 'Cuenta eliminada'));
    }
  } else {
    const categoryName = category?.name ?? 'Sin categoría';
    details.push(hasNote || !category ? categoryName : wideOnly(categoryName));
    if (perspectiveAccountId === undefined) details.push(account?.name ?? 'Cuenta eliminada');
  }
  // Último dato: lo que no es columna (recurrente, etiquetas). En fila ancha
  // se pinta junto a la descripción.
  const extras: string[] = [];
  if (tx.recurringId !== undefined) extras.push('Recurrente');
  for (const tag of tx.tags) extras.push(`#${tag}`);
  details.push({ content: extras.join(' · '), inline: true });

  let amount: ReactNode;
  let amountMeta: ReactNode;
  if (perspectiveAccountId !== undefined) {
    const delta = balanceDelta(tx, perspectiveAccountId);
    const currency = lookups.accounts.get(perspectiveAccountId)?.currency;
    amount = (
      <Money amount={delta} currency={currency} signDisplay="exceptZero" tone={delta > 0 ? 'positive' : 'neutral'} />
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
      details={details}
      amount={amount}
      amountMeta={amountMeta}
      onClick={onClick}
      actions={actions}
    />
  );
}
