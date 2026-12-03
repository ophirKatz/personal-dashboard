import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./_googleAuth.js', () => ({ authenticateUser: vi.fn(), googleTokenFor: vi.fn() }))

const { authenticateUser, googleTokenFor } = await import('./_googleAuth.js')
const { default: handler } = await import('./google-calendar-events')
const {
  addDaysToDate, addMinutesToWallClock, isInsufficientScope, isRateLimited, parseAccountId, parseEventDelete, parseEventUpdate, parseNewEvents, parseRsvp, toGoogleEvent, toGooglePatch, withResponse,
} = await import('./_calendarEvents')

// Signs the user in. Google is then called as whichever account is asked for (acc-1, the primary, when none is).
function signedIn(supabase: unknown = {}) {
  vi.mocked(authenticateUser).mockResolvedValue({ ok: true, supabase: supabase as never, userId: 'u', userEmail: 'me@x.co' })
  vi.mocked(googleTokenFor).mockImplementation(async (_user, accountId) => ({
    ok: true, supabase: supabase as never, userId: 'u', accessToken: 'tok', accountId: accountId ?? 'acc-1', accountEmail: accountId ? `${accountId}@x.co` : 'me@x.co',
  }))
}

const event = { title: 'Climbing', date: '2026-12-01', startTime: '19:00', durationMinutes: 90 }

describe('parseNewEvents', () => {
  it('accepts valid events, trimming titles and normalising + de-duplicating attendees', () => {
    const parsed = parseNewEvents({ events: [{ ...event, title: '  Climbing ', attendees: ['Alex@X.com', ' alex@x.com', 'b@x.com'] }] })
    expect(parsed).toEqual({
      ok: true,
      events: [{ ...event, attendees: ['alex@x.com', 'b@x.com'] }],
    })
  })

  it('treats attendees as optional', () => {
    const parsed = parseNewEvents({ events: [event] })
    expect(parsed).toEqual({ ok: true, events: [{ ...event, attendees: [] }] })
  })

  it('treats an event with no start time as an all-day event', () => {
    const allDay = { title: 'Holiday', date: '2026-12-01' }
    expect(parseNewEvents({ events: [allDay] })).toEqual({ ok: true, events: [{ ...allDay, startTime: null, durationMinutes: null, attendees: [] }] })
    // a duration without a start time means nothing and is dropped
    expect(parseNewEvents({ events: [{ ...allDay, startTime: null, durationMinutes: 60 }] })).toEqual({
      ok: true, events: [{ ...allDay, startTime: null, durationMinutes: null, attendees: [] }],
    })
  })

  it('keeps a trimmed location and notes, and drops blank ones', () => {
    const parsed = parseNewEvents({ events: [{ ...event, location: '  Boulder Hall ', description: ' Bring the rope\n' }, { ...event, location: '   ', description: null }] })
    expect(parsed).toEqual({
      ok: true,
      events: [
        { ...event, attendees: [], location: 'Boulder Hall', description: 'Bring the rope' },
        { ...event, attendees: [] },
      ],
    })
  })

  it.each([
    ['no body', undefined],
    ['no events', {}],
    ['an empty list', { events: [] }],
    ['a blank title', { events: [{ ...event, title: '   ' }] }],
    ['a title that is too long', { events: [{ ...event, title: 'x'.repeat(201) }] }],
    ['a malformed date', { events: [{ ...event, date: '2026-1-1' }] }],
    ['an impossible date', { events: [{ ...event, date: '2026-02-30' }] }],
    ['an invalid time', { events: [{ ...event, startTime: '24:00' }] }],
    ['a time with seconds', { events: [{ ...event, startTime: '19:00:00' }] }],
    ['a fractional duration', { events: [{ ...event, durationMinutes: 90.5 }] }],
    ['a zero duration', { events: [{ ...event, durationMinutes: 0 }] }],
    ['a duration over a day', { events: [{ ...event, durationMinutes: 1441 }] }],
    ['a duration given as text', { events: [{ ...event, durationMinutes: '90' }] }],
    ['a start time with no duration', { events: [{ ...event, durationMinutes: undefined }] }],
    ['a location that is not text', { events: [{ ...event, location: 42 }] }],
    ['a location that is too long', { events: [{ ...event, location: 'x'.repeat(501) }] }],
    ['notes that are too long', { events: [{ ...event, description: 'x'.repeat(8001) }] }],
    ['an invalid attendee', { events: [{ ...event, attendees: ['nope'] }] }],
    ['attendees that are not a list', { events: [{ ...event, attendees: 'a@b.co' }] }],
    ['a non-object event', { events: ['x'] }],
  ])('rejects %s', (_label, body) => {
    expect(parseNewEvents(body).ok).toBe(false)
  })

  it('caps the number of events and attendees', () => {
    expect(parseNewEvents({ events: Array.from({ length: 51 }, () => event) }).ok).toBe(false)
    expect(parseNewEvents({ events: Array.from({ length: 50 }, () => event) }).ok).toBe(true)
    const many = Array.from({ length: 51 }, (_, i) => `p${i}@x.com`)
    expect(parseNewEvents({ events: [{ ...event, attendees: many }] }).ok).toBe(false)
  })
})

