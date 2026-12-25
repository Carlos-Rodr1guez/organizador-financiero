import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { AppShell } from '@/app/AppShell';
import { OnboardingGate } from '@/app/OnboardingGate';
import { currentMonth } from '@/lib/dates';

/** Rutas de la app (HashRouter: en la barra se ven como `#/movimientos`). */
export const ROUTES = {
  inicio: '/',
  movimientos: '/movimientos',
  cuentas: '/cuentas',
  /** Patrón; para enlazar usa `accountPath(id)`. */
  cuentaDetalle: '/cuentas/:id',
  presupuestos: '/presupuestos',
  metas: '/metas',
  deudas: '/deudas',
  categorias: '/categorias',
  reportes: '/reportes',
  ajustes: '/ajustes',
  bienvenida: '/bienvenida',
} as const;

/** Ruta al detalle de una cuenta. */
export function accountPath(id: string): string {
  return `/cuentas/${encodeURIComponent(id)}`;
}

/**
 * Ruta a Presupuestos en un mes (`YYYY-MM`). El mes en curso es el que la
 * página abre por defecto, así que no lleva parámetro.
 */
export function budgetsPath(month: string): string {
  return month === currentMonth() ? ROUTES.presupuestos : `${ROUTES.presupuestos}?mes=${encodeURIComponent(month)}`;
}

/** Entradas de navegación principal, en orden. El armazón decide iconos y presentación. */
export const NAV_ITEMS: ReadonlyArray<{ to: string; label: string }> = [
  { to: ROUTES.inicio, label: 'Inicio' },
  { to: ROUTES.movimientos, label: 'Movimientos' },
  { to: ROUTES.cuentas, label: 'Cuentas' },
  { to: ROUTES.presupuestos, label: 'Presupuestos' },
  { to: ROUTES.metas, label: 'Metas' },
  { to: ROUTES.deudas, label: 'Deudas' },
  { to: ROUTES.reportes, label: 'Reportes' },
  { to: ROUTES.categorias, label: 'Categorías' },
  { to: ROUTES.ajustes, label: 'Ajustes' },
];

const InicioPage = lazy(() => import('@/pages/inicio'));
const MovimientosPage = lazy(() => import('@/pages/movimientos'));
const CuentasPage = lazy(() => import('@/pages/cuentas'));
const CuentaDetallePage = lazy(() => import('@/pages/cuentas/detalle'));
const PresupuestosPage = lazy(() => import('@/pages/presupuestos'));
const MetasPage = lazy(() => import('@/pages/metas'));
const DeudasPage = lazy(() => import('@/pages/deudas'));
const CategoriasPage = lazy(() => import('@/pages/categorias'));
const ReportesPage = lazy(() => import('@/pages/reportes'));
const AjustesPage = lazy(() => import('@/pages/ajustes'));
const BienvenidaPage = lazy(() => import('@/pages/bienvenida'));
const NoEncontradaPage = lazy(() => import('@/pages/NoEncontrada'));

function RouteFallback() {
  return (
    <p role="status" aria-live="polite">
      Cargando…
    </p>
  );
}

/**
 * Árbol de rutas. La bienvenida (primer uso) va FUERA del armazón y de la
 * puerta de primer uso; el resto, dentro de ambos.
 */
export function AppRoutes() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route path={ROUTES.bienvenida} element={<BienvenidaPage />} />
        <Route element={<OnboardingGate redirectTo={ROUTES.bienvenida} />}>
          <Route element={<AppShell />}>
            <Route path={ROUTES.inicio} element={<InicioPage />} />
            <Route path={ROUTES.movimientos} element={<MovimientosPage />} />
            <Route path={ROUTES.cuentas} element={<CuentasPage />} />
            <Route path={ROUTES.cuentaDetalle} element={<CuentaDetallePage />} />
            <Route path={ROUTES.presupuestos} element={<PresupuestosPage />} />
            <Route path={ROUTES.metas} element={<MetasPage />} />
            <Route path={ROUTES.deudas} element={<DeudasPage />} />
            <Route path={ROUTES.categorias} element={<CategoriasPage />} />
            <Route path={ROUTES.reportes} element={<ReportesPage />} />
            <Route path={ROUTES.ajustes} element={<AjustesPage />} />
            <Route path="*" element={<NoEncontradaPage />} />
          </Route>
        </Route>
      </Routes>
    </Suspense>
  );
}
