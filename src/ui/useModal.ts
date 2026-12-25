import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]',
].join(',');

/** Capas modales abiertas, de la más antigua a la más reciente. Solo la última atiende el teclado. */
const openModals: symbol[] = [];
let scrollLocks = 0;
let previousOverflow = '';

function lockScroll(): void {
  if (scrollLocks === 0) {
    previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  scrollLocks += 1;
}

function unlockScroll(): void {
  scrollLocks = Math.max(0, scrollLocks - 1);
  if (scrollLocks === 0) document.body.style.overflow = previousOverflow;
}

function focusableWithin(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => element.tabIndex >= 0,
  );
}

interface UseModalOptions {
  open: boolean;
  onClose: () => void;
  /** Si es `false`, Escape no cierra (operación en curso). */
  dismissible: boolean;
}

/**
 * Comportamiento modal compartido por `Dialog` y `Sheet`: atrapa el foco,
 * cierra con Escape, bloquea el desplazamiento del fondo y devuelve el foco al
 * elemento que abrió la capa. Admite capas anidadas (p. ej. una confirmación
 * sobre un formulario): solo la superior responde al teclado.
 *
 * Foco inicial: el elemento con `data-autofocus`; si no hay, el primer control
 * dentro de `[data-modal-body]`; si no hay, el propio panel.
 */
export function useModal<T extends HTMLElement>({
  open,
  onClose,
  dismissible,
}: UseModalOptions): RefObject<T | null> {
  const containerRef = useRef<T | null>(null);
  const latest = useRef({ onClose, dismissible });
  useEffect(() => {
    latest.current = { onClose, dismissible };
  });

  useEffect(() => {
    if (!open) return;
    const container = containerRef.current;
    if (!container) return;

    const token = Symbol('modal');
    openModals.push(token);
    lockScroll();
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const body = container.querySelector<HTMLElement>('[data-modal-body]');
    const initial =
      container.querySelector<HTMLElement>('[data-autofocus]') ??
      (body ? focusableWithin(body)[0] : undefined) ??
      container;
    initial.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (openModals[openModals.length - 1] !== token) return;
      if (event.key === 'Escape') {
        if (latest.current.dismissible) {
          event.preventDefault();
          latest.current.onClose();
        }
        return;
      }
      if (event.key !== 'Tab') return;
      const focusables = focusableWithin(container);
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) {
        event.preventDefault();
        container.focus();
        return;
      }
      const active = document.activeElement;
      const outside = !(active instanceof Node) || !container.contains(active);
      if (event.shiftKey && (active === first || active === container || outside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || outside)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const index = openModals.indexOf(token);
      if (index !== -1) openModals.splice(index, 1);
      unlockScroll();
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [open]);

  return containerRef;
}
