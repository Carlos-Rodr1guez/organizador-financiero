import { useState } from 'react';
import { isDomainError } from '@/domain/errors';
import type { ISODate, Minor } from '@/domain/types';
import { useAccount, useAccounts } from '@/hooks/queries';
import { todayISO } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { addContribution, type GoalProgress } from '@/services/goals';
import {
  Button,
  Checkbox,
  DateInput,
  Dialog,
  Field,
  Input,
  MoneyInput,
  SegmentedControl,
  Select,
  useFormat,
  useToast,
} from '@/ui';

export type ContributionMode = 'deposit' | 'withdraw';

export interface ContributionDialogProps {
  progress: GoalProgress;
  initialMode: ContributionMode;
  onClose: () => void;
}

type Errors = Partial<Record<'amount' | 'date' | 'counterAccountId' | 'counterAmount' | 'form', string>>;

const MODE_OPTIONS = [
  { value: 'deposit', label: 'Aporte' },
  { value: 'withdraw', label: 'Retiro' },
] as const;

const FIELD_KEYS = new Set(['amount', 'date', 'counterAccountId', 'counterAmount']);
const NOTE_MAX = 280;

/** Registra un aporte o un retiro de una meta y, si se pide, la transferencia real. */
export function ContributionDialog({ progress, initialMode, onClose }: ContributionDialogProps) {
  const toast = useToast();
  const { locale } = useFormat();
  const { goal, saved, currency } = progress;
  const accounts = useAccounts();
  const linkedAccount = useAccount(goal.accountId);
  const canWithdraw = saved > 0;

  const [mode, setMode] = useState<ContributionMode>(canWithdraw ? initialMode : 'deposit');
  const [amount, setAmount] = useState<Minor | null>(null);
  const [amountInvalid, setAmountInvalid] = useState(false);
  const [date, setDate] = useState<ISODate | ''>(todayISO());
  const [note, setNote] = useState('');
  const [withTransfer, setWithTransfer] = useState(false);
  const [counterAccountId, setCounterAccountId] = useState('');
  const [counterAmount, setCounterAmount] = useState<Minor | null>(null);
  const [counterInvalid, setCounterInvalid] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  const deposit = mode === 'deposit';
  const counterOptions = (accounts ?? []).filter((account) => account.id !== goal.accountId);
  const counter = counterOptions.find((account) => account.id === counterAccountId);
  const crossCurrency = counter !== undefined && counter.currency !== currency;
  const transferAvailable = linkedAccount !== null && linkedAccount !== undefined;

  const clear = (key: keyof Errors) => setErrors((current) => ({ ...current, [key]: undefined }));

  const submit = async () => {
    const next: Errors = {};
    if (amountInvalid) next.amount = 'Escribe un importe válido, por ejemplo 200,00.';
    else if (amount === null) next.amount = 'Escribe el importe.';
    else if (amount <= 0) next.amount = 'El importe debe ser mayor que cero.';
    else if (!deposit && amount > saved) {
      next.amount = `No puedes retirar más de lo ahorrado (${formatMoney(saved, currency, locale)}).`;
    }
    if (date === '') next.date = 'Indica la fecha.';
    const transfer = withTransfer && transferAvailable;
    if (transfer) {
      if (counterAccountId === '') {
        next.counterAccountId = deposit
          ? 'Elige de qué cuenta sale el dinero.'
          : 'Elige a qué cuenta va el dinero.';
      } else if (crossCurrency) {
        if (counterInvalid) next.counterAmount = 'Escribe un importe válido.';
        else if (counterAmount === null || counterAmount <= 0) {
          next.counterAmount = `Indica el importe en ${counter.currency}.`;
        }
      }
    }
    setErrors(next);
    if (Object.keys(next).length > 0 || amount === null || date === '') return;

    setSaving(true);
    try {
      await addContribution({
        goalId: goal.id,
        date,
        amount: deposit ? amount : -amount,
        note: note.trim(),
        ...(transfer
          ? {
              transfer: {
                counterAccountId,
                ...(crossCurrency && counterAmount !== null ? { counterAmount } : {}),
              },
            }
          : {}),
      });
      toast.success(deposit ? 'Aporte registrado' : 'Retiro registrado', {
        description: transfer ? 'También se creó la transferencia entre cuentas.' : undefined,
      });
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo registrar el aporte.';
      const field = isDomainError(error) ? error.details.field : undefined;
      setErrors(field !== undefined && FIELD_KEYS.has(field) ? { [field]: message } : { form: message });
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={deposit ? `Aportar a «${goal.name}»` : `Retirar de «${goal.name}»`}
      description={`Llevas ahorrado ${formatMoney(saved, currency, locale)} de ${formatMoney(goal.targetAmount, currency, locale)}.`}
      onSubmit={() => void submit()}
      dismissible={!saving}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            {deposit ? 'Registrar aporte' : 'Registrar retiro'}
          </Button>
        </>
      }
    >
      <div className="stack">
        <SegmentedControl
          label="Tipo de operación"
          options={[MODE_OPTIONS[0], { ...MODE_OPTIONS[1], disabled: !canWithdraw }]}
          value={mode}
          onChange={(value) => {
            setMode(value);
            clear('amount');
            clear('counterAccountId');
          }}
          fullWidth
        />
        <div className="form-grid">
          <Field label="Importe" required error={errors.amount}>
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
          <Field label="Nota" optional className="span-2">
            <Input
              value={note}
              onChange={(event) => setNote(event.currentTarget.value)}
              maxLength={NOTE_MAX}
              autoComplete="off"
            />
          </Field>
        </div>

        {linkedAccount === undefined ? null : transferAvailable ? (
          <div className="stack rule-top metas-transfer">
            <Checkbox
              label={
                deposit
                  ? `Crear también la transferencia a «${linkedAccount.name}»`
                  : `Crear también la transferencia desde «${linkedAccount.name}»`
              }
              description="Marca esta opción si el dinero se mueve ahora entre tus cuentas. Si ya registraste ese movimiento, déjala sin marcar para no duplicarlo."
              checked={withTransfer}
              onCheckedChange={(checked) => {
                setWithTransfer(checked);
                clear('counterAccountId');
                clear('counterAmount');
              }}
            />
            {withTransfer && (
              <div className="form-grid">
                <Field
                  label={deposit ? 'Cuenta de origen' : 'Cuenta de destino'}
                  required
                  error={errors.counterAccountId}
                  hint={
                    accounts !== undefined && counterOptions.length === 0
                      ? 'No tienes otra cuenta activa con la que hacer la transferencia.'
                      : undefined
                  }
                >
                  <Select
                    value={counterAccountId}
                    onChange={(event) => {
                      setCounterAccountId(event.currentTarget.value);
                      setCounterAmount(null);
                      clear('counterAccountId');
                      clear('counterAmount');
                    }}
                    placeholder="Elige una cuenta"
                    placeholderDisabled
                    options={counterOptions.map((account) => ({
                      value: account.id,
                      label: `${account.name} · ${account.currency}`,
                    }))}
                  />
                </Field>
                {crossCurrency && (
                  <Field
                    label={deposit ? `Importe que sale, en ${counter.currency}` : `Importe que entra, en ${counter.currency}`}
                    required
                    error={errors.counterAmount}
                    hint={`La cuenta «${counter.name}» está en ${counter.currency}: indica el contravalor real.`}
                  >
                    <MoneyInput
                      value={counterAmount}
                      onChange={(value) => {
                        setCounterAmount(value);
                        clear('counterAmount');
                      }}
                      onInvalidChange={setCounterInvalid}
                      currency={counter.currency}
                    />
                  </Field>
                )}
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm muted rule-top metas-transfer">
            Este registro solo actualiza el avance de la meta. Para crear a la vez la transferencia
            entre cuentas, vincula una cuenta a la meta desde «Editar».
          </p>
        )}

        {errors.form && (
          <p className="ui-field__error" role="alert">
            {errors.form}
          </p>
        )}
      </div>
    </Dialog>
  );
}
