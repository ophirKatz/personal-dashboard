// Pure helpers for api/google-calendar-events.ts: request validation, the Google Calendar
// event payload, and telling Google's error responses apart. No I/O, so they're unit-tested.

// Event times are wall-clock in the app's timezone, the same assumption the calendar sync
// (supabase/functions/fetch-google-calendar) and the rest of the app make for this single-user app.
export const CALENDAR_TIME_ZONE = 'Asia/Jerusalem'

export const MAX_EVENTS_PER_REQUEST = 50
export const MAX_ATTENDEES_PER_EVENT = 50
export const MAX_LOCATION_LENGTH = 500
export const MAX_DESCRIPTION_LENGTH = 8000

export type NewEvent = {
  title: string
  date: string // YYYY-MM-DD
  // null: an all-day event, which has no start time and no duration.
  startTime: string | null // HH:MM
  durationMinutes: number | null
  attendees: string[] // lower-cased, de-duplicated emails
  // Only present when non-empty. On an update an absent one clears the field on Google.
  location?: string
  description?: string
}

type Parsed = { ok: true; events: NewEvent[] } | { ok: false; detail: string }
type ParsedField<T> = { ok: true; value: T } | { ok: false; detail: string }

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function isValidEmail(value: string): boolean {
  return value.length <= 254 && EMAIL_RE.test(value)
}

function isRealDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(y, m - 1, d))
  return parsed.getUTCFullYear() === y && parsed.getUTCMonth() === m - 1 && parsed.getUTCDate() === d
}

// One event's fields, for creating (POST) and for replacing what an event looks like (PATCH).
// `at` names the event in error messages, e.g. "events[2]".
function parseEventFields(item: unknown, at: string): ParsedField<NewEvent> {
  const e = item as Record<string, unknown> | null
  const title = typeof e?.title === 'string' ? e.title.trim() : ''
  if (!title || title.length > 200) return { ok: false, detail: `${at}.title must be 1-200 characters` }
  if (typeof e?.date !== 'string' || !isRealDate(e.date)) return { ok: false, detail: `${at}.date must be YYYY-MM-DD` }

  // No start time means an all-day event; a start time needs a length.
  const allDay = e?.startTime === undefined || e.startTime === null
  if (!allDay && (typeof e?.startTime !== 'string' || !TIME_RE.test(e.startTime))) return { ok: false, detail: `${at}.startTime must be HH:MM` }
  const duration = e?.durationMinutes
  if (!allDay && (typeof duration !== 'number' || !Number.isInteger(duration) || duration < 5 || duration > 1440)) {
    return { ok: false, detail: `${at}.durationMinutes must be a whole number from 5 to 1440` }
  }

  const rawAttendees = e?.attendees ?? []
  if (!Array.isArray(rawAttendees) || rawAttendees.length > MAX_ATTENDEES_PER_EVENT) {
    return { ok: false, detail: `${at}.attendees must be an array of at most ${MAX_ATTENDEES_PER_EVENT} emails` }
  }
  const attendees = new Set<string>()
  for (const a of rawAttendees) {
    const email = typeof a === 'string' ? a.trim().toLowerCase() : ''
    if (!isValidEmail(email)) return { ok: false, detail: `${at}.attendees has an invalid email` }
    attendees.add(email)
  }

  const location = optionalText(e?.location, MAX_LOCATION_LENGTH)
  if (location === false) return { ok: false, detail: `${at}.location must be text of at most ${MAX_LOCATION_LENGTH} characters` }
  const description = optionalText(e?.description, MAX_DESCRIPTION_LENGTH)
  if (description === false) return { ok: false, detail: `${at}.description must be text of at most ${MAX_DESCRIPTION_LENGTH} characters` }

  return {
    ok: true,
    value: {
      title,
      date: e!.date as string,
      startTime: allDay ? null : (e!.startTime as string),
      durationMinutes: allDay ? null : (duration as number),
      attendees: [...attendees],
      ...(location ? { location } : {}),
      ...(description ? { description } : {}),
    },
  }
}

// undefined/null/blank -> '' (nothing to send); text -> trimmed; anything else, or too long -> false.
function optionalText(value: unknown, max: number): string | false {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') return false
  const text = value.trim()
  return text.length > max ? false : text
}

export function parseNewEvents(body: unknown): Parsed {
  const raw = (body as { events?: unknown } | null | undefined)?.events
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, detail: 'events must be a non-empty array' }
  if (raw.length > MAX_EVENTS_PER_REQUEST) return { ok: false, detail: `at most ${MAX_EVENTS_PER_REQUEST} events per request` }

  const events: NewEvent[] = []
  for (const [i, item] of raw.entries()) {
    const parsed = parseEventFields(item, `events[${i}]`)
    if (!parsed.ok) return parsed
    events.push(parsed.value)
  }
  return { ok: true, events }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// The id is the app's own events.id, not Google's: the server looks up the Google id itself, so a
// request can never point at an event that isn't the signed-in user's.
function parseEventId(value: unknown): ParsedField<string> {
  return typeof value === 'string' && UUID_RE.test(value) ? { ok: true, value } : { ok: false, detail: 'id must be an event id' }
}

export function parseEventUpdate(body: unknown): { ok: true; id: string; event: NewEvent } | { ok: false; detail: string } {
  const b = body as { id?: unknown; event?: unknown } | null | undefined
  const id = parseEventId(b?.id)
  if (!id.ok) return id
  const event = parseEventFields(b?.event, 'event')
  if (!event.ok) return event
  return { ok: true, id: id.value, event: event.value }
}

