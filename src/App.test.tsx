import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from './App';
import { db, resetDatabase } from '@/db/db';
import { SETTINGS_ID } from '@/domain/types';

describe('App', () => {
  beforeEach(async () => {
    await resetDatabase();
    window.location.hash = '';
  });

  it('en el primer uso redirige a la bienvenida', async () => {
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Te damos la bienvenida' })).toBeInTheDocument();
    expect(window.location.hash).toBe('#/bienvenida');
  });

  it('con el primer uso completado muestra la ruta pedida', async () => {
    await db.settings.update(SETTINGS_ID, { onboardingDone: true });
    window.location.hash = '#/movimientos';
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Movimientos' })).toBeInTheDocument();
  });

  it('una ruta desconocida muestra la página de no encontrada', async () => {
    await db.settings.update(SETTINGS_ID, { onboardingDone: true });
    window.location.hash = '#/no-existe';
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Página no encontrada' })).toBeInTheDocument();
  });
});
