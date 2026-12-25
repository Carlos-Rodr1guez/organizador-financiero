import { useLiveQuery } from 'dexie-react-hooks';
import { Navigate, Outlet } from 'react-router-dom';
import { db } from '@/db/db';
import { SETTINGS_ID } from '@/domain/types';

/**
 * Puerta de primer uso: mientras `onboardingDone` sea falso, cualquier ruta
 * de la app redirige a la bienvenida. Lee la tabla directamente (no pasa por
 * los servicios) para depender solo de la base de datos.
 */
export function OnboardingGate({ redirectTo }: { redirectTo: string }) {
  // `null` = cargando; así se distingue de una fila inexistente (`undefined`).
  const onboardingDone = useLiveQuery(
    async () => (await db.settings.get(SETTINGS_ID))?.onboardingDone ?? false,
    [],
    null,
  );
  if (onboardingDone === null) return null;
  if (!onboardingDone) return <Navigate to={redirectTo} replace />;
  return <Outlet />;
}
