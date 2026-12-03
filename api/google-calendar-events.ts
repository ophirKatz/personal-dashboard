import type { VercelRequest, VercelResponse } from '@vercel/node'
import { authenticateUser, googleTokenFor } from './_googleAuth.js'
import {
  isInsufficientScope, isRateLimited, parseAccountId, parseEventDelete, parseEventUpdate, parseNewEvents, parseRsvp, toGoogleEvent, toGooglePatch, withResponse, type NewEvent,
} from './_calendarEvents.js'

// Creates, changes and removes events on the user's Google Calendars, and answers their invites.
// Any connected Google account can be written to; the work is always done as the account the event or
// invite lives on (PATCH, DELETE and PUT read it from the app's own row). A new event goes to the
// account named by `accountId`, or to the primary one (the personal account the dashboard login uses).
// sendUpdates=all makes Google email the invitations (and changes / cancellations) to the attendees.
//
//   POST    { events: [...], accountId? }  creates events (the week planner sends a whole week at once)
//   PATCH   { id, event }               makes the Google event behind the app's event `id` look like `event`
//   DELETE  { id }                      deletes the Google event behind the app's event `id`
//   PUT     { id, response }            answers the invite `id` (a calendar_invites row): accepted, declined or tentative
//
// This is one file, not three: Vercel limits how many functions a project may have.
const CALENDAR_BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'
const EVENTS_URL = `${CALENDAR_BASE}?sendUpdates=all`
const eventUrl = (googleEventId: string) => `${CALENDAR_BASE}/${encodeURIComponent(googleEventId)}?sendUpdates=all`

// Small batches keep a whole week's worth of events inside the function's time limit
// without tripping Google's per-user rate limit.
const BATCH_SIZE = 3

type User = Extract<Awaited<ReturnType<typeof authenticateUser>>, { ok: true }>
type Auth = Extract<Awaited<ReturnType<typeof googleTokenFor>>, { ok: true }>

type Failure = 'INSUFFICIENT_SCOPE' | 'RATE_LIMITED' | 'GONE' | 'UPSTREAM_ERROR'

type EventResult =
  | { index: number; ok: true; id: string; htmlLink: string | null }
  | { index: number; ok: false; error: Exclude<Failure, 'GONE'> }

// What went wrong, from Google's answer to a request that was not a success.
async function failureOf(res: Response): Promise<Failure> {
  // 404 and 410: the event is already gone (deleted on Google, or never there)
  if (res.status === 404 || res.status === 410) return 'GONE'
  const body = await res.json().catch(() => null)
  if (isInsufficientScope(res.status, body)) return 'INSUFFICIENT_SCOPE'
  if (isRateLimited(res.status, body)) return 'RATE_LIMITED'
  return 'UPSTREAM_ERROR'
}

const HTTP_STATUS: Record<Failure, number> = { INSUFFICIENT_SCOPE: 403, RATE_LIMITED: 429, GONE: 404, UPSTREAM_ERROR: 502 }

// Google access for the account an event or invite lives on (the primary one when it has none recorded).
// Answers the request itself and returns null when that account cannot be used.
async function asAccount(res: VercelResponse, user: User, accountId: string | null): Promise<Auth | null> {
  const auth = await googleTokenFor(user, accountId)
  if (auth.ok) return auth
  res.status(auth.status).json({ error: auth.error })
  return null
}

// The answer to a failed call to Google. A refused write names the account, so the app can ask for
// permission for that one (accounts connected before they could be written to only allow reading).
function sendFailure(res: VercelResponse, failure: Failure, auth: Auth, extra: object = {}) {
  res.status(HTTP_STATUS[failure]).json({ error: failure, ...(failure === 'INSUFFICIENT_SCOPE' ? { accountId: auth.accountId, email: auth.accountEmail } : {}), ...extra })
}

