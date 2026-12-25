import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { Account, ISODate, Minor } from '@/domain/types';
import { errorField, errorMessage } from '@/features/movimientos';
import {
  useAccountBalance,
  useAccountUsage,
  useAccounts,
  useCreditCardSummary,
} from '@/hooks/queries';
import { formatDate, isValidISODate, todayISO } from '@/lib/dates';
import { impliedRate } from '@/lib/money';
import { archiveAccount, deleteAccount, getAccountBalance, payCreditCard } from '@/services/accounts';
import { createTransaction } from '@/services/transactions';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  DateInput,
  Dialog,
  Field,
  Input,
  LoadingBlock,
  Money,
  MoneyInput,
  Select,
  useFormat,
  useToast,
} from '@/ui';
import { AccountForm } from './AccountForm';

export type AccountAction =
  | { kind: 'create' }
  | { kind: 'edit'; account: Account }
  | { kind: 'adjust'; account: Account }
  | { kind: 'pay'; account: Account }
  | { kind: 'archive'; account: Account }
  | { kind: 'delete'; account: Account };

interface AccountDialogsProps {
  action: AccountAction | null;
  onClose: () => void;
  /** Número de cuentas existentes (para el color propuesto al crear). */
  accountCount?: number;
  /** Se llama tras borrar una cuenta (el detalle vuelve a la lista). */
  onDeleted?: (account: Account) => void;
}

/** Todos los diálogos de acciones sobre una cuenta, compartidos por la lista y el detalle. */
export function AccountDialogs({ action, onClose, accountCount = 0, onDeleted }: AccountDialogsProps) {
  const toast = useToast();
  return (
    <>
      <AccountForm
        open={action?.kind === 'create' || action?.kind === 'edit'}
        account={action?.kind === 'edit' ? action.account : null}
        existingCount={accountCount}
        onClose={onClose}
      />
      {action?.kind === 'adjust' && (
        <AdjustBalanceDialog key={action.account.id} account={action.account} onClose={onClose} />
      )}
      {action?.kind === 'pay' && <PayCardDialog key={action.account.id} card={action.account} onClose={onClose} />}
      <ConfirmDialog
        open={action?.kind === 'archive'}
        onClose={onClose}
        tone="default"
        confirmLabel="Archivar"
        title={action?.kind === 'archive' ? `¿Archivar «${action.account.name}»?` : ''}
        description="Deja de ofrecerse al registrar movimientos y sus recurrentes se pausan. Conserva todo su historial y su saldo sigue contando en tu patrimonio. Puedes reactivarla cuando quieras."
        onConfirm={async () => {
          if (action?.kind !== 'archive') return;
          await archiveAccount(action.account.id);
          toast.success('Cuenta archivada');
        }}
      />
      {action?.kind === 'delete' && (
        <DeleteAccountDialog
          key={action.account.id}
          account={action.account}
          onClose={onClose}
          onDeleted={onDeleted}
        />
      )}
    </>
  );
}

// ── Ajuste de saldo ─────────────────────────────────────────────────────────

function AdjustBalanceDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const toast = useToast();
  const { locale } = useFormat();
  const [real, setReal] = useState<Minor | null>(null);
  const [realInvalid, setRealInvalid] = useState(false);
  const [date, setDate] = useState<ISODate | ''>(todayISO());
  // El saldo real se compara con el calculado A LA FECHA DEL AJUSTE: los
  // movimientos con fecha posterior (programados, recurrentes adelantados) aún
  // no han ocurrido y no deben entrar en la diferencia.
  const asOf: ISODate = isValidISODate(date) ? date : todayISO();
  const liveBalance = useAccountBalance(account.id, asOf);
  // Mientras se recalcula para otra fecha se sigue mostrando el último saldo conocido.
  const [knownBalance, setKnownBalance] = useState<Minor | null | undefined>(undefined);
  if (liveBalance !== undefined && liveBalance !== knownBalance) setKnownBalance(liveBalance);
  const balance = liveBalance === undefined ? knownBalance : liveBalance;
  const [note, setNote] = useState('Ajuste de saldo');
  const [errors, setErrors] = useState<{ real?: string; date?: string; form?: string }>({});
  const [saving, setSaving] = useState(false);

  const difference = balance !== undefined && balance !== null && real !== null ? real - balance : null;

  const submit = async () => {
    if (saving || balance === undefined || balance === null) return;
    const found: typeof errors = {};
    if (real === null) found.real = realInvalid ? 'No es un importe válido.' : 'Escribe el saldo que tiene la cuenta en realidad.';
    else if (real === balance) found.real = 'El saldo ya coincide: no hace falta ajustar nada.';
    if (!isValidISODate(date)) found.date = 'Elige una fecha válida.';
    setErrors(found);
    if (Object.keys(found).length > 0 || real === null || !isValidISODate(date)) return;
    setSaving(true);
    try {
      // Se relee el saldo a la fecha elegida: lo mostrado puede ser de la fecha anterior
      // si se acaba de cambiar.
      const delta = real - (await getAccountBalance(account.id, date));
      if (delta === 0) {
        setErrors({ real: 'El saldo ya coincide en esa fecha: no hace falta ajustar nada.' });
        setSaving(false);
        return;
      }
      await createTransaction({
        type: delta > 0 ? 'income' : 'expense',
        amount: Math.abs(delta),
        accountId: account.id,
        date,
        note: note.trim() === '' ? 'Ajuste de saldo' : note,
        tags: ['ajuste'],
      });
      toast.success('Saldo ajustado', { description: 'Se creó un movimiento de ajuste con la diferencia.' });
      onClose();
    } catch (error) {
      const message = errorMessage(error, 'No se pudo ajustar el saldo.');
      setErrors(errorField(error) === 'date' ? { date: message } : { form: message });
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Ajustar saldo de ${account.name}`}
      description="Si el saldo calculado no coincide con el real, escribe el real en la fecha del ajuste: se crea un movimiento de ajuste con la diferencia, sin categoría y con la etiqueta #ajuste. Los movimientos con fecha posterior no entran en el cálculo."
      size="sm"
      onSubmit={() => void submit()}
      dismissible={!saving}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" loading={saving} disabled={balance === undefined || balance === null}>
            Crear ajuste
          </Button>
        </>
      }
    >
      {balance === undefined || balance === null ? (
        <LoadingBlock shape="text" rows={3} />
      ) : (
        <>
          {errors.form && (
            <p className="notice notice--negative" role="alert">
              <TriangleAlert aria-hidden="true" size={18} />
              <span>{errors.form}</span>
            </p>
          )}
          <p className="split rule-bottom cuentas-figure-line">
            <span className="muted">Saldo calculado al {formatDate(asOf, locale, 'medium')}</span>
            <Money amount={balance} currency={account.currency} strong />
          </p>
          <Field
            label="Saldo real"
            required
            error={errors.real}
            hint={account.type === 'credit_card' ? 'En una tarjeta, la deuda va en negativo.' : undefined}
          >
            <MoneyInput
              value={real}
              onChange={setReal}
              onInvalidChange={setRealInvalid}
              currency={account.currency}
              allowNegative
              disabled={saving}
              data-autofocus=""
            />
          </Field>
          {difference !== null && difference !== 0 && (
            <p className="split cuentas-figure-line" role="status">
              <span className="muted">{difference > 0 ? 'Se registrará un ingreso de' : 'Se registrará un gasto de'}</span>
              <Money amount={Math.abs(difference)} currency={account.currency} tone={difference > 0 ? 'positive' : 'negative'} />
            </p>
          )}
          <Field label="Fecha del ajuste" required error={errors.date}>
            <DateInput value={date} onChange={setDate} disabled={saving} />
          </Field>
          <Field label="Nota" optional>
            <Input value={note} onChange={(event) => setNote(event.currentTarget.value)} maxLength={280} disabled={saving} />
          </Field>
        </>
      )}
    </Dialog>
  );
}

// ── Pago de tarjeta ─────────────────────────────────────────────────────────

function PayCardDialog({ card, onClose }: { card: Account; onClose: () => void }) {
  const toast = useToast();
  const accounts = useAccounts();
  const summary = useCreditCardSummary(card.id);
  const [fromId, setFromId] = useState('');
  const [amount, setAmount] = useState<Minor | null>(null);
  const [amountInvalid, setAmountInvalid] = useState(false);
  const [toAmount, setToAmount] = useState<Minor | null>(null);
  const [date, setDate] = useState<ISODate | ''>(todayISO());
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<{ fromId?: string; amount?: string; toAmount?: string; date?: string; form?: string }>({});
  const [saving, setSaving] = useState(false);

  const sources = (accounts ?? []).filter((account) => account.id !== card.id);
  // Una sola cuenta posible: se usa sin obligar a elegirla.
  const effectiveFromId = fromId !== '' ? fromId : sources.length === 1 ? (sources[0]?.id ?? '') : '';
  const from = sources.find((account) => account.id === effectiveFromId);
  const cross = from !== undefined && from.currency !== card.currency;
  const rate = cross && amount !== null && toAmount !== null ? impliedRate(amount, from.currency, toAmount, card.currency) : null;

  const submit = async () => {
    if (saving) return;
    const found: typeof errors = {};
    if (!from) found.fromId = 'Elige la cuenta desde la que pagas.';
    if (amount === null) found.amount = amountInvalid ? 'No es un importe válido.' : 'Escribe cuánto pagas.';
    else if (amount <= 0) found.amount = 'El importe debe ser mayor que cero.';
    if (cross && (toAmount === null || toAmount <= 0)) {
      found.toAmount = `Indica cuánto se abona a la tarjeta en ${card.currency}.`;
    }
    if (!isValidISODate(date)) found.date = 'Elige una fecha válida.';
    setErrors(found);
    if (Object.keys(found).length > 0 || !from || amount === null) return;
    setSaving(true);
    try {
      await payCreditCard({
        cardAccountId: card.id,
        fromAccountId: from.id,
        amount,
        date,
        ...(cross && toAmount !== null ? { toAmount } : {}),
        note: note.trim() === '' ? `Pago de ${card.name}` : note,
      });
      toast.success('Pago de tarjeta registrado');
      onClose();
    } catch (error) {
      const message = errorMessage(error, 'No se pudo registrar el pago.');
      const field = errorField(error);
      if (field === 'fromAccountId' || field === 'accountId') setErrors({ fromId: message });
      else if (field === 'amount') setErrors({ amount: message });
      else if (field === 'toAmount' && cross) setErrors({ toAmount: message });
      else if (field === 'date') setErrors({ date: message });
      else setErrors({ form: message });
      setSaving(false);
    }
  };

  const loading = accounts === undefined || summary === undefined;
  const debt = summary?.debt ?? 0;
  const statement = summary?.statementBalance ?? null;
  const fill = (value: Minor) => {
    if (cross) setToAmount(value);
    else setAmount(value);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Pagar ${card.name}`}
      description="El pago es una transferencia desde otra cuenta hacia la tarjeta: no cuenta como gasto, porque el gasto ya se registró al usarla."
      onSubmit={() => void submit()}
      dismissible={!saving}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" loading={saving} disabled={loading || sources.length === 0}>
            Registrar pago
          </Button>
        </>
      }
    >
      {loading ? (
        <LoadingBlock shape="text" rows={4} />
      ) : sources.length === 0 ? (
        <p className="notice">
          <TriangleAlert aria-hidden="true" size={18} />
          <span>Necesitas otra cuenta activa desde la que pagar. Créala en Cuentas y vuelve aquí.</span>
        </p>
      ) : (
        <>
          {errors.form && (
            <p className="notice notice--negative" role="alert">
              <TriangleAlert aria-hidden="true" size={18} />
              <span>{errors.form}</span>
            </p>
          )}
          <div className="stack stack--tight">
            <p className="split rule-bottom cuentas-figure-line">
              <span className="muted">Deuda actual</span>
              <Money amount={debt} currency={card.currency} strong />
            </p>
            {statement !== null && (
              <p className="split rule-bottom cuentas-figure-line">
                <span className="muted">Facturado pendiente</span>
                <Money amount={statement} currency={card.currency} />
              </p>
            )}
            {(debt > 0 || (statement !== null && statement > 0)) && (
              <div className="cluster">
                {debt > 0 && (
                  <Button variant="ghost" onClick={() => fill(debt)} disabled={saving}>
                    Pagar toda la deuda
                  </Button>
                )}
                {statement !== null && statement > 0 && statement !== debt && (
                  <Button variant="ghost" onClick={() => fill(statement)} disabled={saving}>
                    Pagar lo facturado
                  </Button>
                )}
              </div>
            )}
          </div>
          <div className="form-grid">
            <Field label="Pagar desde" required error={errors.fromId} className="span-2">
              <Select
                value={effectiveFromId}
                onChange={(event) => setFromId(event.currentTarget.value)}
                options={sources.map((account) => ({ value: account.id, label: `${account.name} · ${account.currency}` }))}
                placeholder="Elige una cuenta"
                placeholderDisabled
                disabled={saving}
              />
            </Field>
            <Field label={cross ? `Sale de ${from.name}` : 'Importe'} required error={errors.amount} className={cross ? undefined : 'span-2'}>
              <MoneyInput
                value={amount}
                onChange={setAmount}
                onInvalidChange={setAmountInvalid}
                currency={from?.currency ?? card.currency}
                disabled={saving}
                data-autofocus=""
              />
            </Field>
            {cross && (
              <Field
                label="Se abona a la tarjeta"
                required
                error={errors.toAmount}
                hint={rate ? `1 ${from.currency} = ${rate} ${card.currency}` : undefined}
              >
                <MoneyInput value={toAmount} onChange={setToAmount} currency={card.currency} disabled={saving} />
              </Field>
            )}
            <Field label="Fecha" required error={errors.date}>
              <DateInput value={date} onChange={setDate} disabled={saving} />
            </Field>
            <Field label="Nota" optional>
              <Input
                value={note}
                onChange={(event) => setNote(event.currentTarget.value)}
                maxLength={280}
                placeholder={`Pago de ${card.name}`}
                disabled={saving}
              />
            </Field>
          </div>
        </>
      )}
    </Dialog>
  );
}

