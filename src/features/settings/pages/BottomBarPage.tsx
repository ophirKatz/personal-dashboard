import { useEffect, useState } from 'react'
import { haptic } from '../../../lib/haptics'
import { getBottomNavItems, setBottomNavItems } from '../../../lib/userSettings'
import { ALL_NAV_KEYS, NAV_ITEMS, BOTTOM_NAV_ITEMS_CHANGED_EVENT, DEFAULT_BOTTOM_NAV_ITEMS, MAX_BOTTOM_NAV_ITEMS, setBottomNavSlot, type NavItemKey } from '../../../lib/navItems'
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '../../../components/ui/select'
import { SettingsCard, SettingsPage, SettingsSection, SettingsSpinner } from '../primitives'
import { useEnabledNavKeys } from '../../modules/useModules'

// Radix Select doesn't allow an empty item value, so an empty slot is stood in for by this one.
const NONE = '__none__'

export default function BottomBarPage() {
  const [items, setItems] = useState<NavItemKey[]>(DEFAULT_BOTTOM_NAV_ITEMS)
  const [loading, setLoading] = useState(true)
  const enabledKeys = useEnabledNavKeys()

  useEffect(() => {
    getBottomNavItems().then(stored => {
      setItems(stored)
      setLoading(false)
    })
  }, [])

  async function handleSlotChange(index: number, value: string) {
    haptic('selection')
    const next = setBottomNavSlot(items, index, value === NONE ? null : (value as NavItemKey))
    setItems(next)
    await setBottomNavItems(next)
    window.dispatchEvent(new CustomEvent(BOTTOM_NAV_ITEMS_CHANGED_EVENT, { detail: next }))
  }

  return (
    <SettingsPage id="bottomBar">
      <SettingsSection footer={'Choose up to three pages to show next to Home in the bottom navigation bar, or none at all. Everything else moves into "More".'}>
        <SettingsCard>
          {loading ? (
            <SettingsSpinner />
          ) : (
            <div className="space-y-2">
              {Array.from({ length: MAX_BOTTOM_NAV_ITEMS }, (_, index) => {
                const key: NavItemKey | undefined = items[index]
                return (
                  <Select key={index} value={key ?? NONE} onValueChange={v => handleSlotChange(index, v)}>
                    <SelectTrigger className={key ? undefined : 'text-muted-foreground'}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>None</SelectItem>
                      {/* A page that is switched off can't be picked, but one already chosen stays listed. */}
                      {ALL_NAV_KEYS.filter(k => k === key || (enabledKeys.includes(k) && !items.includes(k))).map(k => (
                        <SelectItem key={k} value={k}>
                          {NAV_ITEMS[k].label}{enabledKeys.includes(k) ? '' : ' (off)'}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )
              })}
            </div>
          )}
        </SettingsCard>
      </SettingsSection>
    </SettingsPage>
  )
}
