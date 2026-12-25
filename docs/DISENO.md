# Guía de diseño — «Libro mayor contemporáneo»

Para quien construye páginas. Todo sale de `@/ui` (primitivas) y de las clases de `src/styles/utilities.css`. Si te falta algo, pídelo en tu informe: no crees variantes locales de un botón, un campo o un diálogo.

## 1. La idea en cinco reglas

1. **Papel y tinta.** Fondo papel cálido, tinta casi negra; en oscuro, pizarra verde-negra. Un solo acento (verde botella) para la acción principal y lo positivo; teja para lo negativo; ocre para avisos. Nada más de color, salvo el color propio de cuentas y categorías.
2. **Reglas, no cajas.** La estructura se hace con líneas de 1px: regla fina (`--rule`) entre filas, regla de tinta (`--rule-ink`) bajo cabeceras, doble regla en los totales. Sin tarjetas con sombra. La sombra existe solo en capas que flotan (menú, diálogo, aviso).
3. **Las cifras mandan.** Todo importe va con `<Money>`: monoespaciado tabular, alineado a la derecha en listas y tablas. Los títulos van en serif (Fraunces); el resto, en IBM Plex Sans.
4. **Jerarquía por tipografía**, no por color ni por recuadros: un `h1` por página (lo pone `PageHeader`), secciones con `h2` y rótulos en versalitas (`.eyebrow`).
5. **Sobrio y rápido.** Transiciones de 150–220 ms ya incluidas en las primitivas. No añadas animaciones de entrada a listas ni a páginas.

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
          <Ledger label="Cuentas activas">{/* <LedgerRow … /> */}</Ledger>
        </section>
      )}
    </div>
  );
}
```

Los tres estados son obligatorios en cada bloque de datos: **cargando** (`undefined` → `LoadingBlock`), **vacío** (`EmptyState` con la acción para crear) y **con datos**. Los errores de servicio al guardar van a `toast.error(error.message)`; los de validación, al `error` del `Field`.

Parámetros que maneja la página de movimientos (los emite el armazón): `/movimientos?nuevo=1` abre el alta; `/movimientos?pendientes=1` muestra los recurrentes pendientes.

La **bienvenida** se renderiza fuera del armazón: debe envolver su contenido en `<ToastProvider>` si usa `useToast`, y usar `<main>` propio.

## 3. Qué primitiva usar

| Necesito… | Usa | Notas |
| --- | --- | --- |
| Cabecera de página | `PageHeader` | `title`, `subtitle`, `actions`, `backTo`; como hijos, la barra de `MonthPicker`/`Tabs`/filtros. |
| Acción | `Button` | `primary` (una por vista), `secondary` (por defecto), `ghost`, `danger`. `loading` mientras se guarda. `type="submit"` en formularios. |
| Navegar con aspecto de botón | `LinkButton` | Igual que `Button` pero con `to`. |
| Botón solo icono | `IconButton` | `label` obligatorio. |
| Acciones de una fila | `Menu` | `items: { id, label, icon?, onSelect, danger?, separatorBefore? }`. No lo metas dentro de `Table` (se recorta). |
| Campo de formulario | `Field` + control | `Field` pone etiqueta, `hint`, `error`, `required`/`optional` y los enlaza. Controles: `Input`, `Textarea`, `Select`, `MoneyInput`, `DateInput`. |
| Importe editable | `MoneyInput` | `value: Minor \| null`, `onChange(Minor \| null)`, `currency`. Texto con teclado decimal; usa `parseMoney`. `allowNegative` para saldos iniciales. `onInvalidChange` distingue «vacío» de «mal escrito». `size="lg"` para la cifra protagonista. |
| Fecha | `DateInput` | Strings `YYYY-MM-DD`; `''` si está vacía. |
| Mes | `MonthPicker` | `value: 'YYYY-MM'`, `min`/`max`. |
| Elegir entre 2–4 opciones | `SegmentedControl` | Tipo de movimiento, periodo. Más opciones → `Select`. |
| Sí/no dentro de un formulario | `Checkbox` | `onCheckedChange`. |
| Ajuste que se aplica al instante | `Switch` | `checked` + `onCheckedChange`. |
| Color / icono de categoría | `ColorPicker`, `IconPicker` | Paleta `PALETTE` e iconos `CATEGORY_ICONS` del dominio. |
| Vistas alternativas | `Tabs` + `TabPanel` | Comparten `idBase` (`useId()`). |
| Alta/edición | `Dialog` | A pantalla completa en móvil. Con `onSubmit` envuelve en `<form>`; botones en `footer`. `data-autofocus` marca el foco inicial. `dismissible={false}` mientras guarda. |
| Confirmar algo destructivo | `ConfirmDialog` | `onConfirm` puede ser async: muestra carga y, si falla, el mensaje del error. Título = pregunta concreta; descripción = consecuencia exacta. |
| Panel secundario (filtros, detalle) | `Sheet` | Desde abajo en móvil, lateral en escritorio. |
| Resultado de una acción | `useToast()` | `toast.success('Cuenta creada')`, `toast.error(msg)`, `action: { label: 'Deshacer', onClick }`. |
| Un importe | `Money` | `amount` en céntimos, `currency` (por defecto la base). `tone="auto"` colorea por signo; `signDisplay="always"` para variaciones; `strong` en totales. |
| Lista de asientos | `Ledger` + `LedgerRow` | `leading`, `title`, `meta`, `amount`, `amountMeta`, `onClick`/`to`, `actions`. `LedgerGroup` agrupa por fecha con subtotal (no va dentro de `Ledger`). `LedgerTotal` cierra con doble regla. |
| Varias cifras por fila | `Table` | `columns: { id, header, cell, numeric?, footer?, hideOnMobile?, rowHeader? }`. Presupuestos, amortización. |
| Cifras de resumen | `StatGroup` + `Stat` | `Stat` siempre dentro de `StatGroup`. `size="lg"` como mucho una por página. `delta.tone` valora (que suba el gasto es `negative`). |
| Avance | `ProgressBar` | `mode="limit"` (presupuesto: ocre al 85 %, teja y marca del tope si se excede) o `mode="goal"` (meta). Acompáñala de las cifras. `progressState()` da el mismo criterio para textos. |
| Estado corto | `Badge` | «Archivada», «Vencida», «Excedido». |
| Icono de categoría | `CategoryIcon` | `name` + `color`; cae en `tag` si el nombre no existe. |
| Sin datos | `EmptyState` | `size="sm"` dentro de una sección. También para «sin resultados» con «Quitar filtros». |
| Cargando | `LoadingBlock` | `shape`: `ledger`, `stats`, `text`, `page`. |
| Aislar una sección frágil | `ErrorBoundary` | Alrededor de un gráfico, para que no tumbe la página. |
| Gráficos (Recharts) | `useChartTheme()` | Ver §6. |

Locale y moneda base: `useFormat()` (`{ locale, baseCurrency }`) para `formatDate`, `formatMonth` y `formatMoney` fuera de `Money`.

## 4. Clases utilitarias

| Clase | Para |
| --- | --- |
| `page`, `page--narrow` | Contenedor de página (columna con separación amplia; `--narrow` para formularios y ajustes). |
| `section` | Bloque de una página (columna). |
| `section-head` | Fila título + acción con regla de tinta debajo. |
| `stack`, `stack--tight`, `stack--loose` | Columna con separación 16 / 8 / 32 px. |
| `cluster`, `cluster--end`, `cluster--between` | Fila que envuelve (botones, badges). |
| `split` | Dos extremos en línea base (rótulo a la izquierda, cifra a la derecha). |
| `cols-2`, `cols-3`, `cols-main-aside` | Rejillas que se apilan en móvil. |
| `form-grid` (+ `span-2`) | Campos en dos columnas desde 520px. |
| `panel` | Superficie elevada con borde, sin sombra. Con moderación (una nota, un resumen lateral). |
| `notice`, `notice--negative`, `notice--info` | Aviso en línea con icono (p. ej. falta un tipo de cambio). |
| `rule-top`, `rule-bottom`, `rule-ink-top`, `rule-double-top` | Reglas sueltas. |
| `num`, `num-end` | Cifras que no son dinero (porcentajes, conteos): mono tabular. |
| `eyebrow` | Rótulo en versalitas. |
| `serif`, `text-xs`, `text-sm`, `text-md`, `text-lg` | Tipografía. |
| `muted`, `faint`, `text-positive`, `text-negative`, `text-warning`, `text-end`, `truncate`, `grow` | Color y ajuste de texto. |
| `swatch-ink`, `swatch-dot` | Color de usuario legible en ambos temas: `style={{ '--swatch': color } as CSSProperties}`. |
| `sr-only`, `only-mobile`, `only-desktop` | Accesibilidad y visibilidad (corte: 900px). |

CSS propio de una página: un archivo `.css` en su carpeta, con prefijo propio (`.cuentas-…`) y **solo tokens** (`var(--space-4)`, `var(--rule)`, `var(--ink-muted)`…; lista completa en `src/styles/tokens.css`). Cortes: 520, 640, 720, 900 y 1100px.

## 5. Haz / no hagas

**Haz**

- Alinea las cifras a la derecha y usa `Money` siempre; en una columna, todas con los mismos decimales.
- Escribe textos concretos: «Nueva cuenta», «Eliminar cuenta», «¿Eliminar “Ahorros”?». El botón dice lo que hace.
- Da a cada acción destructiva un `ConfirmDialog` que explique la consecuencia (qué se borra, qué pasa con los movimientos).
- Avisa cuando falten tipos de cambio (`missingRates`) con un `notice`: nunca inventes ni ocultes el dato.
- Objetivos táctiles de 44px (las primitivas ya lo cumplen; no uses `size="sm"` en móvil).
- Prueba a 360px y en tema oscuro.

**No hagas**

- Colores literales, `box-shadow`, degradados, `border-radius` mayores de 6px, fondos translúcidos o desenfoques.
- Tarjetas dentro de tarjetas, rejillas de «tarjetas KPI», iconos dentro de círculos o cuadros tintados, bordes laterales gruesos de color, emojis.
- Dinero con `toFixed`, `Number(...)` o `Intl` a mano: solo `Money`, `MoneyInput` y `@/lib/money`.
- Color como único indicador: acompaña con signo, texto o icono.
- Datos de ejemplo, «próximamente» o botones sin función.
- `<main>` o un segundo `<h1>` en la página; `position: fixed` (lo gestiona el armazón).
- `alert()`/`confirm()` nativos.

## 6. Gráficos

```tsx
const chart = useChartTheme(); // se recalcula al cambiar de tema
<ResponsiveContainer width="100%" height={260}>
  <BarChart data={data}>
    <CartesianGrid {...chart.grid} />
    <XAxis dataKey="label" {...chart.axis} />
    <YAxis {...chart.axis} width={72} tickFormatter={(v: number) => formatMoney(v, baseCurrency, locale, { compact: true })} />
    <Tooltip {...chart.tooltip} formatter={(v) => formatMoney(Number(v), baseCurrency, locale)} />
    <Bar dataKey="income" name="Ingresos" fill={chart.colors.positive} {...chart.bar} />
    <Bar dataKey="expense" name="Gastos" fill={chart.colors.negative} {...chart.bar} />
  </BarChart>
</ResponsiveContainer>
```

- Ingresos `colors.positive`, gastos `colors.negative`, serie única `colors.accent`.
- Varias series sin color propio: `chart.categorical[i % 8]` (8 colores validados ≥ 3:1 en ambos temas).
- Series con el color de la categoría o la cuenta: `seriesColor(category.color, chart)`.
- Anillo: `<Pie {...chart.pie} />`. Líneas y áreas: `{...chart.line}`.
- Los valores que llegan a Recharts son enteros en unidad mínima: formatea ejes y tooltip con `formatMoney`.
- Todo gráfico lleva al lado la misma información en texto o tabla (accesible y útil sin el gráfico), y su estado vacío.

## 7. Tema

`Settings.theme` (`system` | `light` | `dark`). El armazón fija `data-theme` en `<html>` y lo recuerda en `localStorage` (`organizador-financiero:tema`) para que `index.html` lo aplique antes de cargar. La página de ajustes solo llama a `updateSettings({ theme })`.
