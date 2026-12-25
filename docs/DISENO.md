# Guía de diseño — «Negro y lima» (opción D)

Para quien construye páginas. Todo sale de `@/ui` (primitivas) y de las clases de `src/styles/utilities.css`. Si te falta algo, pídelo en tu informe: no crees variantes locales de un botón, un campo o un diálogo.

Referencia visual: `docs/opciones-diseno/opcion-d-negro-lima.png` (oscuro, el principal) y `opcion-b-blanco-lima.png` (claro).

## 1. La idea en seis reglas

1. **Negro y lima.** Oscuro: fondo `#0c0d0c`, tarjetas `#161815` con borde `#262925`, tinta `#f1f3ee`. Claro: la misma familia sobre blanco, con tarjetas de borde `#e4e6e1` y píldoras negras.
2. **El lima es «lo que se toca»**: botón primario, pestaña u opción activa, navegación activa, selección, foco. Sobre lima el texto es SIEMPRE oscuro (`--on-accent`). **El lima no significa ganancia.**
3. **Los semánticos van aparte**: verde `--positive` (entra), ámbar `--warning` (aviso), rojo coral `--negative` (sale o se excede). Nunca solo por color: conserva signos, flechas y textos.
4. **Tarjetas, no reglas.** Cada bloque es una tarjeta (`.panel`, `Ledger`, `Table`, `Stat`): borde de 1px, radio 14, sin sombra. Separadores tenues (`--rule`) solo entre filas. Nada de dobles reglas, reglas de tinta ni rótulos en MAYÚSCULAS con tracking.
5. **Una sola familia: Figtree.** Títulos en 600 con `letter-spacing: -0.02em`; cifras en Figtree con `tabular-nums` (ya no hay monoespaciada ni serif); la cifra destacada en peso 500 y `-0.03em`; etiquetas pequeñas en 11–12px, peso 500–600.
6. **Píldoras.** Botones, chips, pestañas y navegación con radio 999; campos con radio 12; tarjetas 14; hero 18. Movimiento sobrio (150–220 ms, ya incluido en las primitivas).

### Tokens (`src/styles/tokens.css`)

| Grupo | Tokens | Notas |
| --- | --- | --- |
| Superficies | `--paper` (fondo), `--paper-raised` (tarjeta), `--paper-sunken` (hover/relleno tenue), `--track` (pistas), `--field` (campos), `--overlay` | En claro `--paper` y `--paper-raised` son blancos: la tarjeta se distingue por el borde. |
| Tinta | `--ink`, `--ink-muted`, `--ink-faint`, `--ink-disabled` | Las tres primeras ≥ 4.5:1 sobre fondo y tarjeta. |
| Bordes | `--rule` (tarjeta, separador), `--rule-strong` (campo, botón secundario) | |
| Acento | `--accent` (relleno lima), `--on-accent`, `--accent-hover`, `--accent-soft`, **`--accent-ink`**, **`--accent-edge`** | `--accent` es SOLO relleno. Para texto, iconos o trazos «de acento» usa `--accent-ink` (lima en oscuro, tinta en claro: el lima no se lee sobre blanco). `--accent-edge` es el borde de un control pequeño relleno de lima. |
| Hero | `--hero-bg` (rayas diagonales), `--on-hero` | Úsalos vía `<Stat tone="hero">` o `.hero`. |
| Semánticos | `--positive`, `--negative`, `--warning` + sus `-soft`; `--negative-hover`, `--on-negative` | El texto semántico cumple AA también sobre su `-soft`. |
| Foco | `--focus` | Lima en oscuro, tinta en claro. Sobre cromo, `--chrome-focus`. |
| Cromo oscuro | `--chrome`, `--chrome-pill`, `--chrome-hover`, `--chrome-rule`, `--chrome-ink`, `--chrome-ink-muted`, `--chrome-ink-disabled`, `--chrome-focus` | Barra lateral, barra inferior, `Tabs` y `SegmentedControl`: oscuros en los DOS temas, con el activo en lima. |
| Gráficos | `--chart-1`…`--chart-8`, `--chart-secondary`, `--chart-grid` | Se leen con `useChartTheme()`, no directamente. |
| Tipografía | `--font-sans` (Figtree), `--font-code` (trazas), `--text-2xs`…`--text-3xl`, `--tracking-tight`, `--tracking-figure` | |
| Forma | `--radius-xs` 4, `--radius-sm` 8, `--radius-md` 12, `--radius-lg` 14, `--radius-xl` 18, `--radius-pill` 999 | |
| Espaciado, movimiento, capas | `--space-*`, `--dur*`, `--ease-*`, `--z-*`, `--control-h` (44px) | Sin cambios. |

