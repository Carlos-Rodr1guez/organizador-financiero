import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { db, resetDatabase } from '@/db/db';
import { addMonths, todayISO } from '@/lib/dates';
import { createAccount } from '@/services/accounts';
import { createDebt, registerDebtPayment } from '@/services/debts';
import { ToastProvider } from '@/ui';
import DeudasPage from './index';

function renderPage() {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <DeudasPage />
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe('DeudasPage', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('sin deudas muestra el estado vacío y permite registrar un préstamo a cobrar', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Aún no hay deudas ni préstamos' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Registrar lo que me deben' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nuevo préstamo a cobrar' });
    await user.type(within(dialog).getByLabelText(/Nombre/), 'Préstamo a Lucía');
    await user.type(within(dialog).getByLabelText(/Importe original/), '800');
    await user.type(within(dialog).getByLabelText(/Tasa de interés anual/), 'abc');
    await user.click(within(dialog).getByRole('button', { name: 'Registrar' }));
    expect(await within(dialog).findByText(/Escribe una tasa entre 0 y 1000/)).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText(/Tasa de interés anual/));
    await user.click(within(dialog).getByRole('button', { name: 'Registrar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const list = await screen.findByRole('list', { name: 'Lo que me deben: abiertas' });
    expect(within(list).getByRole('heading', { name: /Préstamo a Lucía/ })).toBeInTheDocument();
    expect(await db.debts.toArray()).toMatchObject([
      { name: 'Préstamo a Lucía', direction: 'owed_to_me', principal: 80000, closed: false },
    ]);
  });

  it('registra un pago parcial desde una cuenta y actualiza el pendiente', async () => {
    const user = userEvent.setup();
    const bank = await createAccount({ name: 'Banco', type: 'bank', currency: 'PEN', color: '#3566a8', openingBalance: 500000 });
    const debt = await createDebt({ name: 'Crédito', direction: 'i_owe', principal: 120000, currency: 'PEN', startDate: '2026-01-01' });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Registrar pago' }));
    const dialog = await screen.findByRole('dialog', { name: 'Registrar pago de «Crédito»' });
    const amount = within(dialog).getByLabelText(/Importe/);
    await user.clear(amount);
    await user.type(amount, '200');
    await user.click(within(dialog).getByRole('button', { name: 'Registrar pago' }));
    expect(await within(dialog).findByText('Elige de qué cuenta sale el dinero.')).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText(/Cuenta de la que sale/), bank.id);
    await user.click(within(dialog).getByRole('button', { name: 'Registrar pago' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    expect(await db.transactions.toArray()).toMatchObject([
      { type: 'expense', amount: 20000, accountId: bank.id, debtId: debt.id, date: todayISO() },
    ]);
    expect(await screen.findByRole('button', { name: 'Pagos (1)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Pagos (1)' }));
    const payments = await screen.findByRole('list', { name: 'Pagos de Crédito' });
    expect(within(payments).getByText('Banco')).toBeInTheDocument();
  });

  it('muestra la tabla de amortización cuando hay tasa y plazo', async () => {
    const user = userEvent.setup();
    const today = todayISO();
    await createDebt({
      name: 'Préstamo auto',
      direction: 'i_owe',
      principal: 1200000,
      currency: 'PEN',
      annualRatePct: 12,
      startDate: today,
      dueDate: addMonths(today, 6),
    });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Tabla de amortización' }));
    const table = await screen.findByRole('table', { name: 'Tabla de amortización de Préstamo auto' });
    expect(within(table).getAllByRole('row')).toHaveLength(1 + 6 + 1);
    expect(screen.getByLabelText(/Cuotas mensuales/)).toHaveValue('6');
    await user.clear(screen.getByLabelText(/Cuotas mensuales/));
    await user.type(screen.getByLabelText(/Cuotas mensuales/), '0');
    expect(await screen.findByText('Escribe un número de cuotas entre 1 y 600.')).toBeInTheDocument();
  });

  it('avisa de las deudas vencidas y conserva los pagos al eliminar', async () => {
    const user = userEvent.setup();
    const bank = await createAccount({ name: 'Banco', type: 'bank', currency: 'PEN', color: '#3566a8', openingBalance: 500000 });
    const debt = await createDebt({
      name: 'Vieja',
      direction: 'i_owe',
      principal: 50000,
      currency: 'PEN',
      startDate: '2025-01-01',
      dueDate: '2025-06-01',
    });
    await registerDebtPayment({ debtId: debt.id, accountId: bank.id, date: '2025-02-01', amount: 10000 });
    renderPage();
    expect(await screen.findByText('Vencida')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Acciones de Vieja' }));
    await user.click(screen.getByRole('menuitem', { name: 'Eliminar' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/1 pago registrado, que se conserva como movimiento normal/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Eliminar deuda' }));
    await waitFor(async () => expect(await db.debts.count()).toBe(0));
    const kept = await db.transactions.toArray();
    expect(kept).toHaveLength(1);
    expect(kept[0]?.debtId).toBeUndefined();
  });
});
