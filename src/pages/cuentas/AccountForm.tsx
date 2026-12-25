import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { ACCOUNT_TYPE_LABELS, COMMON_CURRENCIES, PALETTE } from '@/domain/constants';
import { ACCOUNT_TYPES, type Account, type AccountType, type Minor } from '@/domain/types';
import { errorField, errorMessage } from '@/features/movimientos';
import { useAccountUsage } from '@/hooks/queries';
import { isValidCurrencyCode } from '@/lib/money';
import { createAccount, updateAccount } from '@/services/accounts';
import {
  Button,
  ColorPicker,
  Dialog,
  Field,
  Input,
  MoneyInput,
  Select,
  useFormat,
  useToast,
} from '@/ui';

interface AccountFormProps {
  open: boolean;
  onClose: () => void;
  /** Cuenta que se edita; sin ella se crea una nueva. */
  account?: Account | null;
  /** Número de cuentas existentes, para proponer un color distinto a cada una. */
  existingCount?: number;
  onSaved?: (account: Account) => void;
}

const OTHER_CURRENCY = '__otra__';

type Errors = Partial<
  Record<'name' | 'type' | 'currency' | 'openingBalance' | 'creditLimit' | 'closingDay' | 'dueDay' | 'color' | 'form', string>
>;

/** Alta y edición de una cuenta. */
export function AccountForm(props: AccountFormProps) {
  if (!props.open) return null;
  return <AccountFormBody key={props.account?.id ?? 'new'} {...props} />;
}

function parseDay(text: string): number | null | 'invalid' {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (!/^\d{1,2}$/.test(trimmed)) return 'invalid';
  const day = Number(trimmed);
  return day >= 1 && day <= 31 ? day : 'invalid';
}