**Tokens que cambiaron de sentido** (siguen existiendo, con otro valor):

| Token / clase | Antes | Ahora |
| --- | --- | --- |
| `--accent` como `color:` o `border-color:` | verde botella legible | lima: ilegible sobre blanco → usa `--accent-ink` |
| `--shadow-pop` | sombra de capa flotante | `none`; las capas se separan con borde |
| `--radius-xs/sm/md/lg` | 2/3/4/6 px | 4/8/12/14 px |
| `--bottom-nav-h` | 3.75rem | 4.25rem (incluye la separación de la barra flotante) |
| `.eyebrow` | versalitas con tracking | etiqueta de 12px, 600, sin mayúsculas |

**Eliminados** (eran restos del diseño anterior sin ningún uso): `--rule-ink`, `--font-serif`, `--font-mono`, `--tracking-caps`, las clases `.rule-ink-top`, `.rule-double-top` y `.serif`, y `chart.monoFontFamily`.

## 2. Cómo se compone una página

El armazón (`AppShell`) ya pone `<main>`, la navegación, los avisos globales, `ToastProvider`, `FormatProvider` (locale y moneda base de los ajustes) y un `ErrorBoundary` + `Suspense` por página. **La página no renderiza `<main>`**: devuelve un `div.page`.

```tsx
import { Plus, Wallet } from 'lucide-react';
import { useAccountBalances } from '@/hooks/queries';
import { Button, EmptyState, Ledger, LedgerRow, LoadingBlock, Money, PageHeader } from '@/ui';

export default function CuentasPage() {
  const balances = useAccountBalances();
  return (
    <div className="page">
      <PageHeader
        title="Cuentas"
        subtitle="Saldos calculados a partir de tus movimientos"
        actions={<Button variant="primary" iconLeft={<Plus aria-hidden />} onClick={openCreate}>Nueva cuenta</Button>}
      />
      {balances === undefined ? (
        <LoadingBlock shape="ledger" />
      ) : balances.length === 0 ? (
        <EmptyState icon={Wallet} title="Aún no hay cuentas"
          description="Crea tu primera cuenta para registrar movimientos y ver tu saldo."
          action={<Button variant="primary" onClick={openCreate}>Crear cuenta</Button>} />
      ) : (
        <section className="section">
          <div className="section-head"><h2>Activas</h2></div>
          <Ledger label="Cuentas activas">{/* <LedgerRow … /> — el Ledger ya es la tarjeta */}</Ledger>
        </section>
      )}
    </div>
  );
}
```

### Tarjetas y hero

- **Cifras de resumen**: `<StatGroup>` reparte sus `<Stat>` como tarjetas (dos por fila en móvil si caben; la `size="lg"` ocupa la fila entera). La cifra protagonista de la página —en Inicio, el patrimonio neto— lleva `tone="hero"`: tarjeta lima con rayas y texto oscuro. Una por página como mucho.

  ```tsx
  <StatGroup label="Resumen de diciembre">
    <Stat size="lg" tone="hero" label="Patrimonio neto" value={<Money amount={net} />} hint="Al 24 dic. 2026" />
    <Stat label="Ingresos del mes" value={<Money amount={income} />} />
    <Stat label="Gastos del mes" value={<Money amount={expense} />} />
  </StatGroup>
  ```

