import { useState } from 'react';
import { COMMON_CURRENCIES } from '@/domain/constants';
import { isDomainError } from '@/domain/errors';
import type { CurrencyCode, DebtDirection, ISODate, Minor } from '@/domain/types';
import { useAccounts } from '@/hooks/queries';
import { todayISO } from '@/lib/dates';
import { createDebt, updateDebt, type DebtStatus } from '@/services/debts';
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
  Textarea,
  useFormat,
  useToast,
} from '@/ui';
import { parseRatePct, rateToText } from './rate';

export interface DebtDialogProps {
  /** Deuda a editar (con su estado); sin ella, se crea una nueva. */
  status?: DebtStatus;
  /** Sentido preseleccionado al crear. */
  defaultDirection: DebtDirection;
  onClose: () => void;
}

type FieldKey =
  | 'name'
  | 'direction'
  | 'counterparty'
  | 'principal'
  | 'currency'
  | 'annualRatePct'
  | 'startDate'
  | 'dueDate'
  | 'note'
  | 'accountId';
type Errors = Partial<Record<FieldKey | 'form', string>>;

const DIRECTION_OPTIONS = [
  { value: 'i_owe', label: 'Yo debo' },
  { value: 'owed_to_me', label: 'Me deben' },
] as const;

const FIELD_KEYS = new Set<string>([
  'name',
  'direction',
  'counterparty',
  'principal',
  'currency',
  'annualRatePct',
  'startDate',
  'dueDate',
  'note',
  'accountId',
]);
const NAME_MAX = 60;
const COUNTERPARTY_MAX = 80;
const NOTE_MAX = 280;