function AccountFormBody({ onClose, account, existingCount = 0, onSaved }: AccountFormProps) {
  const toast = useToast();
  const { baseCurrency } = useFormat();
  const usage = useAccountUsage(account?.id);
  const editing = account !== null && account !== undefined;

  const initialCurrency = account?.currency ?? baseCurrency;
  const listed = COMMON_CURRENCIES.some((currency) => currency.code === initialCurrency);

  const [name, setName] = useState(account?.name ?? '');
  const [type, setType] = useState<AccountType>(account?.type ?? 'bank');
  const [currencyChoice, setCurrencyChoice] = useState(listed ? initialCurrency : OTHER_CURRENCY);
  const [customCurrency, setCustomCurrency] = useState(listed ? '' : initialCurrency);
  const [opening, setOpening] = useState<Minor | null>(account?.openingBalance ?? 0);
  const [openingInvalid, setOpeningInvalid] = useState(false);
  const [creditLimit, setCreditLimit] = useState<Minor | null>(account?.creditLimit ?? null);
  const [limitInvalid, setLimitInvalid] = useState(false);
  const [closingDay, setClosingDay] = useState(account?.closingDay?.toString() ?? '');
  const [dueDay, setDueDay] = useState(account?.dueDay?.toString() ?? '');
  const [color, setColor] = useState(account?.color ?? PALETTE[existingCount % PALETTE.length] ?? '#2f6f4f');
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  const isCard = type === 'credit_card';
  const currency = (currencyChoice === OTHER_CURRENCY ? customCurrency.trim().toUpperCase() : currencyChoice) || baseCurrency;
  const currencyUsable = isValidCurrencyCode(currency);
  const inUse = usage ? usage.transactions + usage.goals + usage.recurringRules > 0 : false;
  const currencyLocked = editing && (usage === undefined || inUse);

  const submit = async () => {
    if (saving) return;
    const found: Errors = {};
    if (name.trim() === '') found.name = 'Escribe un nombre para la cuenta.';
    else if (name.trim().length > 60) found.name = 'El nombre admite como máximo 60 caracteres.';
    if (!currencyUsable) found.currency = 'Escribe un código de moneda ISO de tres letras, como PEN o USD.';
    if (opening === null) {
      found.openingBalance = openingInvalid ? 'No es un importe válido.' : 'Escribe el saldo inicial (0 si empieza vacía).';
    }
    const closing = parseDay(closingDay);
    const due = parseDay(dueDay);
    if (isCard) {
      if (limitInvalid) found.creditLimit = 'No es un importe válido.';
      else if (creditLimit !== null && creditLimit <= 0) found.creditLimit = 'La línea de crédito debe ser mayor que cero.';
      if (closing === 'invalid') found.closingDay = 'Escribe un día entre 1 y 31.';
      if (due === 'invalid') found.dueDay = 'Escribe un día entre 1 y 31.';
    }
    setErrors(found);
    if (Object.keys(found).length > 0 || opening === null) return;

    setSaving(true);
    try {
      const cardLimit = isCard && creditLimit !== null ? creditLimit : null;
      const cardClosing = isCard && typeof closing === 'number' ? closing : null;
      const cardDue = isCard && typeof due === 'number' ? due : null;
      let saved: Account;
      if (editing) {
        saved = await updateAccount(account.id, {
          name,
          type,
          ...(currency !== account.currency ? { currency } : {}),
          openingBalance: opening,
          creditLimit: cardLimit,
          closingDay: cardClosing,
          dueDay: cardDue,
          color,
        });
        toast.success('Cuenta actualizada');
      } else {
        saved = await createAccount({
          name,
          type,
          currency,
          openingBalance: opening,
          ...(cardLimit !== null ? { creditLimit: cardLimit } : {}),
          ...(cardClosing !== null ? { closingDay: cardClosing } : {}),
          ...(cardDue !== null ? { dueDay: cardDue } : {}),
          color,
        });
        toast.success('Cuenta creada');
      }
      onSaved?.(saved);
      onClose();
    } catch (error) {
      const message = errorMessage(error, 'No se pudo guardar la cuenta. Inténtalo de nuevo.');
      const field = errorField(error);
      const known: ReadonlyArray<keyof Errors> = [
        'name',
        'type',
        'currency',
        'openingBalance',
        'creditLimit',
        'closingDay',
        'dueDay',
        'color',
      ];
      const target = known.find((key) => key === field) ?? 'form';
      setErrors({ [target]: message });
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={editing ? 'Editar cuenta' : 'Nueva cuenta'}
      onSubmit={() => void submit()}
      dismissible={!saving}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            {editing ? 'Guardar cambios' : 'Crear cuenta'}
          </Button>
        </>
      }
    >
      {errors.form && (
        <p className="notice notice--negative" role="alert">
          <TriangleAlert aria-hidden="true" size={18} />
          <span>{errors.form}</span>
        </p>
      )}
      <div className="form-grid">
        <Field label="Nombre" required error={errors.name} className="span-2">
          <Input
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            maxLength={60}
            placeholder="Por ejemplo: Cuenta sueldo"
            autoComplete="off"
            disabled={saving}
            data-autofocus=""
          />
        </Field>
        <Field label="Tipo" required error={errors.type}>
          <Select
            value={type}
            onChange={(event) => setType(event.currentTarget.value as AccountType)}
            options={ACCOUNT_TYPES.map((value) => ({ value, label: ACCOUNT_TYPE_LABELS[value] }))}
            disabled={saving}
          />
        </Field>
        <Field
          label="Moneda"
          required
          error={currencyChoice === OTHER_CURRENCY ? undefined : errors.currency}
          hint={
            currencyLocked && inUse
              ? 'No se puede cambiar: la cuenta ya tiene movimientos, metas o recurrentes.'
              : undefined
          }
        >
          <Select
            value={currencyChoice}
            onChange={(event) => setCurrencyChoice(event.currentTarget.value)}
            disabled={saving || currencyLocked}
            options={[
              ...COMMON_CURRENCIES.map((item) => ({ value: item.code, label: `${item.code} · ${item.name}` })),
              { value: OTHER_CURRENCY, label: 'Otra moneda…' },
            ]}
          />
        </Field>
        {currencyChoice === OTHER_CURRENCY && (
          <Field
            label="Código de la moneda"
            required
            error={errors.currency}
            hint="Código ISO de tres letras, por ejemplo GTQ."
            className="span-2"
          >
            <Input
              value={customCurrency}
              onChange={(event) => setCustomCurrency(event.currentTarget.value.toUpperCase())}
              maxLength={3}
              autoCapitalize="characters"
              autoComplete="off"
              disabled={saving || currencyLocked}
            />
          </Field>
        )}
        <Field
          label="Saldo inicial"
          required
          error={errors.openingBalance}
          className="span-2"
          hint={
            isCard
              ? 'Lo que ya debías en la tarjeta al empezar, en negativo: −350.00 si debías 350. Escribe 0 si estaba al día.'
              : 'El dinero que había en la cuenta antes del primer movimiento que registres.'
          }
        >
          <MoneyInput
            value={opening}
            onChange={setOpening}
            onInvalidChange={setOpeningInvalid}
            currency={currencyUsable ? currency : baseCurrency}
            allowNegative
            disabled={saving}
          />
        </Field>
        {isCard && (
          <>
            <Field label="Línea de crédito" optional error={errors.creditLimit} className="span-2">
              <MoneyInput
                value={creditLimit}
                onChange={setCreditLimit}
                onInvalidChange={setLimitInvalid}
                currency={currencyUsable ? currency : baseCurrency}
                disabled={saving}
              />
            </Field>
            <Field label="Día de cierre" optional error={errors.closingDay} hint="Del 1 al 31.">
              <Input
                value={closingDay}
                onChange={(event) => setClosingDay(event.currentTarget.value)}
                inputMode="numeric"
                numeric
                maxLength={2}
                disabled={saving}
              />
            </Field>
            <Field label="Día de vencimiento del pago" optional error={errors.dueDay} hint="Del 1 al 31.">
              <Input
                value={dueDay}
                onChange={(event) => setDueDay(event.currentTarget.value)}
                inputMode="numeric"
                numeric
                maxLength={2}
                disabled={saving}
              />
            </Field>
          </>
        )}
        <Field label="Color" error={errors.color} className="span-2">
          <ColorPicker label="Color" value={color} onChange={setColor} disabled={saving} />
        </Field>
      </div>
    </Dialog>
  );
}
