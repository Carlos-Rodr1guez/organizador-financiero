import type { ReactNode } from 'react';
import type { Account, Category, TransactionType } from '@/domain/types';
import { TRANSACTION_TYPE_LABELS } from '@/features/movimientos';
import { Button, Checkbox, DateInput, Field, Sheet } from '@/ui';
import { EMPTY_QUERY, countPanelFilters, type LedgerQuery } from './filters';

interface FiltersSheetProps {
  open: boolean;
  onClose: () => void;
  query: LedgerQuery;
  /** Los cambios se aplican al momento (y quedan en la URL). */
  onChange: (query: LedgerQuery) => void;
  accounts: readonly Account[];
  categories: readonly Category[];
  tags: readonly string[];
  /** Número de movimientos que cumplen los filtros actuales, si ya se conoce. */
  resultCount: number | undefined;
}

function toggle<T>(items: readonly T[], item: T): T[] {
  return items.includes(item) ? items.filter((other) => other !== item) : [...items, item];
}

function Group({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="movs-filter-group">
      <legend className="eyebrow">{legend}</legend>
      {children}
    </fieldset>
  );
}

const TYPES: readonly TransactionType[] = ['expense', 'income', 'transfer'];

/** Panel de filtros combinables del libro: tipo, fechas, cuentas, categorías y etiquetas. */
export function FiltersSheet({
  open,
  onClose,
  query,
  onChange,
  accounts,
  categories,
  tags,
  resultCount,
}: FiltersSheetProps) {
  const active = countPanelFilters(query) + (query.period === 'custom' ? 1 : 0);
  const byKind = (kind: Category['kind']) =>
    categories.filter((category) => category.kind === kind && (!category.archived || query.categoryIds.includes(category.id)));
  const visibleAccounts = accounts.filter((account) => !account.archived || query.accountIds.includes(account.id));
  const archivedAccounts = accounts.filter((account) => account.archived && !query.accountIds.includes(account.id));

  const categoryBoxes = (items: Category[]) =>
    items.map((category) => (
      <Checkbox
        key={category.id}
        label={category.archived ? `${category.name} (archivada)` : category.name}
        checked={query.categoryIds.includes(category.id)}
        onCheckedChange={() => onChange({ ...query, categoryIds: toggle(query.categoryIds, category.id) })}
      />
    ));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Filtros"
      size="lg"
      footer={
        <>
          <Button
            onClick={() => onChange({ ...EMPTY_QUERY, period: query.period === 'custom' ? EMPTY_QUERY.period : query.period, text: query.text })}
            disabled={active === 0}
          >
            Quitar filtros
          </Button>
          <Button variant="primary" onClick={onClose}>
            {resultCount === undefined
              ? 'Ver resultados'
              : resultCount === 1
                ? 'Ver 1 movimiento'
                : `Ver ${resultCount} movimientos`}
          </Button>
        </>
      }
    >
      <Group legend="Tipo">
        <div className="mov-tags__list">
          {TYPES.map((type) => (
            <button
              key={type}
              type="button"
              className="mov-chip"
              aria-pressed={query.types.includes(type)}
              onClick={() => onChange({ ...query, types: toggle(query.types, type) })}
            >
              {TRANSACTION_TYPE_LABELS[type]}
            </button>
          ))}
        </div>
      </Group>

      <Group legend="Fechas a medida">
        <div className="form-grid">
          <Field label="Desde">
            <DateInput
              value={query.from}
              max={query.to === '' ? undefined : query.to}
              onChange={(from) => onChange({ ...query, period: 'custom', from })}
            />
          </Field>
          <Field label="Hasta">
            <DateInput
              value={query.to}
              min={query.from === '' ? undefined : query.from}
              onChange={(to) => onChange({ ...query, period: 'custom', to })}
            />
          </Field>
        </div>
        {query.period !== 'custom' && (
          <p className="text-sm muted">Al elegir una fecha se sustituye el periodo seleccionado.</p>
        )}
      </Group>

      {accounts.length > 0 && (
        <Group legend="Cuentas">
          <div className="movs-filter-checks">
            {visibleAccounts.map((account) => (
              <Checkbox
                key={account.id}
                label={account.archived ? `${account.name} (archivada)` : account.name}
                description={account.currency}
                checked={query.accountIds.includes(account.id)}
                onCheckedChange={() => onChange({ ...query, accountIds: toggle(query.accountIds, account.id) })}
              />
            ))}
          </div>
          {archivedAccounts.length > 0 && (
            <details className="movs-filter-more">
              <summary>Cuentas archivadas ({archivedAccounts.length})</summary>
              {archivedAccounts.map((account) => (
                <Checkbox
                  key={account.id}
                  label={account.name}
                  description={account.currency}
                  checked={false}
                  onCheckedChange={() => onChange({ ...query, accountIds: toggle(query.accountIds, account.id) })}
                />
              ))}
            </details>
          )}
        </Group>
      )}

      <Group legend="Categorías de gasto">
        <div className="movs-filter-checks">
          {categoryBoxes(byKind('expense'))}
          <Checkbox
            label="Sin categoría"
            description="Ingresos y gastos que no tienen categoría"
            checked={query.uncategorized}
            onCheckedChange={(uncategorized) => onChange({ ...query, uncategorized })}
          />
        </div>
      </Group>

      {byKind('income').length > 0 && (
        <Group legend="Categorías de ingreso">
          <div className="movs-filter-checks">{categoryBoxes(byKind('income'))}</div>
        </Group>
      )}

      {tags.length > 0 && (
        <Group legend="Etiquetas (deben estar todas)">
          <div className="mov-tags__list">
            {tags.map((tag) => (
              <button
                key={tag}
                type="button"
                className="mov-chip"
                aria-pressed={query.tags.includes(tag)}
                onClick={() => onChange({ ...query, tags: toggle(query.tags, tag) })}
              >
                #{tag}
              </button>
            ))}
          </div>
        </Group>
      )}
    </Sheet>
  );
}
