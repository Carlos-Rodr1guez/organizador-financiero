import { HashRouter } from 'react-router-dom';
import { AppRoutes } from '@/routes';
import { ErrorBoundary } from '@/ui';

/** Raíz de la aplicación: enrutador por hash (funciona desde cualquier ruta y sin servidor). */
export default function App() {
  return (
    <ErrorBoundary scope="app">
      <HashRouter>
        <AppRoutes />
      </HashRouter>
    </ErrorBoundary>
  );
}
