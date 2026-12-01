import { useState } from 'react'
import { haptic } from '../../../lib/haptics'
import { Button } from '../../../components/ui/button'
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '../../../components/ui/select'
import { CARDS, DASHBOARD_SLOTS, cardsForSlot, isCardAvailable, type CardId, type SlotId } from '../../../lib/modules'
import { resetSlots, setSlotCard } from '../../modules/moduleStore'
import { useModules } from '../../modules/useModules'
import { SettingsCard, SettingsPage, SettingsSection } from '../primitives'

const SLOT_LABEL: Record<SlotId, string> = {
  small1: 'Quick link 1',
  small2: 'Quick link 2',
  today: 'Today',
  large1: 'Widget 1',
  large2: 'Widget 2',
  large3: 'Widget 3',
}

const EMPTY = '__empty__'

export default function HomeScreenPage() {
  const { config, slots } = useModules()
  const [error, setError] = useState<string | null>(null)

  async function run(change: () => Promise<void>) {
    haptic('selection')
    setError(null)
    try {
      await change()
    } catch {
      setError("Couldn't save that change.")
    }
  }

  return (
    <SettingsPage id="homeScreen">
      {error && <p className="text-sm text-destructive -mt-3">{error}</p>}

      <SettingsSection
        footer={
          <>
            <p>Quick links are the small cards at the top; widgets are the full-width ones below Today.</p>
            <p>Picking a card that's already on the screen swaps the two. A card whose module is off is hidden, and comes back when you switch it on.</p>
          </>
        }
      >
        <SettingsCard className="p-3 space-y-3">
          {DASHBOARD_SLOTS.map(slot => {
            const current = slots[slot.id]
            const choices = cardsForSlot(config, slot)
            // A card that is in the slot but switched off stays listed, so the choice is visible and kept.
            const listed: CardId[] = current && !choices.includes(current) ? [current, ...choices] : choices
            return (
              <div key={slot.id} className="flex items-center gap-3">
                <span className="w-24 shrink-0 text-sm font-medium">{SLOT_LABEL[slot.id]}</span>
                {slot.pinned ? (
                  <span className="text-sm text-muted-foreground">Always shown</span>
                ) : (
                  <Select
                    value={current ?? EMPTY}
                    onValueChange={v => run(() => setSlotCard(slot.id, v === EMPTY ? null : (v as CardId)))}
                  >
                    <SelectTrigger aria-label={SLOT_LABEL[slot.id]}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={EMPTY}>Empty</SelectItem>
                      {listed.map(id => (
                        <SelectItem key={id} value={id}>
                          {CARDS[id].label}{isCardAvailable(config, id) ? '' : ' (off)'}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            )
          })}
        </SettingsCard>
      </SettingsSection>

      <Button variant="outline" className="w-full" onClick={() => run(resetSlots)}>Reset to default</Button>
    </SettingsPage>
  )
}
