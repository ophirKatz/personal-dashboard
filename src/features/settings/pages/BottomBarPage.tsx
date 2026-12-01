import { useEffect, useState } from 'react'
import { haptic } from '../../../lib/haptics'
import { getBottomNavItems, setBottomNavItems } from '../../../lib/userSettings'
import { ALL_NAV_KEYS, NAV_ITEMS, BOTTOM_NAV_ITEMS_CHANGED_EVENT, type NavItemKey } from '../../../lib/navItems'
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '../../../components/ui/select'
import { SettingsCard, SettingsPage, SettingsSection, SettingsSpinner } from '../primitives'
import { useEnabledNavKeys } from '../../modules/useModules'

export default function BottomBarPage() {
  const [items, setItems] = useState<NavItemKey[]>(['todos', 'calendar', 'files'])
  const [loading, setLoading] = useState(true)
  const enabledKeys = useEnabledNavKeys()

  useEffect(() => {
    getBottomNavItems().then(stored => {
      setItems(stored)
      setLoading(false)
    })
  }, [])

  async function handleSlotChange(index: number, key: NavItemKey) {
    haptic('selection')
    const next = [...items]
    next[index] = key
    setItems(next)
    await setBottomNavItems(next)
    window.dispatchEvent(new CustomEvent(BOTTOM_NAV_ITEMS_CHANGED_EVENT, { detail: next }))
  }

  return (
    <SettingsPage id="bottomBar">
      <SettingsSection footer={'Choose which pages appear next to Home in the bottom navigation bar. Everything else moves into "More".'}>
        <SettingsCard>
          {loading ? (
            <SettingsSpinner />
          ) : (
            <div className="space-y-2">
              {items.map((key, index) => (
                <Select key={index} value={key} onValueChange={v => handleSlotChange(index, v as NavItemKey)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {/* A page that is switched off can't be picked, but one already chosen stays listed. */}
                    {ALL_NAV_KEYS.filter(k => k === key || (enabledKeys.includes(k) && !items.includes(k))).map(k => (
                      <SelectItem key={k} value={k}>
                        {NAV_ITEMS[k].label}{enabledKeys.includes(k) ? '' : ' (off)'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ))}
            </div>
          )}
        </SettingsCard>
      </SettingsSection>
    </SettingsPage>
  )
}
