/** Utilidades de PWA que usa Ajustes: instalación, estado del service worker y versión. */
export { promptInstall, useInstallState } from './install';
export type { InstallOutcome, InstallState } from './install';
export { useServiceWorkerStatus } from './serviceWorker';
export type { ServiceWorkerStatus } from './serviceWorker';
export { APP_VERSION } from './version';
