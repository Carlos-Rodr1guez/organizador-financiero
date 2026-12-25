import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChartPie, Copy, ListFilter, Pencil, Plus, Tags, Trash2, TriangleAlert } from 'lucide-react';
import { useMediaQuery } from '@/app/useMediaQuery';
import type { Category, ID, YearMonth } from '@/domain/types';
import { useBudgetRows, useBudgetsForMonth, useCategories } from '@/hooks/queries';
import { currentMonth, formatMonth, isValidYearMonth, previousMonth, todayISO } from '@/lib/dates';
import { formatNumber, ratioPct, sumMoney } from '@/lib/money';
import { copyBudgetsFromPreviousMonth, deleteBudget, type BudgetStatus } from '@/services/budgets';
import {
  Badge,
  Button,
  CategoryIcon,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Ledger,
  LedgerRow,
  LedgerTotal,
  LinkButton,
  LoadingBlock,
  Menu,
  Money,
  MonthPicker,
  PageHeader,
  ProgressBar,
  Stat,
  StatGroup,
  progressState,
  useFormat,
  useToast,
} from '@/ui';
import { BudgetDialog } from './BudgetDialog';
import { dailyAllowance, expectedSpend, monthPace, movementsLink, type MonthPace } from './pace';
import './presupuestos.css';

type FormState = { editing?: BudgetStatus; presetCategoryId?: ID } | null;

function formatPct(value: number, locale: string): string {
  return `${formatNumber(value, locale, { maximumFractionDigits: 0 })} %`;
}

interface BudgetRowProps {
  item: BudgetStatus;
  month: YearMonth;
  pace: MonthPace;
  onEdit: (item: BudgetStatus) => void;
  onDelete: (item: BudgetStatus) => void;
}

function BudgetRow({ item, month, pace, onEdit, onDelete }: BudgetRowProps) {
  const navigate = useNavigate();
  const { locale } = useFormat();
  const { budget, category, spent, remaining } = item;
  const state = progressState(spent, budget.amount, 'limit');
  const expected = expectedSpend(budget.amount, pace);
  const link = movementsLink(month, category.id);
  const allowance = dailyAllowance(remaining, pace);
  const showPaceMark = pace.phase === 'current' && state !== 'exceeded';
  // Escritorio ancho: editar y eliminar a la vista en lugar de un menú (ver
  // los movimientos ya es la propia fila).
  const inlineActions = useMediaQuery('(min-width: 1280px)');

  let paceText: ReactNode = null;
  if (pace.phase === 'current' && state !== 'exceeded') {
    if (spent > expected) {
      paceText = (
        <span className="text-warning">
          <Money amount={spent - expected} /> por encima del ritmo esperado
        </span>
      );
    } else if (allowance !== null) {
      paceText = (
        <span>
          Dentro del ritmo · hasta <Money amount={allowance} /> al día
        </span>
      );
    }
  }

  return (
    <li className="presupuestos-row">
      <Link to={link} className="presupuestos-row__main" title="Ver los gastos del mes en esta categoría">
        <div className="presupuestos-row__head">
          <span className="presupuestos-row__name">
            <span className="presupuestos-row__label">
              <CategoryIcon name={category.icon} color={category.color} />
              <span className="truncate">{category.name}</span>
            </span>
            <span className="presupuestos-row__status">
              {state === 'exceeded' && <Badge tone="negative">Excedido</Badge>}
              {state === 'warning' && <Badge tone="warning">Cerca del tope</Badge>}
              {category.archived && <Badge>Archivada</Badge>}
            </span>
          </span>
          <span className="presupuestos-row__figures">
            <Money amount={spent} strong />
            <span className="muted presupuestos-row__of"> de </span>
            <Money amount={budget.amount} tone="muted" />
          </span>
        </div>
        <div className="presupuestos-bar">
          <ProgressBar value={spent} max={budget.amount} label={`Gasto en ${category.name}`} mode="limit" />
          {showPaceMark && (
            <span
              className="presupuestos-bar__pace"
              style={{ insetInlineStart: `${(pace.day / pace.days) * 100}%` }}
              aria-hidden="true"
            />
          )}
        </div>
        <div className="presupuestos-row__foot">
          <span>
            {remaining >= 0 ? (
              <>
                Quedan <Money amount={remaining} />
              </>
            ) : (
              <span className="text-negative">
                Excedido en <Money amount={-remaining} />
              </span>
            )}
            <span className="faint"> · {formatPct(item.pct, locale)}</span>
          </span>
          {paceText}
        </div>
      </Link>
      <div className="presupuestos-row__actions">
        {inlineActions ? (
          <>
            <IconButton
              size="sm"
              label={`Editar el presupuesto de ${category.name}`}
              onClick={() => onEdit(item)}
            >
              <Pencil aria-hidden />
            </IconButton>
            <IconButton
              size="sm"
              label={`Eliminar el presupuesto de ${category.name}`}
              onClick={() => onDelete(item)}
            >
              <Trash2 aria-hidden />
            </IconButton>
          </>
        ) : (
          <Menu
            label={`Acciones del presupuesto de ${category.name}`}
            items={[
              {
                id: 'edit',
                label: 'Editar importe',
                icon: <Pencil aria-hidden />,
                onSelect: () => onEdit(item),
              },
              {
                id: 'movements',
                label: 'Ver movimientos',
                icon: <ListFilter aria-hidden />,
                onSelect: () => navigate(link),
              },
              {
                id: 'delete',
                label: 'Eliminar presupuesto',
                icon: <Trash2 aria-hidden />,
                danger: true,
                separatorBefore: true,
                onSelect: () => onDelete(item),
              },
            ]}
          />
        )}
      </div>
    </li>
  );
}

