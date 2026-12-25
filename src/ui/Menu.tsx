import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { EllipsisVertical } from 'lucide-react';
import { cx } from './cx';
import { usePopover } from './usePopover';
import './Button.css';
import './Menu.css';

export interface MenuItem {
  id: string;
  label: string;
  /** Icono opcional (lucide). */
  icon?: ReactNode;
  onSelect: () => void;
  /** Acción destructiva: se pinta en teja. Confírmala con `ConfirmDialog`. */
  danger?: boolean;
  disabled?: boolean;
  /** Dibuja una regla sobre este elemento para separar grupos. */
  separatorBefore?: boolean;
}

export interface MenuProps {
  /** Nombre accesible del menú y, si el botón es solo icono, del botón («Acciones de Ahorros»). */
  label: string;
  items: readonly MenuItem[];
  /**
   * Contenido visible del botón. Si se omite, el botón es un icono de tres
   * puntos; si se pasa (texto y/o icono), es un botón con borde.
   */
  trigger?: ReactNode;
  /** Borde del botón con el que se alinea el menú. Por defecto `end` (derecha). */
  align?: 'start' | 'end';
  disabled?: boolean;
  className?: string;
}

/**
 * Menú desplegable de acciones de un elemento (editar, duplicar, archivar,
 * eliminar). Teclado: Intro/Espacio/↓ abren; ↑ ↓ Inicio Fin recorren; una
 * letra salta al elemento que empieza por ella; Escape cierra.
 */
export function Menu({ label, items, trigger, align = 'end', disabled = false, className }: MenuProps) {
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);
  const focusOnOpen = useRef<'first' | 'last'>('first');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const containerRef = usePopover<HTMLDivElement>(open, () => setOpen(false), triggerRef);
  const menuId = useId();

  const itemButtons = (): HTMLButtonElement[] =>
    Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);

  // Si no cabe hacia abajo y sí hacia arriba, se abre hacia arriba.
  useLayoutEffect(() => {
    if (!open) return;
    const list = listRef.current;
    const button = triggerRef.current;
    if (!list || !button) return;
    const buttonRect = button.getBoundingClientRect();
    const needed = list.offsetHeight + 8;
    const below = window.innerHeight - buttonRect.bottom;
    setOpenUp(below < needed && buttonRect.top > needed);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const buttons = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
    );
    const target = focusOnOpen.current === 'last' ? buttons[buttons.length - 1] : buttons[0];
    target?.focus();
  }, [open]);

  const openMenu = (focus: 'first' | 'last') => {
    focusOnOpen.current = focus;
    setOpenUp(false);
    setOpen(true);
  };

  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  };

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openMenu(event.key === 'ArrowUp' ? 'last' : 'first');
    }
  };

  const onListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = itemButtons();
    if (buttons.length === 0) return;
    const current = buttons.findIndex((button) => button === document.activeElement);
    let next: HTMLButtonElement | undefined;
    if (event.key === 'ArrowDown') next = buttons[(current + 1) % buttons.length];
    else if (event.key === 'ArrowUp') next = buttons[(current - 1 + buttons.length) % buttons.length];
    else if (event.key === 'Home') next = buttons[0];
    else if (event.key === 'End') next = buttons[buttons.length - 1];
    else if (event.key === 'Tab') {
      // Tab sale del menú: se cierra y el foco sigue su curso desde el botón.
      close(true);
      return;
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const letter = event.key.toLocaleLowerCase();
      const ordered = [...buttons.slice(current + 1), ...buttons.slice(0, current + 1)];
      next = ordered.find((button) => button.textContent?.trim().toLocaleLowerCase().startsWith(letter));
      if (!next) return;
    } else return;
    event.preventDefault();
    next?.focus();
  };

  return (
    <div ref={containerRef} className={cx('ui-menu', className)}>
      <button
        ref={triggerRef}
        type="button"
        className={cx(
          'ui-button',
          trigger === undefined ? 'ui-icon-button ui-button--ghost' : 'ui-button--secondary',
        )}
        aria-label={trigger === undefined ? label : undefined}
        title={trigger === undefined ? label : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => (open ? close(false) : openMenu('first'))}
        onKeyDown={onTriggerKeyDown}
      >
        {trigger === undefined ? <EllipsisVertical aria-hidden="true" /> : trigger}
      </button>
      {open && (
        <div
          ref={listRef}
          id={menuId}
          role="menu"
          aria-label={label}
          className={cx('ui-menu__list', `ui-menu__list--${align}`, openUp && 'ui-menu__list--up')}
          onKeyDown={onListKeyDown}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={item.disabled}
              className={cx(
                'ui-menu__item',
                item.danger && 'ui-menu__item--danger',
                item.separatorBefore && 'ui-menu__item--separated',
              )}
              onClick={() => {
                close(true);
                item.onSelect();
              }}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
