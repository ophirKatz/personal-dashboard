import { useState } from 'react'
import { HeartHandshake } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { haptic } from '../../lib/haptics'
import { createFamily, errorMessage } from './familyApi'
import { MAX_FAMILY_NAME_LENGTH, MAX_PERSON_NAME_LENGTH } from './familyLogic'

type Props = {
  /** Prefilled from the Google account's first name, if there is one. */
  suggestedName: string
  onCreated: () => void
}

/** First-run screen: set up a family, or be told to open an invite link instead. */
export default function FamilySetup({ suggestedName, onCreated }: Props) {
  const [familyName, setFamilyName] = useState('')
  const [myName, setMyName] = useState(suggestedName)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!myName.trim()) {
      setError('Enter your name.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await createFamily({ name: familyName.trim(), displayName: myName.trim() })
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
      return
    }
    haptic('success')
    onCreated()
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-sm space-y-5 pt-4">
      <div className="space-y-2 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <HeartHandshake className="h-7 w-7" />
        </div>
        <h2 className="text-lg font-semibold">Set up your family</h2>
        <p className="text-sm text-muted-foreground">
          Share shopping lists and a baby's log with the people you live with. You can invite them once it's set up.
        </p>
      </div>

      <div className="space-y-3">
        <label className="block space-y-1.5">
          <span className="px-1 text-xs font-medium text-muted-foreground">Family name</span>
          <Input
            value={familyName}
            maxLength={MAX_FAMILY_NAME_LENGTH}
            placeholder="Our family"
            onChange={e => setFamilyName(e.target.value)}
            className="h-11"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="px-1 text-xs font-medium text-muted-foreground">Your name (shown to the others)</span>
          <Input value={myName} maxLength={MAX_PERSON_NAME_LENGTH} placeholder="e.g. Dad" onChange={e => setMyName(e.target.value)} className="h-11" />
        </label>
      </div>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      <Button type="submit" disabled={busy} className="h-12 w-full rounded-xl text-base font-semibold">
        {busy ? 'Setting up…' : 'Create family'}
      </Button>

      <p className="text-center text-xs text-muted-foreground">
        Joining someone else's family instead? Open the invite link they sent you; there's nothing to set up here.
      </p>
    </form>
  )
}
