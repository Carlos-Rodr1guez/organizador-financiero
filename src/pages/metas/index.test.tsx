import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { db, resetDatabase } from '@/db/db';
import { createAccount } from '@/services/accounts';
import { addContribution, createGoal } from '@/services/goals';
import { todayISO } from '@/lib/dates';
import { ToastProvider } from '@/ui';
import MetasPage from './index';

function renderPage() {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <MetasPage />
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe('MetasPage', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('sin metas muestra el estado vacío y permite crear la primera', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Aún no hay metas' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Crear meta' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nueva meta de ahorro' });
    await user.click(within(dialog).getByRole('button', { name: 'Crear meta' }));
    expect(await within(dialog).findByText('Escribe un nombre para la meta.')).toBeInTheDocument();
    expect(within(dialog).getByText('Escribe cuánto quieres ahorrar.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/Nombre/), 'Fondo de emergencia');
    await user.type(within(dialog).getByLabelText(/Importe objetivo/), '5000');
    await user.click(within(dialog).getByRole('button', { name: 'Crear meta' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const list = await screen.findByRole('list', { name: 'Metas activas' });
    expect(within(list).getByRole('heading', { name: /Fondo de emergencia/ })).toBeInTheDocument();
    expect(await db.goals.toArray()).toMatchObject([{ name: 'Fondo de emergencia', targetAmount: 500000, currency: 'PEN' }]);
  });

  it('registra un aporte con transferencia a la cuenta vinculada', async () => {
    const user = userEvent.setup();
    const savings = await createAccount({ name: 'Ahorros', type: 'savings', currency: 'PEN', color: '#2f6f4f' });
    const bank = await createAccount({ name: 'Banco', type: 'bank', currency: 'PEN', color: '#3566a8', openingBalance: 100000 });
    const goal = await createGoal({ name: 'Viaje', targetAmount: 200000, currency: 'PEN', accountId: savings.id, color: '#2f6f4f' });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Aportar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Aportar a «Viaje»' });
    await user.type(within(dialog).getByLabelText(/Importe/), '250');
    await user.click(within(dialog).getByLabelText(/Crear también la transferencia a «Ahorros»/));
    await user.click(within(dialog).getByRole('button', { name: 'Registrar aporte' }));
    expect(await within(dialog).findByText('Elige de qué cuenta sale el dinero.')).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText(/Cuenta de origen/), bank.id);
    await user.click(within(dialog).getByRole('button', { name: 'Registrar aporte' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const contributions = await db.goalContributions.where('goalId').equals(goal.id).toArray();
    expect(contributions).toMatchObject([{ amount: 25000, date: todayISO() }]);
    const transfers = await db.transactions.toArray();
    expect(transfers).toMatchObject([
      { type: 'transfer', accountId: bank.id, toAccountId: savings.id, amount: 25000, goalId: goal.id },
    ]);
    expect(await screen.findByRole('button', { name: 'Historial de aportes (1)' })).toBeInTheDocument();
  });

  it('muestra el historial y elimina un aporte tras confirmar', async () => {
    const user = userEvent.setup();
    const goal = await createGoal({ name: 'Viaje', targetAmount: 200000, currency: 'PEN', color: '#2f6f4f' });
    await addContribution({ goalId: goal.id, date: '2026-01-10', amount: 30000, note: 'Primer ahorro' });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Historial de aportes (1)' }));
    const history = await screen.findByRole('list', { name: 'Aportes de Viaje' });
    expect(within(history).getByText(/Primer ahorro/)).toBeInTheDocument();
    await user.click(within(history).getByRole('button', { name: /Eliminar aporte/ }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Eliminar aporte' }));
    await waitFor(async () => expect(await db.goalContributions.count()).toBe(0));
    expect(await screen.findByRole('button', { name: 'Historial de aportes (0)' })).toBeInTheDocument();
  });

  it('no deja retirar más de lo ahorrado', async () => {
    const user = userEvent.setup();
    const goal = await createGoal({ name: 'Viaje', targetAmount: 200000, currency: 'PEN', color: '#2f6f4f' });
    await addContribution({ goalId: goal.id, date: '2026-01-10', amount: 30000 });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Acciones de Viaje' }));
    await user.click(screen.getByRole('menuitem', { name: 'Registrar retiro' }));
    const dialog = await screen.findByRole('dialog', { name: 'Retirar de «Viaje»' });
    await user.type(within(dialog).getByLabelText(/Importe/), '500');
    await user.click(within(dialog).getByRole('button', { name: 'Registrar retiro' }));
    expect(await within(dialog).findByText(/No puedes retirar más de lo ahorrado/)).toBeInTheDocument();
    expect(await db.goalContributions.count()).toBe(1);
  });
});
