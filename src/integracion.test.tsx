/**
 * Pruebas de integración: la aplicación entera (`<App />`, con su enrutador,
 * armazón y páginas reales) sobre fake-indexeddb, manejada como lo haría una
 * persona: primer uso, cuentas, movimientos, presupuesto y copia de seguridad.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import App from '@/App';
import { db, resetDatabase } from '@/db/db';
import { currentMonth, todayISO } from '@/lib/dates';
import { listAccounts } from '@/services/accounts';
import { getSettings } from '@/services/settings';
import { listTransactions } from '@/services/transactions';

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

/** La cifra (`dd`) que acompaña a un rótulo de `Stat`. */
async function statValue(label: string): Promise<HTMLElement> {
  const term = await screen.findByText(label, { selector: 'dt' });
  const value = term.nextElementSibling;
  if (!(value instanceof HTMLElement)) throw new Error(`«${label}» no tiene cifra.`);
  return value;
}

async function goTo(user: UserEvent, label: string) {
  const links = screen.getAllByRole('link', { name: label });
  const link = links[0];
  if (!link) throw new Error(`No hay enlace «${label}».`);
  await user.click(link);
}

async function completeWelcome(user: UserEvent) {
  expect(await screen.findByRole('heading', { name: 'Te damos la bienvenida' })).toBeInTheDocument();
  await user.click(await screen.findByRole('button', { name: 'Continuar' }));
  await user.type(await screen.findByLabelText(/Nombre/), 'Banco');
  await user.type(screen.getByLabelText(/Saldo inicial/), '1000');
  await user.click(screen.getByRole('button', { name: 'Crear cuenta y continuar' }));
  await user.click(await screen.findByRole('button', { name: 'Empezar' }));
  expect(await screen.findByRole('heading', { level: 1, name: 'Inicio' })).toBeInTheDocument();
}

async function createSecondAccount(user: UserEvent) {
  await goTo(user, 'Cuentas');
  await user.click(await screen.findByRole('button', { name: 'Nueva cuenta' }));
  const dialog = await screen.findByRole('dialog', { name: 'Nueva cuenta' });
  await user.type(within(dialog).getByLabelText(/^Nombre/), 'Ahorros');
  await user.click(within(dialog).getByRole('button', { name: 'Crear cuenta' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Nueva cuenta' })).not.toBeInTheDocument());
  expect(await screen.findByText('Ahorros')).toBeInTheDocument();
}

interface NewMovement {
  type: 'Gasto' | 'Ingreso' | 'Transferencia';
  amount: string;
  from: string;
  to?: string;
  category?: string;
  note: string;
}

async function addMovement(user: UserEvent, movement: NewMovement) {
  // Con el libro vacío hay dos botones iguales (cabecera y estado vacío): sirve cualquiera.
  const [openButton] = await screen.findAllByRole('button', { name: 'Nuevo movimiento' });
  if (!openButton) throw new Error('No hay botón «Nuevo movimiento».');
  await user.click(openButton);
  // Mientras cargan cuentas y categorías el diálogo es otro: se espera al formulario.
  await screen.findByRole('button', { name: 'Guardar' });
  const dialog = screen.getByRole('dialog', { name: 'Nuevo movimiento' });
  const transfer = movement.type === 'Transferencia';
  if (movement.type !== 'Gasto') await user.click(within(dialog).getByRole('radio', { name: movement.type }));
  await user.type(within(dialog).getByLabelText(transfer ? /^Importe que sale/ : /^Importe/), movement.amount);
  await user.selectOptions(within(dialog).getByLabelText(transfer ? /^Desde la cuenta/ : /^Cuenta/), movement.from);
  if (movement.to !== undefined) {
    await user.selectOptions(within(dialog).getByLabelText(/^Hacia la cuenta/), movement.to);
  }
  if (movement.category !== undefined) {
    await user.selectOptions(within(dialog).getByLabelText(/^Categoría/), movement.category);
  }
  await user.type(within(dialog).getByLabelText(/^Nota/), movement.note);
  await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Nuevo movimiento' })).not.toBeInTheDocument());
  expect(await screen.findByText(movement.note)).toBeInTheDocument();
}

/** Primer uso + segunda cuenta + un ingreso, un gasto y una transferencia, todo por la interfaz. */
async function buildLedger(user: UserEvent) {
  await completeWelcome(user);
  await createSecondAccount(user);
  const accounts = await listAccounts();
  const bank = accounts.find((account) => account.name === 'Banco');
  const savings = accounts.find((account) => account.name === 'Ahorros');
  if (!bank || !savings) throw new Error('Faltan las cuentas creadas por la interfaz.');

  await goTo(user, 'Movimientos');
  await addMovement(user, { type: 'Ingreso', amount: '2500', from: bank.id, category: 'Sueldo', note: 'Sueldo del mes' });
  await addMovement(user, { type: 'Gasto', amount: '150.50', from: bank.id, category: 'Alimentación', note: 'Compra semanal' });
  await addMovement(user, { type: 'Transferencia', amount: '300', from: bank.id, to: savings.id, note: 'Al ahorro' });
  return { bank, savings };
}

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('No se pudo leer la copia.'));
    reader.readAsText(blob);
  });
}

