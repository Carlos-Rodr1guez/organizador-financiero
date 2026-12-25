import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMediaQuery } from '@/app/useMediaQuery';
import type { Settings } from '@/domain/types';
import { useSettings } from '@/hooks/queries';
import { LoadingBlock, PageHeader } from '@/ui';
import { AppearanceSection } from './AppearanceSection';
import { AppSection } from './AppSection';
import { BackupSection } from './BackupSection';
import { CsvExportSection, CsvImportSection } from './CsvSections';
import { CurrencySection } from './CurrencySection';
import { DangerSection } from './DangerSection';
import { StorageSection } from './StorageSection';
import './ajustes.css';

interface SectionEntry {
  /** Id del ancla (envoltorio de la sección). */
  id: string;
  /** Rótulo en el índice: el mismo título que muestra la sección. */
  label: string;
  render: (settings: Settings) => ReactNode;
}

const SECTIONS: readonly SectionEntry[] = [
  { id: 'ajustes-apariencia', label: 'Apariencia', render: (settings) => <AppearanceSection settings={settings} /> },
  { id: 'ajustes-moneda', label: 'Moneda', render: (settings) => <CurrencySection settings={settings} /> },
  { id: 'ajustes-copias', label: 'Copias de seguridad', render: (settings) => <BackupSection settings={settings} /> },
  { id: 'ajustes-importar', label: 'Importar movimientos', render: () => <CsvImportSection /> },
  { id: 'ajustes-exportar', label: 'Exportar movimientos', render: () => <CsvExportSection /> },
  { id: 'ajustes-almacenamiento', label: 'Almacenamiento', render: () => <StorageSection /> },
  { id: 'ajustes-aplicacion', label: 'Aplicación', render: () => <AppSection /> },
  { id: 'ajustes-peligro', label: 'Zona de peligro', render: () => <DangerSection /> },
];

/** Mismo corte que la rejilla de `ajustes.css`. */
const INDEX_QUERY = '(min-width: 1100px)';

/**
 * Lleva a una sección. Con HashRouter un ancla real (`href="#…"`) cambiaría de
 * ruta: se desplaza y se mueve el foco al título a mano.
 */
function goToSection(id: string): void {
  const target = document.getElementById(id);
  if (!target) return;
  const reduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  target.querySelector<HTMLElement>('.ajustes-section__title')?.focus({ preventScroll: true });
}

/** La sección «en la que estás»: la última cuyo inicio ya pasó el tercio superior de la ventana. */
function currentSection(): string {
  let current = SECTIONS[0]?.id ?? '';
  const line = window.innerHeight * 0.3;
  for (const section of SECTIONS) {
    const element = document.getElementById(section.id);
    if (element && element.getBoundingClientRect().top <= line) current = section.id;
  }
  // Al final de la página las últimas secciones no llegan a esa línea.
  const last = SECTIONS[SECTIONS.length - 1];
  const lastElement = last ? document.getElementById(last.id) : null;
  if (last && lastElement && lastElement.getBoundingClientRect().bottom <= window.innerHeight + 1) {
    current = last.id;
  }
  return current;
}

/** Índice lateral de escritorio: lleva a cada sección y marca la que se está viendo. */
function SectionIndex() {
  const [active, setActive] = useState(SECTIONS[0]?.id ?? '');
  // Tras pulsar un enlace manda la sección elegida mientras dura el desplazamiento.
  const lockedUntil = useRef(0);

  useEffect(() => {
    const onScroll = () => {
      if (Date.now() < lockedUntil.current) return;
      setActive(currentSection());
    };
    // En captura: el desplazamiento puede ser de la ventana o del área de contenido.
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  return (
    <nav className="ajustes-index" aria-label="Secciones de ajustes">
      <ul className="ajustes-index__list">
        {SECTIONS.map((section) => (
          <li key={section.id}>
            <button
              type="button"
              className="ajustes-index__link"
              aria-current={active === section.id ? 'true' : undefined}
              onClick={() => {
                lockedUntil.current = Date.now() + 1000;
                setActive(section.id);
                goToSection(section.id);
              }}
            >
              {section.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Ajustes, datos y aplicación. Cada sección guarda sus cambios al momento. */
export default function AjustesPage() {
  const settings = useSettings();
  // El índice solo existe en escritorio: en móvil el DOM es el de siempre.
  const withIndex = useMediaQuery(INDEX_QUERY);
  return (
    <div className="page ajustes">
      <PageHeader
        title="Ajustes"
        subtitle="Apariencia, moneda, copias de seguridad y los datos de este dispositivo"
      />
      {settings === undefined ? (
        <LoadingBlock shape="text" rows={8} label="Cargando los ajustes…" />
      ) : (
        <div className="ajustes-layout">
          {withIndex && <SectionIndex />}
          <div className="ajustes-sections">
            {SECTIONS.map((section) => (
              <div key={section.id} id={section.id} className="ajustes-anchor">
                {section.render(settings)}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
