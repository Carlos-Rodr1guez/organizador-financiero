import { useState } from 'react';
import { Trash2, TriangleAlert, Wallet } from 'lucide-react';
import { FREQUENCY_LABELS } from '@/domain/constants';
import type {
  Account,
  Category,
  Debt,
  Goal,
  ID,
  ISODate,
  Minor,
  RecurringFrequency,
  RecurringRule,
  Transaction,
  TransactionType,
} from '@/domain/types';
import { useAccounts, useCategories, useDebts, useGoals, useTags } from '@/hooks/queries';
import { formatDate, isValidISODate, todayISO } from '@/lib/dates';
import { impliedRate } from '@/lib/money';
import {
  createRecurringWithFirstOccurrence,
  updateRecurringRule,
  type RecurringRuleInput,
} from '@/services/recurring';
import {
  createTransaction,
  createTransfer,
  deleteTransaction,
  updateTransaction,
  updateTransfer,
  type TransactionPatch,
  type TransferPatch,
} from '@/services/transactions';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  DateInput,
  Dialog,
  EmptyState,
  Field,
  Input,
  LinkButton,
  LoadingBlock,
  MoneyInput,
  SegmentedControl,
  Select,
  Textarea,
  cx,
  useFormat,
  useToast,
  type SelectOption,
  type SelectOptionGroup,
} from '@/ui';
import { TRANSACTION_TYPE_LABELS, errorField, errorMessage } from './shared';
import { TagInput, mergeTagDraft } from './TagInput';
import './movimientos-feature.css';

const LAST_ACCOUNT_KEY = 'organizador-financiero:ultima-cuenta';
const FREQUENCIES: readonly RecurringFrequency[] = ['weekly', 'biweekly', 'monthly', 'yearly'];
const FREQUENCY_UNITS: Record<RecurringFrequency, string> = {
  weekly: 'semana(s)',
  biweekly: 'periodo(s) de 14 días',
  monthly: 'mes(es)',
  yearly: 'año(s)',
};

function readLastAccount(): string {
  try {
    return window.localStorage.getItem(LAST_ACCOUNT_KEY) ?? '';
  } catch {
    return '';
  }
}

function rememberAccount(id: ID): void {
  try {
    window.localStorage.setItem(LAST_ACCOUNT_KEY, id);
  } catch {
    // Sin almacenamiento disponible: solo se pierde la comodidad de recordar la cuenta.
  }
}

/** Valores iniciales al crear (p. ej. desde el detalle de una cuenta). */
export interface TransactionFormDefaults {
  type?: TransactionType;
  accountId?: ID;
  toAccountId?: ID;
  categoryId?: ID;
  date?: ISODate;
  amount?: Minor;
  note?: string;
  tags?: string[];
}

export interface TransactionFormProps {
  open: boolean;
  onClose: () => void;
  /** Movimiento que se edita. Sin él (y sin `rule`) el formulario crea uno nuevo. */
  transaction?: Transaction | null;
  /** Regla recurrente que se edita (su plantilla y su calendario). */
  rule?: RecurringRule | null;
  defaults?: TransactionFormDefaults;
  /** Se llama tras guardar correctamente, antes de cerrar. */
  onSaved?: () => void;
}

interface FormData {
  accounts: Account[];
  categories: Category[];
  debts: Debt[];
  goals: Goal[];
  tags: string[];
}

/**
 * Alta y edición de movimientos (ingreso, gasto o transferencia) y edición de
 * la plantilla de un movimiento recurrente. Se monta dentro de un `Dialog`
 * (pantalla completa en móvil). Al crear puede programar la repetición.
 */
export function TransactionForm(props: TransactionFormProps) {
  if (!props.open) return null;
  const key = props.rule ? `rule-${props.rule.id}` : props.transaction ? `tx-${props.transaction.id}` : 'new';
  return <FormLoader key={key} {...props} />;
}

function formTitle(props: TransactionFormProps): string {
  if (props.rule) return 'Editar movimiento recurrente';
  return props.transaction ? 'Editar movimiento' : 'Nuevo movimiento';
}

