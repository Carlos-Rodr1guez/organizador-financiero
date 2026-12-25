import { Component, useState, type ErrorInfo, type ReactNode } from 'react';
import { Copy, RefreshCw, RotateCcw } from 'lucide-react';
import { Button } from './Button';
import './ErrorBoundary.css';

export interface ErrorScreenProps {
  error: Error;
  /** Pila de componentes de React, si se conoce. */
  componentStack?: string | null;
  /** Vuelve a intentar renderizar el contenido. */
  onRetry?: () => void;
  /** `page` (por defecto) dentro del armazón; `app` ocupa toda la ventana. */
  scope?: 'page' | 'app';
}

function describe(error: Error, componentStack: string | null | undefined): string {
  return [
    `${error.name}: ${error.message}`,
    `Página: ${window.location.hash || '#/'}`,
    `Navegador: ${navigator.userAgent}`,
    error.stack ? `\nPila:\n${error.stack}` : '',
    componentStack ? `\nComponentes:${componentStack}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/** Pantalla de error con salidas reales: reintentar, recargar, copiar los detalles y llegar a la copia de seguridad. */
export function ErrorScreen({ error, componentStack, onRetry, scope = 'page' }: ErrorScreenProps) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const details = describe(error, componentStack);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(details);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  };

  return (
    <div className={`ui-error ui-error--${scope}`} role="alert">
      <p className="eyebrow">Error inesperado</p>
      <h1 className="ui-error__title">Esta pantalla no se pudo mostrar</h1>
      <p className="ui-error__lead">
        Tus datos siguen guardados en este dispositivo: el fallo está en la pantalla, no en tu
        información.
      </p>
      <p className="ui-error__message">{error.message || 'No hay más información sobre el error.'}</p>
      <div className="ui-error__actions">
        {onRetry && (
          <Button variant="primary" iconLeft={<RotateCcw aria-hidden="true" />} onClick={onRetry}>
            Reintentar
          </Button>
        )}
        <Button
          variant={onRetry ? 'secondary' : 'primary'}
          iconLeft={<RefreshCw aria-hidden="true" />}
          onClick={() => window.location.reload()}
        >
          Recargar la aplicación
        </Button>
        <Button variant="ghost" iconLeft={<Copy aria-hidden="true" />} onClick={() => void copy()}>
          Copiar detalles
        </Button>
      </div>
      <p className="ui-error__status" aria-live="polite">
        {copyState === 'copied' && 'Detalles copiados al portapapeles.'}
        {copyState === 'failed' &&
          'No se pudo copiar automáticamente: abre «Detalles técnicos» y selecciona el texto.'}
      </p>
      <p className="ui-error__hint">
        Si el error se repite, ve a <a href="#/ajustes">Ajustes</a> y exporta una copia de seguridad
        antes de seguir.
      </p>
      <details className="ui-error__details">
        <summary>Detalles técnicos</summary>
        <pre>{details}</pre>
      </details>
    </div>
  );
}

export interface ErrorBoundaryProps {
  children: ReactNode;
  /**
   * Cuando cambia (p. ej. la ruta actual), el error se descarta y se vuelve a
   * intentar renderizar: navegar a otra página saca de la pantalla de error.
   */
  resetKey?: string;
  scope?: 'page' | 'app';
  /**
   * Contenido alternativo en lugar de la pantalla de error. Solo para piezas
   * accesorias cuyo fallo no debe interrumpir (pasa `null` para ocultarlas).
   */
  fallback?: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
  componentStack: string | null;
}

/**
 * Captura errores de render de su subárbol (incluidos los que relanzan los
 * hooks de `@/hooks/queries`) y muestra `ErrorScreen`. El armazón ya envuelve
 * cada página; úsalo además alrededor de una sección frágil (un gráfico) para
 * que su fallo no tumbe la página entera.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null, componentStack: null };

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(_error: unknown, info: ErrorInfo): void {
    this.setState({ componentStack: info.componentStack ?? null });
  }

  override componentDidUpdate(previous: ErrorBoundaryProps): void {
    if (this.state.error && previous.resetKey !== this.props.resetKey) this.reset();
  }

  private reset = (): void => {
    this.setState({ error: null, componentStack: null });
  };

  override render(): ReactNode {
    const { error, componentStack } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    return (
      <ErrorScreen
        error={error}
        componentStack={componentStack}
        onRetry={this.reset}
        scope={this.props.scope ?? 'page'}
      />
    );
  }
}
