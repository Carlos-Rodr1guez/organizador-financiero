/**
 * Tema de gráficos para Recharts, leído de los tokens CSS del tema activo.
 *
 *   const chart = useChartTheme();
 *   <BarChart data={…}>
 *     <CartesianGrid {...chart.grid} />
 *     <XAxis dataKey="label" {...chart.axis} />
 *     <YAxis {...chart.axis} width={64} tickFormatter={…} />
 *     <Tooltip {...chart.tooltip} />
 *     <Bar dataKey="income" fill={chart.colors.positive} {...chart.bar} />
 *   </BarChart>
 *
 * Reglas: ingresos = `colors.positive`, gastos = `colors.negative` (además
 * de la trama, para distinguirlos sin color); una sola serie = `colors.accent`
 * (lima en oscuro, negro en claro); la serie de comparación o periodo anterior
 * = `colors.secondary` (gris en oscuro, lima en claro); series por categoría =
 * `categorical` en orden (o el color propio pasado por `seriesColor`).
 * Nunca colores literales en un gráfico.
 *
 * Impresión: los colores se resuelven en JS, así que el `@media print` de
 * Reportes no los alcanza. Mientras se imprime esa página `useChartTheme`
 * devuelve la paleta de papel (`PRINT`): tinta sobre blanco, sin lima.
 */
import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

export type ResolvedTheme = 'light' | 'dark';

export interface ChartTheme {
  theme: ResolvedTheme;
  colors: {
    ink: string;
    muted: string;
    faint: string;
    paper: string;
    raised: string;
    rule: string;
    /** Borde de una capa que flota sobre la tarjeta (tooltip): ≥ 3:1. */
    ruleStrong: string;
    grid: string;
    /** Serie principal: lima en oscuro, negro en claro (el lima no se ve sobre blanco). */
    accent: string;
    /** Serie secundaria o de comparación: gris en oscuro, lima en claro. */
    secondary: string;
    positive: string;
    negative: string;
    warning: string;
  };
  /** Paleta categórica (8 colores, ≥ 3:1 sobre el fondo en ambos temas). Recórrela en orden. */
  categorical: readonly string[];
  fontFamily: string;
  /** Props para `<XAxis>` / `<YAxis>`: Figtree 12px con cifras tabulares. */
  axis: {
    stroke: string;
    tickLine: false;
    axisLine: { stroke: string };
    tick: {
      fill: string;
      fontSize: number;
      fontFamily: string;
      style: { fontVariantNumeric: 'tabular-nums' };
    };
    tickMargin: number;
  };
  /** Props para `<CartesianGrid>`: solo líneas horizontales, finas. */
  grid: { stroke: string; strokeDasharray: string; vertical: false };
  /** Props para `<Tooltip>`. */
  tooltip: {
    contentStyle: Record<string, string | number>;
    labelStyle: Record<string, string | number>;
    itemStyle: Record<string, string | number>;
    cursor: { fill: string; stroke: string; strokeWidth: number };
    separator: string;
    isAnimationActive: boolean;
  };
  /** Props para `<Legend>`. */
  legend: { iconType: 'square'; iconSize: number; wrapperStyle: Record<string, string | number> };
  /** Props comunes para `<Bar>`: esquinas superiores redondeadas (4px) y animación sobria. */
  bar: { radius: [number, number, number, number]; maxBarSize: number } & ChartMotion;
  /** Props comunes para `<Line>` / `<Area>`. */
  line: { strokeWidth: number; dot: false; activeDot: { r: number; strokeWidth: number } } & ChartMotion;
  /** Props comunes para `<Pie>` (anillo con separación del color de la tarjeta). */
  pie: { stroke: string; strokeWidth: number; innerRadius: string; outerRadius: string } & ChartMotion;
}

interface ChartMotion {
  isAnimationActive: boolean;
  animationDuration: number;
  animationEasing: 'ease-out';
}

interface Palette {
  ink: string;
  muted: string;
  faint: string;
  paper: string;
  raised: string;
  rule: string;
  ruleStrong: string;
  grid: string;
  accent: string;
  secondary: string;
  positive: string;
  negative: string;
  warning: string;
  categorical: readonly string[];
}

