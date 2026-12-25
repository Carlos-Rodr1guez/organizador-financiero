import { useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Archive, ArchiveRestore, ListFilter, Pencil, Plus, RotateCcw, Tags, Trash2 } from 'lucide-react';
import { useMediaQuery } from '@/app/useMediaQuery';
import type { Category, CategoryKind } from '@/domain/types';
import { useCategories, useCategoryUsage } from '@/hooks/queries';
import { formatNumber } from '@/lib/money';
import { archiveCategory, restoreDefaultCategories, unarchiveCategory } from '@/services/categories';
import {
  Button,
  CategoryIcon,
  EmptyState,
  Ledger,
  LedgerRow,
  LoadingBlock,
  Menu,
  PageHeader,
  Skeleton,
  TabPanel,
  Tabs,
  useFormat,
  useToast,
  type MenuItem,
} from '@/ui';
import { ledgerPath } from '../movimientos/filters';
import { CategoryDialog } from './CategoryDialog';
import { DeleteCategoryDialog } from './DeleteCategoryDialog';
import { plural } from './text';
import './categorias.css';

const KIND_TITLES: Record<CategoryKind, string> = { expense: 'Gastos', income: 'Ingresos' };
const KIND_NOUNS: Record<CategoryKind, string> = { expense: 'gasto', income: 'ingreso' };

const KINDS: readonly CategoryKind[] = ['expense', 'income'];

type FormState = { category?: Category } | null;

interface CategoryRowProps {
  category: Category;
  onEdit: (category: Category) => void;
  onDelete: (category: Category) => void;
}

function CategoryRow({ category, onEdit, onDelete }: CategoryRowProps) {
  const usage = useCategoryUsage(category.id);
  const toast = useToast();
  const navigate = useNavigate();
  const { locale } = useFormat();

  const toggleArchived = async () => {
    try {
      if (category.archived) {
        await unarchiveCategory(category.id);
        toast.success(`«${category.name}» vuelve a estar activa`);
      } else {
        await archiveCategory(category.id);
        toast.success(`«${category.name}» archivada`, {
          description: 'Ya no se ofrece al registrar movimientos; su historial se conserva.',
          action: {
            label: 'Deshacer',
            onClick: () => {
              unarchiveCategory(category.id).catch((error: unknown) => {
                toast.error(error instanceof Error ? error.message : 'No se pudo deshacer.');
              });
            },
          },
        });
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo cambiar el estado de la categoría.');
    }
  };

  const items: MenuItem[] = [
    { id: 'edit', label: 'Editar', icon: <Pencil aria-hidden />, onSelect: () => onEdit(category) },
    {
      id: 'movements',
      label: 'Ver movimientos',
      icon: <ListFilter aria-hidden />,
      onSelect: () => navigate(ledgerPath({ period: 'all', categoryIds: [category.id] })),
    },
    category.archived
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
      onSelect: () => onDelete(category),
    },
  ];

  const extras: string[] = [];
  if (usage) {
    if (usage.budgets > 0) extras.push(plural(usage.budgets, 'presupuesto', 'presupuestos'));
    if (usage.recurringRules > 0) extras.push(plural(usage.recurringRules, 'recurrente', 'recurrentes'));
  }

  return (
    <LedgerRow
      leading={<CategoryIcon name={category.icon} color={category.color} />}
      title={category.name}
      meta={extras.length > 0 ? extras.join(' · ') : undefined}
      amount={
        usage ? (
          <span className="num categorias-count">{formatNumber(usage.transactions, locale)}</span>
        ) : (
          <Skeleton width="2rem" />
        )
      }
      amountMeta={usage && usage.transactions === 1 ? 'movimiento' : 'movimientos'}
      onClick={() => onEdit(category)}
      muted={category.archived}
      actions={<Menu label={`Acciones de ${category.name}`} items={items} />}
    />
  );
}