function FormLoader(props: TransactionFormProps) {
  const accounts = useAccounts({ includeArchived: true });
  const categories = useCategories({ includeArchived: true });
  const debts = useDebts({ includeClosed: true });
  const goals = useGoals({ includeArchived: true });
  const tags = useTags();

  if (!accounts || !categories || !debts || !goals || !tags) {
    return (
      <Dialog open onClose={props.onClose} title={formTitle(props)}>
        <LoadingBlock shape="text" rows={6} />
      </Dialog>
    );
  }

  const editing = Boolean(props.transaction ?? props.rule);
  if (!editing && !accounts.some((account) => !account.archived)) {
    return (
      <Dialog open onClose={props.onClose} title={formTitle(props)}>
        <EmptyState
          icon={Wallet}
          size="sm"
          headingLevel={3}
          title="Primero crea una cuenta"
          description="Cada movimiento entra o sale de una cuenta. Crea la primera y vuelve aquí."
          action={
            <LinkButton variant="primary" to="/cuentas" onClick={props.onClose}>
              Ir a Cuentas
            </LinkButton>
          }
        />
      </Dialog>
    );
  }

  return <FormFields {...props} data={{ accounts, categories, debts, goals, tags }} />;
}

type FieldErrors = Partial<
  Record<'accountId' | 'toAccountId' | 'amount' | 'toAmount' | 'categoryId' | 'date' | 'note' | 'tags' | 'link' | 'interval' | 'endDate', string>
>;

function linkValue(source: { debtId?: ID; goalId?: ID } | undefined): string {
  if (source?.debtId !== undefined) return `debt:${source.debtId}`;
  if (source?.goalId !== undefined) return `goal:${source.goalId}`;
  return '';
}

