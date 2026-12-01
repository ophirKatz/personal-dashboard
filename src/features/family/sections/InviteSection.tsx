import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, Share2, Trash2 } from 'lucide-react'
import { Button } from '../../../components/ui/button'
import { Input } from '../../../components/ui/input'
import { haptic } from '../../../lib/haptics'
import { cn } from '../../../utils'
import { createInvite, errorMessage, loadInvites, revokeInvite } from '../familyApi'
import { inviteExpiryLabel, inviteUrl, parseEmail } from '../familyInvites'
import { ROLE_LABEL, type FamilyInvite, type FamilyRole } from '../familyTypes'
import Section from './Section'

const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

type Props = {
  familyId: string
  familyName: string
  now: number
}

const ROLES: FamilyRole[] = ['viewer', 'parent']

/** Single-use, expiring links that add one more person to the family. Admins only. */
export default function InviteSection({ familyId, familyName, now }: Props) {
  const [invites, setInvites] = useState<FamilyInvite[]>([])
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<FamilyRole>('viewer')
  const [creating, setCreating] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      setInvites(await loadInvites(familyId))
    } catch (e) {
      setError(errorMessage(e))
    }
  }, [familyId])

  useEffect(() => {
    reload()
  }, [reload])

  async function handleCreate() {
    const parsed = parseEmail(email)
    if (!parsed.ok) {
      setError('That email address does not look right.')
      return
    }
    if (creating) return
    setCreating(true)
    setError(null)
    try {
      await createInvite(familyId, parsed.email, role)
      setEmail('')
      haptic('success')
      await reload()
    } catch (e) {
      setError(errorMessage(e))
    }
    setCreating(false)
  }

  async function handleRevoke(invite: FamilyInvite) {
    haptic('light')
    try {
      await revokeInvite(invite.id)
      setInvites(prev => prev.filter(i => i.id !== invite.id))
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  async function handleCopy(invite: FamilyInvite) {
    try {
      await navigator.clipboard.writeText(inviteUrl(window.location.origin, invite.token))
      setCopiedId(invite.id)
      setTimeout(() => setCopiedId(id => (id === invite.id ? null : id)), 1500)
    } catch {
      setError('Could not copy the link. Select and copy it by hand instead.')
    }
  }

  async function handleShare(invite: FamilyInvite) {
    try {
      await navigator.share({ title: `Join ${familyName}`, url: inviteUrl(window.location.origin, invite.token) })
    } catch {
      // Closing the share sheet rejects with AbortError; nothing to report.
    }
  }

  return (
    <Section
      title="Invite someone"
      hint="The link works for one person and stops working after 7 days. Add their Google email so only that account can use it. They see and change everything the family shares."
    >
      <div className="flex gap-2" role="group" aria-label="Join as">
        {ROLES.map(r => (
          <button
            key={r}
            type="button"
            aria-pressed={role === r}
            onClick={() => setRole(r)}
            className={cn(
              'min-h-9 flex-1 rounded-full border px-4 text-sm',
              role === r ? 'border-primary bg-primary/10 font-semibold' : 'border-border text-muted-foreground',
            )}
          >
            Join as {ROLE_LABEL[r].toLowerCase()}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <Input
          type="email"
          inputMode="email"
          autoComplete="off"
          aria-label="Their email (optional)"
          placeholder="Their email (recommended)"
          value={email}
          onChange={e => setEmail(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleCreate()}
        />
        <Button onClick={handleCreate} disabled={creating} className="shrink-0 rounded-lg">
          {creating ? 'Creating…' : 'Create link'}
        </Button>
      </div>

      {invites.map(invite => (
        <div key={invite.id} className="flex items-center gap-2 rounded-xl border border-border bg-card p-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{invite.invited_email ?? 'Anyone with the link'}</p>
            <p className="text-xs text-muted-foreground">
              {ROLE_LABEL[invite.role]} · {inviteExpiryLabel(invite.expires_at, now)}
            </p>
          </div>
          <Button variant="outline" size="icon" aria-label="Copy invite link" onClick={() => handleCopy(invite)}>
            {copiedId === invite.id ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          </Button>
          {canNativeShare && (
            <Button variant="outline" size="icon" aria-label="Share invite link" onClick={() => handleShare(invite)}>
              <Share2 className="h-4 w-4" />
            </Button>
          )}
          <Button variant="ghost" size="icon" aria-label="Revoke invite" onClick={() => handleRevoke(invite)}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </Section>
  )
}
