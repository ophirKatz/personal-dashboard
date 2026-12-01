import { useEffect, useState } from 'react'
import { Badge } from '../../../components/ui/badge'
import { Button } from '../../../components/ui/button'
import { Input } from '../../../components/ui/input'
import { haptic } from '../../../lib/haptics'
import { errorMessage, removeMember, renameMember, setMemberRole } from '../familyApi'
import { MAX_PERSON_NAME_LENGTH } from '../familyLogic'
import { ROLE_LABEL, isAdmin, type FamilyMember, type FamilyRole } from '../familyTypes'
import Section from './Section'

type Props = {
  familyId: string
  userId: string
  role: FamilyRole
  members: FamilyMember[]
  /** Someone was renamed, removed, or given another role. */
  onChanged: () => void
  /** The signed-in person left the family. */
  onLeft: () => void
}

/** Everyone in the family, with the signed-in person's own display name. Admins also manage the others. */
export default function PeopleSection({ familyId, userId, role, members, onChanged, onLeft }: Props) {
  const admin = isAdmin(role)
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
      ? 'Leave this family? You will lose access to everything it shares until someone invites you again.'
      : `Remove ${member.display_name}? They will lose access to everything this family shares.`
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

  async function handleRole(member: FamilyMember) {
    const next: FamilyRole = isAdmin(member.role) ? 'viewer' : 'parent'
    haptic('selection')
    setError(null)
    try {
      await setMemberRole(familyId, member.user_id, next)
      onChanged()
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  return (
    <Section title="People" hint="Everyone adds to and changes what the family shares. Admins also invite and remove people.">
      <div className="space-y-2">
        {active.map(m => (
          <div key={m.user_id} className="flex items-center gap-2 rounded-xl border border-border bg-card p-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {m.display_name}
                {m.user_id === userId && <span className="font-normal text-muted-foreground"> (you)</span>}
              </p>
            </div>
            {admin && m.user_id !== userId ? (
              <Button
                variant="ghost"
                size="sm"
                className="shrink-0"
                aria-label={isAdmin(m.role) ? `Make ${m.display_name} a member` : `Make ${m.display_name} an admin`}
                onClick={() => handleRole(m)}
              >
                <Badge variant="secondary">{ROLE_LABEL[m.role]}</Badge>
              </Button>
            ) : (
              <Badge variant="secondary">{ROLE_LABEL[m.role]}</Badge>
            )}
            {(m.user_id === userId || admin) && (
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
      <p className="px-1 text-xs text-muted-foreground">
        Your name, as the others see it next to what you add.{admin && ' Tap someone’s role to switch it between admin and member.'}
      </p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </Section>
  )
}
