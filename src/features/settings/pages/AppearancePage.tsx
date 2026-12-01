import { useState } from 'react'
import { LayoutDashboard, LayoutGrid, LayoutPanelTop, Moon, PanelBottom, Sparkles, Sun, Monitor } from 'lucide-react'
import { getThemePreference, setThemePreference, type ThemePreference } from '../../../lib/theme'
import { useModules } from '../../modules/useModules'
import { SettingsCard, SettingsLinkRow, SettingsList, SettingsPage, SettingsSection } from '../primitives'

const THEME_OPTIONS: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
]

function ThemePicker() {
  const [theme, setTheme] = useState<ThemePreference>(getThemePreference)
  return (
    <SettingsCard className="p-3">
      <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-muted">
        {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            role="radio"
            aria-checked={theme === value}
            onClick={() => { setTheme(value); setThemePreference(value) }}
            className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-sm font-medium transition-colors ${
              theme === value ? 'bg-background dark:bg-white/10 text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>
    </SettingsCard>
  )
}

export default function AppearancePage() {
  const { moduleOn } = useModules()
  return (
    <SettingsPage id="appearance">
      <SettingsSection title="Theme" footer="System follows your device's light/dark setting.">
        <ThemePicker />
      </SettingsSection>

      <SettingsSection title="Home page">
        <SettingsList>
          <SettingsLinkRow page="homeScreen" icon={LayoutPanelTop} color="bg-sky-500" />
          {moduleOn('focus') && <SettingsLinkRow page="focus" icon={Sparkles} color="bg-purple-500" />}
          <SettingsLinkRow page="todayCard" icon={LayoutDashboard} color="bg-orange-500" />
        </SettingsList>
      </SettingsSection>

      <SettingsSection title="Navigation">
        <SettingsList>
          <SettingsLinkRow page="bottomBar" icon={PanelBottom} color="bg-teal-500" />
          <SettingsLinkRow page="morePage" icon={LayoutGrid} color="bg-pink-500" />
        </SettingsList>
      </SettingsSection>
    </SettingsPage>
  )
}
