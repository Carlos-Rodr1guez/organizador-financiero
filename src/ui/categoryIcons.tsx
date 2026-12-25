import type { CSSProperties } from 'react';
import {
  Baby,
  Banknote,
  BookOpen,
  Briefcase,
  Bus,
  Car,
  CircleEllipsis,
  Clapperboard,
  Coffee,
  CreditCard,
  Dumbbell,
  Fuel,
  Gamepad2,
  Gift,
  GraduationCap,
  HandCoins,
  HeartPulse,
  House,
  Landmark,
  Laptop,
  Music,
  PawPrint,
  PiggyBank,
  Pill,
  Plane,
  Receipt,
  Repeat,
  Scissors,
  Shield,
  Shirt,
  ShoppingCart,
  Smartphone,
  Store,
  Tag,
  TrendingUp,
  Utensils,
  Wallet,
  Wifi,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import {
  CATEGORY_ICONS,
  FALLBACK_CATEGORY_ICON,
  type CategoryIconName,
} from '@/domain/constants';
import { cx } from './cx';

/** Nombre guardado (kebab-case de lucide) → componente. Debe cubrir `CATEGORY_ICONS`. */
export const CATEGORY_ICON_COMPONENTS: Record<CategoryIconName, LucideIcon> = {
  tag: Tag,
  utensils: Utensils,
  'shopping-cart': ShoppingCart,
  coffee: Coffee,
  house: House,
  zap: Zap,
  wifi: Wifi,
  smartphone: Smartphone,
  bus: Bus,
  car: Car,
  fuel: Fuel,
  plane: Plane,
  'heart-pulse': HeartPulse,
  pill: Pill,
  dumbbell: Dumbbell,
  'graduation-cap': GraduationCap,
  'book-open': BookOpen,
  clapperboard: Clapperboard,
  'gamepad-2': Gamepad2,
  music: Music,
  shirt: Shirt,
  scissors: Scissors,
  gift: Gift,
  'paw-print': PawPrint,
  baby: Baby,
  wrench: Wrench,
  shield: Shield,
  receipt: Receipt,
  landmark: Landmark,
  'credit-card': CreditCard,
  wallet: Wallet,
  'piggy-bank': PiggyBank,
  banknote: Banknote,
  briefcase: Briefcase,
  laptop: Laptop,
  'trending-up': TrendingUp,
  'hand-coins': HandCoins,
  store: Store,
  repeat: Repeat,
  'circle-ellipsis': CircleEllipsis,
};

/** Nombre en español de cada icono, para lectores de pantalla y `title`. */
export const CATEGORY_ICON_LABELS: Record<CategoryIconName, string> = {
  tag: 'Etiqueta',
  utensils: 'Cubiertos',
  'shopping-cart': 'Carrito de compras',
  coffee: 'Café',
  house: 'Casa',
  zap: 'Electricidad',
  wifi: 'Internet',
  smartphone: 'Teléfono',
  bus: 'Autobús',
  car: 'Auto',
  fuel: 'Combustible',
  plane: 'Avión',
  'heart-pulse': 'Salud',
  pill: 'Medicinas',
  dumbbell: 'Deporte',
  'graduation-cap': 'Estudios',
  'book-open': 'Libro',
  clapperboard: 'Cine',
  'gamepad-2': 'Videojuegos',
  music: 'Música',
  shirt: 'Ropa',
  scissors: 'Peluquería',
  gift: 'Regalo',
  'paw-print': 'Mascotas',
  baby: 'Bebé',
  wrench: 'Reparaciones',
  shield: 'Seguro',
  receipt: 'Recibo',
  landmark: 'Banco',
  'credit-card': 'Tarjeta',
  wallet: 'Billetera',
  'piggy-bank': 'Alcancía',
  banknote: 'Billete',
  briefcase: 'Trabajo',
  laptop: 'Computadora',
  'trending-up': 'Inversión',
  'hand-coins': 'Préstamo',
  store: 'Tienda',
  repeat: 'Recurrente',
  'circle-ellipsis': 'Otros',
};

function isCategoryIconName(name: string): name is CategoryIconName {
  return (CATEGORY_ICONS as readonly string[]).includes(name);
}

/** Componente lucide de un nombre guardado; si no se reconoce, la etiqueta genérica. */
export function resolveCategoryIcon(name: string | undefined): LucideIcon {
  const key = name !== undefined && isCategoryIconName(name) ? name : FALLBACK_CATEGORY_ICON;
  return CATEGORY_ICON_COMPONENTS[key];
}

export interface CategoryIconProps {
  /** Nombre guardado en `Category.icon`. */
  name: string | undefined;
  /** Color de la categoría (hex). Se ajusta solo para leerse en el tema activo. */
  color?: string;
  /** Tamaño en píxeles. Por defecto 20. */
  size?: number;
  className?: string;
}

/** Icono de una categoría, en su color, sin caja de fondo. Decorativo: el nombre va al lado. */
export function CategoryIcon({ name, color, size = 20, className }: CategoryIconProps) {
  const Icon = resolveCategoryIcon(name);
  return (
    <Icon
      aria-hidden="true"
      width={size}
      height={size}
      strokeWidth={1.5}
      className={cx(color !== undefined && 'swatch-ink', className)}
      style={color !== undefined ? ({ '--swatch': color, flex: 'none' } as CSSProperties) : { flex: 'none' }}
    />
  );
}
