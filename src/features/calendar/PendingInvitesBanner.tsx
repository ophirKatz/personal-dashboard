import { CalendarCheck, ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { CalendarInvite } from '../../supabase'
import { describeInvite } from './InvitesSection'

export type PendingInvite = Pick<CalendarInvite, 'id' | 'title' | 'event_date' | 'event_time'>

// The invites still waiting for an answer from the user (a "maybe" is an answer).
export function waitingInvites<T extends { response_status: string }>(invites: T[]): T[] {
  return invites.filter(i => i.response_status === 'needsAction')
}

// "3 invites to answer", on the home page, leading to where they can be answered. The soonest one is
// named, so there is something to recognise without opening it. Nothing when none are waiting.
export default function PendingInvitesBanner({ invites }: { invites: PendingInvite[] }) {
  if (invites.length === 0) return null
  const next = invites[0]
  return (
    <Link
      to="/calendar"
      data-testid="pending-invites"
      className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3.5 transition-colors hover:bg-primary/10"
    >
      <CalendarCheck className="h-4 w-4 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">
          {invites.length} {invites.length === 1 ? 'invite' : 'invites'} waiting for your answer
        </p>
        <p dir="auto" className="mt-0.5 truncate text-xs text-muted-foreground">
          Next: {next.title} · {describeInvite(next)}
        </p>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
    </Link>
  )
}
