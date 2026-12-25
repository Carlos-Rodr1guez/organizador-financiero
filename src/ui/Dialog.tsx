import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Button, IconButton } from './Button';
import { cx } from './cx';
import { useModal } from './useModal';
import './Dialog.css';

export interface DialogProps {
  open: boolean;
  /** Se llama al pulsar Cerrar, Escape o el fondo (con cambios sin guardar, tras confirmar: ver `dirty`). */
  onClose: () => void;
  /** Título visible (obligatorio: da nombre accesible al diálogo). */
  title: ReactNode;
  /** Texto introductorio bajo el título. */
  description?: ReactNode;
  children?: ReactNode;
  /**
   * Botones de acción. En móvil quedan fijos al pie; en escritorio, abajo a la
   * derecha. Un hijo con `data-footer-start` se queda a la izquierda en escritorio.
   */
  footer?: ReactNode;
  /**
   * Si se pasa, el contenido y el pie se envuelven en un `<form noValidate>` y
   * un botón `type="submit"` del pie lo envía. El `preventDefault` ya está hecho.
   */
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  /**
   * Ancho máximo: `sm` 26rem · `md` 34rem (por defecto) · `lg` 46rem; desde
   * 900px, 28 · 36 · 48rem. Con `lg` caben dos columnas de campos (`form-grid`).
   */
  size?: 'sm' | 'md' | 'lg';
  /**
   * En pantallas estrechas: `fullscreen` (por defecto, para formularios) o
   * `center` (mensajes cortos y confirmaciones).
   */
  mobile?: 'fullscreen' | 'center';
  /** `false` impide cerrar con Escape, el fondo o la X (operación en curso). */
  dismissible?: boolean;
  /**
   * Hay cambios sin guardar: un toque en el fondo no cierra, y Escape o la X
   * piden confirmar antes de descartarlos. Si no se pasa, un diálogo con
   * `onSubmit` se considera modificado en cuanto se escribe o se elige algo en
   * alguno de sus campos. Pasa `false` para desactivar la protección.
   */
  dirty?: boolean;
  /** `alertdialog` para confirmaciones que exigen respuesta. */
  role?: 'dialog' | 'alertdialog';
  className?: string;
}

/**
 * Diálogo modal accesible: foco atrapado, Escape, fondo inerte y devolución del
 * foco al cerrar. Marca con `data-autofocus` el control que debe recibir el foco.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  onSubmit,
  size = 'md',
  mobile = 'fullscreen',
  dismissible = true,
  dirty,
  role = 'dialog',
  className,
}: DialogProps) {
  const [touched, setTouched] = useState(false);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) {
      setTouched(false);
      setConfirmingDiscard(false);
    }
  }
  const unsaved = dirty ?? (onSubmit !== undefined && touched);
  /** Cierre pedido con Escape o la X: con cambios pendientes, antes se confirma. */
  const requestClose = () => {
    if (unsaved) setConfirmingDiscard(true);
    else onClose();
  };
  const panelRef = useModal<HTMLDivElement>({ open, onClose: requestClose, dismissible });
  const titleId = useId();
  const descriptionId = useId();

  if (!open) return null;

  const content = (
    <>
      <div className="ui-dialog__body" data-modal-body="">
        {description && (
          <p className="ui-dialog__description" id={descriptionId}>
            {description}
          </p>
        )}
        {children}
      </div>
      {footer && <footer className="ui-dialog__footer">{footer}</footer>}
    </>
  );

  return createPortal(
    <div className={cx('ui-dialog-layer', `ui-dialog-layer--${mobile}`)}>
      <div
        className="ui-dialog__backdrop"
        onClick={() => {
          // Con cambios sin guardar, un toque accidental fuera no descarta el formulario.
          if (dismissible && !unsaved) onClose();
        }}
      />
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={cx('ui-dialog', `ui-dialog--${size}`, className)}
      >
        <header className="ui-dialog__header">
          <h2 className="ui-dialog__title" id={titleId}>
            {title}
          </h2>
          <IconButton label="Cerrar" onClick={requestClose} disabled={!dismissible}>
            <X />
          </IconButton>
        </header>
        {onSubmit ? (
          <form
            className="ui-dialog__form"
            noValidate
            onInput={() => setTouched(true)}
            onChange={() => setTouched(true)}
            onSubmit={(event) => {
              event.preventDefault();
              onSubmit(event);
            }}
          >
            {content}
          </form>
        ) : (
          content
        )}
      </div>
      {confirmingDiscard && (
        <Dialog
          open
          onClose={() => setConfirmingDiscard(false)}
          title="¿Descartar los cambios?"
          description="Lo que has escrito en este formulario no se ha guardado."
          size="sm"
          mobile="center"
          role="alertdialog"
          footer={
            <>
              <Button onClick={() => setConfirmingDiscard(false)} data-autofocus="">
                Seguir editando
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  setConfirmingDiscard(false);
                  onClose();
                }}
              >
                Descartar cambios
              </Button>
            </>
          }
        />
      )}
    </div>,
    document.body,
  );
}
