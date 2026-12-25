import { useState } from 'react';
import { ArrowLeftRight, CalendarCheck, Check, Pause, Pencil, Play, Plus, Repeat, SkipForward, Trash2 } from 'lucide-react';
import type { ISODate, Minor, RecurringRule, RecurringTemplate } from '@/domain/types';
import {
  describeFrequency,
  errorMessage,
  movementTitle,
  useLookups,
  type Lookups,
} from '@/features/movimientos';
import { useDueRecurring, useRecurringRules } from '@/hooks/queries';
import { formatDate, isValidISODate, todayISO } from '@/lib/dates';
import {
  deleteRecurringRule,
  materializeAllDue,
  materializeNextOccurrence,
  materializeRecurring,
  setRecurringActive,
  skipNextOccurrence,
  type DueRecurring,
} from '@/services/recurring';
import {
  Badge,
  Button,
  CategoryIcon,
  ConfirmDialog,
  DateInput,
  Dialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  Ledger,
  LedgerHeader,
  LedgerRow,
  LoadingBlock,
  Menu,
  Money,
  MoneyInput,
  useFormat,
  useToast,
} from '@/ui';

interface RecurringViewProps {
  onEditRule: (rule: RecurringRule) => void;
  onCreate: () => void;
}

function TemplateAmount({ template, lookups }: { template: RecurringTemplate; lookups: Lookups }) {
  const currency = lookups.accounts.get(template.accountId)?.currency;
  if (template.type === 'income') {
    return <Money amount={template.amount} currency={currency} signDisplay="always" tone="positive" />;
  }
  if (template.type === 'expense') return <Money amount={-template.amount} currency={currency} />;
  return <Money amount={template.amount} currency={currency} tone="muted" />;
}

function TemplateIcon({ template, lookups }: { template: RecurringTemplate; lookups: Lookups }) {
  if (template.type === 'transfer') return <ArrowLeftRight aria-hidden="true" />;
  const category = template.categoryId !== undefined ? lookups.categories.get(template.categoryId) : undefined;
  return <CategoryIcon name={category?.icon} color={category?.color} />;
}

function isFinished(rule: RecurringRule): boolean {
  return rule.endDate !== undefined && rule.nextDate > rule.endDate;
}

