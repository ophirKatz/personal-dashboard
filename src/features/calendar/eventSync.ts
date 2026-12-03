// Saving, deleting and learning from calendar events: the part of the calendar that talks to
// Supabase and to Google Calendar (through /api/google-calendar-events). The decisions live in
// quickEvent.ts and googleResult.ts, which are pure and tested.
import { supabase } from '../../supabase'
import { featureOn } from '../modules/moduleStore'
import type { CalendarEvent, EventTemplate } from '../../supabase'
import {
  attendeesFor, bumpedScore, eventRow, friendIds, googleEventBody, inviteEmails, templateRow, titleKey, type EventDraft, type Person,
} from './quickEvent'
import { interpretChange, interpretCreate, type GoogleOutcome } from './googleResult'

const API = '/api/google-calendar-events'

async function callGoogle(
  method: 'POST' | 'PATCH' | 'DELETE' | 'PUT',
  body: unknown,
  interpret: (status: number, body: unknown) => GoogleOutcome,
): Promise<GoogleOutcome> {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) return { kind: 'failed', message: 'Your session expired. Sign in again.' }
  let res: Response
  try {
    res = await fetch(API, {
      method,
      headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    return { kind: 'failed', message: 'Could not reach the server. Check your connection and try again.' }
  }
  return interpret(res.status, await res.json().catch(() => null))
}

type GoogleLink = { googleEventId: string; accountId: string; htmlLink: string | null }

export type SaveResult = {
  // The saved event's id; null when nothing was saved.
  id: string | null
  // How it went on Google: 'off' when the user chose not to (or Google is not connected).
  google: GoogleOutcome | { kind: 'off' }
  // How many people were emailed an invitation (0 unless Google took the event).
  invited: number
  // Things that did not work but did not stop the event from being saved.
  warnings: string[]
  // The Google event it is linked to, when it is.
  googleEventId: string | null
  // Set when the event was not saved, and why.
  error?: string
}

type SaveInput = {
  draft: EventDraft
  userId: string
  // The event being edited; omitted for a new one.
  existing?: CalendarEvent
  // Whether the user wants this on Google Calendar (and Google is connected).
  syncToGoogle: boolean
  // The Google account a new event goes to (an existing one stays where it is); the primary one when omitted.
  accountId?: string | null
}

// Puts the event on Google: changes the Google event an existing one is linked to, or creates one.
async function pushToGoogle(draft: EventDraft, existing: CalendarEvent | undefined, accountId: string | null | undefined): Promise<{ outcome: GoogleOutcome; link: GoogleLink | null }> {
  if (existing?.google_event_id && existing.google_account_id) {
    const outcome = await callGoogle('PATCH', { id: existing.id, event: googleEventBody(draft) }, interpretChange)
    const link = { googleEventId: existing.google_event_id, accountId: existing.google_account_id, htmlLink: existing.html_link }
    if (outcome.kind === 'ok') return { outcome, link: { ...link, htmlLink: outcome.htmlLink ?? link.htmlLink } }
    // Google no longer has it: make it again below. Anything else is the caller's to deal with.
    if (outcome.kind !== 'gone') return { outcome, link }
  }
  const outcome = await callGoogle('POST', { events: [googleEventBody(draft)], ...(accountId ? { accountId } : {}) }, interpretCreate)
  if (outcome.kind === 'ok' && outcome.googleEventId && outcome.accountId) {
    return { outcome, link: { googleEventId: outcome.googleEventId, accountId: outcome.accountId, htmlLink: outcome.htmlLink } }
  }
  // Google said yes without telling us which event it made: treat it as not done rather than lose track.
  if (outcome.kind === 'ok') return { outcome: { kind: 'failed', message: 'Google Calendar did not say which event it created.' }, link: null }
  return { outcome, link: null }
}

// Saves a new or edited event: on Google first (so the row can be linked to it), then in the app, with
// the friends on it and its reminders. A new event is always saved in the app, even when Google fails,
// so a flaky connection never loses it. A change to an event that is on Google is not saved when Google
// refuses it: the next sync would only put Google's version back.
export async function saveEvent({ draft, userId, existing, syncToGoogle, accountId }: SaveInput): Promise<SaveResult> {
  const warnings: string[] = []
  let google: SaveResult['google'] = { kind: 'off' }
  let link: GoogleLink | null = null

  // With Google sync switched off the app doesn't touch Google, whatever the caller asked for.
  if (syncToGoogle && featureOn('calendar.googleSync')) {
    const pushed = await pushToGoogle(draft, existing, accountId)
    google = pushed.outcome
    link = pushed.link
    const failedChange = pushed.outcome.kind !== 'ok' && existing?.google_event_id
    if (failedChange) {
      return {
        id: null, google, invited: 0, warnings, googleEventId: link?.googleEventId ?? null,
        error: pushed.outcome.kind === 'failed' ? pushed.outcome.message : 'Google Calendar did not take the change, so nothing was saved.',
      }
    }
  }

  const row = eventRow(draft, userId)
  const googleFields = link
    ? {
      google_event_id: link.googleEventId,
      google_account_id: link.accountId,
      html_link: link.htmlLink,
      attendees: attendeesFor(draft.people, existing?.attendees),
    }
    : {}

  let id = existing?.id ?? null
  if (existing) {
    const { error } = await supabase.from('events').update({ ...row, ...googleFields }).eq('id', existing.id)
    if (error) return { id: null, google, invited: 0, warnings, googleEventId: link?.googleEventId ?? null, error: 'Could not save the event.' }
  } else {
    // upsert when linked: the 15-minute Google sync may already have brought the event in as a cache row.
    const { data, error } = link
      ? await supabase.from('events').upsert({ ...row, ...googleFields, source: 'local' }, { onConflict: 'user_id,google_account_id,google_event_id' }).select('id').single()
      : await supabase.from('events').insert(row).select('id').single()
    if (error || !data) {
      const note = link ? ' It is on Google Calendar and will show up here after the next sync.' : ''
      return { id: null, google, invited: 0, warnings, googleEventId: link?.googleEventId ?? null, error: `Could not save the event.${note}` }
    }
    id = data.id as string
  }

  // From here the event exists; what follows is best effort, reported as warnings.
  const eventId = id!
  warnings.push(...await saveLinks(eventId, userId, draft.people, draft.reminders))

  if (!existing) await recordEventUse(draft, userId)

  return { id: eventId, google, invited: google.kind === 'ok' ? inviteEmails(draft.people).length : 0, warnings, googleEventId: link?.googleEventId ?? null }
}

// The friends on an event and its reminders, replaced with what the user chose. Returns what failed.
// These are the only parts of an event that come from Google that can still be changed in the app.
export async function saveLinks(eventId: string, userId: string, people: Person[], reminders: number[]): Promise<string[]> {
  const warnings: string[] = []
  // With friend links off the picker offers nobody, so replacing the links would wipe the ones the event has.
  if (featureOn('calendar.friendLinks')) {
    const links = friendIds(people)
    await supabase.from('event_friends').delete().eq('event_id', eventId)
    if (links.length > 0) {
      const { error } = await supabase.from('event_friends').insert(links.map(friendId => ({ event_id: eventId, friend_id: friendId, user_id: userId })))
      if (error) warnings.push('Could not link the friends to the event.')
    }
  }

  const { error: clearError } = await supabase.from('event_reminders').delete().eq('event_id', eventId)
  if (reminders.length > 0) {
    const { error } = await supabase.from('event_reminders').insert(
      reminders.map(days => ({ event_id: eventId, user_id: userId, reminder_days_before: days, reminder_type: 'calendar_event' })),
    )
    if (error || clearError) warnings.push('Could not save the reminders.')
  }
  return warnings
}

export type DeleteResult = { ok: true } | { ok: false; google: GoogleOutcome | null; message: string }

// Deletes an event. One that is on Google goes from Google first: removing only the app's row would
// let the next sync bring it straight back.
export async function deleteEvent(event: Pick<CalendarEvent, 'id' | 'google_event_id'>): Promise<DeleteResult> {
  if (event.google_event_id && featureOn('calendar.googleSync')) {
    const outcome = await callGoogle('DELETE', { id: event.id }, interpretChange)
    if (outcome.kind !== 'ok' && outcome.kind !== 'gone' && outcome.kind !== 'not-connected') {
      return { ok: false, google: outcome, message: outcome.kind === 'failed' ? outcome.message : `Google Calendar needs your permission to delete events${outcome.kind === 'needs-scope' && outcome.email ? ` on ${outcome.email}` : ''}.` }
    }
  }
  const { error } = await supabase.from('events').delete().eq('id', event.id)
  return error ? { ok: false, google: null, message: 'Could not delete the event.' } : { ok: true }
}

export type InviteAnswer = 'accepted' | 'declined' | 'tentative'

// Answers an invite on Google (the server finds the Google event from the invite's id and updates the
// stored invite). An invite Google no longer has counts as done: it is gone either way.
export async function respondToInvite(inviteId: string, response: InviteAnswer): Promise<{ ok: true } | { ok: false; outcome: GoogleOutcome | null; message: string }> {
  const outcome = await callGoogle('PUT', { id: inviteId, response }, interpretChange)
  if (outcome.kind === 'ok' || outcome.kind === 'gone') return { ok: true }
  return {
    ok: false,
    outcome,
    message: outcome.kind === 'failed' ? outcome.message
      : outcome.kind === 'needs-scope' ? `Google Calendar needs your permission to answer invites${outcome.email ? ` for ${outcome.email}` : ''}.`
      : "Google Calendar isn't connected.",
  }
}

// ---------------------------------------------------------------- learning

// The common events learned so far. Empty when the table is not there yet, so the calendar works
// before the migration is applied.
export async function loadTemplates(): Promise<EventTemplate[]> {
  if (!featureOn('calendar.templates')) return []
  const { data, error } = await supabase.from('event_templates').select('*').order('score', { ascending: false }).limit(200)
  return error ? [] : (data ?? []) as EventTemplate[]
}

// Remembers that the title was used, and how. Best effort: it must never get in the way of saving.
async function recordEventUse(draft: EventDraft, userId: string): Promise<void> {
  // Learning pauses while templates are off, and picks up again when they are back on.
  if (!featureOn('calendar.templates')) return
  try {
    const { data: previous } = await supabase
      .from('event_templates')
      .select('score, last_used_at')
      .eq('user_id', userId)
      .eq('title_key', titleKey(draft.title))
      .maybeSingle()
    const now = new Date()
    await supabase.from('event_templates').upsert(templateRow(draft, userId, bumpedScore(previous, now), now), { onConflict: 'user_id,title_key' })
  } catch (e) {
    console.error('Could not remember the event for next time', e)
  }
}
