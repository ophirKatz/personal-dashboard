// What /api/google-calendar-events answered, in the terms the calendar UI needs. Pure, so it is tested.

export type GoogleOutcome =
  | { kind: 'ok'; htmlLink: string | null; googleEventId: string | null; accountId: string | null }
  // Google refused: the stored login predates the permission to change the calendar. `email` is the
  // Google account that has to give it (null when the server did not say).
  | { kind: 'needs-scope'; email: string | null }
  // No Google account is connected at all.
  | { kind: 'not-connected' }
  // Changing an event that Google no longer has, or that was never put there.
  | { kind: 'gone' }
  | { kind: 'failed'; message: string }

const MESSAGES: Record<string, string> = {
  RATE_LIMITED: 'Google is limiting requests, try again in a minute.',
  UPSTREAM_ERROR: 'Google Calendar could not be reached.',
  REFRESH_FAILED: 'Google no longer accepts your saved login. Reconnect Google and try again.',
  UNAUTHORIZED: 'Your session expired. Sign in again.',
  TOO_MANY_GUESTS: 'This event has too many guests to answer from here. Answer it in Google Calendar.',
  NOT_INVITED: 'You are not a guest of this event any more.',
}

const failed = (code: string | undefined, status: number): GoogleOutcome => ({
  kind: 'failed',
  message: MESSAGES[code ?? ''] ?? `Google Calendar did not accept it (${code ?? status}).`,
})

type Body = { error?: string; results?: unknown; accountId?: string; email?: string; htmlLink?: string | null } | null

// The answer to creating one event (POST).
export function interpretCreate(status: number, raw: unknown): GoogleOutcome {
  const body = (raw ?? null) as Body
  if (status === 403 && body?.error === 'INSUFFICIENT_SCOPE') return { kind: 'needs-scope', email: body?.email ?? null }
  if (status === 404 && body?.error === 'NOT_CONNECTED') return { kind: 'not-connected' }
  if (status === 401) return failed('UNAUTHORIZED', status)
  if (status < 200 || status >= 300 || !Array.isArray(body?.results)) return failed(body?.error, status)

  const result = (body!.results as { index?: number; ok?: boolean; id?: string; htmlLink?: string | null; error?: string }[]).find(r => r.index === 0)
  if (!result?.ok) return failed(result?.error, status)
  return { kind: 'ok', htmlLink: result.htmlLink ?? null, googleEventId: result.id || null, accountId: body?.accountId ?? null }
}

// The answer to changing (PATCH) or removing (DELETE) an existing event.
export function interpretChange(status: number, raw: unknown): GoogleOutcome {
  const body = (raw ?? null) as Body
  if (status >= 200 && status < 300) return { kind: 'ok', htmlLink: body?.htmlLink ?? null, googleEventId: null, accountId: null }
  if (status === 403 && body?.error === 'INSUFFICIENT_SCOPE') return { kind: 'needs-scope', email: body?.email ?? null }
  if (status === 401) return failed('UNAUTHORIZED', status)
  if (status === 404 && body?.error === 'NOT_CONNECTED') return { kind: 'not-connected' }
  // Not on Google (any more): the row never was linked, or the event was deleted there.
  if ((status === 404 && body?.error === 'GONE') || (status === 409 && body?.error === 'NOT_LINKED')) return { kind: 'gone' }
  return failed(body?.error, status)
}

// ---------------------------------------------------------------- telling the user

export type SavedSummary = {
  google: GoogleOutcome | { kind: 'off' }
  // How many people were emailed an invitation.
  invited: number
  // Things that did not work but did not stop the event from being saved.
  warnings: string[]
}

export type SavedNotice = {
  tone: 'success' | 'warning'
  message: string
  // The user has to give Google permission before events can be added to it.
  needsScope: boolean
  // Which Google account has to give it, when it is not the one the user signs in with.
  scopeEmail?: string | null
}

// What a notice or form problem needs to offer "Allow access" for a failed Google call.
export function scopeAsk(google: GoogleOutcome | { kind: 'off' } | null | undefined): { needsScope: boolean; scopeEmail: string | null } {
  return google?.kind === 'needs-scope' ? { needsScope: true, scopeEmail: google.email } : { needsScope: false, scopeEmail: null }
}

// The line shown once an event is saved: where it ended up, and what (if anything) did not work.
export function savedNotice(result: SavedSummary, isNew: boolean): SavedNotice {
  const { google, invited, warnings } = result
  let tone: SavedNotice['tone'] = 'success'
  let needsScope = false
  let scopeEmail: string | null = null
  let message: string

  switch (google.kind) {
    case 'ok': {
      message = `${isNew ? 'Added to' : 'Updated on'} Google Calendar`
      if (invited > 0) message += ` · invitation sent to ${invited} ${invited === 1 ? 'person' : 'people'}`
      break
    }
    case 'off':
      message = isNew ? 'Event added (not sent to Google Calendar)' : 'Event saved'
      break
    case 'needs-scope':
      tone = 'warning'
      needsScope = true
      scopeEmail = google.email
      message = `Saved in the app only. Google Calendar needs your permission to add events${google.email ? ` to ${google.email}` : ''}.`
      break
    case 'not-connected':
      tone = 'warning'
      message = "Saved in the app only. Google Calendar isn't connected."
      break
    case 'gone':
    case 'failed':
      tone = 'warning'
      message = `Saved in the app only. ${google.kind === 'failed' ? google.message : 'Google Calendar no longer has this event.'} Edit the event to try again.`
      break
  }

  if (warnings.length > 0) {
    tone = 'warning'
    message += ` ${warnings.join(' ')}`
  }
  return { tone, message, needsScope, ...(needsScope ? { scopeEmail } : {}) }
}
