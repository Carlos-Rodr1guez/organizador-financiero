import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { cx } from './cx';
import './Toast.css';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastOptions {
  /** Mensaje principal: qué pasó («Movimiento guardado»). */
  title: string;
  /** Detalle opcional. */
  description?: string;
  tone?: ToastTone;
  /** Milisegundos visible. `0` = hasta que se cierre a mano. Por defecto 5 s (8 s con error o acción). */
  duration?: number;
  /** Acción en línea, típicamente «Deshacer». Al pulsarla el aviso se cierra. */
  action?: { label: string; onClick: () => void };
}

export interface ToastApi {
  /** Muestra un aviso y devuelve su id. */
  show: (options: ToastOptions) => string;
  success: (title: string, options?: Omit<ToastOptions, 'title' | 'tone'>) => string;
  error: (title: string, options?: Omit<ToastOptions, 'title' | 'tone'>) => string;
  info: (title: string, options?: Omit<ToastOptions, 'title' | 'tone'>) => string;
  warning: (title: string, options?: Omit<ToastOptions, 'title' | 'tone'>) => string;
  dismiss: (id: string) => void;
}

interface ToastRecord extends ToastOptions {
  id: string;
  tone: ToastTone;
}

const MAX_VISIBLE = 3;
const ToastContext = createContext<ToastApi | null>(null);

const TONE_ICONS = {
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  error: CircleAlert,
} as const;

function ToastItem({ toast, onDismiss }: { toast: ToastRecord; onDismiss: (id: string) => void }) {
  const [paused, setPaused] = useState(false);
  const duration = toast.duration ?? (toast.tone === 'error' || toast.action ? 8000 : 5000);
  const Icon = TONE_ICONS[toast.tone];

  useEffect(() => {
    if (paused || duration <= 0) return;
    const timer = window.setTimeout(() => onDismiss(toast.id), duration);
    return () => window.clearTimeout(timer);
  }, [paused, duration, onDismiss, toast.id]);

  return (
    <li
      className={cx('ui-toast', `ui-toast--${toast.tone}`)}
      role={toast.tone === 'error' ? 'alert' : 'status'}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <Icon className="ui-toast__icon" aria-hidden="true" />
      <div className="ui-toast__text">
        <p className="ui-toast__title">{toast.title}</p>
        {toast.description && <p className="ui-toast__description">{toast.description}</p>}
      </div>
      {toast.action && (
        <button
          type="button"
          className="ui-toast__action"
          onClick={() => {
            toast.action?.onClick();
            onDismiss(toast.id);
          }}
        >
          {toast.action.label}
        </button>
      )}
      <button
        type="button"
        className="ui-toast__close"
        aria-label="Cerrar aviso"
        onClick={() => onDismiss(toast.id)}
      >
        <X aria-hidden="true" />
      </button>
    </li>
  );
}

/**
 * Proveedor de avisos breves. El armazón ya lo monta; una pantalla fuera del
 * armazón (la bienvenida) debe envolver su contenido con el suyo.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const counter = useRef(0);

  const dismiss = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const show = useCallback((options: ToastOptions) => {
    counter.current += 1;
    const id = `toast-${counter.current}`;
    const record: ToastRecord = { ...options, id, tone: options.tone ?? 'info' };
    setToasts((current) => [...current, record].slice(-MAX_VISIBLE));
    return id;
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      show,
      dismiss,
      success: (title, options) => show({ ...options, title, tone: 'success' }),
      error: (title, options) => show({ ...options, title, tone: 'error' }),
      info: (title, options) => show({ ...options, title, tone: 'info' }),
      warning: (title, options) => show({ ...options, title, tone: 'warning' }),
    }),
    [show, dismiss],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        <section className="ui-toasts" aria-label="Avisos">
          <ol className="ui-toasts__list">
            {toasts.map((toast) => (
              <ToastItem key={toast.id} toast={toast} onDismiss={dismiss} />
            ))}
          </ol>
        </section>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

/**
 * Avisos de resultado: `const toast = useToast(); toast.success('Cuenta creada')`.
 * Úsalo para confirmar acciones y para errores de servicio; nunca para
 * validación de campos (eso va en el propio `Field`).
 */
export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) {
    throw new Error('useToast debe usarse dentro de <ToastProvider>.');
  }
  return api;
}
