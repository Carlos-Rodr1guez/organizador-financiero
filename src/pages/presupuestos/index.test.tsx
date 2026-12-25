import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { db, resetDatabase } from '@/db/db';
import { createAccount } from '@/services/accounts';
import { setBudget } from '@/services/budgets';
import { createTransaction } from '@/services/transactions';
import { ToastProvider } from '@/ui';
import PresupuestosPage from './index';

const FOOD = 'default-expense-alimentacion';
const TRANSPORT = 'default-expense-transporte';

function renderPage(month = '2026-03') {
  return render(
    <MemoryRouter initialEntries={[`/presupuestos?mes=${month}`]}>
      <ToastProvider>
        <PresupuestosPage />
      </ToastProvider>
    </MemoryRouter>,
  );
}

async function seedSpending() {
  const account = await createAccount({ name: 'Banco', type: 'bank', currency: 'PEN', color: '#2f6f4f' });
  await createTransaction({ type: 'expense', date: '2026-03-05', amount: 12000, accountId: account.id, categoryId: FOOD });
  await createTransaction({ type: 'expense', date: '2026-03-09', amount: 4500, accountId: account.id, categoryId: TRANSPORT });
  await createTransaction({ type: 'expense', date: '2026-03-10', amount: 700, accountId: account.id });
}

describe('PresupuestosPage', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('sin presupuestos muestra el estado vacío y el gasto sin presupuesto', async () => {
    await seedSpending();
    renderPage();
    expect(await screen.findByRole('heading', { name: /Aún no hay presupuestos para marzo de 2026/ })).toBeInTheDocument();
    const unbudgeted = screen.getByRole('list', { name: 'Gasto en categorías sin presupuesto' });
    expect(within(unbudgeted).getByText('Alimentación')).toBeInTheDocument();
    expect(within(unbudgeted).getByText('Sin categoría')).toBeInTheDocument();
    const link = within(unbudgeted).getByText('Sin categoría').closest('a');
    expect(link).toHaveAttribute(
      'href',
      '/movimientos?desde=2026-03-01&hasta=2026-03-31&categorias=sin-categoria&tipos=gasto',
    );
  });

  it('crea un presupuesto y muestra gastado, restante y el enlace a los movimientos', async () => {
    const user = userEvent.setup();
    await seedSpending();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Crear presupuesto' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nuevo presupuesto' });
    await user.click(within(dialog).getByRole('button', { name: 'Crear presupuesto' }));
    expect(await within(dialog).findByText('Elige la categoría que quieres presupuestar.')).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText(/Categoría de gasto/), 'Alimentación');
    await user.type(within(dialog).getByLabelText(/Importe del mes/), '100');
    await user.click(within(dialog).getByRole('button', { name: 'Crear presupuesto' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const list = await screen.findByRole('list', { name: 'Presupuestos de marzo de 2026' });
    const row = within(list).getByText('Alimentación').closest('li') as HTMLElement;
    expect(within(row).getByText('Excedido')).toBeInTheDocument();
    expect(within(row).getByText(/Excedido en/)).toHaveTextContent('20.00');
    expect(within(row).getByRole('link')).toHaveAttribute(
      'href',
      `/movimientos?desde=2026-03-01&hasta=2026-03-31&categorias=${FOOD}&tipos=gasto`,
    );
    expect(await db.budgets.count()).toBe(1);
  });

  it('copia los presupuestos del mes anterior', async () => {
    const user = userEvent.setup();
    await setBudget({ categoryId: FOOD, month: '2026-02', amount: 30000 });
    await setBudget({ categoryId: TRANSPORT, month: '2026-02', amount: 8000 });
    renderPage();
    await user.click(await screen.findByRole('button', { name: /Copiar los de febrero de 2026/ }));
    const list = await screen.findByRole('list', { name: 'Presupuestos de marzo de 2026' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(await db.budgets.where('month').equals('2026-03').count()).toBe(2);
  });

  it('elimina un presupuesto tras confirmar', async () => {
    const user = userEvent.setup();
    await setBudget({ categoryId: FOOD, month: '2026-03', amount: 30000 });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Acciones del presupuesto de Alimentación' }));
    await user.click(screen.getByRole('menuitem', { name: 'Eliminar presupuesto' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Eliminar presupuesto' }));
    await waitFor(async () => expect(await db.budgets.count()).toBe(0));
    expect(await screen.findByRole('heading', { name: /Aún no hay presupuestos/ })).toBeInTheDocument();
  });
});