- **Lista o tabla**: `Ledger` y `Table` ya son tarjetas. Ponles encima un `.section-head` (título + enlace) dentro de un `.section`.
- **Bloque propio** (gráfico, barras de presupuesto, formulario corto): envuélvelo en `.panel`, con el `.section-head` DENTRO del panel, como en la maqueta («Últimos 4 meses»).

  ```tsx
  <section className="panel" aria-labelledby={id}>
    <div className="section-head"><h2 id={id}>Ingresos y gastos</h2><Link to="/reportes">Ver reportes</Link></div>
    {/* gráfico, lista, barras… */}
  </section>
  ```

- **Nunca tarjeta dentro de tarjeta.** Dentro de un `.panel`, `Ledger`, `Table`, `EmptyState` y otro `.panel` se aplanan solos (pierden borde, fondo y relleno). `Stat` no va dentro de un panel.
- **Hero sin cifra** (raro): clase `.hero`.
- Separación entre bloques: la da `.page` (24px) y `.stack`; entre tarjetas hermanas de una rejilla, 8–12px.

Los tres estados son obligatorios en cada bloque de datos: **cargando** (`undefined` → `LoadingBlock`), **vacío** (`EmptyState` con la acción para crear) y **con datos**. Los errores de servicio al guardar van a `toast.error(error.message)`; los de validación, al `error` del `Field`.

Parámetros que maneja la página de movimientos (los emite el armazón): `/movimientos?nuevo=1` abre el alta; `/movimientos?pendientes=1` muestra los recurrentes pendientes.

La **bienvenida** se renderiza fuera del armazón: debe envolver su contenido en `<ToastProvider>` si usa `useToast`, y usar `<main>` propio.

## 3. Qué primitiva usar

