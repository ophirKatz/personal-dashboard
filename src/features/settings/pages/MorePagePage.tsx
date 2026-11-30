import { useEffect, useState } from 'react'
import MoreLayoutEditor from '../../../components/MoreLayoutEditor'
import { getBottomNavItems } from '../../../lib/userSettings'
import type { NavItemKey } from '../../../lib/navItems'
import { SettingsCard, SettingsPage, SettingsSection, SettingsSpinner } from '../primitives'

export default function MorePagePage() {
  const [bottomNavItems, setBottomNavItems] = useState<NavItemKey[] | null>(null)

  useEffect(() => {
    getBottomNavItems().then(setBottomNavItems)
  }, [])

  return (
    <SettingsPage id="morePage">
      <SettingsSection footer={'Group the pages on the "More" screen into sections. Pages you don\'t place land in the last section.'}>
        <SettingsCard>
          {bottomNavItems ? <MoreLayoutEditor bottomNavItems={bottomNavItems} /> : <SettingsSpinner />}
        </SettingsCard>
      </SettingsSection>
    </SettingsPage>
  )
}
