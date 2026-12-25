import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { db, resetDatabase } from '@/db/db';
import { addDays, todayISO } from '@/lib/dates';
import { createAccount, getAccountBalance } from '@/services/accounts';
import { createTransaction } from '@/services/transactions';
import { ToastProvider } from '@/ui';
import { AccountDialogs } from './AccountDialogs';

function plain(text: string | null | undefined): string {
  return (text ?? '').replace(/[\u00a0\u202f]/g, ' ');
}

describe('Ajustar saldo', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('compara con el saldo a la fecha del ajuste, sin los movimientos futuros', async () => {
    const user = userEvent.setup();
    const account = await createAccount({ name: 'Banco', type: 'bank', currency: 'PEN', color: '#3566a8', openingBalance: 100_000 });
    // Un gasto ya anotado con fecha futura: aún no ha salido del saldo real.
    await createTransaction({ type: 'expense', date: addDays(todayISO(), 11), amount: 20_000, accountId: account.id });
    expect(await getAccountBalance(account.id)).toBe(80_000);

    render(
      <MemoryRouter>
        <ToastProvider>
          <AccountDialogs action={{ kind: 'adjust', account }} onClose={() => undefined} />
        </ToastProvider>
      </MemoryRouter>,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Ajustar saldo de Banco' });
    const line = (await within(dialog).findByText(/^Saldo calculado al /)).closest('p');
    expect(plain(line?.textContent)).toContain('1,000.00');

    // El saldo real de hoy coincide con el calculado a hoy: no hay nada que ajustar.
    await user.type(within(dialog).getByLabelText(/Saldo real/), '1000');
    await user.click(within(dialog).getByRole('button', { name: 'Crear ajuste' }));
    expect(await within(dialog).findByText(/El saldo ya coincide/)).toBeInTheDocument();
    expect(await db.transactions.count()).toBe(1);

    // Con 900,00 reales el ajuste es un GASTO de 100,00 (no un ingreso de 100,00 contra los 800,00 totales).
    await user.clear(within(dialog).getByLabelText(/Saldo real/));
    await user.type(within(dialog).getByLabelText(/Saldo real/), '900');
    await user.click(within(dialog).getByRole('button', { name: 'Crear ajuste' }));
    await waitFor(async () => expect(await db.transactions.count()).toBe(2));
    const adjustment = (await db.transactions.toArray()).find((tx) => tx.tags.includes('ajuste'));
    expect(adjustment).toMatchObject({ type: 'expense', amount: 10_000, date: todayISO() });
    expect(await getAccountBalance(account.id, todayISO())).toBe(90_000);
  });
});
