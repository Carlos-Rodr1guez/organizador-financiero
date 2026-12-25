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

/** Ajustes, datos y aplicación. Cada sección guarda sus cambios al momento. */
export default function AjustesPage() {
  const settings = useSettings();
  return (
    <div className="page ajustes">
      <PageHeader
        title="Ajustes"
        subtitle="Apariencia, moneda, copias de seguridad y los datos de este dispositivo"
      />
      {settings === undefined ? (
        <LoadingBlock shape="text" rows={8} label="Cargando los ajustes…" />
      ) : (
        <div className="ajustes-sections">
          <AppearanceSection settings={settings} />
          <CurrencySection settings={settings} />
          <BackupSection settings={settings} />
          <CsvImportSection />
          <CsvExportSection />
          <StorageSection />
          <AppSection />
          <DangerSection />
        </div>
      )}
    </div>
  );
}