// Reserva para entornos sin CSS (tests). Debe coincidir con `styles/tokens.css`.
const FALLBACK: Record<ResolvedTheme, Palette> = {
  light: {
    ink: '#111312',
    muted: '#4a4e47',
    faint: '#666b62',
    paper: '#ffffff',
    raised: '#ffffff',
    rule: '#e4e6e1',
    ruleStrong: '#8b9085',
    grid: '#eef0eb',
    accent: '#111312',
    secondary: '#d4f56b',
    positive: '#166534',
    negative: '#b91c1c',
    warning: '#8a5a00',
    categorical: ['#111312', '#c2410c', '#b45309', '#2563eb', '#7c3aed', '#0f766e', '#be185d', '#6b7280'],
  },
  dark: {
    ink: '#f1f3ee',
    muted: '#c9cdc4',
    faint: '#9aa095',
    paper: '#0c0d0c',
    raised: '#161815',
    rule: '#262925',
    ruleStrong: '#666b61',
    grid: '#1f221e',
    accent: '#d4f56b',
    secondary: '#3a3e37',
    positive: '#6fdc8c',
    negative: '#ff8a7a',
    warning: '#ffb454',
    categorical: ['#d4f56b', '#ff8a7a', '#ffb454', '#7cb7ff', '#c4a1ff', '#5fd4c4', '#ff9ecb', '#a9afa3'],
  },
};

/**
 * Paleta de papel. Debe coincidir con el bloque `@media print` de
 * `src/pages/reportes/reportes.css`. La serie secundaria va en gris: el lima
 * del tema claro no se ve sobre papel.
 */
const PRINT: Palette = {
  ...FALLBACK.light,
  ink: '#000000',
  muted: '#333333',
  faint: '#555555',
  rule: '#bbbbbb',
  ruleStrong: '#777777',
  grid: '#dddddd',
  secondary: '#8b9085',
};

/**
 * Familia y tamaño de las etiquetas de eje. `TICK_FONT` en
 * `src/charts/ChartFrame.tsx` debe nombrar exactamente esta fuente y tamaño.
 */
const FONT_SANS = "'Figtree Variable', system-ui, sans-serif";
const TICK_FONT_SIZE = 12;
const DARK_QUERY = '(prefers-color-scheme: dark)';
/** Página con hoja de impresión propia (mismo criterio que `:has(.reportes)` en su CSS). */
const PRINT_ROOT = '.reportes';

function systemPrefersDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;
}

/** Tema efectivo ahora mismo: el de `data-theme` o, si no hay, el del sistema. */
export function resolveTheme(): ResolvedTheme {
  const forced = document.documentElement.dataset.theme;
  if (forced === 'light' || forced === 'dark') return forced;
  return systemPrefersDark() ? 'dark' : 'light';
}

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Construye el tema leyendo los tokens CSS vigentes (no reactivo: usa `useChartTheme` en componentes).
 * Con `print` devuelve la paleta de papel sin consultar el CSS (al dispararse
 * `beforeprint` el navegador aún no aplica `@media print`) y sin animaciones.
 */
