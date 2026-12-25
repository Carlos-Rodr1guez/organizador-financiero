import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Target, TriangleAlert } from 'lucide-react';
import type { CurrencyCode } from '@/domain/types';
import { useAccounts, useGoalsProgress, useSettings } from '@/hooks/queries';
import { todayISO } from '@/lib/dates';
import { addMoney, convertToBase } from '@/lib/money';
import { deleteGoal, type GoalProgress } from '@/services/goals';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  LoadingBlock,
  Money,
  PageHeader,
  Stat,
  StatGroup,
  useToast,
} from '@/ui';
import { ContributionDialog, type ContributionMode } from './ContributionDialog';
import { GoalDialog } from './GoalDialog';
import { GoalItem } from './GoalItem';
import './metas.css';

type FormState = { progress?: GoalProgress } | null;

export default function MetasPage() {
  const toast = useToast();
  const today = todayISO();
  const all = useGoalsProgress({ includeArchived: true, today });
  const accounts = useAccounts({ includeArchived: true });
  const settings = useSettings();

  const [form, setForm] = useState<FormState>(null);
  const [contributing, setContributing] = useState<{ goalId: string; mode: ContributionMode } | null>(null);
  const [deleting, setDeleting] = useState<GoalProgress | null>(null);

  const loading = all === undefined || accounts === undefined || settings === undefined;
  const active = (all ?? []).filter((progress) => !progress.goal.archived);
  const archived = (all ?? []).filter((progress) => progress.goal.archived);
  const accountById = new Map((accounts ?? []).map((account) => [account.id, account]));
  // Se busca por id para que el diálogo de aporte vea siempre el progreso vigente.
  const contributingProgress = contributing
    ? (all ?? []).find((progress) => progress.goal.id === contributing.goalId)
    : undefined;

  // Totales de las metas activas, consolidados en moneda base.
  let savedTotal = 0;
  let targetTotal = 0;
  const missingRates = new Set<CurrencyCode>();
  if (settings) {
    for (const progress of active) {
      const saved = convertToBase(progress.saved, progress.currency, settings);
      const target = convertToBase(progress.goal.targetAmount, progress.currency, settings);
      if (saved === null || target === null) {
        missingRates.add(progress.currency);
        continue;
      }
      savedTotal = addMoney(savedTotal, saved);
      targetTotal = addMoney(targetTotal, target);
    }
  }
  const completedCount = active.filter((progress) => progress.completed).length;

  const openCreate = () => setForm({});
  const itemProps = {
    today,
    onContribute: (progress: GoalProgress, mode: ContributionMode) =>
      setContributing({ goalId: progress.goal.id, mode }),
    onEdit: (progress: GoalProgress) => setForm({ progress }),
    onDelete: setDeleting,
  };

  return (
    <div className="page">
      <PageHeader
        title="Metas"
        subtitle="Objetivos de ahorro con su avance, el aporte que necesitan y cuándo llegarás a tu ritmo."
        actions={
          <Button variant="primary" iconLeft={<Plus aria-hidden />} onClick={openCreate}>
            Nueva meta
          </Button>
        }
      />

      {loading ? (
        <LoadingBlock shape="page" label="Cargando metas…" />
      ) : all.length === 0 ? (
        <EmptyState
          icon={Target}
          title="Aún no hay metas"
          description="Define cuánto quieres ahorrar y para cuándo; aquí verás el avance y cuánto aportar cada mes."
          action={
            <Button variant="primary" iconLeft={<Plus aria-hidden />} onClick={openCreate}>
              Crear meta
            </Button>
          }
        />
      ) : (
        <>
          {active.length > 0 && (
            <section className="section" aria-label="Resumen de metas activas">
              <StatGroup label="Resumen de metas activas">
                <Stat
                  label="Metas activas"
                  value={<span className="num">{active.length}</span>}
                  hint={
                    completedCount > 0
                      ? completedCount === 1
                        ? '1 completada'
                        : `${completedCount} completadas`
                      : undefined
                  }
                />
                <Stat label="Ahorrado" value={<Money amount={savedTotal} />} />
                <Stat label="Objetivo total" value={<Money amount={targetTotal} />} />
                <Stat label="Por ahorrar" value={<Money amount={Math.max(0, targetTotal - savedTotal)} />} />
              </StatGroup>
              {missingRates.size > 0 && (
                <p className="notice" role="status">
                  <TriangleAlert aria-hidden />
                  <span>
                    Falta el tipo de cambio de {[...missingRates].sort().join(', ')}: las metas en{' '}
                    {missingRates.size === 1 ? 'esa moneda' : 'esas monedas'} no entran en estos totales.{' '}
                    <Link to="/ajustes">Añádelo en Ajustes</Link>.
                  </span>
                </p>
              )}
            </section>
          )}

          <section className="section">
            <div className="section-head">
              <h2>Activas</h2>
            </div>
            {active.length === 0 ? (
              <EmptyState
                size="sm"
                headingLevel={3}
                title="No hay metas activas"
                description="Reactiva una meta archivada o crea una nueva."
                action={
                  <Button variant="primary" onClick={openCreate}>
                    Crear meta
                  </Button>
                }
              />
            ) : (
              <ul className="metas-list" aria-label="Metas activas">
                {active.map((progress) => (
                  <GoalItem
                    key={progress.goal.id}
                    progress={progress}
                    account={progress.goal.accountId ? accountById.get(progress.goal.accountId) : undefined}
                    {...itemProps}
                  />
                ))}
              </ul>
            )}
          </section>

          {archived.length > 0 && (
            <section className="section">
              <div className="section-head">
                <h2>Archivadas</h2>
              </div>
              <ul className="metas-list" aria-label="Metas archivadas">
                {archived.map((progress) => (
                  <GoalItem
                    key={progress.goal.id}
                    progress={progress}
                    account={progress.goal.accountId ? accountById.get(progress.goal.accountId) : undefined}
                    {...itemProps}
                  />
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {form && (
        <GoalDialog key={form.progress?.goal.id ?? 'new'} progress={form.progress} onClose={() => setForm(null)} />
      )}
      {contributing && contributingProgress && (
        <ContributionDialog
          key={contributing.goalId}
          progress={contributingProgress}
          initialMode={contributing.mode}
          onClose={() => setContributing(null)}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await deleteGoal(deleting.goal.id);
          toast.success('Meta eliminada');
        }}
        title={deleting ? `¿Eliminar la meta «${deleting.goal.name}»?` : ''}
        description={
          deleting && deleting.contributionsCount > 0
            ? `Se ${deleting.contributionsCount === 1 ? 'borrará también su aporte' : `borrarán también sus ${deleting.contributionsCount} aportes`}. Las transferencias que crearon esos aportes se conservan como movimientos normales. Si solo quieres dejar de verla, archívala. Esta acción no se puede deshacer.`
            : 'No tiene aportes registrados. Esta acción no se puede deshacer.'
        }
        confirmLabel="Eliminar meta"
      />
    </div>
  );
}