async function insertEvent(index: number, event: NewEvent, accessToken: string): Promise<EventResult> {
  let res: Response
  try {
    res = await fetch(EVENTS_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(toGoogleEvent(event)),
    })
  } catch {
    return { index, ok: false, error: 'UPSTREAM_ERROR' }
  }

  if (res.ok) {
    const created: { id?: string; htmlLink?: string } = await res.json().catch(() => ({}))
    return { index, ok: true, id: created.id ?? '', htmlLink: created.htmlLink ?? null }
  }

  const failure = await failureOf(res)
  return { index, ok: false, error: failure === 'GONE' ? 'UPSTREAM_ERROR' : failure }
}

async function createEvents(req: VercelRequest, res: VercelResponse, user: User) {
  const parsed = parseNewEvents(req.body)
  const account = parseAccountId(req.body)
  if (!parsed.ok || !account.ok) {
    res.status(400).json({ error: 'INVALID_BODY', detail: parsed.ok ? (account as { detail: string }).detail : parsed.detail })
    return
  }
  const auth = await asAccount(res, user, account.accountId)
  if (!auth) return

  const results: EventResult[] = []
  for (let start = 0; start < parsed.events.length; start += BATCH_SIZE) {
    const batch = parsed.events.slice(start, start + BATCH_SIZE)
    results.push(...await Promise.all(batch.map((event, i) => insertEvent(start + i, event, auth.accessToken))))

    // The stored token predates the write scope: every remaining insert would fail the same way.
    if (results.some(r => !r.ok && r.error === 'INSUFFICIENT_SCOPE')) {
      res.status(403).json({ error: 'INSUFFICIENT_SCOPE', results, accountId: auth.accountId, email: auth.accountEmail })
      return
    }
  }

  // accountId: which connected account the events went to, so the app can link its own rows to them
  res.status(200).json({ results, accountId: auth.accountId })
}

type Link = { ok: true; googleEventId: string; accountId: string | null } | { ok: false; status: number; error: string }

// The Google event behind one of the app's events, and the account it is on. Read with the user's own
// (RLS-scoped) client, so only their own rows are found.
async function findLink(user: User, id: string): Promise<Link> {
  const { data, error } = await user.supabase
    .from('events')
    .select('google_event_id, google_account_id')
    .eq('id', id)
    .maybeSingle<{ google_event_id: string | null; google_account_id: string | null }>()
  if (error) return { ok: false, status: 500, error: 'DB_ERROR' }
  if (!data) return { ok: false, status: 404, error: 'NOT_FOUND' }
  if (!data.google_event_id) return { ok: false, status: 409, error: 'NOT_LINKED' }
  return { ok: true, googleEventId: data.google_event_id, accountId: data.google_account_id }
}

async function callGoogle(url: string, init: RequestInit): Promise<{ res: Response } | { failure: 'UPSTREAM_ERROR' }> {
  try {
    return { res: await fetch(url, init) }
  } catch {
    return { failure: 'UPSTREAM_ERROR' }
  }
}

