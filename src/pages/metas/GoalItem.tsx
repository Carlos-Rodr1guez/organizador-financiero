import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronDown,
  Pencil,
  Trash2,
} from 'lucide-react';
import type { Account, GoalContribution, ISODate } from '@/domain/types';
import { useGoalContributions } from '@/hooks/queries';
import { formatDate } from '@/lib/dates';
import { formatNumber } from '@/lib/money';
import {
  archiveGoal,
  deleteContribution,
  unarchiveGoal,
  type GoalProgress,
} from '@/services/goals';
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Ledger,
  LedgerRow,
  LoadingBlock,
  Menu,
  Money,
  ProgressBar,
  cx,
  useFormat,
  useToast,
  type MenuItem,
} from '@/ui';
import type { ContributionMode } from './ContributionDialog';
import { firstDate, projectGoal } from './projection';

export interface GoalItemProps {
  progress: GoalProgress;
  /** Cuenta vinculada, si existe. */
  account: Account | undefined;
  today: ISODate;
  onContribute: (progress: GoalProgress, mode: ContributionMode) => void;
  onEdit: (progress: GoalProgress) => void;
  onDelete: (progress: GoalProgress) => void;
}

function days(count: number): string {
  return count === 1 ? '1 día' : `${count} días`;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="metas-fact">
      <dt className="eyebrow">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Una meta: avance, cifras clave, proyección e historial de aportes desplegable. */
export function GoalItem({ progress, account, today, onContribute, onEdit, onDelete }: GoalItemProps) {
  const toast = useToast();
  const { locale } = useFormat();
  const historyId = useId();
  const { goal, saved, remaining, currency } = progress;
  const contributions = useGoalContributions(goal.id);
  const [expanded, setExpanded] = useState(false);
  const [removing, setRemoving] = useState<GoalContribution | null>(null);
  const [removeTransfer, setRemoveTransfer] = useState(true);

  const projection =
    contributions === undefined || contributions === null
      ? null
      : projectGoal({
          targetAmount: goal.targetAmount,
          targetDate: goal.targetDate,
          saved,
          firstContributionDate: firstDate(contributions),
          today,
        });

  const toggleArchived = async () => {
    try {
      if (goal.archived) {
        await unarchiveGoal(goal.id);
        toast.success(`«${goal.name}» vuelve a estar activa`);
      } else {
        await archiveGoal(goal.id);
        toast.success(`«${goal.name}» archivada`, {
          description: 'Conserva sus aportes; puedes reactivarla cuando quieras.',
        });
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo cambiar el estado de la meta.');
    }
  };

  const items: MenuItem[] = [
    ...(goal.archived
      ? []
      : [
          {
            id: 'withdraw',
            label: 'Registrar retiro',
            icon: <ArrowUpFromLine aria-hidden />,
            disabled: saved <= 0,
            onSelect: () => onContribute(progress, 'withdraw'),
          } satisfies MenuItem,
        ]),
    { id: 'edit', label: 'Editar', icon: <Pencil aria-hidden />, onSelect: () => onEdit(progress) },
    goal.archived
      ? {
          id: 'unarchive',
          label: 'Reactivar',
          icon: <ArchiveRestore aria-hidden />,
          onSelect: () => void toggleArchived(),
        }
      : {
          id: 'archive',
          label: 'Archivar',
          icon: <Archive aria-hidden />,
          onSelect: () => void toggleArchived(),
        },
    {
      id: 'delete',
      label: 'Eliminar',
      icon: <Trash2 aria-hidden />,
      danger: true,
      separatorBefore: true,
      onSelect: () => onDelete(progress),
    },
  ];

  let dateFact: ReactNode = <span className="muted">Sin fecha</span>;
  if (goal.targetDate !== undefined && progress.daysLeft !== null) {
    const left = progress.daysLeft;
    dateFact = (
      <>
        {formatDate(goal.targetDate, locale)}
        <span className={cx('metas-fact__note', progress.overdue && 'text-negative')}>
          {progress.completed
            ? 'Meta alcanzada'
            : left === 0
              ? 'Es hoy'
              : left > 0
                ? `Faltan ${days(left)}`
                : `Venció hace ${days(-left)}`}
        </span>
      </>
    );
  }

  let monthlyFact: ReactNode;
  if (progress.completed) monthlyFact = <span className="muted">Nada: ya está completa</span>;
  else if (progress.requiredMonthly !== null) {
    monthlyFact = (
      <>
        <Money amount={progress.requiredMonthly} currency={currency} />
        <span className="metas-fact__note">para llegar a tiempo</span>
      </>
    );
  } else if (progress.overdue) {
    monthlyFact = <span className="muted">La fecha ya pasó: actualízala para recalcular</span>;
  } else monthlyFact = <span className="muted">Define una fecha objetivo para calcularlo</span>;

  let projectionFact: ReactNode;
  if (projection === null) projectionFact = <span className="muted">Calculando…</span>;
  else if (projection.kind === 'completed') projectionFact = <span className="muted">Meta alcanzada</span>;
  else if (projection.kind === 'no_pace') {
    projectionFact = (
      <span className="muted">
        {projection.reason === 'no_contributions'
          ? 'Sin aportes todavía: no hay ritmo que proyectar'
          : projection.reason === 'short_history'
            ? 'Hace falta al menos una semana de historial'
            : 'Los retiros igualan o superan a los aportes'}
      </span>
    );
  } else if (projection.kind === 'too_far') {
    projectionFact = (
      <>
        Más de 100 años
        <span className="metas-fact__note">
          a tu ritmo de <Money amount={projection.monthlyPace} currency={currency} /> al mes
        </span>
      </>
    );
  } else {
    const delta = projection.deltaDays;
    projectionFact = (
      <>
        {formatDate(projection.date, locale)}
        <span className="metas-fact__note">
          a tu ritmo de <Money amount={projection.monthlyPace} currency={currency} /> al mes
          {delta !== null && (
            <>
              {' · '}
              {delta === 0 ? (
                'justo en la fecha objetivo'
              ) : delta > 0 ? (
                <span className="text-warning">{days(delta)} después de la fecha objetivo</span>
              ) : (
                <span className="text-positive">{days(-delta)} antes de la fecha objetivo</span>
              )}
            </>
          )}
        </span>
      </>
    );
  }

  const count = progress.contributionsCount;

  return (
    <li className={cx('panel metas-item', goal.archived && 'metas-item--archived')}>
      <div className="metas-item__head">
        <h3 className="metas-item__name">
          <span className="swatch-dot" style={{ '--swatch': goal.color } as CSSProperties} aria-hidden="true" />
          <span className="truncate">{goal.name}</span>
          {progress.completed && <Badge tone="positive">Completada</Badge>}
          {progress.overdue && <Badge tone="negative">Fecha vencida</Badge>}
          {goal.archived && <Badge>Archivada</Badge>}
        </h3>
        <div className="metas-item__actions">
          {!goal.archived && (
            <Button iconLeft={<ArrowDownToLine aria-hidden />} onClick={() => onContribute(progress, 'deposit')}>
              Aportar
            </Button>
          )}
          <Menu label={`Acciones de ${goal.name}`} items={items} />
        </div>
      </div>

      <div className="split split--wrap">
        <span>
          <Money amount={saved} currency={currency} size="lg" strong tone={saved < 0 ? 'negative' : 'neutral'} />
          <span className="muted"> de </span>
          <Money amount={goal.targetAmount} currency={currency} tone="muted" />
        </span>
        <span className="num muted">
          {formatNumber(Math.floor(progress.pct), locale, { maximumFractionDigits: 0 })} %
        </span>
      </div>
      <ProgressBar value={saved} max={goal.targetAmount} label={`Avance de ${goal.name}`} mode="goal" />

      <dl className="metas-facts">
        <Fact label="Restante">
          {progress.completed ? (
            <span className="muted">Nada</span>
          ) : (
            <Money amount={remaining} currency={currency} />
          )}
        </Fact>
        <Fact label="Fecha objetivo">{dateFact}</Fact>
        <Fact label="Aporte mensual necesario">{monthlyFact}</Fact>
        <Fact label="Proyección a tu ritmo">{projectionFact}</Fact>
        {account && (
          <Fact label="Cuenta vinculada">
            {account.name}
            {progress.linkedAccountBalance !== null && (
              <span className="metas-fact__note">
                Saldo actual: <Money amount={progress.linkedAccountBalance} currency={currency} />
                {progress.linkedAccountBalance < saved && (
                  <span className="text-warning"> · menor que lo ahorrado</span>
                )}
              </span>
            )}
          </Fact>
        )}
      </dl>

      <div className="metas-item__toggle">
        <Button
          variant="ghost"
          aria-expanded={expanded}
          aria-controls={historyId}
          onClick={() => setExpanded((current) => !current)}
          iconRight={
            <ChevronDown aria-hidden className={cx('metas-chevron', expanded && 'metas-chevron--open')} />
          }
        >
          Historial de aportes ({count})
        </Button>
      </div>
      <div id={historyId} className="metas-history" hidden={!expanded}>
        {expanded &&
          (contributions === undefined || contributions === null ? (
            <LoadingBlock shape="ledger" rows={3} label="Cargando aportes…" />
          ) : contributions.length === 0 ? (
            <EmptyState
              size="sm"
              headingLevel={4}
              title="Aún no hay aportes"
              description="Registra el primero para empezar a medir tu avance."
              action={
                goal.archived ? undefined : (
                  <Button variant="primary" onClick={() => onContribute(progress, 'deposit')}>
                    Registrar aporte
                  </Button>
                )
              }
            />
          ) : (
            <Ledger label={`Aportes de ${goal.name}`} dense>
              {contributions.map((contribution) => {
                const meta = [
                  formatDate(contribution.date, locale),
                  contribution.note,
                  contribution.transactionId !== undefined ? 'con transferencia' : '',
                ].filter((part) => part !== '');
                return (
                  <LedgerRow
                    key={contribution.id}
                    title={contribution.amount > 0 ? 'Aporte' : 'Retiro'}
                    meta={meta.join(' · ')}
                    amount={
                      <Money
                        amount={contribution.amount}
                        currency={currency}
                        tone="auto"
                        signDisplay="always"
                      />
                    }
                    actions={
                      <IconButton
                        label={`Eliminar ${contribution.amount > 0 ? 'aporte' : 'retiro'} del ${formatDate(contribution.date, locale)}`}
                        onClick={() => {
                          setRemoveTransfer(true);
                          setRemoving(contribution);
                        }}
                      >
                        <Trash2 aria-hidden />
                      </IconButton>
                    }
                  />
                );
              })}
            </Ledger>
          ))}
      </div>

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          await deleteContribution(removing.id, {
            deleteTransaction: removing.transactionId !== undefined && removeTransfer,
          });
          toast.success(removing.amount > 0 ? 'Aporte eliminado' : 'Retiro eliminado');
        }}
        title={
          removing
            ? `¿Eliminar este ${removing.amount > 0 ? 'aporte' : 'retiro'} del ${formatDate(removing.date, locale)}?`
            : ''
        }
        description="El avance de la meta se recalcula. Esta acción no se puede deshacer."
        confirmLabel={removing && removing.amount < 0 ? 'Eliminar retiro' : 'Eliminar aporte'}
      >
        {removing?.transactionId !== undefined && (
          <Checkbox
            label="Eliminar también la transferencia asociada"
            description="Si la dejas, se conserva como un movimiento normal sin vínculo con la meta."
            checked={removeTransfer}
            onCheckedChange={setRemoveTransfer}
          />
        )}
      </ConfirmDialog>
    </li>
  );
}
