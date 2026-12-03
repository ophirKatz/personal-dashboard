// Calendar invites: events other people invited the user to that the user has not accepted yet.
// The calendar sync (fetch-google-calendar) leaves these out of `events` (see isAcceptedByMe there)
// and keeps them in `calendar_invites` instead, so the calendar can show them and let the user answer.

type Attendee = { self?: boolean; responseStatus?: string; email?: string; displayName?: string; organizer?: boolean; resource?: boolean }

export type InviteSource = {
  id: string
  summary?: string
  htmlLink?: string
  location?: string
  status?: string
  start: { date?: string; dateTime?: string }
  end: { date?: string; dateTime?: string }
  organizer?: { email?: string; displayName?: string }
  attendees?: Attendee[]
}

export type InviteRow = {
  user_id: string
  google_account_id: string
  google_event_id: string
  title: string
  event_date: string
  event_time: string | null
  event_end_date: string | null
  event_end_time: string | null
  location: string | null
  html_link: string | null
  organizer_name: string | null
  organizer_email: string | null
  response_status: 'needsAction' | 'tentative'
  attendees: { name: string | null; email: string | null; status: string; self: boolean; organizer: boolean }[]
}

// The invites among Google's events: not cancelled, the user is a guest (not the organizer) who has not
// answered or said "maybe", and still to come (a past invite is no use to answer).
export function inviteRows(items: InviteSource[], userId: string, accountId: string, today: string): InviteRow[] {
  const rows: InviteRow[] = []
  for (const ev of items) {
    if (ev.status === 'cancelled' || !(ev.start.date || ev.start.dateTime)) continue
    const self = ev.attendees?.find(a => a.self)
    if (!self || self.organizer) continue
    if (self.responseStatus !== 'needsAction' && self.responseStatus !== 'tentative') continue
    const eventDate = ev.start.date ?? ev.start.dateTime!.slice(0, 10)
    if (eventDate < today) continue
    const organizer = ev.organizer ?? ev.attendees?.find(a => a.organizer)
    const name = (organizer as { displayName?: string } | undefined)?.displayName ?? null
    rows.push({
      user_id: userId,
      google_account_id: accountId,
      google_event_id: ev.id,
      title: ev.summary ?? '(No title)',
      event_date: eventDate,
      event_time: ev.start.dateTime ? ev.start.dateTime.slice(11, 19) : null,
      event_end_date: ev.end.date ?? ev.end.dateTime?.slice(0, 10) ?? null,
      event_end_time: ev.end.dateTime ? ev.end.dateTime.slice(11, 19) : null,
      location: ev.location ?? null,
      html_link: ev.htmlLink ?? null,
      organizer_name: name,
      organizer_email: organizer?.email ?? null,
      response_status: self.responseStatus,
      attendees: (ev.attendees ?? []).filter(a => !a.resource).map(a => ({
        name: a.displayName ?? null,
        email: a.email ?? null,
        status: a.responseStatus ?? 'needsAction',
        self: a.self ?? false,
        organizer: a.organizer ?? false,
      })),
    })
  }
  return rows
}

// Google ids of stored invites that are no longer invites (answered elsewhere, cancelled, past).
export function staleInviteIds(stored: string[], current: InviteRow[]): string[] {
  const keep = new Set(current.map(r => r.google_event_id))
  return stored.filter(id => !keep.has(id))
}
