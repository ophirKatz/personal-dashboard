import { Lock, Mic } from 'lucide-react'
import { SettingsLinkRow, SettingsList, SettingsPage, SettingsSection } from '../primitives'

export default function SecurityPage() {
  return (
    <SettingsPage id="security">
      <SettingsSection>
        <SettingsList>
          <SettingsLinkRow page="pageLock" icon={Lock} color="bg-zinc-500" />
          <SettingsLinkRow page="siriShortcuts" icon={Mic} color="bg-pink-500" />
        </SettingsList>
      </SettingsSection>
    </SettingsPage>
  )
}