async function snapshot() {
  const byId = <T extends { id: string }>(rows: T[]) => [...rows].sort((a, b) => a.id.localeCompare(b.id));
  return {
    accounts: byId(await db.accounts.toArray()),
    transactions: byId(await db.transactions.toArray()),
    categories: byId(await db.categories.toArray()),
    budgets: byId(await db.budgets.toArray()),
  };
}

// Cada prueba recorre media aplicación: necesita más margen que una prueba de página.
vi.setConfig({ testTimeout: 90_000 });

describe('integración de la aplicación', () => {
  beforeEach(async () => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    vi.restoreAllMocks();
    window.localStorage.clear();
    await resetDatabase();
    window.location.hash = '';
  });

  it('primer uso → cuentas → ingreso, gasto y transferencia → saldos, inicio y presupuesto con las cifras esperadas', async () => {
    const user = userEvent.setup();
    render(<App />);
    const { bank, savings } = await buildLedger(user);

    // Lo guardado: céntimos enteros, fecha local de hoy.
    const today = todayISO();
    const saved = await listTransactions({}, { order: 'date_asc' });
    expect(saved).toHaveLength(3);
    expect(saved.find((tx) => tx.note === 'Sueldo del mes')).toMatchObject({
      type: 'income',
      amount: 250000,
      accountId: bank.id,
      categoryId: 'default-income-sueldo',
      date: today,
    });
    expect(saved.find((tx) => tx.note === 'Compra semanal')).toMatchObject({
      type: 'expense',
      amount: 15050,
      accountId: bank.id,
      categoryId: 'default-expense-alimentacion',
    });
    expect(saved.find((tx) => tx.note === 'Al ahorro')).toMatchObject({
      type: 'transfer',
      amount: 30000,
      accountId: bank.id,
      toAccountId: savings.id,
    });
    expect((await getSettings()).onboardingDone).toBe(true);

    // Cuentas: Banco 1000 + 2500 − 150.50 − 300 = 3049.50 · Ahorros 300 · patrimonio 3349.50.
    await goTo(user, 'Cuentas');
    expect(await statValue('Patrimonio neto')).toHaveTextContent(/3,349\.50/);
    expect(await statValue('Activos')).toHaveTextContent(/3,349\.50/);
    expect(await statValue('Pasivos')).toHaveTextContent(/0\.00/);
    const bankRow = (await screen.findByText('Banco')).closest('li');
    const savingsRow = screen.getByText('Ahorros').closest('li');
    expect(bankRow).toHaveTextContent(/3,049\.50/);
    expect(savingsRow).toHaveTextContent(/300\.00/);

    // Inicio: la transferencia no cuenta como ingreso ni como gasto.
    await goTo(user, 'Inicio');
    expect(await statValue('Patrimonio neto')).toHaveTextContent(/3,349\.50/);
    expect(await statValue('Ingresos del mes')).toHaveTextContent(/2,500\.00/);
    expect(await statValue('Gastos del mes')).toHaveTextContent(/150\.50/);
    expect(await statValue('Ahorro del mes')).toHaveTextContent(/2,349\.50/);
    expect((await screen.findAllByText('Compra semanal')).length).toBeGreaterThan(0);

    // Presupuesto de Alimentación: 400 presupuestado, 150.50 gastado, 249.50 restante.
    await goTo(user, 'Presupuestos');
    await user.click(await screen.findByRole('button', { name: 'Crear presupuesto' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nuevo presupuesto' });
    await user.selectOptions(within(dialog).getByLabelText(/Categoría de gasto/), 'Alimentación');
    await user.type(within(dialog).getByLabelText(/Importe del mes/), '400');
    await user.click(within(dialog).getByRole('button', { name: 'Crear presupuesto' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const list = await screen.findByRole('list', { name: /^Presupuestos de / });
    const row = within(list).getByText('Alimentación').closest('li');
    expect(row).toHaveTextContent(/150\.50/);
    expect(row).toHaveTextContent(/400\.00/);
    expect(row).toHaveTextContent(/249\.50/);
    expect(await db.budgets.toArray()).toMatchObject([
      { categoryId: 'default-expense-alimentacion', month: currentMonth(), amount: 40000 },
    ]);

    // El enlace del presupuesto lleva al libro con los filtros que el libro entiende.
    const link = within(row as HTMLElement).getByRole('link');
    await user.click(link);
    expect(await screen.findByRole('heading', { level: 1, name: 'Movimientos' })).toBeInTheDocument();
    const totals = await screen.findByRole('region', { name: 'Totales del filtro' });
    expect(await within(totals).findByText('1 movimiento')).toBeInTheDocument();
    expect(screen.getByText('Compra semanal')).toBeInTheDocument();
    expect(screen.queryByText('Sueldo del mes')).not.toBeInTheDocument();
  });

  it('exportar una copia, borrar todo y restaurarla deja los mismos datos y las mismas cifras', async () => {
    let exported: Blob | null = null;
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: (blob: Blob) => {
        exported = blob;
        return 'blob:copia';
      },
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => undefined });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    const user = userEvent.setup();
    render(<App />);
    await buildLedger(user);
    await goTo(user, 'Presupuestos');
    await user.click(await screen.findByRole('button', { name: 'Crear presupuesto' }));
    const budgetDialog = await screen.findByRole('dialog', { name: 'Nuevo presupuesto' });
    await user.selectOptions(within(budgetDialog).getByLabelText(/Categoría de gasto/), 'Alimentación');
    await user.type(within(budgetDialog).getByLabelText(/Importe del mes/), '400');
    await user.click(within(budgetDialog).getByRole('button', { name: 'Crear presupuesto' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const before = await snapshot();
    expect(before.accounts).toHaveLength(2);
    expect(before.transactions).toHaveLength(3);
    expect(before.budgets).toHaveLength(1);

    // Exportar desde Ajustes.
    await goTo(user, 'Ajustes');
    await user.click(await screen.findByRole('button', { name: 'Exportar copia' }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    if (exported === null) throw new Error('No se generó el archivo de la copia.');
    const content = await readBlob(exported);
    await waitFor(async () => expect((await getSettings()).lastBackupAt).not.toBeNull());

    // Borrar todo: la app vuelve al primer uso, vacía.
    await user.click(screen.getByRole('button', { name: 'Borrar todos los datos…' }));
    const wipe = await screen.findByRole('alertdialog');
    await user.type(within(wipe).getByRole('textbox'), 'BORRAR');
    await user.click(within(wipe).getByRole('button', { name: 'Borrar todo' }));
    expect(await screen.findByRole('heading', { name: 'Te damos la bienvenida' })).toBeInTheDocument();
    expect(await db.accounts.count()).toBe(0);
    expect(await db.transactions.count()).toBe(0);
    expect(await db.budgets.count()).toBe(0);

    // Restaurar desde la bienvenida.
    await user.click(await screen.findByRole('button', { name: 'Restaurar una copia de seguridad' }));
    const restore = await screen.findByRole('dialog', { name: 'Restaurar una copia de seguridad' });
    const input = restore.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error('No hay selector de archivo en el diálogo.');
    await user.upload(input, new File([content], 'copia.json', { type: 'application/json' }));
    expect(await within(restore).findByRole('table', { name: 'Contenido de la copia' })).toBeInTheDocument();
    await user.click(within(restore).getByRole('button', { name: 'Restaurar copia' }));

    // Mismos registros, byte a byte, y las mismas cifras en pantalla.
    expect(await screen.findByRole('heading', { level: 1, name: 'Inicio' })).toBeInTheDocument();
    expect(await snapshot()).toEqual(before);
    expect((await getSettings()).onboardingDone).toBe(true);
    expect(await statValue('Patrimonio neto')).toHaveTextContent(/3,349\.50/);
    expect(await statValue('Ingresos del mes')).toHaveTextContent(/2,500\.00/);
    expect(await statValue('Gastos del mes')).toHaveTextContent(/150\.50/);

    await goTo(user, 'Presupuestos');
    const list = await screen.findByRole('list', { name: /^Presupuestos de / });
    expect(within(list).getByText('Alimentación').closest('li')).toHaveTextContent(/249\.50/);
  });
});
