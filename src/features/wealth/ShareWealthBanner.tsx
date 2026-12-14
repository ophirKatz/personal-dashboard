import { useState } from 'react'
import { Users } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { haptic } from '../../lib/haptics'
import { errorMessage } from '../family/familyApi'
import { shareWealth } from './data'
import type { UnsharedWealth } from './data'

type Props = {
  familyId: string
  familyName: string
  unshared: UnsharedWealth
  /** Called once the wealth has moved, so the page can load it again. */
  onShared: () => void
}

function count(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`
}

/**
 * Wealth recorded before it belonged to a family is still personal. This moves it into the
 * family for good, so it asks first.
 */
export default function ShareWealthBanner({ familyId, familyName, unshared, onShared }: Props) {
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const parts = [
    unshared.accounts > 0 ? count(unshared.accounts, 'account', 'accounts') : null,
    unshared.goals > 0 ? count(unshared.goals, 'goal', 'goals') : null,
  ].filter(Boolean)

  async function share() {
    if (saving) return
    setSaving(true)
    setError(null)
    try {
      await shareWealth(familyId)
    } catch (e) {
      setSaving(false)
      setError(errorMessage(e))
      return
    }
    haptic('success')
    setSaving(false)
    onShared()
  }

  return (
    <div className="space-y-3 rounded-2xl border border-primary/30 bg-primary/5 p-4">
      <div className="flex items-start gap-3">
        <Users className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="font-medium">Share your existing wealth with {familyName}?</p>
          <p className="text-sm text-muted-foreground">
            {parts.join(' and ')} you recorded before are still only yours, so the family can't see {unshared.accounts + unshared.goals === 1 ? 'it' : 'them'}.
          </p>
        </div>
      </div>

      {!confirming ? (
        <Button className="h-11 w-full rounded-xl" onClick={() => setConfirming(true)}>
          Share with the family
        </Button>
      ) : (
        <div className="space-y-3">
          <p className="text-sm">
            Everyone in {familyName} will be able to see and change it, and this can't be undone.
          </p>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-2">
            <Button variant="outline" className="h-11 flex-1 rounded-xl" onClick={() => setConfirming(false)} disabled={saving}>
              Not now
            </Button>
            <Button className="h-11 flex-1 rounded-xl" onClick={share} disabled={saving}>
              {saving ? 'Sharing…' : 'Share'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