| Necesito… | Usa | Notas |
| --- | --- | --- |
| Cabecera de página | `PageHeader` | `title`, `subtitle`, `actions`, `backTo`; como hijos, la barra de `MonthPicker`/`Tabs`/filtros. |
| Acción | `Button` | Píldora. `primary` (lima, una por vista), `secondary` (contorno, por defecto), `ghost`, `danger` (rojo). `loading` mientras se guarda. `type="submit"` en formularios. |
| Navegar con aspecto de botón | `LinkButton` | Igual que `Button` pero con `to`. |
| Botón solo icono | `IconButton` | `label` obligatorio. |
| Acciones de una fila | `Menu` | `items: { id, label, icon?, onSelect, danger?, separatorBefore? }`. No lo metas dentro de `Table` (se recorta). |
| Campo de formulario | `Field` + control | `Field` pone etiqueta, `hint`, `error`, `required`/`optional` y los enlaza. Controles: `Input`, `Textarea`, `Select`, `MoneyInput`, `DateInput`. |
| Importe editable | `MoneyInput` | `value: Minor \| null`, `onChange(Minor \| null)`, `currency`. Texto con teclado decimal; usa `parseMoney`. `allowNegative` para saldos iniciales. `onInvalidChange` distingue «vacío» de «mal escrito». `size="lg"` para la cifra protagonista. |
| Fecha | `DateInput` | Strings `YYYY-MM-DD`; `''` si está vacía. |
| Mes | `MonthPicker` | `value: 'YYYY-MM'`, `min`/`max`. |
| Elegir entre 2–4 opciones | `SegmentedControl` | Grupo oscuro en píldora, opción activa en lima. Tipo de movimiento, periodo. Más opciones → `Select`. |
| Sí/no dentro de un formulario | `Checkbox` | `onCheckedChange`. |
| Ajuste que se aplica al instante | `Switch` | `checked` + `onCheckedChange`. |
| Color / icono de categoría | `ColorPicker`, `IconPicker` | Paleta `PALETTE` e iconos `CATEGORY_ICONS` del dominio. |
| Vistas alternativas | `Tabs` + `TabPanel` | Píldoras sobre grupo oscuro, activa en lima. Comparten `idBase` (`useId()`). |
| Alta/edición | `Dialog` | A pantalla completa en móvil; en escritorio, diálogo centrado (`size`: sm 28rem · md 36rem · lg 48rem desde 900px) con las acciones abajo a la derecha (§9). Con `onSubmit` envuelve en `<form>`; botones en `footer`. `data-autofocus` marca el foco inicial. `dismissible={false}` mientras guarda. |
| Confirmar algo destructivo | `ConfirmDialog` | `onConfirm` puede ser async: muestra carga y, si falla, el mensaje del error. Título = pregunta concreta; descripción = consecuencia exacta. |
| Panel secundario (filtros, detalle) | `Sheet` | Desde abajo en móvil; en escritorio (≥ 900px) es un diálogo centrado, ancho según `size` (`sm`/`md`/`lg`, por defecto `md`). `side="right"` fuerza el panel lateral. |
| Resultado de una acción | `useToast()` | `toast.success('Cuenta creada')`, `toast.error(msg)`, `action: { label: 'Deshacer', onClick }`. |
| Un importe | `Money` | `amount` en céntimos, `currency` (por defecto la base). `tone="auto"` colorea por signo con los semánticos (verde/rojo, nunca lima); `signDisplay="always"` para variaciones; `strong` en totales. |
| Lista de asientos | `Ledger` + `LedgerRow` | `leading`, `title`, `meta`, `amount`, `amountMeta`, `onClick`/`to`, `actions`. Es una tarjeta con filas y separadores tenues. `LedgerGroup` agrupa por fecha con subtotal (no va dentro de `Ledger`). `LedgerTotal` va debajo, destacado por peso (sin doble regla). En escritorio, `details` + `LedgerHeader` reparten la fila en columnas (§9). |
| Varias cifras por fila | `Table` | Tarjeta con desplazamiento horizontal. `columns: { id, header, cell, numeric?, footer?, hideOnMobile?, rowHeader? }`. Presupuestos, amortización. En escritorio la fila bajo el puntero se marca; `stickyHeader` pega la cabecera (§9). |
| Cifras de resumen | `StatGroup` + `Stat` | Cada `Stat` es una tarjeta; siempre dentro de `StatGroup`. `size="lg"` como mucho una por página; **nuevo:** `tone="hero"` (opcional, por defecto `'default'`) la pinta en lima con rayas. `delta.tone` valora (que suba el gasto es `negative`). |
| Avance | `ProgressBar` | Pista redondeada con relleno lima. `mode="limit"` (presupuesto: ámbar al 85 %, rojo y marca del tope si se excede) o `mode="goal"` (meta: verde al cumplirse). Acompáñala de las cifras. `progressState()` da el mismo criterio para textos. |
| Estado corto | `Badge` | Chip en píldora; tonos `neutral`, `accent` (lima), `positive`, `negative`, `warning`. «Archivada», «Vencida», «Excedido». |
| Icono de categoría | `CategoryIcon` | `name` + `color`; cae en `tag` si el nombre no existe. |
| Sin datos | `EmptyState` | Tarjeta de borde discontinuo. `size="sm"` dentro de una sección o panel. También para «sin resultados» con «Quitar filtros». |
| Cargando | `LoadingBlock` | `shape`: `ledger`, `stats`, `text`, `page`. |
| Aislar una sección frágil | `ErrorBoundary` | Alrededor de un gráfico, para que no tumbe la página. |
| Gráficos (Recharts) | `useChartTheme()` | Ver §6. |

Locale y moneda base: `useFormat()` (`{ locale, baseCurrency }`) para `formatDate`, `formatMonth` y `formatMoney` fuera de `Money`.

## 4. Clases utilitarias