describe('toGoogleEvent', () => {
  it('sends wall-clock start/end with the app timezone, and an attendee list', () => {
    expect(toGoogleEvent({ ...event, attendees: ['a@b.co'] })).toEqual({
      summary: 'Climbing',
      start: { dateTime: '2026-12-01T19:00:00', timeZone: 'Asia/Jerusalem' },
      end: { dateTime: '2026-12-01T20:30:00', timeZone: 'Asia/Jerusalem' },
      attendees: [{ email: 'a@b.co' }],
    })
  })

  it('leaves the attendee list out when nobody is invited', () => {
    expect(toGoogleEvent({ ...event, attendees: [] })).not.toHaveProperty('attendees')
  })

  it('sends an all-day event as a date range ending on the next day', () => {
    expect(toGoogleEvent({ title: 'Holiday', date: '2026-12-31', startTime: null, durationMinutes: null, attendees: [] })).toEqual({
      summary: 'Holiday',
      start: { date: '2026-12-31' },
      end: { date: '2027-01-01' },
    })
    expect(addDaysToDate('2026-02-28', 1)).toBe('2026-03-01')
  })

  it('sends the location and notes only when there are some', () => {
    const body = toGoogleEvent({ ...event, attendees: [], location: 'Boulder Hall', description: 'Bring the rope' })
    expect(body).toMatchObject({ location: 'Boulder Hall', description: 'Bring the rope' })
    expect(toGoogleEvent({ ...event, attendees: [] })).not.toHaveProperty('location')
    expect(toGoogleEvent({ ...event, attendees: [] })).not.toHaveProperty('description')
  })

  it('rolls the end over midnight and across a month', () => {
    expect(addMinutesToWallClock('2026-12-31', '23:00', 180)).toEqual({ date: '2027-01-01', time: '02:00' })
    expect(toGoogleEvent({ ...event, date: '2026-12-31', startTime: '22:30', durationMinutes: 120, attendees: [] }).end.dateTime)
      .toBe('2027-01-01T00:30:00')
  })
})

