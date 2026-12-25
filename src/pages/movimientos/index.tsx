import { useId, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import type { RecurringRule, Transaction } from '@/domain/types';
import { TransactionForm } from '@/features/movimientos';
import { useDueRecurring } from '@/hooks/queries';
import { Button, PageHeader, TabPanel, Tabs } from '@/ui';
import { LedgerView } from './LedgerView';
import { RecurringView } from './RecurringView';
import { parseQuery, writeQuery, type LedgerQuery } from './filters';
import './movimientos.css';

type TabId = 'libro' | 'recurrentes';

/**
 * Movimientos: el libro (filtros en la URL) y los recurrentes.
 * `?nuevo=1` abre el alta; `?pendientes=1` muestra los recurrentes vencidos.
 */
export default function MovimientosPage() {
  const [params, setParams] = useSearchParams();
  const idBase = useId();
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [editingRule, setEditingRule] = useState<RecurringRule | null>(null);
  const due = useDueRecurring();

  const query = parseQuery(params);
  const tab: TabId = params.has('pendientes') || params.get('vista') === 'recurrentes' ? 'recurrentes' : 'libro';
  const creating = params.has('nuevo');
  const dueCount = due?.reduce((count, item) => count + item.dueDates.length, 0) ?? 0;

  const patchParams = (mutate: (next: URLSearchParams) => void, replace = false) => {
    const next = new URLSearchParams(params);
    mutate(next);
    setParams(next, { replace });
  };

  const openCreate = () => patchParams((next) => next.set('nuevo', '1'));
  const closeForm = () => {
    setEditing(null);
    setEditingRule(null);
    if (creating) patchParams((next) => next.delete('nuevo'), true);
  };

  const changeTab = (next: TabId) =>
    patchParams((search) => {
      search.delete('pendientes');
      if (next === 'recurrentes') search.set('vista', 'recurrentes');
      else search.delete('vista');
    });

  const changeQuery = (next: LedgerQuery, options?: { replace?: boolean }) =>
    setParams(writeQuery(params, next), { replace: options?.replace ?? false });

  return (
    <div className="page">
      <PageHeader
        title="Movimientos"
        subtitle="Ingresos, gastos y transferencias, día a día"
        actions={
          <Button variant="primary" iconLeft={<Plus aria-hidden="true" />} onClick={openCreate}>
            Nuevo movimiento
          </Button>
        }
      >
        <Tabs<TabId>
          idBase={idBase}
          label="Vistas de movimientos"
          value={tab}
          onChange={changeTab}
          tabs={[
            { id: 'libro', label: 'Libro' },
            {
              id: 'recurrentes',
              label: 'Recurrentes',
              badge:
                dueCount > 0 ? (
                  <span className="movs-tab-count">
                    {dueCount}
                    <span className="sr-only"> pendientes</span>
                  </span>
                ) : undefined,
            },
          ]}
        />
      </PageHeader>

      <TabPanel idBase={idBase} tabId="libro" active={tab === 'libro'}>
        <LedgerView query={query} onQueryChange={changeQuery} onEdit={setEditing} onCreate={openCreate} />
      </TabPanel>
      <TabPanel idBase={idBase} tabId="recurrentes" active={tab === 'recurrentes'}>
        <RecurringView onEditRule={setEditingRule} onCreate={openCreate} />
      </TabPanel>

      <TransactionForm
        open={creating || editing !== null || editingRule !== null}
        transaction={editing}
        rule={editingRule}
        onClose={closeForm}
      />
    </div>
  );
}
