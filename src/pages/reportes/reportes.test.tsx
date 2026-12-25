import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { resetDatabase } from '@/db/db';
import { createAccount } from '@/services/accounts';
import { setBudget } from '@/services/budgets';
import {
  comparePeriods,
  getCashFlow,
  getCategoryBreakdown,
  getMonthlySeries,
  getNetWorthSeries,
  getPeriodSummary,
} from '@/services/reports';
import { getBudgetMonthSummary } from '@/services/budgets';
import { createTransaction } from '@/services/transactions';
import { ToastProvider } from '@/ui';
import { buildReportCsv } from './exportCsv';
import ReportesPage from './index';

const FOOD = 'default-expense-alimentacion';
const RENT = 'default-expense-vivienda';
const SALARY = 'default-income-sueldo';
const CUSTOM = '/reportes?periodo=personalizado&desde=2026-01-01&hasta=2026-03-31';

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}

function renderPage(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <ToastProvider>
        <Routes>
          <Route path="/reportes" element={<ReportesPage />} />
          <Route path="*" element={<p>otra página</p>} />
        </Routes>
        <LocationProbe />
      </ToastProvider>
    </MemoryRouter>,
  );
}

async function seed() {
  const account = await createAccount({
    name: 'Cuenta corriente',
    type: 'bank',
    currency: 'PEN',
    color: '#2f6f4f',
    openingBalance: 100_000,
  });
  const base = { accountId: account.id };
  await createTransaction({ ...base, type: 'income', date: '2026-01-05', amount: 500_000, categoryId: SALARY });
  await createTransaction({ ...base, type: 'expense', date: '2026-01-10', amount: 120_000, categoryId: RENT });
  await createTransaction({ ...base, type: 'expense', date: '2026-02-03', amount: 45_050, categoryId: FOOD });
  await createTransaction({ ...base, type: 'expense', date: '2026-03-12', amount: 30_000 });
  await setBudget({ categoryId: FOOD, month: '2026-02', amount: 40_000 });
  return account;
}

