import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { resetDatabase } from '@/db/db';
import { listAccounts } from '@/services/accounts';
import { getSettings } from '@/services/settings';
import BienvenidaPage from './index';

function renderWelcome() {
  return render(
    <MemoryRouter initialEntries={['/bienvenida']}>
      <Routes>
        <Route path="/bienvenida" element={<BienvenidaPage />} />
        <Route path="/" element={<p>Pantalla de inicio</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('Bienvenida', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('completa los tres pasos: moneda, primera cuenta y aviso de datos locales', async () => {
    const user = userEvent.setup();
    renderWelcome();

    expect(await screen.findByRole('heading', { name: 'Te damos la bienvenida' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Moneda y formato' })).toBeInTheDocument();
    await user.selectOptions(await screen.findByLabelText(/Moneda base/), 'USD');
    await user.click(screen.getByRole('button', { name: 'Continuar' }));

    expect(await screen.findByRole('heading', { name: 'Tu primera cuenta' })).toBeInTheDocument();
    await user.type(await screen.findByLabelText(/Nombre/), 'Efectivo');
    await user.type(screen.getByLabelText(/Saldo inicial/), '150,50');
    await user.click(screen.getByRole('button', { name: 'Crear cuenta y continuar' }));

    expect(await screen.findByRole('heading', { name: 'Tus datos, en este dispositivo' })).toBeInTheDocument();
    expect((await getSettings()).onboardingDone).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Empezar' }));

    expect(await screen.findByText('Pantalla de inicio')).toBeInTheDocument();
    const settings = await getSettings();
    expect(settings.onboardingDone).toBe(true);
    expect(settings.baseCurrency).toBe('USD');
    const accounts = await listAccounts();
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ name: 'Efectivo', currency: 'USD', openingBalance: 15050 });
  });

  it('no crea la cuenta sin nombre y lo explica', async () => {
    const user = userEvent.setup();
    renderWelcome();

    await user.click(await screen.findByRole('button', { name: 'Continuar' }));
    await user.click(await screen.findByRole('button', { name: 'Crear cuenta y continuar' }));

    expect(await screen.findByText('Ponle un nombre a la cuenta.')).toBeInTheDocument();
    expect(await listAccounts()).toHaveLength(0);
  });

  it('ofrece restaurar una copia de seguridad como alternativa', async () => {
    const user = userEvent.setup();
    renderWelcome();

    await user.click(await screen.findByRole('button', { name: 'Restaurar una copia de seguridad' }));
    expect(await screen.findByRole('dialog', { name: 'Restaurar una copia de seguridad' })).toBeInTheDocument();
  });
});
