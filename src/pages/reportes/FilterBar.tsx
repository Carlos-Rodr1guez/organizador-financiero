import { useState } from 'react';
import { ListFilter, Tags, Wallet, X } from 'lucide-react';
import type { Account, Category, ID } from '@/domain/types';
import {
  Badge,
  Button,
  Checkbox,
  DateInput,
  EmptyState,
  Field,
  LinkButton,
  LoadingBlock,
  Select,
  Sheet,
} from '@/ui';
import {
  hasScopeFilters,
  PERIOD_KEYS,
  PERIOD_LABELS,
  type PeriodKey,
  type ReportState,
  type ResolvedRange,
} from './filters';

export interface FilterBarProps {
  state: ReportState;
  resolved: ResolvedRange;
  /** Todas las cuentas y categorías (también archivadas); `undefined` mientras cargan. */
  accounts: Account[] | undefined;
  categories: Category[] | undefined;
  onChange: (patch: Partial<ReportState>) => void;
  onReset: () => void;
}

const PERIOD_OPTIONS = PERIOD_KEYS.map((key) => ({ value: key, label: PERIOD_LABELS[key] }));

function toggle(list: readonly ID[], id: ID, checked: boolean): ID[] {
  const without = list.filter((item) => item !== id);
  return checked ? [...without, id] : without;
}

function countLabel(count: number, all: string, one: string, many: string): string {
  if (count === 0) return all;
  return count === 1 ? `1 ${one}` : `${count} ${many}`;
}

