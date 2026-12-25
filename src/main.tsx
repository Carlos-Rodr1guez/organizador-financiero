import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { z } from 'zod';
// Se importa cuanto antes: el navegador emite `beforeinstallprompt` una sola vez al cargar.
import '@/pwa/install';
import { registerServiceWorker } from '@/pwa/register';
import App from './App';
import './styles/index.css';

// La Content-Security-Policy no permite `eval` ni `new Function`: zod valida sin compilar código.
z.config({ jitless: true });

// El service worker se registra al arrancar, también durante la bienvenida:
// la app queda disponible sin conexión desde la primera visita.
registerServiceWorker();

const container = document.getElementById('root');
if (!container) throw new Error('Falta el elemento #root en index.html');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