function FormFields({
  onClose,
  transaction,
  rule,
  defaults,
  onSaved,
  data,
}: TransactionFormProps & { data: FormData }) {
  const toast = useToast();
  const { locale } = useFormat();
  const source = transaction ?? rule?.template ?? undefined;
  const mode: 'create' | 'edit' | 'rule' = rule ? 'rule' : transaction ? 'edit' : 'create';

  const [type, setType] = useState<TransactionType>(source?.type ?? defaults?.type ?? 'expense');
  const [accountId, setAccountId] = useState<string>(() => {
    if (source) return source.accountId;
    const active = data.accounts.filter((account) => !account.archived);
    const wanted = defaults?.accountId ?? readLastAccount();
    if (active.some((account) => account.id === wanted)) return wanted;
    return active.length === 1 ? (active[0]?.id ?? '') : '';
  });
  const [toAccountId, setToAccountId] = useState<string>(source?.toAccountId ?? defaults?.toAccountId ?? '');
  const [amount, setAmount] = useState<Minor | null>(source?.amount ?? defaults?.amount ?? null);
  const [amountInvalid, setAmountInvalid] = useState(false);
  const [toAmount, setToAmount] = useState<Minor | null>(source?.toAmount ?? null);
  const [toAmountInvalid, setToAmountInvalid] = useState(false);
  const [categoryId, setCategoryId] = useState<string>(source?.categoryId ?? defaults?.categoryId ?? '');
  const [date, setDate] = useState<ISODate | ''>(transaction?.date ?? defaults?.date ?? todayISO());
  const [note, setNote] = useState(source?.note ?? defaults?.note ?? '');
  const [tags, setTags] = useState<string[]>(source?.tags ?? defaults?.tags ?? []);
  const [tagDraft, setTagDraft] = useState('');
  const [link, setLink] = useState<string>(linkValue(source));
  const [repeat, setRepeat] = useState(false);
  const [frequency, setFrequency] = useState<RecurringFrequency>(rule?.frequency ?? 'monthly');
  const [interval, setIntervalText] = useState(String(rule?.interval ?? 1));
  const [endDate, setEndDate] = useState<ISODate | ''>(rule?.endDate ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const originalAccountIds = new Set(
    [source?.accountId, source?.toAccountId].filter((id): id is ID => id !== undefined),
  );
  const accountById = new Map(data.accounts.map((account) => [account.id, account]));
  const selectable = data.accounts.filter((account) => !account.archived || originalAccountIds.has(account.id));
  const account = accountById.get(accountId);
  const target = accountById.get(toAccountId);
  const isTransfer = type === 'transfer';
  const crossCurrency =
    isTransfer && account !== undefined && target !== undefined && account.currency !== target.currency;

  const accountOptions = (excludeId?: string): SelectOption[] =>
    selectable
      .filter((item) => item.id !== excludeId)
      .map((item) => ({
        value: item.id,
        label: `${item.name} · ${item.currency}${item.archived ? ' (archivada)' : ''}`,
      }));

  const categoryOptions: SelectOption[] = data.categories
    .filter((category) => category.kind === type && (!category.archived || category.id === source?.categoryId))
    .map((category) => ({
      value: category.id,
      label: category.archived ? `${category.name} (archivada)` : category.name,
    }));

  const debtOptions: SelectOption[] = isTransfer
    ? []
    : data.debts
        .filter(
          (debt) =>
            debt.direction === (type === 'expense' ? 'i_owe' : 'owed_to_me') &&
            (!debt.closed || debt.id === source?.debtId) &&
            (account === undefined || debt.currency === account.currency),
        )
        .map((debt) => ({ value: `debt:${debt.id}`, label: `${debt.name} · ${debt.counterparty}` }));
  const goalOptions: SelectOption[] = data.goals
    .filter((goal) => !goal.archived || goal.id === source?.goalId)
    .map((goal) => ({ value: `goal:${goal.id}`, label: goal.name }));
  const linkGroups: SelectOptionGroup[] = [
    ...(debtOptions.length > 0
      ? [{ label: type === 'expense' ? 'Pago de una deuda' : 'Cobro de una deuda', options: debtOptions }]
      : []),
    ...(goalOptions.length > 0 ? [{ label: 'Meta de ahorro', options: goalOptions }] : []),
  ];
  // Si el vínculo elegido deja de ofrecerse (cambió el tipo o la cuenta), se descarta.
  const linkAvailable = link === '' || linkGroups.some((group) => group.options.some((option) => option.value === link));
  const effectiveLink = linkAvailable ? link : '';

  const changeType = (next: TransactionType) => {
    setType(next);
    setErrors({});
    setFormError(null);
    if (next === 'transfer') {
      setCategoryId('');
    } else {
      const current = data.categories.find((category) => category.id === categoryId);
      if (current && current.kind !== next) setCategoryId('');
    }
  };

  const typeOptions = (['expense', 'income', 'transfer'] as const).map((value) => ({
    value,
    label: TRANSACTION_TYPE_LABELS[value],
    // Al editar, el servicio no convierte entre transferencia e ingreso/gasto.
    disabled:
      mode !== 'create' && source !== undefined && (source.type === 'transfer') !== (value === 'transfer'),
  }));

  const validate = (): FieldErrors => {
    const found: FieldErrors = {};
    if (!account) found.accountId = isTransfer ? 'Elige la cuenta de origen.' : 'Elige una cuenta.';
    if (amount === null) {
      found.amount = amountInvalid
        ? 'No es un importe válido. Usa solo números, por ejemplo 25.50.'
        : 'Escribe el importe.';
    } else if (amount <= 0) {
      found.amount = 'El importe debe ser mayor que cero.';
    }
    if (isTransfer) {
      if (!target) found.toAccountId = 'Elige la cuenta de destino.';
      else if (target.id === accountId) found.toAccountId = 'La cuenta de destino debe ser distinta de la de origen.';
      if (crossCurrency) {
        if (toAmount === null) {
          found.toAmount = toAmountInvalid
            ? 'No es un importe válido.'
            : `Indica cuánto entra en ${target?.currency ?? 'la moneda de destino'}.`;
        } else if (toAmount <= 0) {
          found.toAmount = 'El importe debe ser mayor que cero.';
        }
      }
    }
    if (mode !== 'rule' && !isValidISODate(date)) found.date = 'Elige una fecha válida.';
    if (note.trim().length > 280) found.note = 'La nota admite como máximo 280 caracteres.';
    if (mode === 'rule' || repeat) {
      const every = Number(interval);
      if (!/^\d+$/.test(interval.trim()) || every < 1 || every > 365) {
        found.interval = 'Escribe un número entero entre 1 y 365.';
      }
      const start = mode === 'rule' ? rule?.startDate : date;
      if (endDate !== '' && start !== undefined && start !== '' && endDate < start) {
        found.endDate = `No puede ser anterior al ${formatDate(start, locale, 'medium')}.`;
      }
    }
    return found;
  };

  const save = async (): Promise<string> => {
    if (!account || amount === null) throw new Error('Formulario incompleto');
    const cleanTags = mergeTagDraft(tags, tagDraft).slice(0, 10);
    const debtId = effectiveLink.startsWith('debt:') ? effectiveLink.slice(5) : undefined;
    const goalId = effectiveLink.startsWith('goal:') ? effectiveLink.slice(5) : undefined;
    const linkChanged = effectiveLink !== linkValue(source);
    const crossAmount = crossCurrency && toAmount !== null ? toAmount : undefined;

    const template: RecurringRuleInput['template'] = isTransfer
      ? {
          type: 'transfer',
          amount,
          accountId: account.id,
          toAccountId,
          ...(crossAmount !== undefined ? { toAmount: crossAmount } : {}),
          note,
          tags: cleanTags,
          ...(goalId !== undefined ? { goalId } : {}),
        }
      : {
          type,
          amount,
          accountId: account.id,
          ...(categoryId !== '' ? { categoryId } : {}),
          note,
          tags: cleanTags,
          ...(debtId !== undefined ? { debtId } : {}),
          ...(goalId !== undefined ? { goalId } : {}),
        };

    if (mode === 'rule' && rule) {
      await updateRecurringRule(rule.id, {
        template,
        frequency,
        interval: Number(interval),
        endDate: endDate === '' ? null : endDate,
      });
      return 'Movimiento recurrente actualizado';
    }

    if (mode === 'edit' && transaction) {
      if (transaction.type === 'transfer') {
        const patch: TransferPatch = {
          date,
          amount,
          fromAccountId: account.id,
          toAccountId,
          toAmount: crossAmount ?? null,
          note,
          tags: cleanTags,
        };
        if (linkChanged) patch.goalId = goalId ?? null;
        await updateTransfer(transaction.id, patch);
      } else if (type !== 'transfer') {
        const patch: TransactionPatch = {
          type,
          date,
          amount,
          accountId: account.id,
          categoryId: categoryId === '' ? null : categoryId,
          note,
          tags: cleanTags,
        };
        if (linkChanged) {
          patch.debtId = debtId ?? null;
          patch.goalId = goalId ?? null;
        }
        await updateTransaction(transaction.id, patch);
      }
      return 'Movimiento actualizado';
    }

    if (repeat) {
      // Regla y primer movimiento en una sola transacción; las siguientes veces
      // quedan pendientes de confirmar en su fecha.
      await createRecurringWithFirstOccurrence({
        template,
        frequency,
        interval: Number(interval),
        startDate: date,
        ...(endDate !== '' ? { endDate } : {}),
      });
      rememberAccount(account.id);
      return 'Movimiento guardado y programado para repetirse';
    }

    if (isTransfer) {
      await createTransfer({
        date,
        amount,
        fromAccountId: account.id,
        toAccountId,
        ...(crossAmount !== undefined ? { toAmount: crossAmount } : {}),
        note,
        tags: cleanTags,
        ...(goalId !== undefined ? { goalId } : {}),
      });
    } else {
      await createTransaction({
        type,
        date,
        amount,
        accountId: account.id,
        ...(categoryId !== '' ? { categoryId } : {}),
        note,
        tags: cleanTags,
        ...(debtId !== undefined ? { debtId } : {}),
        ...(goalId !== undefined ? { goalId } : {}),
      });
    }
    rememberAccount(account.id);
    return isTransfer ? 'Transferencia guardada' : type === 'income' ? 'Ingreso guardado' : 'Gasto guardado';
  };

  const submit = async () => {
    if (saving) return;
    const found = validate();
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) return;
    setSaving(true);
    try {
      const message = await save();
      toast.success(message);
      onSaved?.();
      onClose();
    } catch (error) {
      const message = errorMessage(error, 'No se pudo guardar el movimiento. Inténtalo de nuevo.');
      const aliases: Record<string, keyof FieldErrors> = {
        accountId: 'accountId',
        fromAccountId: 'accountId',
        toAccountId: 'toAccountId',
        amount: 'amount',
        toAmount: 'toAmount',
        categoryId: 'categoryId',
        date: 'date',
        startDate: 'date',
        note: 'note',
        tags: 'tags',
        debtId: 'link',
        goalId: 'link',
        interval: 'interval',
        endDate: 'endDate',
      };
      const field = aliases[errorField(error) ?? ''];
      const visible =
        field !== undefined &&
        !(field === 'toAccountId' && !isTransfer) &&
        !(field === 'toAmount' && !crossCurrency) &&
        !(field === 'categoryId' && isTransfer) &&
        !(field === 'date' && mode === 'rule') &&
        !((field === 'interval' || field === 'endDate') && mode !== 'rule' && !repeat);
      if (field !== undefined && visible) setErrors({ [field]: message });
      else setFormError(message);
      setSaving(false);
    }
  };

  // En escritorio los campos cortos van en tercios (cuenta · categoría · fecha);
  // la plantilla de un recurrente no lleva fecha y los reparte en mitades.
  const half = mode === 'rule';

  const rate =
    crossCurrency && account && target && amount !== null && toAmount !== null
      ? impliedRate(amount, account.currency, toAmount, target.currency)
      : null;

  return (
    <Dialog
      open
      onClose={onClose}
      title={formTitle({ open: true, onClose, transaction, rule })}
      className="mov-form-dialog"
      onSubmit={() => void submit()}
      dismissible={!saving}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            {mode === 'create' ? 'Guardar' : 'Guardar cambios'}
          </Button>
        </>
      }
    >
      <div className="mov-form">
        <SegmentedControl
          label="Tipo de movimiento"
          options={typeOptions}
          value={type}
          onChange={changeType}
          fullWidth
          disabled={saving}
        />
        {mode !== 'create' && (
          <p className="mov-form__context">
            {source?.type === 'transfer'
              ? 'Una transferencia no se puede convertir en ingreso o gasto: bórrala y crea el movimiento nuevo.'
              : 'Para convertirlo en transferencia, bórralo y crea la transferencia.'}
          </p>
        )}

        {formError && (
          <p className="notice notice--negative" role="alert">
            <TriangleAlert aria-hidden="true" size={18} />
            <span>{formError}</span>
          </p>
        )}

        <div className="mov-form__amounts">
          <Field
            label={isTransfer ? 'Importe que sale' : 'Importe'}
            required
            error={errors.amount}
            hint={account ? undefined : 'Elige una cuenta para fijar la moneda.'}
          >
            <MoneyInput
              size="lg"
              value={amount}
              onChange={setAmount}
              onInvalidChange={setAmountInvalid}
              currency={account?.currency}
              disabled={saving}
              data-autofocus=""
            />
          </Field>
          {crossCurrency && target && (
            <Field
              label={`Importe que entra en ${target.name}`}
              required
              error={errors.toAmount}
              hint={
                rate && account
                  ? `Tipo de cambio de esta operación: 1 ${account.currency} = ${rate} ${target.currency}`
                  : 'Las cuentas tienen monedas distintas: anota lo que llegó realmente.'
              }
            >
              <MoneyInput
                value={toAmount}
                onChange={setToAmount}
                onInvalidChange={setToAmountInvalid}
                currency={target.currency}
                disabled={saving}
              />
            </Field>
          )}
        </div>

        <div className="form-grid mov-form__grid">
          <Field
            label={isTransfer ? 'Desde la cuenta' : 'Cuenta'}
            required
            error={errors.accountId}
            className={cx(!isTransfer && 'span-2', half ? 'mov-form__half' : 'mov-form__third')}
          >
            <Select
              value={accountId}
              onChange={(event) => setAccountId(event.currentTarget.value)}
              options={accountOptions()}
              placeholder="Elige una cuenta"
              placeholderDisabled
              disabled={saving}
            />
          </Field>
          {isTransfer && (
            <Field label="Hacia la cuenta" required error={errors.toAccountId} className={half ? 'mov-form__half' : 'mov-form__third'}>
              <Select
                value={toAccountId}
                onChange={(event) => setToAccountId(event.currentTarget.value)}
                options={accountOptions(accountId)}
                placeholder="Elige una cuenta"
                placeholderDisabled
                disabled={saving}
              />
            </Field>
          )}
          {!isTransfer && (
            <Field label="Categoría" optional error={errors.categoryId} className={half ? 'mov-form__half' : 'mov-form__third'}>
              <Select
                value={categoryId}
                onChange={(event) => setCategoryId(event.currentTarget.value)}
                options={categoryOptions}
                placeholder="Sin categoría"
                disabled={saving}
              />
            </Field>
          )}
          {mode !== 'rule' && (
            <Field label="Fecha" required error={errors.date} className={cx(isTransfer && 'span-2', 'mov-form__third')}>
              <DateInput value={date} onChange={setDate} disabled={saving} />
            </Field>
          )}
          <Field label="Nota" optional error={errors.note} className="span-2 mov-form__half mov-form__note">
            <Textarea
              value={note}
              onChange={(event) => setNote(event.currentTarget.value)}
              rows={2}
              maxLength={280}
              placeholder={isTransfer ? 'Por ejemplo: ahorro del mes' : 'Por ejemplo: almuerzo con el equipo'}
              disabled={saving}
            />
          </Field>
          <Field label="Etiquetas" optional error={errors.tags} className="span-2 mov-form__half mov-form__tags">
            <TagInput
              value={tags}
              onChange={setTags}
              suggestions={data.tags}
              draft={tagDraft}
              onDraftChange={setTagDraft}
              disabled={saving}
            />
          </Field>
          {linkGroups.length > 0 && (
            <Field
              label="Vincular a"
              optional
              error={errors.link}
              className="span-2 mov-form__link"
              hint={
                effectiveLink.startsWith('debt:')
                  ? 'Contará como pago y reducirá el pendiente de la deuda. No cuenta como ingreso ni gasto en reportes y presupuestos.'
                  : effectiveLink.startsWith('goal:')
                    ? 'Solo lo relaciona con la meta. Para sumar al ahorrado, registra un aporte desde Metas.'
                    : undefined
              }
            >
              <Select
                value={effectiveLink}
                onChange={(event) => setLink(event.currentTarget.value)}
                options={linkGroups}
                placeholder="Sin vínculo"
                disabled={saving}
              />
            </Field>
          )}
        </div>

        {mode === 'edit' && transaction?.recurringId !== undefined && (
          <p className="mov-form__context">Este movimiento lo generó un movimiento recurrente.</p>
        )}

        {mode !== 'edit' && (
          <div className="mov-form__repeat">
            {mode === 'create' ? (
              <Checkbox
                label="Repetir este movimiento"
                description="Se guarda ahora con la fecha elegida; las siguientes veces aparecerán como pendientes en su fecha para que las confirmes."
                checked={repeat}
                onCheckedChange={setRepeat}
                disabled={saving}
              />
            ) : (
              rule && (
                <p className="mov-form__context">
                  Empezó el {formatDate(rule.startDate, locale, 'medium')}. Próxima fecha:{' '}
                  {formatDate(rule.nextDate, locale, 'medium')}.
                </p>
              )
            )}
            {(repeat || mode === 'rule') && (
              <div className={mode === 'create' ? 'mov-form__repeat-fields' : 'stack'}>
                <div className="form-grid mov-form__grid">
                  <Field label="Frecuencia" required className="mov-form__third">
                    <Select
                      value={frequency}
                      onChange={(event) => setFrequency(event.currentTarget.value as RecurringFrequency)}
                      options={FREQUENCIES.map((value) => ({ value, label: FREQUENCY_LABELS[value] }))}
                      disabled={saving}
                    />
                  </Field>
                  <Field label="Cada" required error={errors.interval} hint={FREQUENCY_UNITS[frequency]} className="mov-form__third">
                    <Input
                      value={interval}
                      onChange={(event) => setIntervalText(event.currentTarget.value)}
                      inputMode="numeric"
                      numeric
                      maxLength={3}
                      disabled={saving}
                    />
                  </Field>
                  <Field
                    label="Termina el"
                    optional
                    error={errors.endDate}
                    hint="Déjalo vacío si no tiene fecha de fin."
                    className="span-2 mov-form__third"
                  >
                    <DateInput value={endDate} onChange={setEndDate} disabled={saving} />
                  </Field>
                </div>
              </div>
            )}
          </div>
        )}

        {mode === 'edit' && transaction && (
          <div className="mov-form__danger">
            <Button
              variant="ghost-danger"
              className="mov-form__delete"
              iconLeft={<Trash2 aria-hidden="true" />}
              onClick={() => setConfirmingDelete(true)}
              disabled={saving}
            >
              Eliminar movimiento
            </Button>
            <ConfirmDialog
              open={confirmingDelete}
              onClose={() => setConfirmingDelete(false)}
              title="¿Eliminar este movimiento?"
              description={
                transaction.type === 'transfer'
                  ? 'Se borra la transferencia y cambian los saldos de las dos cuentas. Si era el aporte a una meta, el aporte se borra también. No se puede deshacer.'
                  : transaction.debtId !== undefined
                    ? 'Se borra el movimiento, cambia el saldo de la cuenta y deja de contar en la deuda. No se puede deshacer.'
                    : 'Se borra el movimiento y cambia el saldo de la cuenta. No se puede deshacer.'
              }
              onConfirm={async () => {
                await deleteTransaction(transaction.id);
                toast.success('Movimiento eliminado');
                onClose();
              }}
            />
          </div>
        )}
      </div>
    </Dialog>
  );
}
