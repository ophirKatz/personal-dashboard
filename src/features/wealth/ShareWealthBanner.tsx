import { useState } from 'react'
import { Users } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { haptic } from '../../lib/haptics'
import { errorMessage } from '../family/familyApi'
import { shareWealth } from './data'
import type { UnsharedWealth } from './data'
import { cn } from '../../utils'

type Person = { user_id: string; display_name: string }

type Props = {
  familyId: string
  familyName: string
  unshared: UnsharedWealth
  /** The other active people in the family: who the accounts that used to be labelled "Yael" can go to. */
  others: Person[]
  /** Called once the wealth has moved, so the page can load it again. */
  onShared: () => void
}

function count(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`
}

/**
 * Wealth recorded before the family could share it is still personal. This moves it into the
 * family for good, so it asks first.
 */
export default function ShareWealthBanner({ familyId, familyName, unshared, others, onShared }: Props) {
  const [confirming, setConfirming] = useState(false)
  const [otherOwner, setOtherOwner] = useState<string | null>(others.length === 1 ? others[0].user_id : null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const parts = [
    unshared.accounts > 0 ? count(unshared.accounts, 'account', 'accounts') : null,
    unshared.goals > 0 ? count(unshared.goals, 'goal', 'goals') : null,
  ].filter(Boolean)
  const blocked = unshared.needsOtherOwner && !otherOwner

  async function share() {
    if (blocked || saving) return
    setSaving(true)
    setError(null)
    try {
      await shareWealth(familyId, unshared.needsOtherOwner ? otherOwner : null)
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

          {unshared.needsOtherOwner && (
            <div className="space-y-1.5">
              <p className="text-sm text-muted-foreground">Some of it was labelled "Yael". Who is that?</p>
              {others.length === 0 ? (
                <p className="text-sm text-destructive">Invite them to the family first, then share.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Who the Yael accounts belong to">
                  {others.map(p => (
                    <button
                      key={p.user_id}
                      type="button"
                      aria-pressed={otherOwner === p.user_id}
                      onClick={() => setOtherOwner(p.user_id)}
                      className={cn(
                        'h-10 rounded-full border px-3 text-sm font-medium transition-colors',
                        otherOwner === p.user_id
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-input bg-background text-muted-foreground hover:bg-accent',
                      )}
                    >
                      {p.display_name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-2">
            <Button variant="outline" className="h-11 flex-1 rounded-xl" onClick={() => setConfirming(false)} disabled={saving}>
              Not now
            </Button>
            <Button className="h-11 flex-1 rounded-xl" onClick={share} disabled={blocked || saving}>
              {saving ? 'Sharing…' : 'Share'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
