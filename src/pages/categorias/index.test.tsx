import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { db, resetDatabase } from '@/db/db';
import { createAccount } from '@/services/accounts';
import { createTransaction } from '@/services/transactions';
import { ToastProvider } from '@/ui';
import CategoriasPage from './index';

const FOOD = 'default-expense-alimentacion';

function renderPage() {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <CategoriasPage />
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe('CategoriasPage', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('lista las categorías sembradas con su número de movimientos', async () => {
    const account = await createAccount({ name: 'Banco', type: 'bank', currency: 'PEN', color: '#2f6f4f' });
    await createTransaction({ type: 'expense', date: '2026-03-05', amount: 1500, accountId: account.id, categoryId: FOOD });
    renderPage();
    const list = await screen.findByRole('list', { name: 'Categorías de gasto activas' });
    const row = within(list).getByText('Alimentación').closest('li');
    expect(row).not.toBeNull();
    await waitFor(() => expect(within(row as HTMLElement).getByText('movimiento')).toBeInTheDocument());
    expect(within(row as HTMLElement).getByText('1')).toBeInTheDocument();
  });

  it('crea una categoría desde el diálogo', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('list', { name: 'Categorías de gasto activas' });
    await user.click(screen.getByRole('button', { name: 'Nueva categoría' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nueva categoría' });
    await user.click(within(dialog).getByRole('button', { name: 'Crear categoría' }));
    expect(await within(dialog).findByText('Escribe un nombre para la categoría.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/Nombre/), 'Mascotas y más');
    await user.click(within(dialog).getByRole('button', { name: 'Crear categoría' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('Mascotas y más')).toBeInTheDocument();
    const stored = await db.categories.filter((category) => category.name === 'Mascotas y más').first();
    expect(stored).toMatchObject({ kind: 'expense', archived: false });
  });

  it('avisa de un nombre duplicado en el propio campo', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('list', { name: 'Categorías de gasto activas' });
    await user.click(screen.getByRole('button', { name: 'Nueva categoría' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nueva categoría' });
    await user.type(within(dialog).getByLabelText(/Nombre/), 'alimentacion');
    await user.click(within(dialog).getByRole('button', { name: 'Crear categoría' }));
    expect(await within(dialog).findByText(/Ya existe una categoría llamada/)).toBeInTheDocument();
  });

  it('obliga a reasignar los movimientos al eliminar una categoría en uso', async () => {
    const user = userEvent.setup();
    const account = await createAccount({ name: 'Banco', type: 'bank', currency: 'PEN', color: '#2f6f4f' });
    const tx = await createTransaction({
      type: 'expense',
      date: '2026-03-05',
      amount: 1500,
      accountId: account.id,
      categoryId: FOOD,
    });
    renderPage();
    await screen.findByRole('list', { name: 'Categorías de gasto activas' });
    await user.click(screen.getByRole('button', { name: 'Acciones de Alimentación' }));
    await user.click(screen.getByRole('menuitem', { name: 'Eliminar' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(await within(dialog).findByText(/Tiene 1 movimiento\./)).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Eliminar categoría' });
    expect(confirm).toBeDisabled();
    await user.selectOptions(within(dialog).getByLabelText(/Categoría de destino/), 'Transporte');
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(await db.categories.get(FOOD)).toBeUndefined();
    const moved = await db.transactions.get(tx.id);
    const target = await db.categories.get(moved?.categoryId ?? '');
    expect(target?.name).toBe('Transporte');
  });
});
