import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  ArrowLeftRight,
  CalendarClock,
  ChartColumn,
  ChartPie,
  Ellipsis,
  HandCoins,
  House,
  Plus,
  Settings as SettingsIcon,
  Tag,
  Tags,
  Target,
  Wallet,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { useDueRecurring, useSettings } from '@/hooks/queries';
import { NAV_ITEMS, ROUTES } from '@/routes';
import {
  cx,
  ErrorBoundary,
  FormatProvider,
  LinkButton,
  LoadingBlock,
  Sheet,
  ToastProvider,
} from '@/ui';
import { useApplyTheme } from './useApplyTheme';
import { useMediaQuery } from './useMediaQuery';
import { useOnlineStatus } from './useOnlineStatus';
import './AppShell.css';

interface AppShellProps {
  /** Contenido explícito; si se omite se renderiza la ruta hija (`<Outlet />`). */
  children?: ReactNode;
}

interface NavEntry {
  to: string;
  label: string;
  icon: LucideIcon;
}

/**
 * Los avisos del service worker se cargan aparte y solo si el navegador admite
 * service workers. El registro NO depende de este trozo: lo hace `main.tsx` al
 * arrancar (`src/pwa/register.ts`).
 */
const PwaNotices = lazy(() =>
  import('./PwaNotices').then((module) => ({ default: module.PwaNotices })),
);
const SERVICE_WORKER_SUPPORTED = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;

const APP_NAME = 'Organizador financiero';
const NEW_TRANSACTION_PATH = '/movimientos?nuevo=1';
const DUE_RECURRING_PATH = '/movimientos?pendientes=1';

function iconFor(to: string): LucideIcon {
  switch (to) {
    case ROUTES.inicio:
      return House;
    case ROUTES.movimientos:
      return ArrowLeftRight;
    case ROUTES.cuentas:
      return Wallet;
    case ROUTES.presupuestos:
      return ChartPie;
    case ROUTES.metas:
      return Target;
    case ROUTES.deudas:
      return HandCoins;
    case ROUTES.reportes:
      return ChartColumn;
    case ROUTES.categorias:
      return Tags;
    case ROUTES.ajustes:
      return SettingsIcon;
    default:
      return Tag;
  }
}

/** Entradas de navegación: las cuatro principales y el resto (menú «Más» en móvil). */
function buildNav(): { primary: NavEntry[]; secondary: NavEntry[] } {
  const primaryPaths: string[] = [
    ROUTES.inicio,
    ROUTES.movimientos,
    ROUTES.cuentas,
    ROUTES.presupuestos,
  ];
  const entries = NAV_ITEMS.map((item) => ({ ...item, icon: iconFor(item.to) }));
  return {
    primary: entries.filter((entry) => primaryPaths.includes(entry.to)),
    secondary: entries.filter((entry) => !primaryPaths.includes(entry.to)),
  };
}