/** Recurrentes: los vencidos pendientes de confirmar y la gestión de las reglas. */
export function RecurringView({ onEditRule, onCreate }: RecurringViewProps) {
  const toast = useToast();
  const { locale } = useFormat();
  const today = todayISO();
  const due = useDueRecurring(today);
  const rules = useRecurringRules();
  const lookups = useLookups();
  const [busyRule, setBusyRule] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState<'register' | 'skip' | null>(null);
  const [adjusting, setAdjusting] = useState<RecurringRule | null>(null);
  const [deleting, setDeleting] = useState<RecurringRule | null>(null);

  if (!due || !rules || !lookups) return <LoadingBlock shape="ledger" label="Cargando recurrentes…" />;

  const pendingCount = due.reduce((count, item) => count + item.dueDates.length, 0);
  const pendingMore = due.some((item) => item.hasMore);
  const day = (date: ISODate) => formatDate(date, locale, 'medium');

  const run = async (ruleId: string, action: () => Promise<string>) => {
    setBusyRule(ruleId);
    try {
      toast.success(await action());
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusyRule(null);
    }
  };

  const registerNext = (rule: RecurringRule) =>
    run(rule.id, async () => {
      const result = await materializeNextOccurrence(rule.id);
      const created = result.created[0];
      return created ? `Registrado con fecha ${day(created.date)}` : 'Movimiento registrado';
    });

  const registerAllOf = (item: DueRecurring) =>
    run(item.rule.id, async () => {
      const result = await materializeRecurring(item.rule.id, today);
      return result.created.length === 1 ? '1 movimiento registrado' : `${result.created.length} movimientos registrados`;
    });

  const skipNext = (rule: RecurringRule) =>
    run(rule.id, async () => {
      const skipped = rule.nextDate;
      await skipNextOccurrence(rule.id);
      return `Se omitió el del ${day(skipped)}`;
    });

  const toggleActive = (rule: RecurringRule) =>
    run(rule.id, async () => {
      const next = await setRecurringActive(rule.id, !rule.active);
      return next.active ? `Reanudado. Próxima fecha: ${day(next.nextDate)}` : 'Movimiento recurrente en pausa';
    });

  const registerEverything = async () => {
    const result = await materializeAllDue(today);
    const created = result.created.length;
    if (result.failed.length > 0) {
      toast.warning(
        `${created} registrados; ${result.failed.length} ${result.failed.length === 1 ? 'no se pudo registrar' : 'no se pudieron registrar'}`,
        { description: result.failed[0]?.message },
      );
    } else {
      toast.success(created === 1 ? '1 movimiento registrado' : `${created} movimientos registrados`);
    }
  };

  const skipEverything = async () => {
    let skipped = 0;
    for (const item of due) {
      for (let index = 0; index < item.dueDates.length; index += 1) {
        await skipNextOccurrence(item.rule.id);
        skipped += 1;
      }
    }
    toast.success(skipped === 1 ? 'Se omitió 1 pendiente' : `Se omitieron ${skipped} pendientes`);
  };

  return (
    <div className="stack movs-view movs-recurring">
      <section className="section" aria-labelledby="movs-pendientes">
        <div className="section-head">
          <h2 id="movs-pendientes">Pendientes de registrar</h2>
          {pendingCount > 0 && (
            <span className="num muted">
              {pendingMore ? 'más de ' : ''}
              {pendingCount}
            </span>
          )}
        </div>
        {due.length === 0 ? (
          <EmptyState
            icon={CalendarCheck}
            size="sm"
            headingLevel={3}
            title="Todo al día"
            description="No hay movimientos recurrentes vencidos. Cuando llegue la fecha de alguno, aparecerá aquí para que lo confirmes."
          />
        ) : (
          <>
            <p className="text-sm muted">
              Nada se registra solo: confirma cada movimiento cuando haya ocurrido, u omítelo si esta vez no
              aplica.
            </p>
            <Ledger className="movs-due" label="Movimientos recurrentes pendientes">
              {due.map((item) => {
                const { rule } = item;
                const name = movementTitle(rule.template, lookups);
                const first = item.dueDates[0] ?? rule.nextDate;
                const extra = item.dueDates.length - 1;
                const account = lookups.accounts.get(rule.template.accountId);
                return (
                  <LedgerRow
                    key={rule.id}
                    leading={<TemplateIcon template={rule.template} lookups={lookups} />}
                    title={name}
                    details={[
                      [`Del ${day(first)}`, extra > 0 ? `y ${extra}${item.hasMore ? '+' : ''} más` : null]
                        .filter(Boolean)
                        .join(' · '),
                      account?.name ?? 'Cuenta eliminada',
                    ]}
                    amount={<TemplateAmount template={rule.template} lookups={lookups} />}
                    actions={
                      <>
                        <IconButton
                          label={`Registrar ${name} del ${day(first)}`}
                          onClick={() => void registerNext(rule)}
                          loading={busyRule === rule.id}
                        >
                          <Check />
                        </IconButton>
                        <Menu
                          label={`Más acciones de ${name}`}
                          disabled={busyRule === rule.id}
                          items={[
                            {
                              id: 'skip',
                              label: `Omitir el del ${day(first)}`,
                              icon: <SkipForward aria-hidden="true" />,
                              onSelect: () => void skipNext(rule),
                            },
                            {
                              id: 'adjust',
                              label: 'Registrar con otro importe o fecha',
                              icon: <Pencil aria-hidden="true" />,
                              onSelect: () => setAdjusting(rule),
                            },
                            ...(extra > 0
                              ? [
                                  {
                                    id: 'all',
                                    label: `Registrar los ${item.dueDates.length} pendientes`,
                                    icon: <Check aria-hidden="true" />,
                                    onSelect: () => void registerAllOf(item),
                                  },
                                ]
                              : []),
                          ]}
                        />
                      </>
                    }
                  />
                );
              })}
            </Ledger>
            <div className="cluster cluster--end">
              <Button variant="ghost" onClick={() => setConfirmAll('skip')} disabled={busyRule !== null}>
                Omitir todos
              </Button>
              <Button
                variant="primary"
                iconLeft={<Check aria-hidden="true" />}
                onClick={() => setConfirmAll('register')}
                disabled={busyRule !== null}
              >
                Registrar todos
              </Button>
            </div>
          </>
        )}
      </section>

      <section className="section" aria-labelledby="movs-reglas">
        <div className="section-head">
          <h2 id="movs-reglas">Movimientos programados</h2>
        </div>
        {rules.length === 0 ? (
          <EmptyState
            icon={Repeat}
            size="sm"
            headingLevel={3}
            title="Aún no hay movimientos recurrentes"
            description="Al crear un movimiento, marca «Repetir este movimiento» para programar el alquiler, el sueldo o una suscripción."
            action={
              <Button variant="primary" iconLeft={<Plus aria-hidden="true" />} onClick={onCreate}>
                Nuevo movimiento
              </Button>
            }
          />
        ) : (
          <div className="movs-rules">
            <LedgerHeader leading actions title="Descripción" details={['Programación', 'Cuenta']} amount="Importe" />
            <Ledger label="Movimientos programados">
              {rules.map((rule) => {
                const name = movementTitle(rule.template, lookups);
                const finished = isFinished(rule);
                const account = lookups.accounts.get(rule.template.accountId);
                return (
                  <LedgerRow
                    key={rule.id}
                    muted={!rule.active}
                    leading={<TemplateIcon template={rule.template} lookups={lookups} />}
                    title={
                      <>
                        {name}{' '}
                        {finished ? <Badge>Terminado</Badge> : !rule.active ? <Badge tone="warning">En pausa</Badge> : null}
                      </>
                    }
                    details={[
                      [
                        describeFrequency(rule),
                        finished
                          ? `terminó el ${day(rule.endDate ?? rule.nextDate)}`
                          : rule.active
                            ? `próximo: ${day(rule.nextDate)}`
                            : null,
                      ]
                        .filter(Boolean)
                        .join(' · '),
                      account?.name ?? 'Cuenta eliminada',
                    ]}
                    amount={<TemplateAmount template={rule.template} lookups={lookups} />}
                    onClick={() => onEditRule(rule)}
                    actions={
                      <Menu
                        label={`Acciones de ${name}`}
                        disabled={busyRule === rule.id}
                        items={[
                          ...(rule.active && !finished
                            ? [
                                {
                                  id: 'register',
                                  label: `Registrar ya el del ${day(rule.nextDate)}`,
                                  icon: <Check aria-hidden="true" />,
                                  onSelect: () => void registerNext(rule),
                                },
                              ]
                            : []),
                          {
                            id: 'toggle',
                            label: rule.active ? 'Pausar' : 'Reanudar',
                            icon: rule.active ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />,
                            onSelect: () => void toggleActive(rule),
                          },
                          { id: 'edit', label: 'Editar', icon: <Pencil aria-hidden="true" />, onSelect: () => onEditRule(rule) },
                          {
                            id: 'delete',
                            label: 'Eliminar',
                            icon: <Trash2 aria-hidden="true" />,
                            danger: true,
                            separatorBefore: true,
                            onSelect: () => setDeleting(rule),
                          },
                        ]}
                      />
                    }
                  />
                );
              })}
            </Ledger>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirmAll === 'register'}
        onClose={() => setConfirmAll(null)}
        tone="default"
        confirmLabel="Registrar todos"
        title={
          pendingCount === 1 ? '¿Registrar el movimiento pendiente?' : `¿Registrar los ${pendingCount} movimientos pendientes?`
        }
        description="Se crea un movimiento por cada fecha vencida, con el importe programado y la fecha que le correspondía. Después puedes editarlos uno a uno."
        onConfirm={registerEverything}
      />
      <ConfirmDialog
        open={confirmAll === 'skip'}
        onClose={() => setConfirmAll(null)}
        confirmLabel="Omitir todos"
        title={pendingCount === 1 ? '¿Omitir el movimiento pendiente?' : `¿Omitir los ${pendingCount} pendientes?`}
        description="No se crea ningún movimiento para esas fechas y cada recurrente pasa a su siguiente fecha. No se puede deshacer."
        onConfirm={skipEverything}
      />
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={deleting ? `¿Eliminar el recurrente «${movementTitle(deleting.template, lookups)}»?` : ''}
        description="Deja de proponerse en adelante. Los movimientos que ya generó se conservan en el libro."
        onConfirm={async () => {
          if (!deleting) return;
          await deleteRecurringRule(deleting.id);
          toast.success('Movimiento recurrente eliminado');
        }}
      />
      {adjusting && (
        <AdjustOccurrenceDialog
          key={adjusting.id}
          rule={adjusting}
          lookups={lookups}
          onClose={() => setAdjusting(null)}
        />
      )}
    </div>
  );
}

interface AdjustOccurrenceDialogProps {
  rule: RecurringRule;
  lookups: Lookups;
  onClose: () => void;
}

/** Registra la próxima ocurrencia con el importe, la fecha o la nota reales de esta vez. */
function AdjustOccurrenceDialog({ rule, lookups, onClose }: AdjustOccurrenceDialogProps) {
  const toast = useToast();
  const { template } = rule;
  const account = lookups.accounts.get(template.accountId);
  const target = template.toAccountId !== undefined ? lookups.accounts.get(template.toAccountId) : undefined;
  const [amount, setAmount] = useState<Minor | null>(template.amount);
  const [toAmount, setToAmount] = useState<Minor | null>(template.toAmount ?? null);
  const [date, setDate] = useState<ISODate | ''>(rule.nextDate);
  const [note, setNote] = useState(template.note);
  const [errors, setErrors] = useState<{ amount?: string; toAmount?: string; date?: string; form?: string }>({});
  const [saving, setSaving] = useState(false);
  const cross = template.toAmount !== undefined;

  const submit = async () => {
    const found: typeof errors = {};
    if (amount === null || amount <= 0) found.amount = 'Escribe un importe mayor que cero.';
    if (cross && (toAmount === null || toAmount <= 0)) found.toAmount = 'Escribe un importe mayor que cero.';
    if (!isValidISODate(date)) found.date = 'Elige una fecha válida.';
    setErrors(found);
    if (Object.keys(found).length > 0 || amount === null) return;
    setSaving(true);
    try {
      await materializeNextOccurrence(rule.id, {
        amount,
        ...(cross && toAmount !== null ? { toAmount } : {}),
        date,
        note,
      });
      toast.success('Movimiento registrado');
      onClose();
    } catch (error) {
      setErrors({ form: errorMessage(error, 'No se pudo registrar el movimiento.') });
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Registrar con cambios"
      description={`Solo cambia esta vez; «${movementTitle(template, lookups)}» sigue programado con su importe habitual.`}
      size="sm"
      onSubmit={() => void submit()}
      dismissible={!saving}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            Registrar
          </Button>
        </>
      }
    >
      {errors.form && (
        <p className="ui-field__error" role="alert">
          {errors.form}
        </p>
      )}
      <Field label={cross ? 'Importe que sale' : 'Importe'} required error={errors.amount}>
        <MoneyInput value={amount} onChange={setAmount} currency={account?.currency} disabled={saving} data-autofocus="" />
      </Field>
      {cross && (
        <Field label={`Importe que entra en ${target?.name ?? 'destino'}`} required error={errors.toAmount}>
          <MoneyInput value={toAmount} onChange={setToAmount} currency={target?.currency} disabled={saving} />
        </Field>
      )}
      <Field label="Fecha" required error={errors.date}>
        <DateInput value={date} onChange={setDate} disabled={saving} />
      </Field>
      <Field label="Nota" optional>
        <Input value={note} onChange={(event) => setNote(event.currentTarget.value)} maxLength={280} disabled={saving} />
      </Field>
    </Dialog>
  );
}
