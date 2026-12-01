import { useEffect, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { Bell, Lock, Puzzle, SunMoon, UserRound } from 'lucide-react'
import DisplayNameCard from '../../profile/DisplayNameCard'
import { getPushSubscription, isPushSupported } from '../../../lib/push'
import { getThemePreference, type ThemePreference } from '../../../lib/theme'
import { SETTINGS_PAGES } from '../../../lib/settingsNav'
import { SettingsLinkRow, SettingsList, SettingsPage, SettingsSection } from '../primitives'

const THEME_LABELS: Record<ThemePreference, string> = { light: 'Light', dark: 'Dark', system: 'System' }

export default function RootPage() {
  const [searchParams] = useSearchParams()
  const googleStatus = searchParams.get('google_connect')
  const [pushOn, setPushOn] = useState<boolean | null>(null)

  useEffect(() => {
    if (!isPushSupported()) return
    getPushSubscription().then(sub => setPushOn(!!sub))
  }, [])

  // The Google connect flow returns to /settings?google_connect=...; the result belongs on Accounts.
  if (googleStatus) {
    return <Navigate to={`${SETTINGS_PAGES.accounts.path}?google_connect=${encodeURIComponent(googleStatus)}`} replace />
  }

  return (
    <SettingsPage>
      <DisplayNameCard />

      <SettingsSection>
        <SettingsList>
          <SettingsLinkRow page="accounts" icon={UserRound} color="bg-blue-500" />
          <SettingsLinkRow page="notifications" icon={Bell} color="bg-red-500" value={pushOn === null ? undefined : pushOn ? 'On' : 'Off'} />
          <SettingsLinkRow page="security" icon={Lock} color="bg-zinc-500" />
        </SettingsList>
      </SettingsSection>

      <SettingsSection>
        <SettingsList>
          <SettingsLinkRow page="modules" icon={Puzzle} color="bg-emerald-500" />
          <SettingsLinkRow page="appearance" icon={SunMoon} color="bg-indigo-500" value={THEME_LABELS[getThemePreference()]} />
        </SettingsList>
      </SettingsSection>
    </SettingsPage>
  )
}