/** Alta y edición de una deuda o préstamo. Se monta solo mientras está abierto. */
export function DebtDialog({ status, defaultDirection, onClose }: DebtDialogProps) {
  const toast = useToast();
  const { baseCurrency } = useFormat();
  const debt = status?.debt;
  const accounts = useAccounts();

  const [direction, setDirection] = useState<DebtDirection>(debt?.direction ?? defaultDirection);
  const [name, setName] = useState(debt?.name ?? '');
  const [counterparty, setCounterparty] = useState(debt?.counterparty ?? '');
  const [currency, setCurrency] = useState<CurrencyCode>(debt?.currency ?? baseCurrency);
  const [principal, setPrincipal] = useState<Minor | null>(debt?.principal ?? null);
  const [principalInvalid, setPrincipalInvalid] = useState(false);
  const [rateText, setRateText] = useState(rateToText(debt?.annualRatePct));
  const [startDate, setStartDate] = useState<ISODate | ''>(debt?.startDate ?? todayISO());
  const [dueDate, setDueDate] = useState<ISODate | ''>(debt?.dueDate ?? '');
  const [note, setNote] = useState(debt?.note ?? '');
  const [recordInitial, setRecordInitial] = useState(false);
  const [accountId, setAccountId] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  const iOwe = direction === 'i_owe';
  const locked = (status?.paymentsCount ?? 0) > 0;
  const currencyOptions = COMMON_CURRENCIES.some((entry) => entry.code === currency)
    ? COMMON_CURRENCIES
    : [{ code: currency, name: currency }, ...COMMON_CURRENCIES];
  const eligibleAccounts = (accounts ?? []).filter((account) => account.currency === currency);

  const clear = (key: keyof Errors) => setErrors((current) => ({ ...current, [key]: undefined }));

  const submit = async () => {
    const next: Errors = {};
    const trimmed = name.trim();
    if (trimmed === '') next.name = 'Escribe un nombre para identificarla.';
    else if (trimmed.length > NAME_MAX) next.name = `El nombre no puede superar los ${NAME_MAX} caracteres.`;
    if (principalInvalid) next.principal = 'Escribe un importe válido, por ejemplo 1500,00.';
    else if (principal === null) next.principal = 'Escribe el importe de la deuda.';
    else if (principal <= 0) next.principal = 'El importe debe ser mayor que cero.';
    const rate = parseRatePct(rateText);
    if (rate === null) next.annualRatePct = 'Escribe una tasa entre 0 y 1000, por ejemplo 12,5.';
    if (startDate === '') next.startDate = 'Indica la fecha de inicio.';
    else if (dueDate !== '' && dueDate < startDate) {
      next.dueDate = 'El vencimiento no puede ser anterior a la fecha de inicio.';
    }
    const withInitial = !debt && recordInitial;
    if (withInitial && accountId === '') {
      next.accountId = iOwe ? 'Elige la cuenta donde recibiste el dinero.' : 'Elige la cuenta de la que salió el dinero.';
    }
    setErrors(next);
    if (Object.keys(next).length > 0 || principal === null || startDate === '' || rate === null) return;

    setSaving(true);
    try {
      if (debt) {
        await updateDebt(debt.id, {
          name: trimmed,
          direction,
          counterparty: counterparty.trim(),
          principal,
          currency,
          annualRatePct: rate ?? null,
          startDate,
          dueDate: dueDate === '' ? null : dueDate,
          note: note.trim(),
        });
        toast.success('Deuda actualizada');
      } else {
        await createDebt(
          {
            name: trimmed,
            direction,
            counterparty: counterparty.trim(),
            principal,
            currency,
            ...(rate === undefined ? {} : { annualRatePct: rate }),
            startDate,
            ...(dueDate === '' ? {} : { dueDate }),
            note: note.trim(),
          },
          withInitial ? { recordInitialMovement: { accountId } } : undefined,
        );
        toast.success(iOwe ? 'Deuda registrada' : 'Préstamo registrado', {
          description: withInitial
            ? iOwe
              ? 'También se registró el ingreso del dinero recibido.'
              : 'También se registró el gasto del dinero prestado.'
            : undefined,
        });
      }
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo guardar la deuda.';
      const field = isDomainError(error) ? error.details.field : undefined;
      setErrors(field !== undefined && FIELD_KEYS.has(field) ? { [field]: message } : { form: message });
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={debt ? 'Editar deuda' : iOwe ? 'Nueva deuda' : 'Nuevo préstamo a cobrar'}
      onSubmit={() => void submit()}
      dismissible={!saving}
      size="lg"
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            {debt ? 'Guardar cambios' : 'Registrar'}
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <Field
          label="Sentido"
          className="span-2"
          error={errors.direction}
          hint={locked ? 'El sentido y la moneda no se pueden cambiar: ya hay pagos registrados.' : undefined}
        >
          <SegmentedControl
            label="Sentido"
            options={DIRECTION_OPTIONS}
            value={direction}
            onChange={(value) => {
              setDirection(value);
              clear('direction');
            }}
            disabled={locked}
            fullWidth
          />
        </Field>
        <Field label="Nombre" required error={errors.name}>
          <Input
            value={name}
            onChange={(event) => {
              setName(event.currentTarget.value);
              clear('name');
            }}
            maxLength={NAME_MAX}
            autoComplete="off"
            placeholder={iOwe ? 'Préstamo personal, crédito del auto…' : 'Préstamo a un familiar…'}
            data-autofocus=""
          />
        </Field>
        <Field label={iOwe ? 'A quién le debes' : 'Quién te debe'} optional error={errors.counterparty}>
          <Input
            value={counterparty}
            onChange={(event) => {
              setCounterparty(event.currentTarget.value);
              clear('counterparty');
            }}
            maxLength={COUNTERPARTY_MAX}
            autoComplete="off"
          />
        </Field>
        <Field label="Importe original" required error={errors.principal}>
          <MoneyInput
            value={principal}
            onChange={(value) => {
              setPrincipal(value);
              clear('principal');
            }}
            onInvalidChange={setPrincipalInvalid}
            currency={currency}
          />
        </Field>
        <Field label="Moneda" error={errors.currency}>
          <Select
            value={currency}
            disabled={locked}
            onChange={(event) => {
              const nextCurrency = event.currentTarget.value;
              setCurrency(nextCurrency);
              clear('currency');
              const selected = (accounts ?? []).find((account) => account.id === accountId);
              if (selected && selected.currency !== nextCurrency) setAccountId('');
            }}
            options={currencyOptions.map((entry) => ({
              value: entry.code,
              label: entry.name === entry.code ? entry.code : `${entry.code} · ${entry.name}`,
            }))}
          />
        </Field>
        <Field label="Fecha de inicio" required error={errors.startDate}>
          <DateInput
            value={startDate}
            onChange={(value) => {
              setStartDate(value);
              clear('startDate');
              clear('dueDate');
            }}
          />
        </Field>
        <Field label="Vencimiento" optional error={errors.dueDate}>
          <DateInput
            value={dueDate}
            min={startDate === '' ? undefined : startDate}
            onChange={(value) => {
              setDueDate(value);
              clear('dueDate');
            }}
          />
        </Field>
        <Field
          label="Tasa de interés anual"
          optional
          error={errors.annualRatePct}
          hint="Nominal, en %. Sirve para estimar el interés y simular la amortización."
        >
          <Input
            value={rateText}
            onChange={(event) => {
              setRateText(event.currentTarget.value);
              clear('annualRatePct');
            }}
            inputMode="decimal"
            autoComplete="off"
            numeric
            trailing="%"
          />
        </Field>
        <Field label="Nota" optional error={errors.note} className="span-2">
          <Textarea
            value={note}
            onChange={(event) => {
              setNote(event.currentTarget.value);
              clear('note');
            }}
            maxLength={NOTE_MAX}
            rows={2}
          />
        </Field>

        {!debt && (
          <div className="span-2 stack rule-top deudas-initial">
            <Checkbox
              label={
                iOwe
                  ? 'Registrar también la entrada del dinero que recibí en una cuenta'
                  : 'Registrar también la salida del dinero que presté de una cuenta'
              }
              description="Crea un movimiento por el importe original en la fecha de inicio: cambia el saldo de la cuenta, pero no cuenta como ingreso ni como gasto en tus reportes. Déjalo sin marcar si ese dinero ya está reflejado en tus cuentas."
              checked={recordInitial}
              onCheckedChange={(checked) => {
                setRecordInitial(checked);
                clear('accountId');
              }}
            />
            {recordInitial && (
              <Field
                label={iOwe ? 'Cuenta donde entró el dinero' : 'Cuenta de la que salió el dinero'}
                required
                error={errors.accountId}
                hint={
                  accounts !== undefined && eligibleAccounts.length === 0
                    ? `No tienes cuentas activas en ${currency}. Crea una en Cuentas o desmarca esta opción.`
                    : `Solo se ofrecen cuentas en ${currency}.`
                }
              >
                <Select
                  value={accountId}
                  onChange={(event) => {
                    setAccountId(event.currentTarget.value);
                    clear('accountId');
                  }}
                  placeholder="Elige una cuenta"
                  placeholderDisabled
                  options={eligibleAccounts.map((account) => ({ value: account.id, label: account.name }))}
                />
              </Field>
            )}
          </div>
        )}

        {errors.form && (
          <p className="ui-field__error span-2" role="alert">
            {errors.form}
          </p>
        )}
      </div>
    </Dialog>
  );
}