describe('ReportesPage', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('sin cuentas muestra el estado vacío con la acción para crear', async () => {
    renderPage('/reportes');
    expect(await screen.findByRole('heading', { name: 'Aún no hay nada que analizar' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Crear una cuenta' })).toHaveAttribute('href', '/cuentas');
  });

  it('muestra las cifras de los servicios de informes', async () => {
    await seed();
    renderPage(CUSTOM);

    const group = await screen.findByLabelText('Resumen del periodo');
    // Ingresos 5 000,00 − gastos 1 950,50 = neto 3 049,50 (lo calcula getPeriodSummary).
    expect(await within(group).findByText('S/ 5,000.00')).toBeInTheDocument();
    expect(within(group).getByText('S/ 1,950.50')).toBeInTheDocument();
    expect(within(group).getAllByText('+S/ 3,049.50').length).toBeGreaterThan(0);
    // Mayor gasto: el alquiler de 1 200,00 (lo elige useLargestExpense entre los gastos del servicio).
    expect(await within(group).findByText('S/ 1,200.00')).toBeInTheDocument();
    // Promedio diario: 1 950,50 ÷ 90 días = 21,67 (getPeriodSummary).
    expect(within(group).getByText('S/ 21.67')).toBeInTheDocument();

    for (const title of [
      'Resumen',
      'Ingresos y gastos por mes',
      'Gasto por categoría',
      'Evolución del patrimonio neto',
      'Flujo de caja acumulado',
      'Comparación de periodos',
      'Cumplimiento de presupuestos por mes',
    ]) {
      expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    }

    // Presupuesto de febrero excedido (450,50 gastado de 400,00).
    expect(await screen.findByText('1 de 1 excedidas')).toBeInTheDocument();
  });

  it('cada categoría enlaza a /movimientos con el filtro del periodo', async () => {
    const account = await seed();
    renderPage(`${CUSTOM}&cuentas=${account.id}`);
    const list = await screen.findByRole('list', { name: /Gasto por categoría/ });
    const links = within(list).getAllByRole('link');
    expect(links).toHaveLength(3);
    const hrefs = links.map((link) => link.getAttribute('href') ?? '');
    expect(hrefs[0]).toContain('desde=2026-01-01');
    expect(hrefs[0]).toContain('hasta=2026-03-31');
    expect(hrefs[0]).toContain('tipos=gasto');
    expect(hrefs[0]).toContain(`cuentas=${account.id}`);
    expect(hrefs[0]).toContain(`categorias=${RENT}`);
    expect(hrefs.some((href) => href.includes('categorias=sin-categoria'))).toBe(true);
  });

  it('los filtros se reflejan en la URL', async () => {
    await seed();
    const user = userEvent.setup();
    renderPage('/reportes');

    await user.selectOptions(await screen.findByLabelText('Periodo'), 'este-ano');
    expect(screen.getByTestId('location')).toHaveTextContent('/reportes?periodo=este-ano');

    await user.click(screen.getByRole('button', { name: 'Todas las categorías' }));
    await user.click(await screen.findByRole('checkbox', { name: /Sin categoría/ }));
    expect(screen.getByTestId('location')).toHaveTextContent('sin_categoria=1');
    await user.click(screen.getByRole('button', { name: 'Listo' }));
    expect(screen.getByRole('button', { name: '1 categoría' })).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Año pasado' }));
    expect(screen.getByTestId('location')).toHaveTextContent('comparar=ano');

    await user.click(screen.getByRole('button', { name: 'Quitar filtros' }));
    expect(screen.getByTestId('location')).not.toHaveTextContent('sin_categoria');
  });

  it('un periodo personalizado invertido no consulta y pide corregirlo', async () => {
    await seed();
    renderPage('/reportes?periodo=personalizado&desde=2026-03-10&hasta=2026-03-01');
    expect(await screen.findByRole('heading', { name: 'Elige un periodo válido' })).toBeInTheDocument();
    expect(screen.getAllByText('La fecha final no puede ser anterior a la inicial.').length).toBeGreaterThan(0);
  });
});

describe('buildReportCsv', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('vuelca las cifras de los servicios con importes planos', async () => {
    await seed();
    const range = { from: '2026-01-01', to: '2026-03-31' };
    const previousRange = { from: '2025-10-01', to: '2025-12-31' };
    const filters = { range };
    const csv = buildReportCsv({
      locale: 'es-PE',
      range,
      previousRange,
      accountsLabel: 'Todas',
      categoriesLabel: 'Todas',
      summary: await getPeriodSummary(filters),
      largest: null,
      monthly: await getMonthlySeries(filters),
      breakdown: await getCategoryBreakdown(filters, 'expense'),
      netWorth: await getNetWorthSeries(filters, 'month'),
      cashFlow: await getCashFlow(filters, 'month'),
      comparison: await comparePeriods(range, previousRange),
      budgets: [await getBudgetMonthSummary('2026-02')],
    });
    const lines = csv.split('\r\n');

    expect(lines[0]).toBe('Reporte financiero');
    expect(lines).toContain('Ingresos,5000.00');
    expect(lines).toContain('Gastos,1950.50');
    expect(lines).toContain('Neto,3049.50');
    expect(lines).toContain('2026-01,5000.00,1200.00,3800.00');
    expect(lines).toContain('2026-02,0.00,450.50,-450.50');
    expect(lines).toContain('Total,1950.50');
    // Patrimonio: saldo inicial 1 000,00 + neto acumulado.
    expect(lines).toContain('2026-03-31,4049.50,0.00,4049.50');
    expect(lines.some((row) => row.startsWith('2026-02,Alimentación,400.00,450.50,-50.50,'))).toBe(true);
    expect(lines.some((row) => row.endsWith(',Sí'))).toBe(true);
    for (const title of [
      'Resumen',
      'Ingresos y gastos por mes',
      'Gasto por categoría',
      'Evolución del patrimonio neto',
      'Flujo de caja acumulado',
      'Cumplimiento de presupuestos',
    ]) {
      expect(lines).toContain(title);
    }
  });
});