| Clase | Para |
| --- | --- |
| `page`, `page--narrow`, `page--medium` | Contenedor de página (columna con separación amplia; `--narrow` 44rem para formularios y ajustes, `--medium` 60rem). El ancho máximo normal es `--content-max` (§9). |
| `section` | Bloque de una página (columna, sin fondo). |
| `section-head` | Fila título + acción, sin regla. Encima de una tarjeta o dentro de un `.panel`. |
| `stack`, `stack--tight`, `stack--loose` | Columna con separación 16 / 8 / 32 px. |
| `cluster`, `cluster--end`, `cluster--between` | Fila que envuelve (botones, badges). |
| `split` | Dos extremos en línea base (rótulo a la izquierda, cifra a la derecha). |
| `cols-2`, `cols-3`, `cols-main-aside` | Rejillas que se apilan en móvil. Más rejillas de escritorio en §9. |
| `form-grid` (+ `span-2`) | Campos en dos columnas desde 520px. |
| `panel`, `panel--flush` | LA tarjeta: borde 1px, radio 14, relleno 16/20px, columna con separación 12px. `--flush` sin relleno. Aplana las tarjetas que contenga. |
| `hero` | Tarjeta lima con rayas y texto oscuro (para cifras usa `<Stat tone="hero">`). |
| `notice`, `notice--negative`, `notice--info` | Aviso en línea con icono (p. ej. falta un tipo de cambio). |
| `rule-top`, `rule-bottom` | Separador tenue suelto. |
| `num`, `num-end` | Cifras que no son dinero (porcentajes, conteos): dígitos tabulares. |
| `figure` | Cifra destacada fuera de `Stat`: 24px, peso 500, `-0.03em`, tabular. |
| `eyebrow` | Etiqueta pequeña (12px, 600, sin mayúsculas). |
| `text-xs`, `text-sm`, `text-md`, `text-lg` | Tamaños (`serif` está obsoleta). |
| `muted`, `faint`, `text-positive`, `text-negative`, `text-warning`, `text-end`, `truncate`, `grow` | Color y ajuste de texto. |
| `swatch-ink`, `swatch-dot` | Color de usuario legible en ambos temas: `style={{ '--swatch': color } as CSSProperties}`. |
| `sr-only`, `only-mobile`, `only-desktop` | Accesibilidad y visibilidad (corte: 900px). |

CSS propio de una página: un archivo `.css` en su carpeta, con prefijo propio (`.cuentas-…`) y **solo tokens** (`var(--space-4)`, `var(--rule)`, `var(--ink-muted)`, `var(--radius-lg)`…; lista completa en `src/styles/tokens.css`). Cortes: 520, 640, 720, 900, 1100, 1280 y 1536px (§9).

## 5. Haz / no hagas

**Haz**

- Alinea las cifras a la derecha en listas y tablas y usa `Money` siempre; en una columna, todas con los mismos decimales.
- Agrupa cada bloque en una tarjeta y deja que el fondo respire entre ellas.
- Escribe textos concretos: «Nueva cuenta», «Eliminar cuenta», «¿Eliminar “Ahorros”?». El botón dice lo que hace.
- Da a cada acción destructiva un `ConfirmDialog` que explique la consecuencia (qué se borra, qué pasa con los movimientos).
- Avisa cuando falten tipos de cambio (`missingRates`) con un `notice`: nunca inventes ni ocultes el dato.
- Objetivos táctiles de 44px (las primitivas ya lo cumplen; no uses `size="sm"` en móvil).
- Prueba a 320 y 360px, en oscuro Y en claro: no debe haber desplazamiento horizontal.

**No hagas**

- Colores literales, `box-shadow`, degradados (salvo `--hero-bg`), radios literales (usa `--radius-*`), fondos translúcidos o desenfoques.
- Lima como texto o trazo (`color: var(--accent)`): usa `--accent-ink`. Lima para «ganancia» o «ingreso»: eso es `--positive`. Texto claro sobre lima.
- Tarjetas dentro de tarjetas, más de un hero por página, bordes laterales gruesos de color, emojis.
- Reglas dobles, `border-bottom` de tinta bajo cabeceras, `text-transform: uppercase` con tracking, `font-family` serif o mono.
- Dinero con `toFixed`, `Number(...)` o `Intl` a mano: solo `Money`, `MoneyInput` y `@/lib/money`.
- Color como único indicador: acompaña con signo, texto o icono.
- Datos de ejemplo, «próximamente» o botones sin función.
- `<main>` o un segundo `<h1>` en la página; `position: fixed` (lo gestiona el armazón).
- `alert()`/`confirm()` nativos.