describe('toGooglePatch', () => {
  it('sends the whole event, clearing what it no longer has', () => {
    expect(toGooglePatch({ ...event, attendees: [] })).toEqual({
      summary: 'Climbing',
      start: { dateTime: '2026-12-01T19:00:00', timeZone: 'Asia/Jerusalem', date: null },
      end: { dateTime: '2026-12-01T20:30:00', timeZone: 'Asia/Jerusalem', date: null },
      location: null,
      description: null,
      attendees: [],
    })
  })

  it('turns an event that was timed into an all-day one by clearing the time', () => {
    const patch = toGooglePatch({ title: 'Holiday', date: '2026-12-01', startTime: null, durationMinutes: null, attendees: ['a@b.co'], location: 'Eilat' })
    expect(patch.start).toEqual({ date: '2026-12-01', dateTime: null, timeZone: null })
    expect(patch.end).toEqual({ date: '2026-12-02', dateTime: null, timeZone: null })
    expect(patch).toMatchObject({ location: 'Eilat', attendees: [{ email: 'a@b.co' }] })
  })
})

describe('parseEventUpdate and parseEventDelete', () => {
  const id = '0b7d1c52-3c4e-4c9a-9a0e-6c1f4f3f2a10'

  it('accepts an event id with the event as it should now look', () => {
    expect(parseEventUpdate({ id, event: { ...event, title: ' Climbing ', attendees: ['A@b.co'] } })).toEqual({
      ok: true, id, event: { ...event, attendees: ['a@b.co'] },
    })
    expect(parseEventDelete({ id })).toEqual({ ok: true, id })
  })

  it.each([
    ['no body', undefined],
    ['no id', { event }],
    ['a Google event id instead of the app id', { id: 'abc123xyz', event }],
    ['no event', { id }],
    ['an invalid event', { id, event: { ...event, date: 'tomorrow' } }],
  ])('rejects an update with %s', (_label, body) => {
    expect(parseEventUpdate(body).ok).toBe(false)
  })

  it('rejects a delete without a real event id', () => {
    expect(parseEventDelete(undefined).ok).toBe(false)
    expect(parseEventDelete({ id: 'abc123xyz' }).ok).toBe(false)
    expect(parseEventDelete({ id: `${id}; drop table events` }).ok).toBe(false)
  })
})

describe('classifying Google errors', () => {
  const scope = { error: { code: 403, message: 'Request had insufficient authentication scopes.', errors: [{ reason: 'insufficientPermissions' }], details: [{ reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }] } }
  const rate = { error: { code: 403, message: 'Rate Limit Exceeded', errors: [{ reason: 'rateLimitExceeded' }] } }

  it('recognises a token without the write scope', () => {
    expect(isInsufficientScope(403, scope)).toBe(true)
    expect(isInsufficientScope(403, { error: { message: 'Request had insufficient authentication scopes.' } })).toBe(true)
    expect(isInsufficientScope(403, { error: { details: [{ reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }] } })).toBe(true)
  })

  it('does not mistake other failures for it', () => {
    expect(isInsufficientScope(403, rate)).toBe(false)
    expect(isInsufficientScope(401, scope)).toBe(false)
    expect(isInsufficientScope(500, null)).toBe(false)
  })

  it('recognises rate limiting, which Google reports as 403 or 429', () => {
    expect(isRateLimited(403, rate)).toBe(true)
    expect(isRateLimited(403, { error: { errors: [{ reason: 'userRateLimitExceeded' }] } })).toBe(true)
    expect(isRateLimited(429, null)).toBe(true)
    expect(isRateLimited(403, scope)).toBe(false)
  })
})

