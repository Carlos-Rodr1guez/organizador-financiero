import { useState } from 'react';
import { isDomainError } from '@/domain/errors';
import type { ISODate, Minor } from '@/domain/types';
import { useAccounts, useCategories } from '@/hooks/queries';
import { todayISO } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { registerDebtPayment, type DebtStatus } from '@/services/debts';
import {
  Button,
  Checkbox,
  DateInput,
  Dialog,
  Field,
  Input,
  LinkButton,
  MoneyInput,
  Select,
  useFormat,
  useToast,
} from '@/ui';

export interface PaymentDialogProps {
  status: DebtStatus;
  onClose: () => void;
}

type Errors = Partial<Record<'amount' | 'accountId' | 'date' | 'categoryId' | 'note' | 'form', string>>;

const FIELD_KEYS = new Set(['amount', 'accountId', 'date', 'categoryId', 'note']);
const NOTE_MAX = 280;

/** Registra un pago (yo debo) o un cobro (me deben): crea el movimiento en la cuenta elegida. */
export function PaymentDialog({ status, onClose }: PaymentDialogProps) {
  const toast = useToast();
  const { locale } = useFormat();
  const { debt, outstanding, currency } = status;
  const iOwe = debt.direction === 'i_owe';
  const accounts = useAccounts();
  const categories = useCategories({ kind: iOwe ? 'expense' : 'income' });

  const [amount, setAmount] = useState<Minor | null>(outstanding > 0 ? outstanding : null);
  const [amountInvalid, setAmountInvalid] = useState(false);
  const [accountId, setAccountId] = useState('');
  const [date, setDate] = useState<ISODate | ''>(todayISO());
  const [categoryId, setCategoryId] = useState('');
  const [note, setNote] = useState('');
  const [closeWhenSettled, setCloseWhenSettled] = useState(true);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  const eligible = (accounts ?? []).filter((account) => account.currency === currency);
  const noAccounts = accounts !== undefined && eligible.length === 0;
  const noun = iOwe ? 'pago' : 'cobro';
  const overpaying = amount !== null && amount > outstanding;

  const clear = (key: keyof Errors) => setErrors((current) => ({ ...current, [key]: undefined }));

  const submit = async () => {
    const next: Errors = {};
    if (amountInvalid) next.amount = 'Escribe un importe válido, por ejemplo 250,00.';
    else if (amount === null) next.amount = `Escribe el importe del ${noun}.`;
    else if (amount <= 0) next.amount = 'El importe debe ser mayor que cero.';
    if (accountId === '') {
      next.accountId = iOwe ? 'Elige de qué cuenta sale el dinero.' : 'Elige a qué cuenta entra el dinero.';
    }
    if (date === '') next.date = 'Indica la fecha.';
    setErrors(next);
    if (Object.keys(next).length > 0 || amount === null || date === '') return;

    setSaving(true);
    try {
      await registerDebtPayment({
        debtId: debt.id,
        accountId,
        date,
        amount,
        ...(categoryId === '' ? {} : { categoryId }),
        note: note.trim(),
        closeWhenSettled,
      });
      const settled = amount >= outstanding;
      toast.success(iOwe ? 'Pago registrado' : 'Cobro registrado', {
        description:
          settled && closeWhenSettled
            ? 'La deuda quedó saldada y se cerró.'
            : settled
              ? 'La deuda quedó saldada.'
              : `Quedan ${formatMoney(outstanding - amount, currency, locale)} pendientes.`,
      });
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : `No se pudo registrar el ${noun}.`;
      const field = isDomainError(error) ? error.details.field : undefined;
      setErrors(field !== undefined && FIELD_KEYS.has(field) ? { [field]: message } : { form: message });
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={iOwe ? `Registrar pago de «${debt.name}»` : `Registrar cobro de «${debt.name}»`}
      description={`Pendiente: ${formatMoney(outstanding, currency, locale)}. Puedes registrar el total o una parte.`}
      onSubmit={() => void submit()}
      dismissible={!saving}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" loading={saving} disabled={noAccounts}>
            {iOwe ? 'Registrar pago' : 'Registrar cobro'}
          </Button>
        </>
      }
    >
      {noAccounts ? (
        <div className="stack">
          <p>
            No tienes cuentas activas en {currency}. El {noun} se registra como un movimiento en una cuenta
            de la misma moneda que la deuda.
          </p>
          <div>
            <LinkButton to="/cuentas">Ir a cuentas</LinkButton>
          </div>
        </div>
      ) : (
        <div className="form-grid">
          <Field
            label="Importe"
            required
            error={errors.amount}
            hint={
              overpaying
                ? 'Supera el pendiente: la deuda quedará saldada y el movimiento se registrará por el importe completo.'
                : undefined
            }
          >
            <MoneyInput
              value={amount}
              onChange={(value) => {
                setAmount(value);
                clear('amount');
              }}
              onInvalidChange={setAmountInvalid}
              currency={currency}
              size="lg"
              data-autofocus=""
            />
          </Field>
          <Field label="Fecha" required error={errors.date}>
            <DateInput
              value={date}
              onChange={(value) => {
                setDate(value);
                clear('date');
              }}
            />
          </Field>
          <Field
            label={iOwe ? 'Cuenta de la que sale' : 'Cuenta a la que entra'}
            required
            error={errors.accountId}
            hint={`Solo se ofrecen cuentas en ${currency}.`}
          >
            <Select
              value={accountId}
              onChange={(event) => {
                setAccountId(event.currentTarget.value);
                clear('accountId');
              }}
              placeholder="Elige una cuenta"
              placeholderDisabled
              options={eligible.map((account) => ({ value: account.id, label: account.name }))}
            />
          </Field>
          <Field label="Categoría" optional error={errors.categoryId}>
            <Select
              value={categoryId}
              onChange={(event) => {
                setCategoryId(event.currentTarget.value);
                clear('categoryId');
              }}
              placeholder="Sin categoría"
              options={(categories ?? []).map((category) => ({ value: category.id, label: category.name }))}
            />
          </Field>
          <Field label="Nota" optional error={errors.note} className="span-2">
            <Input
              value={note}
              onChange={(event) => {
                setNote(event.currentTarget.value);
                clear('note');
              }}
              maxLength={NOTE_MAX}
              autoComplete="off"
            />
          </Field>
          <Checkbox
            className="span-2"
            label="Cerrar la deuda si queda saldada"
            description="Una deuda cerrada deja de contar en los totales y no admite más pagos; se puede reabrir."
            checked={closeWhenSettled}
            onCheckedChange={setCloseWhenSettled}
          />
          {errors.form && (
            <p className="ui-field__error span-2" role="alert">
              {errors.form}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}
