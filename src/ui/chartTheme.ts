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
 * Reglas: ingresos = `colors.positive`, gastos = `colors.negative`, una sola
 * serie neutra = `colors.accent`; series por categoría = `categorical` en
 * orden (o el color propio de la categoría pasado por `seriesColor`).
 * Nunca colores literales en un gráfico.
 */
import { useEffect, useState } from 'react';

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
    grid: string;
    accent: string;
    positive: string;
    negative: string;
    warning: string;
  };
  /** Paleta categórica (8 colores, ≥ 3:1 sobre el fondo en ambos temas). Recórrela en orden. */
  categorical: readonly string[];
  fontFamily: string;
  monoFontFamily: string;
  /** Props para `<XAxis>` / `<YAxis>`. */
  axis: {
    stroke: string;
    tickLine: false;
    axisLine: { stroke: string };
    tick: { fill: string; fontSize: number; fontFamily: string };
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
  /** Props comunes para `<Bar>`: esquinas casi rectas y animación sobria. */
  bar: { radius: [number, number, number, number]; maxBarSize: number } & ChartMotion;
  /** Props comunes para `<Line>` / `<Area>`. */
  line: { strokeWidth: number; dot: false; activeDot: { r: number; strokeWidth: number } } & ChartMotion;
  /** Props comunes para `<Pie>` (anillo con separación del color del papel). */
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
  grid: string;
  accent: string;
  positive: string;
  negative: string;
  warning: string;
  categorical: readonly string[];
}

// Reserva para entornos sin CSS (tests). Debe coincidir con `styles/tokens.css`.
const FALLBACK: Record<ResolvedTheme, Palette> = {
  light: {
    ink: '#1b1a17',
    muted: '#55514a',
    faint: '#6b665a',
    paper: '#f4f1ea',
    raised: '#fbf9f4',
    rule: '#d6cfc0',
    grid: '#ddd6c8',
    accent: '#1f4d3a',
    positive: '#1f6b4a',
    negative: '#a63d2a',
    warning: '#855c00',
    categorical: ['#1f4d3a', '#a63d2a', '#a8730f', '#2f5f8a', '#7a4a82', '#23787a', '#8a5a44', '#5a6675'],
  },
  dark: {
    ink: '#e9e5d9',
    muted: '#b3b5aa',
    faint: '#8e9389',
    paper: '#101614',
    raised: '#18201d',
    rule: '#2a3631',
    grid: '#222d28',
    accent: '#7cc7a0',
    positive: '#7cc7a0',
    negative: '#ec9580',
    warning: '#dcb55c',
    categorical: ['#7cc7a0', '#ec9580', '#dcb55c', '#82b4e0', '#c9a0d2', '#6ccac5', '#cfa188', '#a9b4c0'],
  },
};

const FONT_SANS = "'IBM Plex Sans', system-ui, sans-serif";
const FONT_MONO = "'IBM Plex Mono', ui-monospace, monospace";
const DARK_QUERY = '(prefers-color-scheme: dark)';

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

/** Construye el tema leyendo los tokens CSS vigentes (no reactivo: usa `useChartTheme` en componentes). */
export function getChartTheme(): ChartTheme {
  const theme = resolveTheme();
  const fallback = FALLBACK[theme];
  const styles = getComputedStyle(document.documentElement);
  const token = (name: string, reserve: string): string =>
    styles.getPropertyValue(name).trim() || reserve;

  const colors = {
    ink: token('--ink', fallback.ink),
    muted: token('--ink-muted', fallback.muted),
    faint: token('--ink-faint', fallback.faint),
    paper: token('--paper', fallback.paper),
    raised: token('--paper-raised', fallback.raised),
    rule: token('--rule', fallback.rule),
    grid: token('--chart-grid', fallback.grid),
    accent: token('--accent', fallback.accent),
    positive: token('--positive', fallback.positive),
    negative: token('--negative', fallback.negative),
    warning: token('--warning', fallback.warning),
  };
  const categorical = fallback.categorical.map((reserve, index) => token(`--chart-${index + 1}`, reserve));
  const motion: ChartMotion = {
    isAnimationActive: !prefersReducedMotion(),
    animationDuration: 220,
    animationEasing: 'ease-out',
  };

  return {
    theme,
    colors,
    categorical,
    fontFamily: FONT_SANS,
    monoFontFamily: FONT_MONO,
    axis: {
      stroke: colors.rule,
      tickLine: false,
      axisLine: { stroke: colors.rule },
      tick: { fill: colors.muted, fontSize: 12, fontFamily: FONT_MONO },
      tickMargin: 8,
    },
    grid: { stroke: colors.grid, strokeDasharray: '0', vertical: false },
    tooltip: {
      contentStyle: {
        background: colors.raised,
        border: `1px solid ${colors.ink}`,
        borderRadius: 4,
        boxShadow: 'none',
        padding: '8px 12px',
        fontFamily: FONT_MONO,
        fontSize: 13,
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
      cursor: { fill: colors.rule, stroke: colors.rule, strokeWidth: 1 },
      separator: '  ',
      isAnimationActive: false,
    },
    legend: {
      iconType: 'square',
      iconSize: 10,
      wrapperStyle: { fontFamily: FONT_SANS, fontSize: 13, color: colors.muted },
    },
    bar: { radius: [2, 2, 0, 0], maxBarSize: 40, ...motion },
    line: { strokeWidth: 2, dot: false, activeDot: { r: 4, strokeWidth: 0 }, ...motion },
    pie: { stroke: colors.paper, strokeWidth: 2, innerRadius: '58%', outerRadius: '92%', ...motion },
  };
}

/**
 * Tema de gráficos reactivo: se recalcula cuando cambia `data-theme` (ajustes)
 * o la preferencia de color del sistema.
 */
export function useChartTheme(): ChartTheme {
  const [theme, setTheme] = useState<ChartTheme>(getChartTheme);

  useEffect(() => {
    const update = () => setTheme(getChartTheme());
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const media = typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null;
    media?.addEventListener('change', update);
    return () => {
      observer.disconnect();
      media?.removeEventListener('change', update);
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
