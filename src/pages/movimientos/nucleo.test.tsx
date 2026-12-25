import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '@/App';
import { db, resetDatabase } from '@/db/db';
import { SETTINGS_ID } from '@/domain/types';
import { addDays, currentMonth, todayISO } from '@/lib/dates';
import { budgetsPath } from '@/routes';
import { createAccount } from '@/services/accounts';
import { createDebt } from '@/services/debts';
import { createRecurringRule } from '@/services/recurring';
import { createTransaction, createTransfer, listTransactions } from '@/services/transactions';
import { ledgerPath, parseQuery, toFilters, writeQuery, EMPTY_QUERY } from './filters';

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

async function seed() {
  const bank = await createAccount({ name: 'Cuenta sueldo', type: 'bank', currency: 'PEN', openingBalance: 100000, color: '#2f6f4f' });
  const card = await createAccount({
    name: 'Visa',
    type: 'credit_card',
    currency: 'PEN',
    creditLimit: 500000,
    closingDay: 10,
    dueDay: 25,
    color: '#c2504a',
  });
  const today = todayISO();
  await createTransaction({ type: 'income', date: today, amount: 250000, accountId: bank.id, categoryId: 'default-income-sueldo', note: 'Sueldo de prueba' });
  await createTransaction({ type: 'expense', date: today, amount: 4550, accountId: card.id, categoryId: 'default-expense-alimentacion', note: 'Almuerzo', tags: ['trabajo'] });
  await createTransfer({ date: addDays(today, -1), amount: 2000, fromAccountId: bank.id, toAccountId: card.id });
  return { bank, card, today };
}

describe('filtros del libro en la URL', () => {
  it('ida y vuelta conserva los filtros', () => {
    const query = {
      ...EMPTY_QUERY,
      period: 'custom' as const,
      from: '2026-01-01',
      to: '2026-01-31',
      accountIds: ['a', 'b'],
      categoryIds: ['c'],
      uncategorized: true,
      types: ['expense' as const, 'transfer' as const],
      text: 'café, pan',
      tags: ['viaje'],
    };
    const params = writeQuery(new URLSearchParams('nuevo=1'), query);
    expect(params.get('nuevo')).toBe('1');
    expect(parseQuery(params)).toEqual(query);
  });

  it('sin parámetros usa el mes en curso y un rango invertido se ordena', () => {
    expect(parseQuery(new URLSearchParams())).toEqual(EMPTY_QUERY);
    expect(toFilters(EMPTY_QUERY, '2026-03-15')).toEqual({ from: '2026-03-01', to: '2026-03-31' });
    expect(toFilters({ ...EMPTY_QUERY, period: 'custom', from: '2026-02-10', to: '2026-02-01' }, '2026-03-15')).toEqual({
      from: '2026-02-01',
      to: '2026-02-10',
    });
    expect(toFilters({ ...EMPTY_QUERY, period: 'all' }, '2026-03-15')).toEqual({});
    expect(ledgerPath()).toBe('/movimientos');
    expect(ledgerPath({ period: 'all', accountIds: ['x'] })).toBe('/movimientos?periodo=todo&cuentas=x');
  });
});

