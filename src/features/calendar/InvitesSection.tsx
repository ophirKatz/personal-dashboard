import { CalendarCheck, ExternalLink, MapPin, Users, X } from 'lucide-react'
import { format, isToday, isTomorrow, parseISO } from 'date-fns'
import type { CalendarInvite } from '../../supabase'
import { Button } from '../../components/ui/button'
import { formatTime } from '../../utils'
import type { InviteAnswer } from './eventSync'

// When the invite is, in a few words: "Tomorrow · 18:00", "Thu, Dec 10 · all day".
export function describeInvite(invite: Pick<CalendarInvite, 'event_date' | 'event_time'>): string {
  const d = parseISO(invite.event_date)
  const day = isToday(d) ? 'Today' : isTomorrow(d) ? 'Tomorrow' : format(d, 'EEE, MMM d')
  return `${day} · ${invite.event_time ? formatTime(invite.event_time) : 'all day'}`
}

// Events other people invited the user to, with the way to answer them. Shown above the calendar views.
// Answering is optimistic (the parent updates at once and puts it back if Google refuses).
export default function InvitesSection({ invites, onRespond, onDismiss }: { invites: CalendarInvite[]; onRespond: (invite: CalendarInvite, answer: InviteAnswer) => void; onDismiss: (invite: CalendarInvite) => void }) {
  if (invites.length === 0) return null
  return (
    <section aria-label="Invites" className="mb-6 space-y-2" data-testid="invites">
      <h2 className="flex items-center gap-1.5 px-1 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        <CalendarCheck className="h-4 w-4" />
        Invites · {invites.length}
      </h2>
      {invites.map(invite => {
        const guests = (invite.attendees ?? []).filter(a => !a.self && !a.organizer).length
        const from = invite.organizer_name ?? invite.organizer_email
        return (
          <div key={invite.id} data-testid="invite" className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
            <div className="min-w-0">
              <div className="flex items-start justify-between gap-2">
                <p dir="auto" className="min-w-0 break-words font-medium">{invite.title}</p>
                <div className="-mr-1 flex shrink-0 items-center">
                  {invite.html_link && (
                    <a href={invite.html_link} target="_blank" rel="noreferrer" aria-label="Open in Google Calendar" className="rounded-lg p-1 text-muted-foreground hover:bg-accent">
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  )}
                  <button type="button" aria-label="Dismiss invite" title="Dismiss without answering" onClick={() => onDismiss(invite)} className="rounded-lg p-1 text-muted-foreground hover:bg-accent">
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <p className="mt-0.5 text-sm text-muted-foreground">{describeInvite(invite)}{from && ` · from ${from}`}</p>
              {invite.location && (
                <p className="mt-0.5 flex items-center gap-1 text-sm text-muted-foreground"><MapPin className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{invite.location}</span></p>
              )}
              {guests > 0 && (
                <p className="mt-0.5 flex items-center gap-1 text-sm text-muted-foreground"><Users className="h-3.5 w-3.5 shrink-0" />{guests} other {guests === 1 ? 'guest' : 'guests'}</p>
              )}
              {invite.response_status === 'tentative' && <p className="mt-1 text-xs font-medium text-amber-600 dark:text-amber-400">You answered maybe</p>}
            </div>
            <div className="flex gap-2">
              <Button size="sm" className="flex-1" onClick={() => onRespond(invite, 'accepted')}>Accept</Button>
              {invite.response_status !== 'tentative' && (
                <Button size="sm" variant="outline" className="flex-1" onClick={() => onRespond(invite, 'tentative')}>Maybe</Button>
              )}
              <Button size="sm" variant="outline" className="flex-1" onClick={() => onRespond(invite, 'declined')}>Decline</Button>
            </div>
          </div>
        )
      })}
    </section>
  )
}