function isActivePath(pathname: string, to: string): boolean {
  return to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`);
}

function OfflineIndicator() {
  const online = useOnlineStatus();
  return (
    <span className="app-offline" role="status">
      {!online && (
        <span
          className="app-offline__chip"
          title="No hay conexión a internet. La aplicación funciona igual: tus datos están en este dispositivo."
        >
          <WifiOff aria-hidden="true" />
          Sin conexión
        </span>
      )}
    </span>
  );
}

/** Aviso de movimientos recurrentes vencidos sin registrar. */
function DueRecurringNotice() {
  const due = useDueRecurring();
  const location = useLocation();
  if (!due || due.length === 0) return null;
  const reviewing =
    location.pathname === ROUTES.movimientos &&
    new URLSearchParams(location.search).has('pendientes');
  if (reviewing) return null;

  const count = due.reduce((total, item) => total + item.dueDates.length, 0);
  if (count === 0) return null;
  const more = due.some((item) => item.hasMore);
  const text =
    count === 1 && !more
      ? 'Tienes 1 movimiento recurrente pendiente de registrar.'
      : `Tienes ${more ? 'más de ' : ''}${count} movimientos recurrentes pendientes de registrar.`;

  return (
    <div className="app-notice" role="status">
      <CalendarClock className="app-notice__icon" aria-hidden="true" />
      <p className="app-notice__text">{text}</p>
      <div className="app-notice__actions">
        <Link className="app-notice__link" to={DUE_RECURRING_PATH}>
          Revisar
        </Link>
      </div>
    </div>
  );
}

function Brand() {
  return (
    <Link to={ROUTES.inicio} className="app-brand" aria-label={`${APP_NAME}: ir al inicio`}>
      <span className="app-brand__name">Organizador</span>
      <span className="app-brand__sub">financiero</span>
    </Link>
  );
}

/**
 * Armazón de la aplicación: barra lateral en escritorio, barra inferior y
 * botón «Nuevo» en móvil, avisos globales (sin conexión, versión nueva,
 * recurrentes pendientes) y los proveedores de formato y de avisos.
 * Se usa como ruta de diseño en `src/routes.tsx`.
 */
export function AppShell({ children }: AppShellProps) {
  const settings = useSettings();
  const location = useLocation();
  const mainRef = useRef<HTMLElement | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  // Mismo corte que AppShell.css: desde 900px hay barra lateral.
  const desktop = useMediaQuery('(min-width: 900px)');

  useApplyTheme(settings?.theme);

  const { primary, secondary } = buildNav();
  const current = [...primary, ...secondary].find((entry) => isActivePath(location.pathname, entry.to));
  const pageTitle = current ? `${current.label} · ${APP_NAME}` : APP_NAME;

  useEffect(() => {
    document.title = pageTitle;
  }, [pageTitle]);

  // Cada página empieza arriba.
  useEffect(() => {
    document.documentElement.scrollTop = 0;
  }, [location.pathname]);

  if (settings && !settings.onboardingDone) {
    return <Navigate to={ROUTES.bienvenida} replace />;
  }

  const moreActive = secondary.some((entry) => isActivePath(location.pathname, entry.to));
  const creating =
    location.pathname === ROUTES.movimientos && new URLSearchParams(location.search).has('nuevo');

  // Aviso de versión nueva: una sola instancia. En escritorio va al pie de la
  // barra lateral, junto al estado de conexión; en móvil, sobre el contenido.
  const pwaNotices = SERVICE_WORKER_SUPPORTED ? (
    <ErrorBoundary fallback={null}>
      <Suspense fallback={null}>
        <PwaNotices />
      </Suspense>
    </ErrorBoundary>
  ) : null;

  return (
    <FormatProvider
      locale={settings?.locale ?? 'es-PE'}
      baseCurrency={settings?.baseCurrency ?? 'PEN'}
    >
      <ToastProvider>
        <div className="app-shell">
          <a
            className="app-skip"
            href="#contenido"
            onClick={(event) => {
              // Con HashRouter un ancla real cambiaría de ruta: se mueve el foco a mano.
              event.preventDefault();
              mainRef.current?.focus();
            }}
          >
            Saltar al contenido
          </a>

          <aside className="app-sidebar">
            <Brand />
            <LinkButton
              to={NEW_TRANSACTION_PATH}
              variant="primary"
              fullWidth
              iconLeft={<Plus aria-hidden="true" />}
            >
              Nuevo movimiento
            </LinkButton>
            <nav className="app-sidebar__nav" aria-label="Principal">
              <ul className="app-sidebar__list">
                {primary.map((entry) => (
                  <li key={entry.to}>
                    <NavLink to={entry.to} end={entry.to === '/'} className="app-nav-link">
                      <entry.icon aria-hidden="true" />
                      {entry.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
              <ul className="app-sidebar__list app-sidebar__list--secondary">
                {secondary.map((entry) => (
                  <li key={entry.to}>
                    <NavLink to={entry.to} className="app-nav-link">
                      <entry.icon aria-hidden="true" />
                      {entry.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </nav>
            <div className="app-sidebar__foot">
              {desktop && pwaNotices}
              <OfflineIndicator />
              <p className="app-sidebar__privacy">Tus datos se guardan solo en este dispositivo.</p>
            </div>
          </aside>

          <div className="app-column">
            <header className="app-topbar">
              <Brand />
              <OfflineIndicator />
            </header>

            <div className="app-notices">
              {!desktop && pwaNotices}
              <ErrorBoundary fallback={null} resetKey={location.pathname}>
                <DueRecurringNotice />
              </ErrorBoundary>
            </div>

            <main id="contenido" ref={mainRef} tabIndex={-1} className="app-main">
              <ErrorBoundary resetKey={location.pathname}>
                <Suspense fallback={<LoadingBlock shape="page" label="Cargando la página…" />}>
                  {children ?? <Outlet />}
                </Suspense>
              </ErrorBoundary>
            </main>
          </div>

          <p className="sr-only" aria-live="polite">
            {current ? `Página: ${current.label}` : ''}
          </p>

          {!creating && (
            <Link className="app-fab" to={NEW_TRANSACTION_PATH} aria-label="Nuevo movimiento">
              <Plus aria-hidden="true" />
              <span>Nuevo</span>
            </Link>
          )}

          <nav className="app-bottom-nav" aria-label="Principal">
            {primary.map((entry) => (
              <NavLink
                key={entry.to}
                to={entry.to}
                end={entry.to === '/'}
                className="app-bottom-nav__item"
              >
                <entry.icon aria-hidden="true" />
                <span>{entry.label}</span>
              </NavLink>
            ))}
            <button
              type="button"
              className={cx('app-bottom-nav__item', moreActive && 'active')}
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen(true)}
            >
              <Ellipsis aria-hidden="true" />
              <span>Más</span>
            </button>
          </nav>

          <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title="Más" side="bottom">
            <nav aria-label="Más secciones">
              <ul className="app-more-list">
                {secondary.map((entry) => (
                  <li key={entry.to}>
                    <NavLink
                      to={entry.to}
                      className="app-nav-link app-nav-link--row"
                      onClick={() => setMoreOpen(false)}
                    >
                      <entry.icon aria-hidden="true" />
                      {entry.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </nav>
          </Sheet>
        </div>
      </ToastProvider>
    </FormatProvider>
  );
}
