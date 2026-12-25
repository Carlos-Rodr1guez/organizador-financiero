/*
 * Se ejecuta antes de que cargue la app: aplica el tema recordado (caché de
 * Settings.theme que escribe el armazón) para que no haya destello al abrir.
 * Vive en un archivo aparte porque la Content-Security-Policy no admite
 * scripts en línea.
 */
(function () {
  try {
    var theme = localStorage.getItem('organizador-financiero:tema');
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.setAttribute('data-theme', theme);
    }
  } catch (error) {
    /* Sin almacenamiento disponible: se usa el tema del sistema. */
  }
})();