// ── Borrado ─────────────────────────────────────────────────────────────────

interface DeleteAccountDialogProps {
  account: Account;
  onClose: () => void;
  onDeleted?: ((account: Account) => void) | undefined;
}

function plural(count: number, one: string, many: string): string {
  return count === 1 ? `1 ${one}` : `${count} ${many}`;
}

function DeleteAccountDialog({ account, onClose, onDeleted }: DeleteAccountDialogProps) {
  const toast = useToast();
  const usage = useAccountUsage(account.id);
  const [understood, setUnderstood] = useState(false);
  const [archiving, setArchiving] = useState(false);

  if (usage === undefined) {
    return (
      <Dialog open onClose={onClose} title={`¿Eliminar «${account.name}»?`} size="sm" mobile="center">
        <LoadingBlock shape="text" rows={2} />
      </Dialog>
    );
  }
  // La cuenta ya no existe (se borró desde otra pestaña): no hay nada que confirmar.
  if (usage === null) return null;

  const inUse = usage.transactions + usage.goals + usage.recurringRules > 0;

  if (!inUse) {
    return (
      <ConfirmDialog
        open
        onClose={onClose}
        title={`¿Eliminar «${account.name}»?`}
        description="La cuenta no tiene movimientos ni otros datos asociados. Se borra por completo y no se puede deshacer."
        confirmLabel="Eliminar cuenta"
        onConfirm={async () => {
          await deleteAccount(account.id);
          toast.success('Cuenta eliminada');
          onDeleted?.(account);
        }}
      />
    );
  }

  const parts = [
    usage.transactions > 0 ? plural(usage.transactions, 'movimiento', 'movimientos') : null,
    usage.recurringRules > 0 ? plural(usage.recurringRules, 'movimiento recurrente', 'movimientos recurrentes') : null,
    usage.goals > 0 ? plural(usage.goals, 'meta vinculada', 'metas vinculadas') : null,
  ].filter((part): part is string => part !== null);

  const archive = async () => {
    setArchiving(true);
    try {
      await archiveAccount(account.id);
      toast.success('Cuenta archivada');
      onClose();
    } catch (error) {
      toast.error(errorMessage(error, 'No se pudo archivar la cuenta.'));
      setArchiving(false);
    }
  };

  return (
    <ConfirmDialog
      open
      onClose={onClose}
      title={`¿Eliminar «${account.name}» y todo su historial?`}
      description={`Esta cuenta tiene ${parts.join(', ')}.`}
      confirmLabel="Eliminar todo"
      confirmDisabled={!understood || archiving}
      onConfirm={async () => {
        await deleteAccount(account.id, { strategy: 'cascade' });
        toast.success('Cuenta eliminada con su historial');
        onDeleted?.(account);
      }}
    >
      <ul className="cuentas-consequences">
        {usage.transactions > 0 && (
          <li>
            Se borran sus movimientos, incluidas las transferencias con otras cuentas: el saldo de esas otras
            cuentas cambiará. Si alguno era el pago de una deuda, la deuda vuelve a tener ese importe pendiente.
          </li>
        )}
        {usage.goalContributions > 0 && (
          <li>
            Con esas transferencias se borran también los aportes a metas que representaban (
            {plural(usage.goalContributions, 'aporte', 'aportes')}): lo ahorrado en esas metas bajará.
          </li>
        )}
        {usage.recurringRules > 0 && <li>Se borran los movimientos recurrentes que la usan.</li>}
        {usage.goals > 0 && <li>Las metas vinculadas se conservan, pero quedan sin cuenta.</li>}
        <li>No se puede deshacer.</li>
      </ul>
      {!account.archived && (
        <div className="panel stack stack--tight">
          <p className="text-sm">
            Si solo quieres dejar de usarla, archívala: conserva el historial y no altera otros saldos.
          </p>
          <div>
            <Button onClick={() => void archive()} loading={archiving}>
              Archivar en su lugar
            </Button>
          </div>
        </div>
      )}
      <Checkbox
        label="Entiendo que se borrará todo lo anterior"
        checked={understood}
        onCheckedChange={setUnderstood}
        disabled={archiving}
      />
    </ConfirmDialog>
  );
}
