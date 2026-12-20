import type { SupabaseClient } from '@supabase/supabase-js'
import { googleTokenFor } from './_googleAuth.js'
import { isInsufficientScope, isRateLimited, toGoogleEvent, toGooglePatch, type NewEvent } from './_calendarEvents.js'

// Google Calendar for the MCP event tools: the same writes the app makes through
// api/google-calendar-events.ts (sendUpdates=all, so guests get invitations, changes and cancellations).
// Behind an interface so the tools can be tested without the network.

export type GoogleFailure = 'NOT_CONNECTED' | 'INSUFFICIENT_SCOPE' | 'RATE_LIMITED' | 'GONE' | 'UPSTREAM_ERROR'
export type GoogleOutcome<T = object> = ({ ok: true } & T) | { ok: false; error: GoogleFailure }

export interface GoogleApi {
  /** Calendar › Google Calendar sync is switched on in Settings › Modules. */
  syncOn(): Promise<boolean>
  /** A token for one of the user's Google accounts (the primary one when accountId is null). */
  access(accountId: string | null): Promise<GoogleOutcome<{ token: string; accountId: string }>>
  create(token: string, event: NewEvent): Promise<GoogleOutcome<{ googleEventId: string; htmlLink: string | null }>>
  patch(token: string, googleEventId: string, event: NewEvent): Promise<GoogleOutcome<{ htmlLink: string | null }>>
  /** An event already gone from Google counts as deleted. */
  remove(token: string, googleEventId: string): Promise<GoogleOutcome>
}

export function failureMessage(error: GoogleFailure): string {
  switch (error) {
    case 'NOT_CONNECTED': return 'No Google account is connected in the app.'
    case 'INSUFFICIENT_SCOPE': return 'The connected Google account has not allowed calendar changes. Reconnect Google in the app.'
    case 'RATE_LIMITED': return 'Google Calendar is rate limiting requests; try again in a minute.'
    case 'GONE': return 'The event no longer exists on Google Calendar.'
    default: return 'Google Calendar could not be reached or refused the request.'
  }
}

const BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'
const eventUrl = (id: string) => `${BASE}/${encodeURIComponent(id)}?sendUpdates=all`

async function failureOf(res: Response): Promise<GoogleFailure> {
  if (res.status === 404 || res.status === 410) return 'GONE'
  const body = await res.json().catch(() => null)
  if (isInsufficientScope(res.status, body)) return 'INSUFFICIENT_SCOPE'
  if (isRateLimited(res.status, body)) return 'RATE_LIMITED'
  return 'UPSTREAM_ERROR'
}

async function send(url: string, init: RequestInit): Promise<{ res: Response } | { error: GoogleFailure }> {
  try {
    return { res: await fetch(url, init) }
  } catch {
    return { error: 'UPSTREAM_ERROR' }
  }
}

export function googleFor(db: SupabaseClient, userId: string, userEmail: string | undefined): GoogleApi {
  const json = (token: string) => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' })
  return {
    async syncOn() {
      // What is stored is what is switched OFF, so no row (or an unreadable one) means on.
      const { data } = await db.from('user_settings').select('module_config').eq('user_id', userId).maybeSingle()
      const off = (data?.module_config as { disabledFeatures?: unknown } | null | undefined)?.disabledFeatures
      return !(Array.isArray(off) && off.includes('calendar.googleSync'))
    },
    async access(accountId) {
      const auth = await googleTokenFor({ ok: true, supabase: db, userId, userEmail }, accountId)
      if (auth.ok) return { ok: true, token: auth.accessToken, accountId: auth.accountId }
      return { ok: false, error: auth.status === 404 ? 'NOT_CONNECTED' : 'UPSTREAM_ERROR' }
    },
    async create(token, event) {
      const out = await send(`${BASE}?sendUpdates=all`, { method: 'POST', headers: json(token), body: JSON.stringify(toGoogleEvent(event)) })
      if ('error' in out) return { ok: false, error: out.error }
      if (!out.res.ok) {
        const failure = await failureOf(out.res)
        return { ok: false, error: failure === 'GONE' ? 'UPSTREAM_ERROR' : failure }
      }
      const created: { id?: string; htmlLink?: string } = await out.res.json().catch(() => ({}))
      // Google said yes without naming the event: treat it as not done rather than lose track of it.
      return created.id ? { ok: true, googleEventId: created.id, htmlLink: created.htmlLink ?? null } : { ok: false, error: 'UPSTREAM_ERROR' }
    },
    async patch(token, googleEventId, event) {
      const out = await send(eventUrl(googleEventId), { method: 'PATCH', headers: json(token), body: JSON.stringify(toGooglePatch(event)) })
      if ('error' in out) return { ok: false, error: out.error }
      if (!out.res.ok) return { ok: false, error: await failureOf(out.res) }
      const updated: { htmlLink?: string } = await out.res.json().catch(() => ({}))
      return { ok: true, htmlLink: updated.htmlLink ?? null }
    },
    async remove(token, googleEventId) {
      const out = await send(eventUrl(googleEventId), { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
      if ('error' in out) return { ok: false, error: out.error }
      if (out.res.ok) return { ok: true }
      const failure = await failureOf(out.res)
      return failure === 'GONE' ? { ok: true } : { ok: false, error: failure }
    },
  }
}
