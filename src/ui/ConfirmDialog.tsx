import { useState, type ReactNode } from 'react';
import { Button } from './Button';
import { Dialog } from './Dialog';
import './Field.css';

export interface ConfirmDialogProps {
  open: boolean;
  /** Se llama al cancelar y también cuando `onConfirm` termina bien. */
  onClose: () => void;
  /**
   * Acción confirmada. Si devuelve una promesa, el botón muestra el estado de
   * carga; si falla, el mensaje del error se muestra dentro del diálogo y este
   * sigue abierto.
   */
  onConfirm: () => void | Promise<void>;
  /** Pregunta concreta: «¿Eliminar la cuenta “Ahorros”?». */
  title: ReactNode;
  /** Consecuencia exacta de la acción (qué se borra, si se puede deshacer). */
  description?: ReactNode;
  /** Contenido extra (p. ej. elegir a qué categoría reasignar). */
  children?: ReactNode;
  /** Verbo de la acción: «Eliminar», «Archivar»… Por defecto «Eliminar». */
  confirmLabel?: string;
  cancelLabel?: string;
  /** `danger` (por defecto) para acciones destructivas; `default` para el resto. */
  tone?: 'danger' | 'default';
  /** Deshabilita la confirmación (falta elegir algo en `children`). */
  confirmDisabled?: boolean;
}

/**
 * Confirmación de acciones destructivas o difíciles de deshacer. El foco
 * inicial va a «Cancelar», así que Intro nunca borra por accidente.
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  children,
  confirmLabel = 'Eliminar',
  cancelLabel = 'Cancelar',
  tone = 'danger',
  confirmDisabled = false,
}: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(open);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setBusy(false);
      setError(null);
    }
  }

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo completar la acción.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size="sm"
      mobile="center"
      role="alertdialog"
      dismissible={!busy}
      footer={
        <>
          <Button onClick={onClose} disabled={busy} data-autofocus="">
            {cancelLabel}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            onClick={() => void confirm()}
            loading={busy}
            disabled={confirmDisabled}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
      {error && (
        <p className="ui-field__error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