## 6. Gráficos

```tsx
const chart = useChartTheme(); // se recalcula al cambiar de tema
<ResponsiveContainer width="100%" height={260}>
  <BarChart data={data} margin={{ top: 8, right: 28, bottom: 0, left: 0 }}>
    <CartesianGrid {...chart.grid} />
    <XAxis dataKey="label" {...chart.axis} />
    <YAxis {...chart.axis} width={96} tickFormatter={(v: number) => formatMoney(v, baseCurrency, locale, { compact: true })} />
    <Tooltip {...chart.tooltip} formatter={(v) => formatMoney(Number(v), baseCurrency, locale)} />
    <Bar dataKey="current" name="Este mes" fill={chart.colors.accent} {...chart.bar} />
    <Bar dataKey="previous" name="Mes anterior" fill={chart.colors.secondary} {...chart.bar} />
  </BarChart>
</ResponsiveContainer>
```

- **Serie principal** `colors.accent` (lima en oscuro, negro en claro) y **secundaria / periodo anterior** `colors.secondary` (gris `#3a3e37` en oscuro, lima en claro), como en la maqueta. `colors.secondary` es nuevo.
- **Ingresos** `colors.positive` y **gastos** `colors.negative`: semánticos, no lima; mantén además la trama para distinguirlos sin color (`IncomeExpenseBarChart` en Reportes y el gráfico de Inicio la llevan en los gastos, con `ChartLegend` y `ChartTooltip` de `@/charts`).
- Varias series sin color propio: `chart.categorical[i % 8]` (≥ 3:1 sobre la tarjeta en ambos temas; el primero coincide con `colors.accent`).
- Series con el color de la categoría o la cuenta: `seriesColor(category.color, chart)`.
- `chart.bar` redondea las esquinas superiores (4px). Anillo: `<Pie {...chart.pie} />` (separación del color de la tarjeta). Líneas y áreas: `{...chart.line}`.
- Ejes y rejilla muy tenues; etiquetas en Figtree 12px tabular (`chart.axis.tick`). Si cambias la fuente o el tamaño de las etiquetas, actualiza `TICK_FONT` en `src/charts/ChartFrame.tsx` (hoy `"12px 'Figtree Variable'"`).
- Conserva el margen derecho (28–40) y `YAxis width={96}` o `"auto"`: evitan cortes a 320px.
- Los valores que llegan a Recharts son enteros en unidad mínima: formatea ejes y tooltip con `formatMoney`.
- Todo gráfico va dentro de una tarjeta (`.panel`) y lleva al lado la misma información en texto o tabla, y su estado vacío.
- `ChartFrame` (`@/charts`) pone el `ResponsiveContainer`. Su alto va por variables CSS (`--chart-h`, `--chart-h-wide`), no por `style.height`: `height` vale siempre y `wideHeight` cuando el marco mide 56rem o más. `tableSide` coloca la tabla de datos a la derecha del gráfico cuando el marco mide 70rem o más. El marco va envuelto en `.chart-frame-box`, que es el contenedor de esas consultas.

## 7. Tema

`Settings.theme` (`system` | `light` | `dark`). El armazón fija `data-theme` en `<html>` y lo recuerda en `localStorage` (`organizador-financiero:tema`) para que `public/theme-init.js` lo aplique antes de cargar. La página de ajustes solo llama a `updateSettings({ theme })`. El color de la barra del navegador sigue al tema (`#0c0d0c` / `#ffffff`); el manifiesto usa `#0c0d0c`.

## 8. Armazón

- **Móvil**: marca en píldora arriba, barra inferior flotante en píldora (activo en lima) y botón flotante «Nuevo» en lima. `<main>` ya reserva el espacio inferior (`--bottom-nav-h` + 5rem): no añadas relleno propio ni `position: fixed`.
- **Escritorio (≥ 900px)**: barra lateral oscura fija en ambos temas: marca, «Nuevo movimiento» en lima, todas las secciones a la vista (sin hoja «Más») con la activa en píldora lima, y al pie el estado: chip «Sin conexión» y el aviso de versión nueva. No hay barra inferior ni botón flotante, y `<main>` lleva relleno inferior normal.
- **Avisos globales**: «recurrentes pendientes» es una tarjeta sobre el contenido; «versión nueva» va sobre el contenido en móvil y al pie de la barra lateral en escritorio (una sola instancia: la coloca `useMediaQuery` en `AppShell`); «Sin conexión» es un chip ámbar.