describe('/api/google-calendar-events', () => {
  const fetchMock = vi.fn()

  function run(method: string, body: unknown) {
    const res = {
      statusCode: 0,
      body: undefined as unknown,
      status(code: number) { this.statusCode = code; return this },
      json(payload: unknown) { this.body = payload; return this },
    }
    return handler({ method, body, headers: {} } as never, res as never).then(() => res)
  }

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
    signedIn()
  })
  afterEach(() => {
    fetchMock.mockReset()
    vi.unstubAllGlobals()
  })

  const googleOk = (id: string) => new Response(JSON.stringify({ id, htmlLink: `https://calendar.google.com/${id}` }), { status: 200 })
  const googleErr = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

  it('only accepts POST, PATCH, DELETE and PUT', async () => {
    for (const method of ['GET', 'OPTIONS']) {
      const res = await run(method, undefined)
      expect(res.statusCode).toBe(405)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('stops at the auth failure', async () => {
    vi.mocked(authenticateUser).mockResolvedValue({ ok: false, status: 401, error: 'UNAUTHORIZED' })
    const res = await run('POST', { events: [event] })
    expect(res.statusCode).toBe(401)
    expect(res.body).toEqual({ error: 'UNAUTHORIZED' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects an invalid body without calling Google', async () => {
    const res = await run('POST', { events: [{ ...event, startTime: 'noon' }] })
    expect(res.statusCode).toBe(400)
    expect(res.body).toMatchObject({ error: 'INVALID_BODY' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('creates each event on the primary calendar and emails the invitations', async () => {
    fetchMock.mockImplementation(async () => googleOk('abc'))
    const res = await run('POST', { events: [{ ...event, attendees: ['a@b.co'] }] })

    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual({ results: [{ index: 0, ok: true, id: 'abc', htmlLink: 'https://calendar.google.com/abc' }], accountId: 'acc-1' })

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=all')
    expect(init.method).toBe('POST')
    expect(init.headers.Authorization).toBe('Bearer tok')
    expect(JSON.parse(init.body)).toEqual({
      summary: 'Climbing',
      start: { dateTime: '2026-12-01T19:00:00', timeZone: 'Asia/Jerusalem' },
      end: { dateTime: '2026-12-01T20:30:00', timeZone: 'Asia/Jerusalem' },
      attendees: [{ email: 'a@b.co' }],
    })
  })

  it('creates every event of a week, reporting each by its position', async () => {
    let n = 0
    fetchMock.mockImplementation(async () => googleOk(`id${n++}`))
    const events = Array.from({ length: 7 }, (_, i) => ({ ...event, date: `2026-12-0${i + 1}` }))
    const res = await run('POST', { events })

    expect(fetchMock).toHaveBeenCalledTimes(7)
    const results = (res.body as { results: { index: number; ok: boolean }[] }).results
    expect(results.map(r => r.index)).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(results.every(r => r.ok)).toBe(true)
  })

  it('reports a failed event without losing the ones that worked', async () => {
    fetchMock.mockImplementation(async (_url: string, init: { body: string }) => {
      const { summary } = JSON.parse(init.body)
      if (summary === 'Bad') return googleErr(500, { error: { message: 'boom' } })
      if (summary === 'Slow') return googleErr(403, { error: { errors: [{ reason: 'userRateLimitExceeded' }] } })
      return googleOk('ok')
    })
    const res = await run('POST', { events: [event, { ...event, title: 'Bad' }, { ...event, title: 'Slow' }] })

    expect(res.statusCode).toBe(200)
    expect((res.body as { results: unknown[] }).results).toEqual([
      { index: 0, ok: true, id: 'ok', htmlLink: 'https://calendar.google.com/ok' },
      { index: 1, ok: false, error: 'UPSTREAM_ERROR' },
      { index: 2, ok: false, error: 'RATE_LIMITED' },
    ])
  })

  it('treats a network failure as a failed event, not a crash', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'))
    const res = await run('POST', { events: [event] })
    expect(res.statusCode).toBe(200)
    expect((res.body as { results: unknown[] }).results).toEqual([{ index: 0, ok: false, error: 'UPSTREAM_ERROR' }])
  })

  it('answers 403 INSUFFICIENT_SCOPE and stops, so the UI can ask for consent', async () => {
    fetchMock.mockImplementation(async () => googleErr(403, {
      error: { code: 403, message: 'Request had insufficient authentication scopes.', errors: [{ reason: 'insufficientPermissions' }] },
    }))
    const events = Array.from({ length: 9 }, (_, i) => ({ ...event, date: `2026-12-0${i + 1}` }))
    const res = await run('POST', { events })

    expect(res.statusCode).toBe(403)
    expect(res.body).toMatchObject({ error: 'INSUFFICIENT_SCOPE' })
    // The first batch finds out; the remaining events are never attempted.
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })
})

describe('creating an all-day event with a place and notes', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
    signedIn()
  })
  afterEach(() => {
    fetchMock.mockReset()
    vi.unstubAllGlobals()
  })

  it('posts what Google expects', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ id: 'x', htmlLink: 'l' }), { status: 200 }))
    const res = { statusCode: 0, body: undefined as unknown, status(c: number) { this.statusCode = c; return this }, json(b: unknown) { this.body = b; return this } }
    await handler({ method: 'POST', headers: {}, body: { events: [{ title: 'Trip', date: '2026-12-05', location: 'Eilat', description: 'Pack' }] } } as never, res as never)
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      summary: 'Trip', start: { date: '2026-12-05' }, end: { date: '2026-12-06' }, location: 'Eilat', description: 'Pack',
    })
  })
})

