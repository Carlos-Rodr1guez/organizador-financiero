import { useId, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { IconButton } from './Button';
import { cx } from './cx';
import { useModal } from './useModal';
import './Dialog.css';
import './Sheet.css';

export interface SheetProps {
  open: boolean;
  /** Se llama al pulsar Cerrar, Escape o el fondo. */
  onClose: () => void;
  /** Título visible (da nombre accesible al panel). */
  title: ReactNode;
  children?: ReactNode;
  /** Acciones fijas al pie (p. ej. «Aplicar filtros»). */
  footer?: ReactNode;
  /**
   * Borde desde el que entra: `auto` (por defecto) = desde abajo en móvil y
   * diálogo centrado en escritorio (≥ 900px); `bottom` o `right` lo fijan
   * (`right` = panel lateral a toda la altura).
   */
  side?: 'auto' | 'bottom' | 'right';
  /**
   * Ancho del diálogo centrado de escritorio (solo con `side="auto"`):
   * `sm` 28rem · `md` 36rem (por defecto) · `lg` 48rem. En móvil no cambia nada.
   */
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Panel deslizante modal para contenido secundario que no merece una página:
 * filtros, detalle de un movimiento, el menú «Más». Para formularios de alta o
 * edición usa `Dialog`.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  side = 'auto',
  size = 'md',
  className,
}: SheetProps) {
  const panelRef = useModal<HTMLDivElement>({ open, onClose, dismissible: true });
  const titleId = useId();

  if (!open) return null;

  return createPortal(
    <div className={cx('ui-sheet-layer', `ui-sheet-layer--${side}`)}>
      <div className="ui-dialog__backdrop" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx('ui-sheet', size !== 'md' && `ui-sheet--${size}`, className)}
      >
        <header className="ui-sheet__header">
          <h2 className="ui-sheet__title" id={titleId}>
            {title}
          </h2>
          <IconButton label="Cerrar" onClick={onClose}>
            <X />
          </IconButton>
        </header>
        <div className="ui-sheet__body" data-modal-body="">
          {children}
        </div>
        {footer && <footer className="ui-sheet__footer">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}
