import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { resetDatabase } from '@/db/db';
import { PALETTE } from '@/domain/constants';
import { createAccount, listAccounts } from '@/services/accounts';
import { createBackupFile } from '@/services/backup';
import { completeOnboarding, getSettings } from '@/services/settings';
import { listTransactions } from '@/services/transactions';
import { ToastProvider } from '@/ui';
import AjustesPage from './index';

function renderSettings() {
  return render(
    <MemoryRouter initialEntries={['/ajustes']}>
      <ToastProvider>
        <Routes>
          <Route path="/ajustes" element={<AjustesPage />} />
          <Route path="/bienvenida" element={<p>Pantalla de bienvenida</p>} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  );
}

function fileInput(): HTMLInputElement {
  const input = document.body.querySelector<HTMLInputElement>('[role="dialog"] input[type="file"]');
  if (!input) throw new Error('No hay selector de archivo en el diálogo.');
  return input;
}

async function seedAccount(name = 'Banco') {
  return createAccount({ name, type: 'bank', currency: 'PEN', color: PALETTE[0] ?? '#2f6f4f' });
}

describe('Ajustes', () => {
  beforeEach(async () => {
    await resetDatabase();
    await completeOnboarding();
    vi.restoreAllMocks();
  });

  it('muestra todas las secciones', async () => {
    renderSettings();
    for (const name of [
      'Apariencia',
      'Moneda',
      'Copias de seguridad',
      'Importar movimientos',
      'Exportar movimientos',
      'Almacenamiento',
      'Aplicación',
      'Zona de peligro',
    ]) {
      expect(await screen.findByRole('heading', { name, level: 2 })).toBeInTheDocument();
    }
  });

  it('guarda el tema elegido', async () => {
    const user = userEvent.setup();
    renderSettings();
    await user.click(await screen.findByRole('radio', { name: 'Oscuro' }));
    await waitFor(async () => expect((await getSettings()).theme).toBe('dark'));
  });

  it('avisa del tipo de cambio que falta y lo guarda normalizado', async () => {
    await createAccount({ name: 'Dólares', type: 'savings', currency: 'USD', color: PALETTE[1] ?? '#3d8b8b' });
    const user = userEvent.setup();
    renderSettings();

    expect(await screen.findByText(/Falta el tipo de cambio de USD/)).toBeInTheDocument();
    const rates = screen.getByRole('list', { name: 'Tipos de cambio' });
    await user.type(within(rates).getByRole('textbox'), '3,750');
    await user.click(within(rates).getByRole('button', { name: 'Guardar' }));

    await waitFor(async () => expect((await getSettings()).exchangeRates).toEqual({ USD: '3.75' }));
    await waitFor(() => expect(screen.queryByText(/Falta el tipo de cambio/)).not.toBeInTheDocument());
  });

  it('exporta una copia y registra la fecha', async () => {
    const createObjectURL = vi.fn(() => 'blob:prueba');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const user = userEvent.setup();
    renderSettings();

    expect(await screen.findByText('Nunca')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Exportar copia' }));

    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    await waitFor(async () => expect((await getSettings()).lastBackupAt).not.toBeNull());
  });

  it('si la descarga falla no da la copia por hecha', async () => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => {
        throw new Error('descargas bloqueadas');
      }),
    });
    const user = userEvent.setup();
    renderSettings();

    expect(await screen.findByText('Nunca')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Exportar copia' }));

    expect(await screen.findByText('No se pudo exportar la copia de seguridad.')).toBeInTheDocument();
    expect((await getSettings()).lastBackupAt).toBeNull();
    expect(screen.getByText('Nunca')).toBeInTheDocument();
  });

  it('no exporta cifrado si las contraseñas no coinciden', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const user = userEvent.setup();
    renderSettings();

    await user.click(await screen.findByRole('checkbox', { name: /Cifrar con contraseña/ }));
    await user.type(screen.getByLabelText(/^Contraseña/), 'una-clave-larga');
    await user.type(screen.getByLabelText(/Repite la contraseña/), 'otra-clave-larga');
    await user.click(screen.getByRole('button', { name: 'Exportar copia cifrada' }));

    expect(await screen.findByText('Las dos contraseñas no coinciden.')).toBeInTheDocument();
    expect(click).not.toHaveBeenCalled();
    expect((await getSettings()).lastBackupAt).toBeNull();
  });

  it('restaura una copia en modo reemplazar tras la vista previa y la confirmación', async () => {
    await seedAccount('Cuenta de la copia');
    const backup = await createBackupFile();
    await resetDatabase();
    await completeOnboarding();
    await seedAccount('Cuenta actual');

    const user = userEvent.setup();
    renderSettings();
    await user.click(await screen.findByRole('button', { name: 'Restaurar desde un archivo…' }));
    await user.upload(fileInput(), new File([backup.content], backup.filename, { type: 'application/json' }));

    const dialog = await screen.findByRole('dialog', { name: 'Restaurar una copia de seguridad' });
    expect(await within(dialog).findByRole('table', { name: 'Contenido de la copia' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));
    expect((await listAccounts()).map((account) => account.name)).toEqual(['Cuenta actual']);
    await user.click(await within(dialog).findByRole('button', { name: 'Reemplazar mis datos' }));

    await waitFor(async () =>
      expect((await listAccounts()).map((account) => account.name)).toEqual(['Cuenta de la copia']),
    );
  });

  it('rechaza un archivo que no es una copia de la aplicación', async () => {
    const user = userEvent.setup();
    renderSettings();
    await user.click(await screen.findByRole('button', { name: 'Restaurar desde un archivo…' }));
    await user.upload(fileInput(), new File(['{"hola":1}'], 'otro.json', { type: 'application/json' }));

    expect(await screen.findByText(/no es una copia de seguridad de esta aplicación/)).toBeInTheDocument();
  });

  it('importa un CSV mostrando antes los errores por fila', async () => {
    const account = await seedAccount();
    const csv = ['Fecha,Importe,Descripción', '05/03/2026,-25.50,Café', '06/03/2026,1000,Sueldo', 'ayer,12,Fila mala'].join('\n');
    const user = userEvent.setup();
    renderSettings();

    await user.click(await screen.findByRole('button', { name: 'Importar desde un CSV…' }));
    await user.upload(fileInput(), new File([csv], 'extracto.csv', { type: 'text/csv' }));
    const dialog = await screen.findByRole('dialog', { name: 'Importar movimientos desde CSV' });
    expect(await within(dialog).findByText(/3 filas · 3 columnas · separador: coma/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Ver vista previa' }));

    expect(await within(dialog).findByText(/No se entiende la fecha «ayer»/)).toBeInTheDocument();
    expect(await listTransactions()).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Importar 2 movimientos' }));

    await waitFor(async () => expect(await listTransactions({ accountIds: [account.id] })).toHaveLength(2));
    const imported = await listTransactions({ accountIds: [account.id] }, { order: 'date_asc' });
    expect(imported.map((tx) => [tx.date, tx.type, tx.amount, tx.note])).toEqual([
      ['2026-03-05', 'expense', 2550, 'Café'],
      ['2026-03-06', 'income', 100000, 'Sueldo'],
    ]);
  });

  it('borra todos los datos solo tras escribir la palabra de confirmación', async () => {
    await seedAccount();
    const user = userEvent.setup();
    renderSettings();

    await user.click(await screen.findByRole('button', { name: 'Borrar todos los datos…' }));
    const dialog = await screen.findByRole('alertdialog');
    const confirm = within(dialog).getByRole('button', { name: 'Borrar todo' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByRole('textbox'), 'BORRAR');
    expect(confirm).toBeEnabled();
    await user.click(confirm);

    expect(await screen.findByText('Pantalla de bienvenida')).toBeInTheDocument();
    expect(await listAccounts()).toHaveLength(0);
    expect((await getSettings()).onboardingDone).toBe(false);
  });
});
