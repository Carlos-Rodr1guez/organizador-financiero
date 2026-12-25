# Organizador financiero

Aplicación personal para llevar tus finanzas: cuentas, movimientos (ingresos, gastos y
transferencias), movimientos recurrentes, presupuestos mensuales, metas de ahorro, deudas,
categorías y reportes con gráficos.

Es una **PWA 100 % local**: funciona sin conexión, no tiene servidor ni cuenta de usuario y
**no hace ninguna petición de red**. Todo lo que registras se queda en tu dispositivo.

## Requisitos

- Node.js 22 o superior (desarrollada con Node 24) y npm.

## Cómo ejecutarla

```bash
npm install        # instala las dependencias (solo la primera vez)
npm run dev        # desarrollo, en http://localhost:5173
```

Para usarla "de verdad" (con service worker, instalable y sin conexión) hay que compilarla:

```bash
npm run build      # comprueba tipos y genera la carpeta dist/
npm run preview    # sirve dist/ en http://localhost:4173
```

`dist/` es un sitio estático: se puede copiar a cualquier servidor de archivos estáticos
(usa rutas relativas y enrutado por `#`, así que funciona desde cualquier carpeta). Para que
el navegador permita instalarla debe servirse desde `localhost` o por HTTPS.

Otros comandos:

| Comando | Qué hace |
| --- | --- |
| `npm test` | Pruebas (Vitest + Testing Library + fake-indexeddb) |
| `npm run typecheck` | Comprobación de tipos (`tsc -b`) |
| `npm run lint` | ESLint |
| `npm run icons` | Regenera los iconos de `public/icons` |

## Cómo instalarla como aplicación

1. Ejecuta `npm run build` y `npm run preview`, y abre `http://localhost:4173`.
2. Instálala:
   - **Chrome / Edge (escritorio y Android):** icono de instalar en la barra de direcciones,
     o dentro de la app en **Ajustes → Aplicación → Instalar**.
   - **Safari (iPhone / iPad):** Compartir → «Añadir a pantalla de inicio».
   - **Safari (Mac):** Archivo → «Añadir al Dock».
3. La primera vez verás el aviso «Lista para usar sin conexión»: desde entonces abre sin red.
   Cuando haya una versión nueva aparecerá el aviso «Hay una versión nueva» con el botón
   **Actualizar**; tus datos no cambian al actualizar.

En modo desarrollo (`npm run dev`) no hay service worker ni botón de instalar.

## Dónde viven los datos

- En **IndexedDB del navegador** (base `organizador-financiero`), en este dispositivo y en
  este navegador. No se sincronizan con nada.
- Los datos pertenecen al **origen** (dirección + puerto): lo que registres en
  `localhost:5173` no aparece en `localhost:4173`, ni en otro navegador o perfil.
- Si borras los datos de navegación del sitio, **se borran tus datos**. En
  **Ajustes → Almacenamiento** puedes pedir al navegador almacenamiento persistente para que
  no los elimine por falta de espacio.
- En `localStorage` solo se guardan dos preferencias de comodidad: el tema y la última cuenta
  usada en el formulario de movimientos.
- Los saldos no se guardan: se calculan siempre a partir del saldo inicial y los movimientos.
  Los importes se almacenan como enteros en la unidad mínima de la moneda (céntimos).
- Los tipos de cambio son manuales (**Ajustes → Moneda**); la aplicación nunca los consulta
  en internet.

## Copias de seguridad

Como los datos solo están en tu dispositivo, **la copia de seguridad es tu única red**.

- **Exportar:** Ajustes → Copias de seguridad → **Exportar copia**. Descarga un archivo
  `.json` con todo (cuentas, movimientos, categorías, presupuestos, metas, deudas,
  recurrentes y ajustes). Puedes **cifrarla con contraseña** (AES-GCM, clave derivada con
  PBKDF2); si olvidas la contraseña no hay forma de recuperarla.
- **Restaurar:** Ajustes → Copias de seguridad → **Restaurar desde un archivo…**, o desde la
  pantalla de bienvenida en una instalación nueva. Antes de escribir nada se muestra el
  contenido de la copia y se valida entero. Hay dos modos:
  - **Reemplazar todo:** deja la aplicación exactamente como estaba al hacer la copia.
  - **Fusionar:** conserva lo actual y añade lo de la copia (si un registro existe en ambos
    lados, queda la versión de la copia).
- **CSV:** en Ajustes también puedes exportar los movimientos a CSV (para una hoja de
  cálculo) e importar un extracto en CSV a una cuenta, con vista previa y detección de
  duplicados. El CSV no sustituye a la copia de seguridad.
- **Borrar todo:** Ajustes → Zona de peligro. Exporta antes una copia.

Guarda las copias fuera del dispositivo (otro disco, tu nube) y haz una nueva cada cierto
tiempo: Ajustes muestra la fecha de la última.

## Privacidad y seguridad

- Sin analítica, sin fuentes ni scripts de terceros: las tipografías van incluidas en la app.
- La versión compilada incluye una **Content-Security-Policy** que solo permite cargar
  recursos del propio origen (`default-src 'self'`, sin scripts en línea ni `eval`,
  `connect-src 'self'`). Se inserta al compilar (`vite.config.ts`); en `npm run dev` no se
  aplica porque el servidor de desarrollo de Vite necesita scripts en línea.

## Estructura del código

| Carpeta | Contenido |
| --- | --- |
| `src/domain` | Tipos, esquemas zod, errores y cálculo puro (saldos, tarjetas, amortización, informes) |
| `src/db` | Base de datos Dexie (IndexedDB) |
| `src/lib` | Dinero (`money.ts`) y fechas (`dates.ts`) |
| `src/services` | Toda la lógica de escritura y lectura; las operaciones multi-tabla son transacciones |
| `src/hooks` | Lecturas reactivas (`useLiveQuery`) |
| `src/ui`, `src/styles` | Sistema de diseño propio (CSS con custom properties, tema claro y oscuro) |
| `src/app` | Armazón, navegación, avisos de la PWA |
| `src/pages`, `src/features`, `src/charts` | Páginas, formulario de movimientos y gráficos (Recharts) |
| `docs/` | `CONTRATO.md` (modelo y reglas) y `DISENO.md` (guía de interfaz) |

Stack: Vite, React 19, TypeScript estricto, react-router (HashRouter), Dexie 4, Recharts, zod,
vite-plugin-pwa (Workbox), Vitest.
