/**
 * Versión de la aplicación: la de `package.json`, que `vite.config.ts`
 * inyecta al compilar como `__APP_VERSION__` (sin red).
 */
export const APP_VERSION: string | null =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim() !== '' ? __APP_VERSION__ : null;