describe('páginas núcleo', () => {
  beforeEach(async () => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    await resetDatabase();
    await db.settings.update(SETTINGS_ID, { onboardingDone: true });
    window.location.hash = '';
  });

  it('el libro agrupa por día y muestra los totales del filtro', async () => {
    await seed();
    window.location.hash = '#/movimientos';
    render(<App />);
    expect(await screen.findByText('Almuerzo')).toBeInTheDocument();
    expect(screen.getByText('Sueldo de prueba')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: /^Hoy/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: /^Ayer/ })).toBeInTheDocument();
    const totals = screen.getByRole('region', { name: 'Totales del filtro' });
    expect(within(totals).getByText(/2,500\.00/)).toBeInTheDocument();
    expect(within(totals).getByText(/45\.50/)).toBeInTheDocument();
    expect(within(totals).getByText('3 movimientos')).toBeInTheDocument();
  });

  it('?nuevo=1 abre el formulario y guarda un gasto', async () => {
    const { bank } = await seed();
    const user = userEvent.setup();
    window.location.hash = '#/movimientos?nuevo=1';
    render(<App />);
    await screen.findByRole('button', { name: 'Guardar' });
    const dialog = screen.getByRole('dialog', { name: 'Nuevo movimiento' });
    await user.type(within(dialog).getByLabelText(/^Importe/), '12.30');
    await user.selectOptions(within(dialog).getByLabelText(/^Cuenta/), bank.id);
    await user.type(within(dialog).getByLabelText(/^Nota/), 'Taxi de prueba');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Nuevo movimiento' })).not.toBeInTheDocument());
    const saved = (await listTransactions()).find((tx) => tx.note === 'Taxi de prueba');
    expect(saved).toMatchObject({ type: 'expense', amount: 1230, accountId: bank.id });
    expect(window.location.hash).not.toContain('nuevo');
    expect(await screen.findByText('Taxi de prueba')).toBeInTheDocument();
  });

  it('el formulario valida antes de guardar', async () => {
    await seed();
    const user = userEvent.setup();
    window.location.hash = '#/movimientos?nuevo=1';
    render(<App />);
    await screen.findByRole('button', { name: 'Guardar' });
    const dialog = screen.getByRole('dialog', { name: 'Nuevo movimiento' });
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await within(dialog).findByText('Escribe el importe.')).toBeInTheDocument();
    expect(await listTransactions()).toHaveLength(3);
  });

  it('?pendientes=1 lista los recurrentes vencidos y permite registrarlos', async () => {
    const { bank, today } = await seed();
    await createRecurringRule({
      template: { type: 'expense', amount: 9900, accountId: bank.id, note: 'Internet de prueba' },
      frequency: 'monthly',
      startDate: addDays(today, -3),
    });
    const user = userEvent.setup();
    window.location.hash = '#/movimientos?pendientes=1';
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Pendientes de registrar' })).toBeInTheDocument();
    const register = await screen.findByRole('button', { name: /^Registrar Internet de prueba/ });
    await user.click(register);
    await waitFor(async () => {
      const created = (await listTransactions()).filter((tx) => tx.note === 'Internet de prueba');
      expect(created).toHaveLength(1);
      expect(created[0]?.recurringId).toBeDefined();
    });
    expect(await screen.findByText('Todo al día')).toBeInTheDocument();
  });

  it('la lista de cuentas muestra saldos derivados y el patrimonio', async () => {
    await seed();
    window.location.hash = '#/cuentas';
    render(<App />);
    expect(await screen.findByText('Cuenta sueldo')).toBeInTheDocument();
    // 1000 + 2500 − 20 = 3480 en el banco; tarjeta −45.50 + 20 = −25.50; neto 3454.50
    expect(screen.getAllByText(/3,480\.00/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/25\.50/).length).toBeGreaterThan(0);
    expect(screen.getByText(/3,454\.50/)).toBeInTheDocument();
  });

  it('el detalle de una tarjeta muestra deuda, crédito disponible y la acción de pago', async () => {
    const { card } = await seed();
    window.location.hash = `#/cuentas/${card.id}`;
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Visa' })).toBeInTheDocument();
    expect(await screen.findByText('Deuda actual')).toBeInTheDocument();
    expect(screen.getByText('Crédito disponible')).toBeInTheDocument();
    expect(screen.getByText(/4,974\.50/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pagar tarjeta' })).toBeInTheDocument();
    expect(screen.getByText('Almuerzo')).toBeInTheDocument();
  });

  it('el inicio sin cuentas invita a crear la primera, y con datos calcula el mes', async () => {
    window.location.hash = '#/';
    const first = render(<App />);
    expect(await screen.findByText('Empieza por crear una cuenta')).toBeInTheDocument();
    first.unmount();

    await seed();
    render(<App />);
    expect(await screen.findByText('Ingresos del mes')).toBeInTheDocument();
    expect(await screen.findByText('Patrimonio neto')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Próximos vencimientos' })).toBeInTheDocument();
    expect(await screen.findByText('Pago de Visa')).toBeInTheDocument();
    expect((await screen.findAllByText('Almuerzo')).length).toBeGreaterThan(0);
  });

  it('Inicio y Cuentas dan el mismo patrimonio: a hoy, con las deudas y sin lo futuro', async () => {
    const { bank, today } = await seed();
    // Un gasto con fecha futura (aún no ha ocurrido) y un préstamo recibido de 1 000,00.
    await createTransaction({ type: 'expense', date: addDays(today, 10), amount: 50000, accountId: bank.id, note: 'Gasto futuro' });
    await createDebt(
      { name: 'Préstamo', direction: 'i_owe', counterparty: 'Banco', principal: 100000, currency: 'PEN', startDate: today },
      { recordInitialMovement: { accountId: bank.id } },
    );
    // Cuentas 3454.50 + 1000 recibidos − 1000 que debo = 3454.50; el gasto futuro no cuenta.
    window.location.hash = '#/';
    const home = render(<App />);
    const homeLabel = await screen.findByText('Patrimonio neto', { selector: 'dt' });
    expect(homeLabel.nextElementSibling).toHaveTextContent(/3,454\.50/);
    expect(homeLabel.nextElementSibling).toHaveTextContent(/debes.*1,000\.00/);
    expect(await screen.findByText('Ingresos del mes', { selector: 'dt' }).then((dt) => dt.nextElementSibling)).toHaveTextContent(
      /2,500\.00/,
    );
    home.unmount();

    window.location.hash = '#/cuentas';
    render(<App />);
    const label = await screen.findByText('Patrimonio neto', { selector: 'dt' });
    expect(label.nextElementSibling).toHaveTextContent(/3,454\.50/);
    const liabilities = screen.getByText('Pasivos', { selector: 'dt' });
    expect(liabilities.nextElementSibling).toHaveTextContent(/1,025\.50/);
    expect(liabilities.nextElementSibling).toHaveTextContent(/deudas.*1,000\.00/);
    expect(await screen.findByText(/Hay 1 movimiento con fecha futura/)).toBeInTheDocument();
  });

  it('un movimiento abierto desde Inicio se puede eliminar desde su formulario', async () => {
    await seed();
    window.location.hash = '#/';
    const user = userEvent.setup();
    render(<App />);
    const recent = await screen.findByRole('list', { name: 'Últimos movimientos' });
    await user.click(await within(recent).findByText('Almuerzo'));
    await screen.findByRole('dialog', { name: 'Editar movimiento' });
    // Mientras cargan los datos el diálogo es otro: el botón se busca en el definitivo.
    await user.click(await screen.findByRole('button', { name: 'Eliminar movimiento' }));
    const confirm = await screen.findByRole('alertdialog', { name: '¿Eliminar este movimiento?' });
    await user.click(within(confirm).getByRole('button', { name: 'Eliminar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect((await listTransactions()).map((tx) => tx.note)).not.toContain('Almuerzo');
  });

  it('una ruta desconocida usa la página estándar, sin un segundo <main>', async () => {
    window.location.hash = '#/no-existe';
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Página no encontrada' })).toBeInTheDocument();
    expect(document.querySelectorAll('main')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Volver al inicio' })).toHaveAttribute('href', '#/');
  });
});

describe('enlace a presupuestos', () => {
  it('lleva el mes solo cuando no es el actual', () => {
    expect(budgetsPath(currentMonth())).toBe('/presupuestos');
    expect(budgetsPath('2020-02')).toBe('/presupuestos?mes=2020-02');
  });
});
