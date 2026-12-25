import { useState } from 'react';
import { COMMON_CURRENCIES, PALETTE } from '@/domain/constants';
import { isDomainError } from '@/domain/errors';
import type { CurrencyCode, ISODate, Minor } from '@/domain/types';
import { useAccounts } from '@/hooks/queries';
import { createGoal, updateGoal, type GoalProgress } from '@/services/goals';
import {
  Button,
  ColorPicker,
  DateInput,
  Dialog,
  Field,
  Input,
  MoneyInput,
  Select,
  useFormat,
  useToast,
} from '@/ui';

export interface GoalDialogProps {
  /** Meta a editar (con su progreso); sin ella, se crea una nueva. */
  progress?: GoalProgress;
  onClose: () => void;
}

type Errors = Partial<Record<'name' | 'targetAmount' | 'currency' | 'targetDate' | 'accountId' | 'form', string>>;

const NAME_MAX = 60;
const FIELD_KEYS = new Set(['name', 'targetAmount', 'currency', 'targetDate', 'accountId']);

/** Alta y edición de una meta de ahorro. Se monta solo mientras está abierto. */
export function GoalDialog({ progress, onClose }: GoalDialogProps) {
  const toast = useToast();
  const { baseCurrency } = useFormat();
  const goal = progress?.goal;
  const accounts = useAccounts({ includeArchived: true });
  const [name, setName] = useState(goal?.name ?? '');
  const [currency, setCurrency] = useState<CurrencyCode>(goal?.currency ?? baseCurrency);
  const [targetAmount, setTargetAmount] = useState<Minor | null>(goal?.targetAmount ?? null);
  const [amountInvalid, setAmountInvalid] = useState(false);
  const [targetDate, setTargetDate] = useState<ISODate | ''>(goal?.targetDate ?? '');
  const [accountId, setAccountId] = useState(goal?.accountId ?? '');
  const [color, setColor] = useState(goal?.color ?? PALETTE[0] ?? '#2f6f4f');
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  const currencyLocked = (progress?.contributionsCount ?? 0) > 0;
  const currencyOptions = COMMON_CURRENCIES.some((entry) => entry.code === currency)
    ? COMMON_CURRENCIES
    : [{ code: currency, name: currency }, ...COMMON_CURRENCIES];
  // Cuentas de la moneda de la meta; una archivada solo se ofrece si ya era la vinculada.
  const linkable = (accounts ?? []).filter(
    (account) => account.currency === currency && (!account.archived || account.id === goal?.accountId),
  );

  const clear = (key: keyof Errors) => setErrors((current) => ({ ...current, [key]: undefined }));

  const submit = async () => {
    const next: Errors = {};
    const trimmed = name.trim();
    if (trimmed === '') next.name = 'Escribe un nombre para la meta.';
    else if (trimmed.length > NAME_MAX) next.name = `El nombre no puede superar los ${NAME_MAX} caracteres.`;
    if (amountInvalid) next.targetAmount = 'Escribe un importe válido, por ejemplo 5000,00.';
    else if (targetAmount === null) next.targetAmount = 'Escribe cuánto quieres ahorrar.';
    else if (targetAmount <= 0) next.targetAmount = 'El objetivo debe ser mayor que cero.';
    setErrors(next);
    if (Object.keys(next).length > 0 || targetAmount === null) return;

    setSaving(true);
    try {
      if (goal) {
        await updateGoal(goal.id, {
          name: trimmed,
          targetAmount,
          currency,
          targetDate: targetDate === '' ? null : targetDate,
          accountId: accountId === '' ? null : accountId,
          color,
        });
        toast.success('Meta actualizada');
      } else {
        await createGoal({
          name: trimmed,
          targetAmount,
          currency,
          ...(targetDate === '' ? {} : { targetDate }),
          ...(accountId === '' ? {} : { accountId }),
          color,
        });
        toast.success('Meta creada');
      }
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo guardar la meta.';
      const field = isDomainError(error) ? error.details.field : undefined;
      setErrors(field !== undefined && FIELD_KEYS.has(field) ? { [field]: message } : { form: message });
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={goal ? 'Editar meta' : 'Nueva meta de ahorro'}
      onSubmit={() => void submit()}
      dismissible={!saving}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            {goal ? 'Guardar cambios' : 'Crear meta'}
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Nombre" required error={errors.name} className="span-2">
          <Input
            value={name}
            onChange={(event) => {
              setName(event.currentTarget.value);
              clear('name');
            }}
            maxLength={NAME_MAX}
            autoComplete="off"
            placeholder="Fondo de emergencia, viaje, estudios…"
            data-autofocus=""
          />
        </Field>
        <Field label="Importe objetivo" required error={errors.targetAmount}>
          <MoneyInput
            value={targetAmount}
            onChange={(value) => {
              setTargetAmount(value);
              clear('targetAmount');
            }}
            onInvalidChange={setAmountInvalid}
            currency={currency}
          />
        </Field>
        <Field
          label="Moneda"
          error={errors.currency}
          hint={currencyLocked ? 'No se puede cambiar: la meta ya tiene aportes.' : undefined}
        >
          <Select
            value={currency}
            disabled={currencyLocked}
            onChange={(event) => {
              const nextCurrency = event.currentTarget.value;
              setCurrency(nextCurrency);
              clear('currency');
              // La cuenta vinculada debe tener la moneda de la meta.
              const linked = (accounts ?? []).find((account) => account.id === accountId);
              if (linked && linked.currency !== nextCurrency) setAccountId('');
            }}
            options={currencyOptions.map((entry) => ({
              value: entry.code,
              label: entry.name === entry.code ? entry.code : `${entry.code} · ${entry.name}`,
            }))}
          />
        </Field>
        <Field
          label="Fecha objetivo"
          optional
          error={errors.targetDate}
          hint="Con fecha se calcula cuánto aportar cada mes."
        >
          <DateInput
            value={targetDate}
            onChange={(value) => {
              setTargetDate(value);
              clear('targetDate');
            }}
          />
        </Field>
        <Field
          label="Cuenta vinculada"
          optional
          error={errors.accountId}
          hint={
            accounts !== undefined && linkable.length === 0
              ? `No tienes cuentas en ${currency}.`
              : 'Dónde guardas este dinero. Permite registrar la transferencia al aportar.'
          }
        >
          <Select
            value={accountId}
            onChange={(event) => {
              setAccountId(event.currentTarget.value);
              clear('accountId');
            }}
            placeholder="Sin cuenta vinculada"
            options={linkable.map((account) => ({
              value: account.id,
              label: account.archived ? `${account.name} (archivada)` : account.name,
            }))}
          />
        </Field>
        <Field label="Color" className="span-2">
          <ColorPicker label="Color" value={color} onChange={setColor} />
        </Field>
        {errors.form && (
          <p className="ui-field__error span-2" role="alert">
            {errors.form}
          </p>
        )}
      </div>
    </Dialog>
  );
}