export default function CategoriasPage() {
  const tabsId = useId();
  const toast = useToast();
  const categories = useCategories({ includeArchived: true });
  const [kind, setKind] = useState<CategoryKind>('expense');
  const [form, setForm] = useState<FormState>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [restoring, setRestoring] = useState(false);
  // Escritorio ancho: gastos e ingresos lado a lado, sin pestañas. Cada lista
  // se pinta una sola vez (no hay una copia «para PC»).
  const sideBySide = useMediaQuery('(min-width: 1100px)');

  const openCreate = () => setForm({});
  const openEdit = (category: Category) => setForm({ category });

  const restoreDefaults = async () => {
    setRestoring(true);
    try {
      const restored = await restoreDefaultCategories();
      if (restored === 0) toast.info('No faltaba ninguna categoría predeterminada');
      else {
        toast.success(
          restored === 1
            ? 'Se restauró 1 categoría predeterminada'
            : `Se restauraron ${restored} categorías predeterminadas`,
        );
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudieron restaurar las categorías.');
    } finally {
      setRestoring(false);
    }
  };

  const ofKind = (target: CategoryKind) => (categories ?? []).filter((category) => category.kind === target);
  const activeCount = (target: CategoryKind) => ofKind(target).filter((category) => !category.archived).length;

  const renderKind = (panelKind: CategoryKind) => {
    const list = ofKind(panelKind);
    const active = list.filter((category) => !category.archived);
    const archived = list.filter((category) => category.archived);
    return categories === undefined ? (
      <LoadingBlock shape="ledger" label="Cargando categorías…" />
    ) : list.length === 0 ? (
      <EmptyState
        icon={Tags}
        title={`Aún no hay categorías de ${KIND_NOUNS[panelKind]}`}
        description="Crea la primera o recupera las categorías predeterminadas."
        action={
          <Button variant="primary" iconLeft={<Plus aria-hidden />} onClick={openCreate}>
            Crear categoría
          </Button>
        }
        secondaryAction={
          <Button onClick={() => void restoreDefaults()} loading={restoring}>
            Restaurar predeterminadas
          </Button>
        }
      />
    ) : (
      <>
        <section className="section">
          <div className="section-head">
            <h2>{KIND_TITLES[panelKind]} activas</h2>
            <span className="eyebrow">Movimientos</span>
          </div>
          {active.length === 0 ? (
            <EmptyState
              size="sm"
              headingLevel={3}
              title={`Todas las categorías de ${KIND_NOUNS[panelKind]} están archivadas`}
              description="Reactiva alguna o crea una nueva para poder clasificar movimientos."
              action={
                <Button variant="primary" onClick={openCreate}>
                  Crear categoría
                </Button>
              }
            />
          ) : (
            <Ledger label={`Categorías de ${KIND_NOUNS[panelKind]} activas`}>
              {active.map((category) => (
                <CategoryRow
                  key={category.id}
                  category={category}
                  onEdit={openEdit}
                  onDelete={setDeleting}
                />
              ))}
            </Ledger>
          )}
        </section>
        {archived.length > 0 && (
          <section className="section">
            <div className="section-head">
              <h2>Archivadas</h2>
              <span className="eyebrow">Movimientos</span>
            </div>
            <p className="text-sm muted">
              No se ofrecen al registrar movimientos, pero su historial y sus presupuestos se conservan.
            </p>
            <Ledger label={`Categorías de ${KIND_NOUNS[panelKind]} archivadas`}>
              {archived.map((category) => (
                <CategoryRow
                  key={category.id}
                  category={category}
                  onEdit={openEdit}
                  onDelete={setDeleting}
                />
              ))}
            </Ledger>
          </section>
        )}
      </>
    );
  };

  return (
    <div className="page">
      <PageHeader
        title="Categorías"
        subtitle="Clasifican tus ingresos y gastos, y son la base de presupuestos y reportes."
        actions={
          <>
            <Button
              iconLeft={<RotateCcw aria-hidden />}
              onClick={() => void restoreDefaults()}
              loading={restoring}
            >
              Restaurar predeterminadas
            </Button>
            <Button variant="primary" iconLeft={<Plus aria-hidden />} onClick={openCreate}>
              Nueva categoría
            </Button>
          </>
        }
      >
        {sideBySide ? null : (
          <Tabs
            idBase={tabsId}
            label="Tipo de categoría"
            value={kind}
            onChange={setKind}
            tabs={[
              { id: 'expense', label: 'Gastos', badge: categories ? activeCount('expense') : undefined },
              { id: 'income', label: 'Ingresos', badge: categories ? activeCount('income') : undefined },
            ]}
          />
        )}
      </PageHeader>

      {sideBySide ? (
        <div className="categorias-columns">
          {KINDS.map((panelKind) => (
            <section key={panelKind} className="stack stack--loose" aria-label={KIND_TITLES[panelKind]}>
              {renderKind(panelKind)}
            </section>
          ))}
        </div>
      ) : (
        KINDS.map((panelKind) => (
          <TabPanel
            key={panelKind}
            idBase={tabsId}
            tabId={panelKind}
            active={kind === panelKind}
            className="stack stack--loose"
          >
            {renderKind(panelKind)}
          </TabPanel>
        ))
      )}

      {form && (
        <CategoryDialog
          key={form.category?.id ?? 'new'}
          category={form.category}
          defaultKind={kind}
          onClose={() => setForm(null)}
        />
      )}
      {deleting && (
        <DeleteCategoryDialog key={deleting.id} category={deleting} onClose={() => setDeleting(null)} />
      )}
    </div>
  );
}
