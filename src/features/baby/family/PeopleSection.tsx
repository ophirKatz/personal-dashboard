import { useEffect, useState } from 'react'
import { Badge } from '../../../components/ui/badge'
import { Button } from '../../../components/ui/button'
import { Input } from '../../../components/ui/input'
import { haptic } from '../../../lib/haptics'
import { errorMessage, removeMember, renameMember } from '../babyApi'
import type { FamilyMember, FamilyRole } from '../babyEvents'
import { MAX_PERSON_NAME_LENGTH } from '../familyLogic'
import Section from './Section'

type Props = {
  familyId: string
  userId: string
  role: FamilyRole
  members: FamilyMember[]
  /** Someone was renamed or removed. */
  onChanged: () => void
  /** The signed-in person left the family. */
  onLeft: () => void
}

/** Everyone in the family, with the signed-in person's own display name. */
export default function PeopleSection({ familyId, userId, role, members, onChanged, onLeft }: Props) {
  const isParent = role === 'parent'
  const active = members.filter(m => !m.removed_at)
  const me = active.find(m => m.user_id === userId)
  const [error, setError] = useState<string | null>(null)

  const [myName, setMyName] = useState(me?.display_name ?? '')
  const savedName = me?.display_name
  useEffect(() => {
    if (savedName) setMyName(savedName)
  }, [savedName])

  async function saveMyName() {
    const next = myName.trim()
    if (!next || next === me?.display_name) return
    setError(null)
    try {
      await renameMember(familyId, userId, next)
      onChanged()
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  async function handleRemove(member: FamilyMember) {
    const self = member.user_id === userId
    const question = self
      ? 'Leave this family? You will lose access to its babies and their logs until someone invites you again.'
      : `Remove ${member.display_name}? They will lose access to this family's babies and logs.`
    if (!confirm(question)) return
    haptic('warning')
    setError(null)
    try {
      await removeMember(familyId, member.user_id)
      if (self) onLeft()
      else onChanged()
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  return (
    <Section title="People">
      <div className="space-y-2">
        {active.map(m => (
          <div key={m.user_id} className="flex items-center gap-2 rounded-xl border border-border bg-card p-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {m.display_name}
                {m.user_id === userId && <span className="font-normal text-muted-foreground"> (you)</span>}
              </p>
            </div>
            <Badge variant="secondary">{m.role === 'parent' ? 'Parent' : 'View only'}</Badge>
            {(m.user_id === userId || isParent) && (
              <Button variant="ghost" size="sm" className="shrink-0 text-muted-foreground" onClick={() => handleRemove(m)}>
                {m.user_id === userId ? 'Leave' : 'Remove'}
              </Button>
            )}
          </div>
        ))}
      </div>
      <Input
        aria-label="Your name"
        value={myName}
        maxLength={MAX_PERSON_NAME_LENGTH}
        onChange={e => setMyName(e.target.value)}
        onBlur={saveMyName}
        onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      <p className="px-1 text-xs text-muted-foreground">Your name, as shown next to the entries you log.</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </Section>
  )
}