## 9. Escritorio

Regla de oro: **móvil primero y móvil intacto**. Todo lo de escritorio vive en `@media (min-width: …)` o en `@container`; nunca se duplica contenido para «la versión de PC».

### Puntos de corte

| Ancho | Qué pasa |
| --- | --- |
| ≥ 900px | Barra lateral (13.75rem), sin barra inferior ni botón flotante. `Dialog` y `Sheet` centrados con sus anchos de escritorio. Avisos (`toast`) abajo a la derecha. Relleno lateral del contenido `--page-gutter` = 32px. |
| ≥ 900px con ratón (`hover: hover` y `pointer: fine`) | Filas de `Ledger` (48px; `dense` 40px), opciones de `Menu` y de `MonthPicker` y enlaces de la barra lateral más compactos. En pantallas táctiles anchas se conservan los 44px. |
| ≥ 1100px | `cols-main-aside`, `cols-4`, `grid-12` y `aside-sticky` se activan. |
| ≥ 1280px | Barra lateral de 15.5rem; `--content-max` 78rem; `--page-gutter` 40px. |
| ≥ 1536px | `--content-max` 85rem (1360px), centrado en lo que sobra; `--page-gutter` 48px. |

Tokens nuevos: `--page-gutter` (relleno lateral del área de contenido) y los valores por corte de `--sidebar-w` y `--content-max`.

### Componer la página

| Clase | Para |
| --- | --- |
| `cols-main-aside` | Columna principal + lateral de 20–24rem desde 1100px (separación 24px, alineadas arriba). |
| `cols-4` | 1 columna → 2 desde 720px → 4 desde 1100px. Cifras o tarjetas pequeñas. |
| `cols-auto` | Tantas columnas como quepan con un mínimo de 18rem (`style={{ '--col-min': '22rem' }}` lo cambia). Tarjetas de metas, deudas, cuentas. |
| `grid-12` + `col-3` … `col-9` | Rejilla de página de 12 columnas desde 1100px; un hijo sin `col-N` ocupa la fila entera. Por debajo todo se apila en el orden del DOM. |
| `grid--stretch` | Sobre `grid-12` o `cols-main-aside`: las tarjetas de una fila igualan su altura (junto con `panel--fill` en cada panel). |
| `aside-sticky` | La columna lateral acompaña al desplazarse (desde 1100px). |
| `span-all` | El hijo ocupa todas las columnas de su rejilla. |
| `push-end` | Empuja un elemento a la derecha en una fila flex (`cluster`, `section-head`). |
| `measure` | Texto corrido con un máximo de 68 caracteres por línea. |
| `page--medium` | Página de 60rem: formularios con dos columnas de campos. |

```tsx
<div className="page">
  <PageHeader title="Reportes" actions={<Button iconLeft={<Download aria-hidden />}>Exportar CSV</Button>}>
    <MonthPicker value={month} onChange={setMonth} />
    <div data-end>{/* a la derecha en escritorio */}<SegmentedControl … /></div>
  </PageHeader>
  <StatGroup label="Resumen">…</StatGroup>
  <div className="grid-12 grid--stretch">
    <section className="panel panel--fill col-8" aria-labelledby={a}>…gráfico…</section>
    <section className="panel panel--fill col-4" aria-labelledby={b}>…reparto…</section>
    <section className="panel" aria-labelledby={c}>…tabla a todo el ancho…</section>
  </div>
</div>
```

El orden del DOM es el orden de lectura y el de móvil: las rejillas solo reparten, no reordenan.

### Primitivas en escritorio

