import { useState } from 'react'
import { Button } from '../../../components/ui/button'
import { Input } from '../../../components/ui/input'
import { haptic } from '../../../lib/haptics'
import { errorMessage, updateFamily } from '../familyApi'
import { MAX_FAMILY_NAME_LENGTH } from '../familyLogic'
import Section from './Section'

type Props = {
  familyId: string
  familyName: string
  onChanged: () => void
}

/** Settings that belong to the family as a whole. Admins only. */
export default function FamilySettingsSection({ familyId, familyName, onChanged }: Props) {
  const [name, setName] = useState(familyName)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const changed = name.trim() !== familyName

  async function save() {
    if (!name.trim() || saving) return
    setSaving(true)
    setError(null)
    try {
      await updateFamily(familyId, { name: name.trim() })
      haptic('success')
      onChanged()
    } catch (e) {
      setError(errorMessage(e))
    }
    setSaving(false)
  }

  return (
    <Section title="Settings">
      <Input aria-label="Family name" value={name} maxLength={MAX_FAMILY_NAME_LENGTH} onChange={e => setName(e.target.value)} />
      <p className="px-1 text-xs text-muted-foreground">The family's name, shown to everyone in it.</p>
      {changed && (
        <Button onClick={save} disabled={saving || !name.trim()} className="w-full rounded-xl">
          {saving ? 'Saving…' : 'Save'}
        </Button>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </Section>
  )
}