export default function PresupuestosPage() {
  const toast = useToast();
  const { locale } = useFormat();
  const [searchParams, setSearchParams] = useSearchParams();
  const thisMonth = currentMonth();
  const requested = searchParams.get('mes');
  const month: YearMonth = isValidYearMonth(requested) ? requested : thisMonth;
  const prevMonth = previousMonth(month);

  const rawSummary = useBudgetsForMonth(month);
  // Al cambiar de mes, dexie puede devolver un instante el resumen anterior.
  const summary = rawSummary?.month === month ? rawSummary : undefined;
  const categories = useCategories({ kind: 'expense' });
  const previousBudgets = useBudgetRows(prevMonth);

  const [form, setForm] = useState<FormState>(null);
  const [deleting, setDeleting] = useState<BudgetStatus | null>(null);
  const [confirmCopy, setConfirmCopy] = useState(false);
  const [overwrite, setOverwrite] = useState(false);
  const [copying, setCopying] = useState(false);

  const setMonth = (next: YearMonth) => {
    setSearchParams(next === thisMonth ? {} : { mes: next }, { replace: true });
  };

  const monthLabel = formatMonth(month, locale);
  const prevLabel = formatMonth(prevMonth, locale);
  const pace = monthPace(month, todayISO());
  const loading = summary === undefined || categories === undefined;

  const runCopy = async (replace: boolean) => {
    const result = await copyBudgetsFromPreviousMonth(month, { overwrite: replace });
    const skipped =
      result.skipped > 0
        ? `${result.skipped === 1 ? 'Se omitió 1' : `Se omitieron ${result.skipped}`} (ya existían o su categoría está archivada).`
        : undefined;
    if (result.copied === 0) {
      toast.info('No se copió ningún presupuesto', { description: skipped });
    } else {
      toast.success(
        result.copied === 1 ? 'Se copió 1 presupuesto' : `Se copiaron ${result.copied} presupuestos`,
        { description: skipped },
      );
    }
  };

  const startCopy = async () => {
    if (previousBudgets === undefined || summary === undefined) return;
    if (previousBudgets.length === 0) {
      toast.info(`No hay presupuestos en ${prevLabel} que copiar`);
      return;
    }
    if (summary.items.length > 0) {
      setOverwrite(false);
      setConfirmCopy(true);
      return;
    }
    setCopying(true);
    try {
      await runCopy(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudieron copiar los presupuestos.');
    } finally {
      setCopying(false);
    }
  };

  const openCreate = (presetCategoryId?: ID) => setForm({ presetCategoryId });

  const unbudgetedTotal = summary ? sumMoney(summary.unbudgeted.map((entry) => entry.spent)) : 0;
  const totalPct = summary ? ratioPct(summary.totalSpent, summary.totalBudgeted) : null;
  const expectedTotal = summary ? expectedSpend(summary.totalBudgeted, pace) : 0;
  const budgetedIds = new Set(summary?.items.map((item) => item.category.id) ?? []);
  const canBudget = (category: Category | null): category is Category =>
    category !== null && !category.archived && category.kind === 'expense';

  return (
    <div className="page presupuestos-page">
      <PageHeader
        title="Presupuestos"
        subtitle="Un tope de gasto por categoría para cada mes."
        actions={
          <>
            <Button
              iconLeft={<Copy aria-hidden />}
              onClick={() => void startCopy()}
              loading={copying}
              disabled={loading || previousBudgets === undefined}
            >
              Copiar del mes anterior
            </Button>
            <Button
              variant="primary"
              iconLeft={<Plus aria-hidden />}
              onClick={() => openCreate()}
              disabled={loading}
            >
              Nuevo presupuesto
            </Button>
          </>
        }
      >
        <MonthPicker value={month} onChange={setMonth} label="Mes del presupuesto" />
      </PageHeader>

      {loading ? (
        <LoadingBlock shape="page" label="Cargando presupuestos…" />
      ) : (
        <>
          {summary.missingRates.length > 0 && (
            <p className="notice" role="status">
              <TriangleAlert aria-hidden />
              <span>
                Falta el tipo de cambio de {summary.missingRates.join(', ')}: los gastos en{' '}
                {summary.missingRates.length === 1 ? 'esa moneda' : 'esas monedas'} no están incluidos.{' '}
                <Link to="/ajustes">Añádelo en Ajustes</Link>.
              </span>
            </p>
          )}

          {summary.items.length > 0 && (
            <section className="section" aria-label={`Resumen de ${monthLabel}`}>
              <StatGroup label={`Resumen de ${monthLabel}`}>
                <Stat label="Presupuestado" value={<Money amount={summary.totalBudgeted} />} />
                <Stat
                  label="Gastado"
                  value={<Money amount={summary.totalSpent} />}
                  hint={
                    totalPct !== null ? `${formatPct(totalPct, locale)} de lo presupuestado` : undefined
                  }
                />
                <Stat
                  label={summary.totalRemaining < 0 ? 'Excedido' : 'Restante'}
                  value={
                    <Money
                      amount={Math.abs(summary.totalRemaining)}
                      tone={summary.totalRemaining < 0 ? 'negative' : 'neutral'}
                    />
                  }
                />
                <Stat
                  label="Sin presupuesto"
                  value={<Money amount={unbudgetedTotal} />}
                  hint="Gasto en categorías sin tope"
                />
              </StatGroup>
              <div className="panel presupuestos-overall">
                <div className="presupuestos-bar">
                  <ProgressBar
                    value={summary.totalSpent}
                    max={summary.totalBudgeted}
                    label="Gasto total frente a lo presupuestado"
                    mode="limit"
                  />
                  {pace.phase === 'current' && summary.totalSpent <= summary.totalBudgeted && (
                    <span
                      className="presupuestos-bar__pace"
                      style={{ insetInlineStart: `${(pace.day / pace.days) * 100}%` }}
                      aria-hidden="true"
                    />
                  )}
                </div>
                <p className="text-sm muted">
                  {pace.phase === 'current' ? (
                    <>
                      Día {pace.day} de {pace.days}. A ritmo uniforme llevarías gastado{' '}
                      <Money amount={expectedTotal} />; llevas <Money amount={summary.totalSpent} />
                      {summary.totalSpent === expectedTotal ? (
                        '.'
                      ) : summary.totalSpent > expectedTotal ? (
                        <>
                          , <Money amount={summary.totalSpent - expectedTotal} tone="negative" /> por encima.
                        </>
                      ) : (
                        <>
                          , <Money amount={expectedTotal - summary.totalSpent} tone="positive" /> por debajo.
                        </>
                      )}{' '}
                      La marca vertical de cada barra señala ese ritmo.
                    </>
                  ) : pace.phase === 'past' ? (
                    'Mes cerrado: las cifras son definitivas salvo que edites sus movimientos.'
                  ) : (
                    'Este mes aún no ha empezado: todavía no hay ritmo de gasto que comparar.'
                  )}
                </p>
              </div>
            </section>
          )}

          <div className="presupuestos-layout">
            {summary.items.length === 0 ? (
              categories.length === 0 ? (
                <EmptyState
                  icon={Tags}
                  title="No hay categorías de gasto activas"
                  description="Los presupuestos se asignan a categorías de gasto. Crea o reactiva una para empezar."
                  action={
                    <LinkButton variant="primary" to="/categorias">
                      Ir a categorías
                    </LinkButton>
                  }
                />
              ) : (
                <EmptyState
                  icon={ChartPie}
                  title={`Aún no hay presupuestos para ${monthLabel}`}
                  description="Fija cuánto quieres gastar como máximo en cada categoría y sigue el avance durante el mes."
                  action={
                    <Button variant="primary" iconLeft={<Plus aria-hidden />} onClick={() => openCreate()}>
                      Crear presupuesto
                    </Button>
                  }
                  secondaryAction={
                    previousBudgets !== undefined && previousBudgets.length > 0 ? (
                      <Button iconLeft={<Copy aria-hidden />} onClick={() => void startCopy()} loading={copying}>
                        Copiar los de {prevLabel}
                      </Button>
                    ) : undefined
                  }
                />
              )
            ) : (
              <section className="section presupuestos-categories">
                <div className="section-head">
                  <h2>Por categoría</h2>
                  <span className="eyebrow">Gastado de presupuesto</span>
                </div>
                {/* Rótulos de columna: solo cuando las filas se reparten en
                    columnas (escritorio). Decorativos: cada fila se lee completa. */}
                <div className="presupuestos-head" aria-hidden="true">
                  <span>Categoría</span>
                  <span>Avance</span>
                  <span className="text-end">Gastado</span>
                  <span className="text-end">Presupuestado</span>
                  <span className="text-end">Disponible</span>
                  <span>Estado</span>
                </div>
                <ul className="presupuestos-list" aria-label={`Presupuestos de ${monthLabel}`}>
                  {summary.items.map((item) => (
                    <BudgetRow
                      key={item.budget.id}
                      item={item}
                      month={month}
                      pace={pace}
                      onEdit={(editing) => setForm({ editing })}
                      onDelete={setDeleting}
                    />
                  ))}
                </ul>
                <LedgerTotal
                  label="Total gastado de lo presupuestado"
                  amount={
                    <>
                      <Money amount={summary.totalSpent} strong />
                      <span className="muted"> de </span>
                      <Money amount={summary.totalBudgeted} strong />
                    </>
                  }
                />
              </section>
            )}

            {summary.unbudgeted.length > 0 && (
              <section className="section presupuestos-unbudgeted">
                <div className="section-head">
                  <h2>Gasto sin presupuesto</h2>
                </div>
                <p className="text-sm muted">
                  Gastos de {monthLabel} en categorías que no tienen tope este mes.
                </p>
                <Ledger label="Gasto en categorías sin presupuesto">
                  {summary.unbudgeted.map((entry) => {
                    const category = entry.category;
                    return (
                      <LedgerRow
                        key={category?.id ?? 'uncategorized'}
                        leading={
                          <CategoryIcon name={category?.icon ?? 'circle-ellipsis'} color={category?.color} />
                        }
                        title={category?.name ?? 'Sin categoría'}
                        meta={category?.archived ? 'Categoría archivada' : undefined}
                        amount={<Money amount={entry.spent} />}
                        to={movementsLink(month, category?.id ?? null)}
                        actions={
                          canBudget(category) ? (
                            <IconButton
                              label={`Crear presupuesto para ${category.name}`}
                              onClick={() => openCreate(category.id)}
                            >
                              <Plus aria-hidden />
                            </IconButton>
                          ) : undefined
                        }
                      />
                    );
                  })}
                </Ledger>
                <LedgerTotal label="Total sin presupuesto" amount={<Money amount={unbudgetedTotal} strong />} />
              </section>
            )}
          </div>
        </>
      )}

      {form && summary && categories && (
        <BudgetDialog
          month={month}
          currency={summary.currency}
          categories={categories}
          budgetedIds={budgetedIds}
          previousBudgets={previousBudgets ?? []}
          editing={form.editing ? { budget: form.editing.budget, category: form.editing.category } : undefined}
          presetCategoryId={form.presetCategoryId}
          onClose={() => setForm(null)}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await deleteBudget(deleting.budget.id);
          toast.success('Presupuesto eliminado');
        }}
        title={deleting ? `¿Eliminar el presupuesto de «${deleting.category.name}»?` : ''}
        description={`Se quita el tope de ${monthLabel} para esta categoría. Sus movimientos no se modifican y pasarán a contarse como gasto sin presupuesto.`}
        confirmLabel="Eliminar presupuesto"
      />

      <ConfirmDialog
        open={confirmCopy}
        onClose={() => setConfirmCopy(false)}
        onConfirm={() => runCopy(overwrite)}
        tone="default"
        title={`¿Copiar los presupuestos de ${prevLabel}?`}
        description={`${monthLabel} ya tiene presupuestos. Se añadirán los de las categorías que aún no lo tienen; no se copian los de categorías archivadas.`}
        confirmLabel="Copiar presupuestos"
      >
        <Checkbox
          label="Reemplazar también los importes que ya existen"
          description={`Los presupuestos de ${monthLabel} que coincidan tomarán el importe de ${prevLabel}.`}
          checked={overwrite}
          onCheckedChange={setOverwrite}
        />
      </ConfirmDialog>
    </div>
  );
}
