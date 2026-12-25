/**
 * Sistema de diseño «Negro y lima» (opción D).
 * Importa siempre desde `@/ui`. Guía de uso: docs/DISENO.md.
 */
export { cx } from './cx';

// Acciones
export { Button, IconButton, LinkButton } from './Button';
export type { ButtonProps, ButtonSize, ButtonVariant, IconButtonProps, LinkButtonProps } from './Button';
export { Menu } from './Menu';
export type { MenuItem, MenuProps } from './Menu';

// Formularios
export { Field, Input, Select, Textarea, useFieldControl } from './Field';
export type {
  FieldProps,
  InputProps,
  SelectOption,
  SelectOptionGroup,
  SelectProps,
  TextareaProps,
} from './Field';
export { Checkbox } from './Checkbox';
export type { CheckboxProps } from './Checkbox';
export { Switch } from './Switch';
export type { SwitchProps } from './Switch';
export { MoneyInput } from './MoneyInput';
export type { MoneyInputProps } from './MoneyInput';
export { DateInput } from './DateInput';
export type { DateInputProps } from './DateInput';
export { MonthPicker } from './MonthPicker';
export type { MonthPickerProps } from './MonthPicker';
export { SegmentedControl } from './SegmentedControl';
export type { SegmentedControlProps, SegmentedOption } from './SegmentedControl';
export { ColorPicker } from './ColorPicker';
export type { ColorPickerProps } from './ColorPicker';
export { IconPicker } from './IconPicker';
export type { IconPickerProps } from './IconPicker';

// Navegación dentro de la página
export { TabPanel, Tabs } from './Tabs';
export type { TabItem, TabPanelProps, TabsProps } from './Tabs';

// Capas
export { Dialog } from './Dialog';
export type { DialogProps } from './Dialog';
export { ConfirmDialog } from './ConfirmDialog';
export type { ConfirmDialogProps } from './ConfirmDialog';
export { Sheet } from './Sheet';
export type { SheetProps } from './Sheet';
export { ToastProvider, useToast } from './Toast';
export type { ToastApi, ToastOptions, ToastTone } from './Toast';

// Datos
export { Money } from './Money';
export type { MoneyProps, MoneyTone } from './Money';
export { Ledger, LedgerGroup, LedgerHeader, LedgerRow, LedgerTotal, Table } from './Ledger';
export type {
  LedgerDetail,
  LedgerGroupProps,
  LedgerHeaderProps,
  LedgerProps,
  LedgerRowProps,
  LedgerTotalProps,
  TableColumn,
  TableProps,
} from './Ledger';
export { Stat, StatGroup } from './Stat';
export type { StatDelta, StatGroupProps, StatProps } from './Stat';
export { ProgressBar, progressState } from './ProgressBar';
export type { ProgressBarProps, ProgressState } from './ProgressBar';
export { Badge } from './Badge';
export type { BadgeProps, BadgeTone } from './Badge';
export {
  CATEGORY_ICON_COMPONENTS,
  CATEGORY_ICON_LABELS,
  CategoryIcon,
  resolveCategoryIcon,
} from './categoryIcons';
export type { CategoryIconProps } from './categoryIcons';

// Estructura y estados
export { PageHeader } from './PageHeader';
export type { PageHeaderProps } from './PageHeader';
export { EmptyState } from './EmptyState';
export type { EmptyStateProps } from './EmptyState';
export { LoadingBlock, Skeleton } from './Skeleton';
export type { LoadingBlockProps, SkeletonProps } from './Skeleton';
export { ErrorBoundary, ErrorScreen } from './ErrorBoundary';
export type { ErrorBoundaryProps, ErrorScreenProps } from './ErrorBoundary';

// Contexto de formato y gráficos
export { FormatProvider, useFormat } from './format';
export type { FormatContextValue } from './format';
export { getChartTheme, resolveTheme, seriesColor, useChartTheme } from './chartTheme';
export type { ChartTheme, ResolvedTheme } from './chartTheme';