- **`PageHeader`**: las acciones van en la fila del título, a la derecha (también si bajan de línea). En escritorio las acciones de página se ven: no las escondas en un `Menu` si caben. En la barra (`children`), un hijo con `data-end` se alinea a la derecha.
- **`StatGroup`**: es un contenedor (`@container`). Si mide 80rem o más (unos 250px por tarjeta pequeña) y tiene una cifra `size="lg"` con hasta tres más, comparten fila (la principal ocupa dos partes). En un grupo más estrecho, o con más de tres acompañantes, la principal conserva su fila.
- **`Dialog`**: centrado, `sm` 28rem · `md` 36rem · `lg` 48rem; pie con las acciones abajo a la derecha. Un botón del pie con `data-footer-start` (p. ej. «Eliminar») se queda a la izquierda. Usa `form-grid` dentro para dos columnas de campos (`md` o `lg`). En ventanas de escritorio bajas (≤ 860px de alto) el diálogo reduce su margen vertical. El formulario de movimiento usa su propia clase de ancho, `mov-form-dialog` (46rem).
- **`Sheet`**: con `side="auto"` es un diálogo centrado; **nuevo** `size?: 'sm' | 'md' | 'lg'` (por defecto `md`).
- **`Table`**: relleno de celda más amplio, fila marcada bajo el puntero y columnas `numeric` a la derecha con cifras tabulares. **Nuevo** `stickyHeader`: la cabecera se queda arriba al desplazar la página (≥ 900px). En ese modo la tabla no se desplaza en horizontal en escritorio: úsalo cuando las columnas caben (y entonces sus celdas sí pueden llevar un `Menu`).
- **`Ledger` en columnas**: **nuevo** `details` en `LedgerRow` y **nuevo** `LedgerHeader`. En móvil `details` se lee como la línea secundaria de siempre («Alimentación · Efectivo»); cuando la fila mide 44rem o más, cada dato pasa a una columna de ancho fijo alineada entre filas. Anchos: `--ledger-col` (11rem) y `--ledger-amount` (9rem mínimo), ajustables con `style` en un antecesor. Un dato vacío (`''`, `null`) conserva su columna y no deja « · » colgando en móvil. Un dato puede ser también un `LedgerDetail`: `{ content, only: 'columns' }` solo se ve como columna (no aparece en la línea de móvil ni en el nombre accesible: para lo que ahí repetiría el título) y `{ content, inline: true }` no es columna (en fila ancha va pegado al título, en pequeño: etiquetas, «Recurrente»). `TransactionRow` (`@/features/movimientos`) ya los usa: no escribas selectores sobre `.ui-ledger__detail`.

  ```tsx
  <LedgerHeader sticky leading actions title="Descripción" details={['Categoría', 'Cuenta']} amount="Importe" />
  <LedgerGroup title="Hoy · jueves, 24 de diciembre de 2026" aside={<Money amount={net} />}>
    <LedgerRow
      leading={<CategoryIcon name={category.icon} color={category.color} />}
      title="Almuerzo con el equipo"
      details={[category.name, account.name]}
      amount={<Money amount={-4590} />}
      onClick={edit}
      actions={<Menu label="Acciones de Almuerzo con el equipo" items={items} />}
    />
  </LedgerGroup>
  ```

  `LedgerHeader` es decorativa (`aria-hidden`): la lista sigue siendo una lista y cada fila se lee completa. No ocupa sitio por debajo de 900px; entre 900px y los 44rem de fila queda como un bloque vacío (cuenta para el `gap` de su contenedor).
- **`Menu` y `MonthPicker`**: capas ancladas a su botón, con opciones compactas con ratón.
- **Avisos (`useToast`)**: abajo a la derecha.

### Ratón y teclado

Todo lo pulsable tiene `cursor: pointer`, estado `:hover` (dentro de `@media (hover: hover)`) y foco visible (`:focus-visible`, lima en oscuro y tinta en claro). Nada debe depender de tocar o de pasar el puntero: lo que aparece al pasar el puntero también debe estar a la vista o alcanzarse con el teclado.
