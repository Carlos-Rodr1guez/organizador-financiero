import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cx } from './cx';
import './Tabs.css';

export interface TabItem<T extends string> {
  id: T;
  label: string;
  /** Contador o marca junto al texto (p. ej. número de pendientes). */
  badge?: ReactNode;
  disabled?: boolean;
}

export interface TabsProps<T extends string> {
  /**
   * Prefijo de ids compartido con los `TabPanel` (obtenlo con `useId()` o usa
   * un literal único en la página).
   */
  idBase: string;
  /** Nombre accesible de la lista de pestañas. */
  label: string;
  tabs: ReadonlyArray<TabItem<T>>;
  value: T;
  onChange: (id: T) => void;
  className?: string;
}

function tabDomId(idBase: string, id: string): string {
  return `${idBase}-tab-${id}`;
}

function panelDomId(idBase: string, id: string): string {
  return `${idBase}-panel-${id}`;
}

/**
 * Pestañas para alternar vistas de un mismo contenido. Flechas, Inicio y Fin
 * mueven la selección; el contenido va en `<TabPanel>` con el mismo `idBase`.
 */
export function Tabs<T extends string>({
  idBase,
  label,
  tabs,
  value,
  onChange,
  className,
}: TabsProps<T>) {
  const listRef = useRef<HTMLDivElement | null>(null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const enabled = tabs.filter((tab) => !tab.disabled);
    const current = enabled.findIndex((tab) => tab.id === value);
    let nextIndex: number;
    if (event.key === 'ArrowRight') nextIndex = (current + 1) % enabled.length;
    else if (event.key === 'ArrowLeft') nextIndex = (current - 1 + enabled.length) % enabled.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = enabled.length - 1;
    else return;
    event.preventDefault();
    const next = enabled[nextIndex];
    if (!next) return;
    onChange(next.id);
    const nextDomId = tabDomId(idBase, next.id);
    Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])
      .find((tab) => tab.id === nextDomId)
      ?.focus();
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      className={cx('ui-tabs', className)}
      onKeyDown={onKeyDown}
    >
      {tabs.map((tab) => {
        const selected = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={tabDomId(idBase, tab.id)}
            aria-selected={selected}
            aria-controls={panelDomId(idBase, tab.id)}
            tabIndex={selected ? 0 : -1}
            disabled={tab.disabled}
            className="ui-tabs__tab"
            onClick={() => {
              if (!selected) onChange(tab.id);
            }}
          >
            <span>{tab.label}</span>
            {tab.badge !== undefined && tab.badge !== null && (
              <span className="ui-tabs__badge">{tab.badge}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export interface TabPanelProps {
  /** El mismo `idBase` que el `Tabs` al que pertenece. */
  idBase: string;
  /** `id` de la pestaña que muestra este panel. */
  tabId: string;
  /** Si es la pestaña activa. Un panel inactivo no se renderiza. */
  active: boolean;
  className?: string;
  children: ReactNode;
}

/** Contenido de una pestaña. */
export function TabPanel({ idBase, tabId, active, className, children }: TabPanelProps) {
  if (!active) return null;
  return (
    <div
      role="tabpanel"
      id={panelDomId(idBase, tabId)}
      aria-labelledby={tabDomId(idBase, tabId)}
      tabIndex={0}
      className={cx('ui-tabs__panel', className)}
    >
      {children}
    </div>
  );
}