export function parseEventDelete(body: unknown): { ok: true; id: string } | { ok: false; detail: string } {
  const id = parseEventId((body as { id?: unknown } | null | undefined)?.id)
  return id.ok ? { ok: true, id: id.value } : id
}

// Which connected Google account a new event goes to: absent means the primary one. Like the other
// ids it is the app's own (google_accounts.id); the server only ever uses it for the signed-in user's rows.
export function parseAccountId(body: unknown): { ok: true; accountId: string | null } | { ok: false; detail: string } {
  const raw = (body as { accountId?: unknown } | null | undefined)?.accountId
  if (raw === undefined || raw === null) return { ok: true, accountId: null }
  return typeof raw === 'string' && UUID_RE.test(raw) ? { ok: true, accountId: raw } : { ok: false, detail: 'accountId must be an account id' }
}

export type Rsvp = 'accepted' | 'declined' | 'tentative'
const RSVPS: readonly string[] = ['accepted', 'declined', 'tentative']

// Answering an invite: `id` is the app's calendar_invites.id (the server finds the Google event itself).
export function parseRsvp(body: unknown): { ok: true; id: string; response: Rsvp } | { ok: false; detail: string } {
  const b = body as { id?: unknown; response?: unknown } | null | undefined
  const id = parseEventId(b?.id)
  if (!id.ok) return id
  if (typeof b?.response !== 'string' || !RSVPS.includes(b.response)) return { ok: false, detail: 'response must be accepted, declined or tentative' }
  return { ok: true, id: id.value, response: b.response as Rsvp }
}

type GoogleAttendee = { self?: boolean; responseStatus?: string; [key: string]: unknown }

// The guest list with the user's own answer changed and every other guest left exactly as Google has them
// (PATCH replaces the whole list). null when the user is not a guest of the event.
export function withResponse(attendees: GoogleAttendee[] | undefined, response: Rsvp): GoogleAttendee[] | null {
  if (!attendees?.some(a => a.self)) return null
  return attendees.map(a => (a.self ? { ...a, responseStatus: response } : a))
}

// Wall-clock arithmetic: the end is computed on the naked date+time (no offset) and handed to
// Google together with the timeZone, so DST transitions are Google's problem, not ours.
export function addMinutesToWallClock(date: string, time: string, minutes: number): { date: string; time: string } {
  const d = new Date(`${date}T${time}:00Z`)
  d.setUTCMinutes(d.getUTCMinutes() + minutes)
  return { date: d.toISOString().slice(0, 10), time: d.toISOString().slice(11, 16) }
}

export function addDaysToDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

type GoogleTime = { dateTime?: string; date?: string; timeZone?: string }

// What Google calls the start/end of the event. An all-day event is a date range whose end is
// exclusive: one day long means ending on the next date.
function googleTimes(event: NewEvent): { start: GoogleTime; end: GoogleTime } {
  if (event.startTime === null || event.durationMinutes === null) {
    return { start: { date: event.date }, end: { date: addDaysToDate(event.date, 1) } }
  }
  const end = addMinutesToWallClock(event.date, event.startTime, event.durationMinutes)
  return {
    start: { dateTime: `${event.date}T${event.startTime}:00`, timeZone: CALENDAR_TIME_ZONE },
    end: { dateTime: `${end.date}T${end.time}:00`, timeZone: CALENDAR_TIME_ZONE },
  }
}

export function toGoogleEvent(event: NewEvent) {
  return {
    summary: event.title,
    ...googleTimes(event),
    ...(event.location ? { location: event.location } : {}),
    ...(event.description ? { description: event.description } : {}),
    ...(event.attendees.length > 0 ? { attendees: event.attendees.map(email => ({ email })) } : {}),
  }
}

// The body of a PATCH: the event as the app now has it, and nothing else. PATCH leaves a field
// alone unless it is sent, so a field that went away is sent as null to clear it: location,
// notes, the guest list, and the date half of a start that turned from all-day into timed (or back).
export function toGooglePatch(event: NewEvent) {
  const { start, end } = googleTimes(event)
  const timed = event.startTime !== null
  const clearOther = timed ? { date: null } : { dateTime: null, timeZone: null }
  return {
    summary: event.title,
    start: { ...start, ...clearOther },
    end: { ...end, ...clearOther },
    location: event.location ?? null,
    description: event.description ?? null,
    attendees: event.attendees.map(email => ({ email })),
  }
}

type GoogleErrorBody = {
  error?: { message?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] }
} | null

function reasons(body: GoogleErrorBody): string[] {
  const error = body?.error
  return [...(error?.errors ?? []), ...(error?.details ?? [])].map(r => r.reason ?? '')
}

// A token issued before the write scope was granted is rejected with 403 "insufficient
// authentication scopes" — the cue for the UI to ask for consent again.
export function isInsufficientScope(status: number, body: GoogleErrorBody): boolean {
  if (status !== 403) return false
  return reasons(body).some(r => r === 'insufficientPermissions' || r === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT')
    || /insufficient authentication scopes/i.test(body?.error?.message ?? '')
}

// Google reports per-user rate limiting as 403 as well as 429, so this has to be checked
// separately from (and after) isInsufficientScope.
export function isRateLimited(status: number, body: GoogleErrorBody): boolean {
  if (status === 429) return true
  return status === 403 && reasons(body).some(r => r === 'rateLimitExceeded' || r === 'userRateLimitExceeded' || r === 'quotaExceeded')
}
