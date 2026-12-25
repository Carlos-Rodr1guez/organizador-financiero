import { Monitor, Moon, Sun } from 'lucide-react';
import type { Settings, ThemePreference } from '@/domain/types';
import { updateSettings } from '@/services/settings';
import { SegmentedControl, useToast, type SegmentedOption } from '@/ui';
import { errorMessage } from './shared/format';
import { SettingRow, SettingsSection } from './shared/SettingsSection';

const THEME_OPTIONS: ReadonlyArray<SegmentedOption<ThemePreference>> = [
  { value: 'system', label: 'Sistema', icon: <Monitor aria-hidden="true" /> },
  { value: 'light', label: 'Claro', icon: <Sun aria-hidden="true" /> },
  { value: 'dark', label: 'Oscuro', icon: <Moon aria-hidden="true" /> },
];

export function AppearanceSection({ settings }: { settings: Settings }) {
  const toast = useToast();

  // El armazón aplica el tema en cuanto cambian los ajustes; aquí solo se guarda.
  const changeTheme = async (theme: ThemePreference) => {
    try {
      await updateSettings({ theme });
    } catch (cause) {
      toast.error(errorMessage(cause, 'No se pudo cambiar el tema.'));
    }
  };

  return (
    <SettingsSection title="Apariencia">
      <SettingRow
        label="Tema"
        description="«Sistema» sigue el modo claro u oscuro de tu dispositivo."
      >
        <SegmentedControl
          label="Tema"
          options={THEME_OPTIONS}
          value={settings.theme}
          onChange={(theme) => void changeTheme(theme)}
          fullWidth
        />
      </SettingRow>
    </SettingsSection>
  );
}