/** Barra de filtros del reporte: periodo, cuentas y categorías. Cada cambio se aplica al instante. */
export function FilterBar({ state, resolved, accounts, categories, onChange, onReset }: FilterBarProps) {
  const [panel, setPanel] = useState<'accounts' | 'categories' | null>(null);
  const custom = state.period === 'personalizado';
  const fromError = !resolved.ok && (resolved.field === 'from' || resolved.field === 'both');
  const toError = !resolved.ok && (resolved.field === 'to' || resolved.field === 'both');
  const categoryCount = state.categoryIds.length + (state.uncategorized ? 1 : 0);
  const expenseCategories = categories?.filter((category) => category.kind === 'expense') ?? [];
  const incomeCategories = categories?.filter((category) => category.kind === 'income') ?? [];

  const categoryGroup = (title: string, items: readonly Category[]) =>
    items.length > 0 && (
      <fieldset className="reportes-checklist">
        <legend className="eyebrow">{title}</legend>
        {items.map((category) => (
          <Checkbox
            key={category.id}
            label={
              <span className="cluster">
                {category.name}
                {category.archived && <Badge>Archivada</Badge>}
              </span>
            }
            checked={state.categoryIds.includes(category.id)}
            onCheckedChange={(checked) =>
              onChange({ categoryIds: toggle(state.categoryIds, category.id, checked) })
            }
          />
        ))}
      </fieldset>
    );

  return (
    <div className="reportes-filters" role="group" aria-label="Filtros del reporte">
      <Field label="Periodo" className="reportes-filters__period">
        <Select
          value={state.period}
          options={PERIOD_OPTIONS}
          onChange={(event) => {
            const period = event.currentTarget.value as PeriodKey;
            if (period === 'personalizado' && resolved.ok) {
              // Arranca el rango a medida desde el periodo que se estaba viendo.
              onChange({ period, from: resolved.range.from, to: resolved.range.to });
            } else {
              onChange({ period });
            }
          }}
        />
      </Field>
      {custom && (
        <>
          <Field label="Desde" error={fromError && !resolved.ok ? resolved.message : undefined}>
            <DateInput
              value={state.from}
              max={state.to || undefined}
              onChange={(from) => onChange({ from })}
            />
          </Field>
          <Field
            label="Hasta"
            error={toError && !fromError && !resolved.ok ? resolved.message : undefined}
          >
            <DateInput value={state.to} min={state.from || undefined} onChange={(to) => onChange({ to })} />
          </Field>
        </>
      )}
      <div className="reportes-filters__buttons">
        <Button
          iconLeft={<Wallet aria-hidden="true" />}
          aria-haspopup="dialog"
          onClick={() => setPanel('accounts')}
        >
          {countLabel(state.accountIds.length, 'Todas las cuentas', 'cuenta', 'cuentas')}
        </Button>
        <Button
          iconLeft={<Tags aria-hidden="true" />}
          aria-haspopup="dialog"
          onClick={() => setPanel('categories')}
        >
          {countLabel(categoryCount, 'Todas las categorías', 'categoría', 'categorías')}
        </Button>
        {hasScopeFilters(state) && (
          <Button variant="ghost" iconLeft={<X aria-hidden="true" />} onClick={onReset}>
            Quitar filtros
          </Button>
        )}
      </div>

      <Sheet
        open={panel === 'accounts'}
        onClose={() => setPanel(null)}
        title="Cuentas del reporte"
        footer={
          <div className="cluster cluster--between">
            <Button
              variant="ghost"
              disabled={state.accountIds.length === 0}
              onClick={() => onChange({ accountIds: [] })}
            >
              Ver todas
            </Button>
            <Button variant="primary" onClick={() => setPanel(null)}>
              Listo
            </Button>
          </div>
        }
      >
        {accounts === undefined ? (
          <LoadingBlock label="Cargando cuentas…" rows={4} />
        ) : accounts.length === 0 ? (
          <EmptyState
            size="sm"
            headingLevel={3}
            icon={Wallet}
            title="Aún no hay cuentas"
            description="Crea una cuenta para poder filtrar el reporte por ella."
            action={
              <LinkButton variant="primary" to="/cuentas">
                Ir a Cuentas
              </LinkButton>
            }
          />
        ) : (
          <fieldset className="reportes-checklist">
            <legend className="muted text-sm">
              Sin ninguna marcada se incluyen todas, también las archivadas.
            </legend>
            {accounts.map((account) => (
              <Checkbox
                key={account.id}
                label={
                  <span className="cluster">
                    {account.name}
                    {account.archived && <Badge>Archivada</Badge>}
                  </span>
                }
                description={account.currency}
                checked={state.accountIds.includes(account.id)}
                onCheckedChange={(checked) =>
                  onChange({ accountIds: toggle(state.accountIds, account.id, checked) })
                }
              />
            ))}
          </fieldset>
        )}
      </Sheet>

      <Sheet
        open={panel === 'categories'}
        onClose={() => setPanel(null)}
        title="Categorías del reporte"
        footer={
          <div className="cluster cluster--between">
            <Button
              variant="ghost"
              disabled={categoryCount === 0}
              onClick={() => onChange({ categoryIds: [], uncategorized: false })}
            >
              Ver todas
            </Button>
            <Button variant="primary" onClick={() => setPanel(null)}>
              Listo
            </Button>
          </div>
        }
      >
        {categories === undefined ? (
          <LoadingBlock label="Cargando categorías…" rows={6} />
        ) : (
          <div className="stack">
            <p className="muted text-sm">
              Sin ninguna marcada se incluyen todas. Al filtrar por categoría, las transferencias
              quedan fuera.
            </p>
            {categories.length === 0 && (
              <EmptyState
                size="sm"
                headingLevel={3}
                icon={ListFilter}
                title="Aún no hay categorías"
                action={
                  <LinkButton variant="primary" to="/categorias">
                    Ir a Categorías
                  </LinkButton>
                }
              />
            )}
            {categoryGroup('Gastos', expenseCategories)}
            {categoryGroup('Ingresos', incomeCategories)}
            <fieldset className="reportes-checklist">
              <legend className="eyebrow">Otros</legend>
              <Checkbox
                label="Sin categoría"
                description="Ingresos y gastos que no tienen categoría asignada."
                checked={state.uncategorized}
                onCheckedChange={(uncategorized) => onChange({ uncategorized })}
              />
            </fieldset>
          </div>
        )}
      </Sheet>
    </div>
  );
}
