import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import type { YearMonth } from '@/domain/types';
import { currentMonth, formatMonth, nextMonth, previousMonth } from '@/lib/dates';
import { IconButton } from './Button';
import { cx } from './cx';
import { useFormat } from './format';
import { usePopover } from './usePopover';
import './MonthPicker.css';

export interface MonthPickerProps {
  /** Mes seleccionado, `YYYY-MM`. */
  value: YearMonth;
  onChange: (month: YearMonth) => void;
  /** Primer mes permitido (`YYYY-MM`). */
  min?: YearMonth;
  /** Último mes permitido (`YYYY-MM`). */
  max?: YearMonth;
  /** Nombre accesible del grupo. */
  label?: string;
  className?: string;
}

const MONTH_INDEXES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;
const GRID_COLUMNS = 4;

function toMonth(year: number, monthIndex: number): YearMonth {
  return `${String(year).padStart(4, '0')}-${String(monthIndex + 1).padStart(2, '0')}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Selector de mes: flechas anterior/siguiente y un botón central que abre la
 * rejilla de meses con cambio de año. Para presupuestos, reportes e inicio.
 */
export function MonthPicker({
  value,
  onChange,
  min,
  max,
  label = 'Mes',
  className,
}: MonthPickerProps) {
  const { locale } = useFormat();
  const [open, setOpen] = useState(false);
  const selectedYear = Number(value.slice(0, 4));
  const selectedIndex = Number(value.slice(5, 7)) - 1;
  const [viewYear, setViewYear] = useState(selectedYear);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const containerRef = usePopover<HTMLDivElement>(open, () => setOpen(false), triggerRef);
  const panelId = useId();

  const monthNames = useMemo(() => {
    let formatter: Intl.DateTimeFormat;
    try {
      formatter = new Intl.DateTimeFormat(locale, { month: 'short' });
    } catch {
      formatter = new Intl.DateTimeFormat('es-PE', { month: 'short' });
    }
    return MONTH_INDEXES.map((index) => formatter.format(new Date(2024, index, 1)).replace('.', ''));
  }, [locale]);

  const isAllowed = (month: YearMonth): boolean =>
    (min === undefined || month >= min) && (max === undefined || month <= max);

  const previous = previousMonth(value);
  const next = nextMonth(value);
  const today = currentMonth();

  useEffect(() => {
    if (!open) return;
    const grid = gridRef.current;
    const target =
      grid?.querySelector<HTMLButtonElement>('[aria-pressed="true"]:not(:disabled)') ??
      grid?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    target?.focus();
  }, [open]);

  const toggle = () => {
    if (!open) setViewYear(selectedYear);
    setOpen(!open);
  };

  const pick = (month: YearMonth) => {
    onChange(month);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onGridKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const offsets: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -GRID_COLUMNS,
      ArrowDown: GRID_COLUMNS,
    };
    const offset = offsets[event.key];
    if (offset === undefined) return;
    const buttons = Array.from(gridRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
    const current = buttons.findIndex((button) => button === document.activeElement);
    if (current === -1) return;
    event.preventDefault();
    let index = current + offset;
    while (index >= 0 && index < buttons.length && buttons[index]?.disabled) index += Math.sign(offset);
    buttons[index]?.focus();
  };

  return (
    <div
      ref={containerRef}
      className={cx('ui-month-picker', className)}
      role="group"
      aria-label={label}
    >
      <IconButton
        label="Mes anterior"
        size="sm"
        disabled={!isAllowed(previous)}
        onClick={() => onChange(previous)}
      >
        <ChevronLeft />
      </IconButton>
      <button
        ref={triggerRef}
        type="button"
        className="ui-month-picker__trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={toggle}
      >
        <span>{capitalize(formatMonth(value, locale, 'long'))}</span>
        <ChevronDown aria-hidden="true" />
      </button>
      <IconButton
        label="Mes siguiente"
        size="sm"
        disabled={!isAllowed(next)}
        onClick={() => onChange(next)}
      >
        <ChevronRight />
      </IconButton>

      {open && (
        <div id={panelId} className="ui-month-picker__panel" role="dialog" aria-label="Elegir mes">
          <div className="ui-month-picker__year">
            <IconButton
              label="Año anterior"
              size="sm"
              disabled={min !== undefined && toMonth(viewYear - 1, 11) < min}
              onClick={() => setViewYear(viewYear - 1)}
            >
              <ChevronLeft />
            </IconButton>
            <span className="ui-month-picker__year-label" aria-live="polite">
              {viewYear}
            </span>
            <IconButton
              label="Año siguiente"
              size="sm"
              disabled={max !== undefined && toMonth(viewYear + 1, 0) > max}
              onClick={() => setViewYear(viewYear + 1)}
            >
              <ChevronRight />
            </IconButton>
          </div>
          <div ref={gridRef} className="ui-month-picker__grid" onKeyDown={onGridKeyDown}>
            {MONTH_INDEXES.map((index) => {
              const month = toMonth(viewYear, index);
              const selected = viewYear === selectedYear && index === selectedIndex;
              return (
                <button
                  key={month}
                  type="button"
                  className="ui-month-picker__month"
                  aria-pressed={selected}
                  aria-label={capitalize(formatMonth(month, locale, 'long'))}
                  data-current={month === today || undefined}
                  disabled={!isAllowed(month)}
                  onClick={() => pick(month)}
                >
                  {monthNames[index]}
                </button>
              );
            })}
          </div>
          {value !== today && isAllowed(today) && (
            <button type="button" className="ui-month-picker__today" onClick={() => pick(today)}>
              Ir al mes actual
            </button>
          )}
        </div>
      )}
    </div>
  );
}