describe('PATCH and DELETE /api/google-calendar-events', () => {
  const fetchMock = vi.fn()
  const id = '0b7d1c52-3c4e-4c9a-9a0e-6c1f4f3f2a10'
  const newEvent = { title: 'Climbing', date: '2026-12-01', startTime: '19:00', durationMinutes: 90, attendees: ['a@b.co'] }

  // What the user's own (RLS-scoped) client finds for the event row.
  function withRow(row: { google_event_id: string | null; google_account_id: string | null } | null, error: unknown = null) {
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: row, error }) }
    signedIn({ from: () => query })
  }

  function run(method: string, body: unknown) {
    const res = {
      statusCode: 0,
      body: undefined as unknown,
      status(code: number) { this.statusCode = code; return this },
      json(payload: unknown) { this.body = payload; return this },
    }
    return handler({ method, body, headers: {} } as never, res as never).then(() => res)
  }

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
    withRow({ google_event_id: 'g/1', google_account_id: 'acc-1' })
  })
  afterEach(() => {
    fetchMock.mockReset()
    vi.unstubAllGlobals()
  })

  const googleOk = () => new Response(JSON.stringify({ htmlLink: 'https://calendar.google.com/e' }), { status: 200 })

  describe('PATCH', () => {
    it("changes the Google event the app's event is linked to, and tells the guests", async () => {
      fetchMock.mockImplementation(async () => googleOk())
      const res = await run('PATCH', { id, event: newEvent })

      expect(res.statusCode).toBe(200)
      expect(res.body).toEqual({ ok: true, htmlLink: 'https://calendar.google.com/e' })
      const [url, init] = fetchMock.mock.calls[0]
      // the Google id is looked up from the row and URL-encoded, never taken from the request
      expect(url).toBe('https://www.googleapis.com/calendar/v3/calendars/primary/events/g%2F1?sendUpdates=all')
      expect(init.method).toBe('PATCH')
      expect(init.headers.Authorization).toBe('Bearer tok')
      expect(JSON.parse(init.body)).toMatchObject({ summary: 'Climbing', location: null, attendees: [{ email: 'a@b.co' }] })
    })

    it('rejects a bad body without touching the database or Google', async () => {
      const res = await run('PATCH', { id: 'nope', event: newEvent })
      expect(res.statusCode).toBe(400)
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it.each([
      ['an event that is not the signed-in user\'s (or does not exist)', null, 404, 'NOT_FOUND'],
      ['an event that was never put on Google', { google_event_id: null, google_account_id: null }, 409, 'NOT_LINKED'],
    ])('refuses %s', async (_label, row, status, error) => {
      withRow(row)
      const res = await run('PATCH', { id, event: newEvent })
      expect(res.statusCode).toBe(status)
      expect(res.body).toEqual({ error })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('reports a database failure', async () => {
      withRow(null, { message: 'boom' })
      const res = await run('PATCH', { id, event: newEvent })
      expect(res.statusCode).toBe(500)
    })

    it.each([
      ['the event is gone from Google', 404, {}, 404, 'GONE'],
      ['Google needs the write permission', 403, { error: { errors: [{ reason: 'insufficientPermissions' }] } }, 403, 'INSUFFICIENT_SCOPE'],
      ['Google is rate limiting', 429, {}, 429, 'RATE_LIMITED'],
      ['Google fails', 500, { error: { message: 'boom' } }, 502, 'UPSTREAM_ERROR'],
    ])('maps it when %s', async (_label, googleStatus, googleBody, status, error) => {
      fetchMock.mockImplementation(async () => new Response(JSON.stringify(googleBody), { status: googleStatus }))
      const res = await run('PATCH', { id, event: newEvent })
      expect(res.statusCode).toBe(status)
      expect(res.body).toMatchObject({ error })
    })

    it('treats a network failure as an upstream error, not a crash', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'))
      const res = await run('PATCH', { id, event: newEvent })
      expect(res.statusCode).toBe(502)
      expect(res.body).toEqual({ error: 'UPSTREAM_ERROR' })
    })
  })

  describe('DELETE', () => {
    it('deletes the Google event and tells the guests', async () => {
      fetchMock.mockImplementation(async () => new Response(null, { status: 204 }))
      const res = await run('DELETE', { id })

      expect(res.statusCode).toBe(200)
      expect(res.body).toEqual({ ok: true })
      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toBe('https://www.googleapis.com/calendar/v3/calendars/primary/events/g%2F1?sendUpdates=all')
      expect(init.method).toBe('DELETE')
    })

    it.each([404, 410])('counts an event Google no longer has (%i) as deleted', async status => {
      fetchMock.mockImplementation(async () => new Response('{}', { status }))
      const res = await run('DELETE', { id })
      expect(res.statusCode).toBe(200)
      expect(res.body).toEqual({ ok: true })
    })

    it('does not report success when Google refuses', async () => {
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ error: { errors: [{ reason: 'insufficientPermissions' }] } }), { status: 403 }))
      const res = await run('DELETE', { id })
      expect(res.statusCode).toBe(403)
      expect(res.body).toMatchObject({ error: 'INSUFFICIENT_SCOPE', accountId: 'acc-1' })
    })

    it('does not call Google for an event that is not linked to it', async () => {
      withRow({ google_event_id: null, google_account_id: null })
      const res = await run('DELETE', { id })
      expect(res.statusCode).toBe(409)
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('rejects a bad body', async () => {
      const res = await run('DELETE', {})
      expect(res.statusCode).toBe(400)
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })
})

describe('answering an invite', () => {
  const id = '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b'

  it('takes an invite id and one of the three answers', () => {
    expect(parseRsvp({ id, response: 'accepted' })).toEqual({ ok: true, id, response: 'accepted' })
    expect(parseRsvp({ id, response: 'tentative' }).ok).toBe(true)
    expect(parseRsvp({ id, response: 'declined' }).ok).toBe(true)
  })

  it.each([
    ['no body', undefined],
    ['a Google id', { id: 'abc123', response: 'accepted' }],
    ['an unknown answer', { id, response: 'needsAction' }],
    ['no answer', { id }],
  ])('rejects %s', (_label, body) => {
    expect(parseRsvp(body).ok).toBe(false)
  })

  it('changes only the guest that is the user, leaving everyone else as Google has them', () => {
    const guests = [
      { email: 'boss@x.co', organizer: true, responseStatus: 'accepted' },
      { email: 'me@x.co', self: true, responseStatus: 'needsAction', comment: 'hi' },
      { email: 'room@x.co', resource: true, responseStatus: 'accepted' },
    ]
    expect(withResponse(guests, 'declined')).toEqual([
      guests[0],
      { email: 'me@x.co', self: true, responseStatus: 'declined', comment: 'hi' },
      guests[2],
    ])
    expect(guests[1].responseStatus).toBe('needsAction')
  })

  it('says so when the user is not a guest', () => {
    expect(withResponse([{ email: 'a@x.co' }], 'accepted')).toBeNull()
    expect(withResponse(undefined, 'accepted')).toBeNull()
  })
})

describe('PUT /api/google-calendar-events (answer an invite)', () => {
  const id = '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b'
  const fetchMock = vi.fn()
  const invites = { delete: vi.fn(), update: vi.fn() }

  function auth(row: unknown) {
    const eq = vi.fn().mockResolvedValue({ error: null })
    invites.delete.mockReturnValue({ eq })
    invites.update.mockReturnValue({ eq })
    signedIn({
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }),
        delete: invites.delete,
        update: invites.update,
      }),
    })
  }

  function run(body: unknown) {
    const res = {
      statusCode: 0,
      body: undefined as unknown,
      status(code: number) { this.statusCode = code; return this },
      json(payload: unknown) { this.body = payload; return this },
    }
    return handler({ method: 'PUT', body, headers: {} } as never, res as never).then(() => res)
  }

  const googleEvent = { id: 'g1', attendees: [{ email: 'boss@x.co', organizer: true }, { email: 'me@x.co', self: true, responseStatus: 'needsAction' }] }

  beforeEach(() => { vi.stubGlobal('fetch', fetchMock) })
  afterEach(() => {
    fetchMock.mockReset()
    invites.delete.mockReset()
    invites.update.mockReset()
    vi.unstubAllGlobals()
  })

  it('reads the event, sends the guest list back with the new answer, and drops an accepted invite', async () => {
    auth({ google_event_id: 'g1', google_account_id: 'acc-1' })
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(googleEvent), { status: 200 }))
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 200 }))

    const res = await run({ id, response: 'accepted' })

    expect(res.statusCode).toBe(200)
    const [url, init] = fetchMock.mock.calls[1]
    expect(url).toBe('https://www.googleapis.com/calendar/v3/calendars/primary/events/g1?sendUpdates=all')
    expect(init.method).toBe('PATCH')
    expect(JSON.parse(init.body).attendees[1]).toEqual({ email: 'me@x.co', self: true, responseStatus: 'accepted' })
    expect(invites.delete).toHaveBeenCalled()
  })

  it('keeps a "maybe" invite, marked as maybe', async () => {
    auth({ google_event_id: 'g1', google_account_id: 'acc-1' })
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(googleEvent), { status: 200 }))
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 200 }))

    await run({ id, response: 'tentative' })

    expect(invites.update).toHaveBeenCalledWith({ response_status: 'tentative' })
    expect(invites.delete).not.toHaveBeenCalled()
  })

  it('leaves the invite alone when Google does not take the answer', async () => {
    auth({ google_event_id: 'g1', google_account_id: 'acc-1' })
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(googleEvent), { status: 200 }))
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }))

    const res = await run({ id, response: 'declined' })

    expect(res.statusCode).toBe(502)
    expect(invites.delete).not.toHaveBeenCalled()
  })

  it('answers an invite as the account that was invited, not the primary one', async () => {
    auth({ google_event_id: 'g1', google_account_id: 'acc-2' })
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(googleEvent), { status: 200 }))
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 200 }))
    const res = await run({ id, response: 'accepted' })
    expect(res.statusCode).toBe(200)
    expect(vi.mocked(googleTokenFor)).toHaveBeenCalledWith(expect.anything(), 'acc-2')
  })

  it('asks for permission for that account when it was connected read-only', async () => {
    auth({ google_event_id: 'g1', google_account_id: 'acc-2' })
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(googleEvent), { status: 200 }))
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: { errors: [{ reason: 'insufficientPermissions' }] } }), { status: 403 }))
    const res = await run({ id, response: 'accepted' })
    expect(res.statusCode).toBe(403)
    expect(res.body).toEqual({ error: 'INSUFFICIENT_SCOPE', accountId: 'acc-2', email: 'acc-2@x.co' })
    expect(invites.delete).not.toHaveBeenCalled()
  })

  it('drops an invite whose event Google no longer has', async () => {
    auth({ google_event_id: 'g1', google_account_id: 'acc-1' })
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 404 }))
    const res = await run({ id, response: 'accepted' })
    expect(res.statusCode).toBe(404)
    expect(res.body).toEqual({ error: 'GONE' })
    expect(invites.delete).toHaveBeenCalled()
  })

  it('refuses when sending the list back could drop guests', async () => {
    auth({ google_event_id: 'g1', google_account_id: 'acc-1' })
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ ...googleEvent, attendeesOmitted: true }), { status: 200 }))
    const res = await run({ id, response: 'accepted' })
    expect(res.statusCode).toBe(409)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('writing to a chosen Google account', () => {
  const fetchMock = vi.fn()
  const accountId = '7a1f0c52-3c4e-4c9a-9a0e-6c1f4f3f2a10'
  const run = (method: string, body: unknown) => {
    const res = { statusCode: 0, body: undefined as unknown, status(c: number) { this.statusCode = c; return this }, json(b: unknown) { this.body = b; return this } }
    return handler({ method, body, headers: {} } as never, res as never).then(() => res)
  }
  beforeEach(() => { vi.stubGlobal('fetch', fetchMock); signedIn() })
  afterEach(() => { fetchMock.mockReset(); vi.unstubAllGlobals() })

  it('creates the event on the account asked for, and says which one it used', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ id: 'x', htmlLink: 'l' }), { status: 200 }))
    const res = await run('POST', { events: [event], accountId })
    expect(vi.mocked(googleTokenFor)).toHaveBeenCalledWith(expect.anything(), accountId)
    expect(res.body).toMatchObject({ accountId })
  })

  it('uses the primary account when none is named', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ id: 'x' }), { status: 200 }))
    await run('POST', { events: [event] })
    expect(vi.mocked(googleTokenFor)).toHaveBeenCalledWith(expect.anything(), null)
  })

  it('names the account that refused the write so the app can ask for permission', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ error: { errors: [{ reason: 'insufficientPermissions' }] } }), { status: 403 }))
    const res = await run('POST', { events: [event], accountId })
    expect(res.statusCode).toBe(403)
    expect(res.body).toMatchObject({ error: 'INSUFFICIENT_SCOPE', accountId, email: `${accountId}@x.co` })
  })

  it('stops when the account cannot be used', async () => {
    vi.mocked(googleTokenFor).mockResolvedValue({ ok: false, status: 404, error: 'NOT_CONNECTED' })
    const res = await run('POST', { events: [event], accountId })
    expect(res.statusCode).toBe(404)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects an account id that is not one', async () => {
    const res = await run('POST', { events: [event], accountId: 'primary' })
    expect(res.statusCode).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reads the account of an existing event from its own row', async () => {
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { google_event_id: 'g1', google_account_id: 'acc-2' }, error: null }) }
    signedIn({ from: () => query })
    fetchMock.mockImplementation(async () => new Response('{}', { status: 200 }))
    const res = await run('DELETE', { id: '0b7d1c52-3c4e-4c9a-9a0e-6c1f4f3f2a10' })
    expect(res.statusCode).toBe(200)
    expect(vi.mocked(googleTokenFor)).toHaveBeenCalledWith(expect.anything(), 'acc-2')
  })

  it('parses the account id', () => {
    expect(parseAccountId({})).toEqual({ ok: true, accountId: null })
    expect(parseAccountId({ accountId: null })).toEqual({ ok: true, accountId: null })
    expect(parseAccountId({ accountId })).toEqual({ ok: true, accountId })
    expect(parseAccountId({ accountId: 5 }).ok).toBe(false)
  })
})