export function getChartTheme(options: { print?: boolean } = {}): ChartTheme {
  const print = options.print === true;
  const theme = print ? 'light' : resolveTheme();
  const fallback = print ? PRINT : FALLBACK[theme];
  const styles = print ? null : getComputedStyle(document.documentElement);
  const token = (name: string, reserve: string): string =>
    styles?.getPropertyValue(name).trim() || reserve;

  const colors = {
    ink: token('--ink', fallback.ink),
    muted: token('--ink-muted', fallback.muted),
    faint: token('--ink-faint', fallback.faint),
    paper: token('--paper', fallback.paper),
    raised: token('--paper-raised', fallback.raised),
    rule: token('--rule', fallback.rule),
    ruleStrong: token('--rule-strong', fallback.ruleStrong),
    grid: token('--chart-grid', fallback.grid),
    accent: token('--chart-1', fallback.accent),
    secondary: token('--chart-secondary', fallback.secondary),
    positive: token('--positive', fallback.positive),
    negative: token('--negative', fallback.negative),
    warning: token('--warning', fallback.warning),
  };
  const categorical = fallback.categorical.map((reserve, index) => token(`--chart-${index + 1}`, reserve));
  const motion: ChartMotion = {
    isAnimationActive: !print && !prefersReducedMotion(),
    animationDuration: 220,
    animationEasing: 'ease-out',
  };

  return {
    theme,
    colors,
    categorical,
    fontFamily: FONT_SANS,
    axis: {
      stroke: colors.grid,
      tickLine: false,
      axisLine: { stroke: colors.grid },
      tick: {
        fill: colors.faint,
        fontSize: TICK_FONT_SIZE,
        fontFamily: FONT_SANS,
        style: { fontVariantNumeric: 'tabular-nums' },
      },
      tickMargin: 8,
    },
    grid: { stroke: colors.grid, strokeDasharray: '0', vertical: false },
    tooltip: {
      contentStyle: {
        background: colors.raised,
        border: `1px solid ${colors.ruleStrong}`,
        borderRadius: 12,
        boxShadow: 'none',
        padding: '8px 12px',
        fontFamily: FONT_SANS,
        fontVariantNumeric: 'tabular-nums',
        fontSize: 13,
        fontWeight: 500,
        color: colors.ink,
      },
      labelStyle: {
        marginBottom: 4,
        fontFamily: FONT_SANS,
        fontSize: 12,
        fontWeight: 600,
        color: colors.muted,
      },
      itemStyle: { padding: 0, color: colors.ink },
      cursor: { fill: colors.grid, stroke: colors.rule, strokeWidth: 1 },
      separator: '  ',
      isAnimationActive: false,
    },
    legend: {
      iconType: 'square',
      iconSize: 10,
      wrapperStyle: { fontFamily: FONT_SANS, fontSize: 12, fontWeight: 500, color: colors.muted },
    },
    bar: { radius: [4, 4, 0, 0], maxBarSize: 40, ...motion },
    line: { strokeWidth: 2, dot: false, activeDot: { r: 4, strokeWidth: 0 }, ...motion },
    pie: { stroke: colors.raised, strokeWidth: 2, innerRadius: '58%', outerRadius: '92%', ...motion },
  };
}

/**
 * Tema de gráficos reactivo: se recalcula cuando cambia `data-theme` (ajustes)
 * o la preferencia de color del sistema, y pasa a la paleta de papel mientras
 * se imprime la página de reportes (la única con hoja de impresión).
 */
export function useChartTheme(): ChartTheme {
  const [theme, setTheme] = useState<ChartTheme>(getChartTheme);

  useEffect(() => {
    const update = () => setTheme(getChartTheme());
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const media = typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null;
    media?.addEventListener('change', update);
    // Síncrono: el navegador toma la instantánea de impresión justo después
    // de `beforeprint`, sin esperar al siguiente render programado.
    const toPaper = () => {
      if (document.querySelector(PRINT_ROOT) === null) return;
      flushSync(() => setTheme(getChartTheme({ print: true })));
    };
    window.addEventListener('beforeprint', toPaper);
    window.addEventListener('afterprint', update);
    return () => {
      observer.disconnect();
      media?.removeEventListener('change', update);
      window.removeEventListener('beforeprint', toPaper);
      window.removeEventListener('afterprint', update);
    };
  }, []);

  return theme;
}

function parseHex(hex: string): [number, number, number] | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  const digits = match?.[1];
  if (!digits) return null;
  const full = digits.length === 3 ? digits.replace(/./g, (char) => char + char) : digits;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

/**
 * Color de usuario (cuenta o categoría, de `PALETTE`) ajustado para leerse
 * sobre el fondo del tema: se mezcla con la tinta (20 % en claro, 40 % en
 * oscuro), igual que la clase `.swatch-ink`. Úsalo para pintar series con el
 * color propio de cada categoría.
 */
export function seriesColor(color: string, chart: ChartTheme): string {
  const source = parseHex(color);
  const ink = parseHex(chart.colors.ink);
  if (!source || !ink) return color;
  const amount = chart.theme === 'dark' ? 0.4 : 0.2;
  const mixed = source.map((channel, index) =>
    Math.round(channel * (1 - amount) + (ink[index] ?? channel) * amount),
  );
  return `#${mixed.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}