async function updateEvent(req: VercelRequest, res: VercelResponse, user: User) {
  const parsed = parseEventUpdate(req.body)
  if (!parsed.ok) {
    res.status(400).json({ error: 'INVALID_BODY', detail: parsed.detail })
    return
  }
  const link = await findLink(user, parsed.id)
  if (!link.ok) {
    res.status(link.status).json({ error: link.error })
    return
  }
  const auth = await asAccount(res, user, link.accountId)
  if (!auth) return

  const out = await callGoogle(eventUrl(link.googleEventId), {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${auth.accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(toGooglePatch(parsed.event)),
  })
  if ('failure' in out) {
    sendFailure(res, out.failure, auth)
    return
  }
  if (!out.res.ok) {
    const failure = await failureOf(out.res)
    sendFailure(res, failure, auth)
    return
  }
  const updated: { htmlLink?: string } = await out.res.json().catch(() => ({}))
  res.status(200).json({ ok: true, htmlLink: updated.htmlLink ?? null })
}

async function deleteEvent(req: VercelRequest, res: VercelResponse, user: User) {
  const parsed = parseEventDelete(req.body)
  if (!parsed.ok) {
    res.status(400).json({ error: 'INVALID_BODY', detail: parsed.detail })
    return
  }
  const link = await findLink(user, parsed.id)
  if (!link.ok) {
    res.status(link.status).json({ error: link.error })
    return
  }
  const auth = await asAccount(res, user, link.accountId)
  if (!auth) return

  const out = await callGoogle(eventUrl(link.googleEventId), {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${auth.accessToken}` },
  })
  if ('failure' in out) {
    sendFailure(res, out.failure, auth)
    return
  }
  if (!out.res.ok) {
    const failure = await failureOf(out.res)
    // Already gone from Google is what the caller wanted.
    if (failure !== 'GONE') {
      sendFailure(res, failure, auth)
      return
    }
  }
  res.status(200).json({ ok: true })
}

async function respondToInvite(req: VercelRequest, res: VercelResponse, user: User) {
  const parsed = parseRsvp(req.body)
  if (!parsed.ok) {
    res.status(400).json({ error: 'INVALID_BODY', detail: parsed.detail })
    return
  }
  const { data: invite, error } = await user.supabase
    .from('calendar_invites')
    .select('google_event_id, google_account_id')
    .eq('id', parsed.id)
    .maybeSingle<{ google_event_id: string; google_account_id: string }>()
  if (error) { res.status(500).json({ error: 'DB_ERROR' }); return }
  if (!invite) { res.status(404).json({ error: 'GONE' }); return }
  // Answered as the account that was invited, which is not always the primary one.
  const auth = await asAccount(res, user, invite.google_account_id)
  if (!auth) return

  const headers = { Authorization: `Bearer ${auth.accessToken}`, 'Content-Type': 'application/json' }
  const url = eventUrl(invite.google_event_id)
  const got = await callGoogle(url, { headers })
  if ('failure' in got) { res.status(HTTP_STATUS[got.failure]).json({ error: got.failure }); return }
  if (!got.res.ok) {
    const failure = await failureOf(got.res)
    // The event is gone from Google (cancelled, or the invite was withdrawn): drop it here too.
    if (failure === 'GONE') await auth.supabase.from('calendar_invites').delete().eq('id', parsed.id)
    sendFailure(res, failure, auth)
    return
  }
  const event: { status?: string; attendeesOmitted?: boolean; attendees?: { self?: boolean }[] } = await got.res.json().catch(() => ({}))
  if (event.status === 'cancelled') {
    await auth.supabase.from('calendar_invites').delete().eq('id', parsed.id)
    res.status(404).json({ error: 'GONE' })
    return
  }
  // With some guests left out of the list, sending it back could drop them from the event.
  if (event.attendeesOmitted) { res.status(409).json({ error: 'TOO_MANY_GUESTS' }); return }
  const attendees = withResponse(event.attendees, parsed.response)
  if (!attendees) { res.status(409).json({ error: 'NOT_INVITED' }); return }

  const out = await callGoogle(url, { method: 'PATCH', headers, body: JSON.stringify({ attendees }) })
  if ('failure' in out) { sendFailure(res, out.failure, auth); return }
  if (!out.res.ok) {
    const failure = await failureOf(out.res)
    sendFailure(res, failure, auth)
    return
  }

  // Answered: an accepted or declined invite is no longer one (accepted comes back through the sync as an
  // ordinary event); a "maybe" stays, so it can still be changed.
  if (parsed.response === 'tentative') {
    await auth.supabase.from('calendar_invites').update({ response_status: 'tentative' }).eq('id', parsed.id)
  } else {
    await auth.supabase.from('calendar_invites').delete().eq('id', parsed.id)
  }
  res.status(200).json({ ok: true })
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST' && req.method !== 'PATCH' && req.method !== 'DELETE' && req.method !== 'PUT') {
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED' })
    return
  }

  const user = await authenticateUser(req)
  if (!user.ok) {
    res.status(user.status).json({ error: user.error })
    return
  }

  if (req.method === 'PUT') return respondToInvite(req, res, user)
  if (req.method === 'PATCH') return updateEvent(req, res, user)
  if (req.method === 'DELETE') return deleteEvent(req, res, user)
  return createEvents(req, res, user)
}
