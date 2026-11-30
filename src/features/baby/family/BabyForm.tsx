import { useState } from 'react'
import { Button } from '../../../components/ui/button'
import { Input } from '../../../components/ui/input'
import { MAX_BABY_NAME_LENGTH, validateBabyInput, type BabyInput } from '../familyLogic'

type Props = {
  initial: BabyInput
  submitLabel: string
  /** Saves the details; resolves to a message if that failed, or null (and the form is closed by the caller). */
  onSubmit: (input: BabyInput) => Promise<string | null>
  onCancel: () => void
  /** Shown beside Cancel, e.g. Remove. */
  extra?: React.ReactNode
}

/** A baby's name and birth date, for adding a baby or changing one. */
export default function BabyForm({ initial, submitLabel, onSubmit, onCancel, extra }: Props) {
  const [name, setName] = useState(initial.name)
  const [birthDate, setBirthDate] = useState(initial.birthDate)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    const problem = validateBabyInput({ name, birthDate })
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError(null)
    const failure = await onSubmit({ name: name.trim(), birthDate })
    // On success the caller closes this form, so there is nothing left to update.
    if (failure) {
      setError(failure)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2 rounded-xl border border-border bg-card p-3">
      <Input aria-label="Baby's name" placeholder="Baby's name" value={name} maxLength={MAX_BABY_NAME_LENGTH} onChange={e => setName(e.target.value)} autoFocus />
      <div className="space-y-1">
        <Input type="date" aria-label="Birth date" value={birthDate} onChange={e => setBirthDate(e.target.value)} />
        <p className="px-1 text-xs text-muted-foreground">Leave the date empty until the baby is born.</p>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex items-center gap-2">
        {extra}
        <div className="flex-1" />
        <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </Button>
      </div>
    </form>
  )
}
