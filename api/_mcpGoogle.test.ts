import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./_googleAuth.js', () => ({ googleTokenFor: vi.fn() }))
const { googleTokenFor } = await import('./_googleAuth.js')
const { googleFor } = await import('./_mcpGoogle')

const event = { title: 'Dinner', date: '2026-12-24', startTime: '19:00', durationMinutes: 90, attendees: ['a@x.co'] }
const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status })
const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)
afterEach(() => fetchMock.mockReset())

const settings = (module_config: unknown) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: module_config === undefined ? null : { module_config } }) }) }) }) }) as never
const api = (db: never = settings(undefined)) => googleFor(db, 'u1', 'me@x.co')

describe('syncOn', () => {
  it('is on unless the feature is switched off', async () => {
    expect(await api(settings(undefined)).syncOn()).toBe(true)
    expect(await api(settings({ disabledFeatures: ['habits.pushNudges'] })).syncOn()).toBe(true)
    expect(await api(settings({ disabledFeatures: ['calendar.googleSync'] })).syncOn()).toBe(false)
  })
})

describe('access', () => {
  it('hands over a token, and tells "not connected" from a failure', async () => {
    vi.mocked(googleTokenFor).mockResolvedValueOnce({ ok: true, accessToken: 't', accountId: 'acc', accountEmail: 'me@x.co', supabase: {} as never, userId: 'u1' })
    expect(await api().access(null)).toEqual({ ok: true, token: 't', accountId: 'acc' })
    vi.mocked(googleTokenFor).mockResolvedValueOnce({ ok: false, status: 404, error: 'NOT_CONNECTED' })
    expect(await api().access(null)).toEqual({ ok: false, error: 'NOT_CONNECTED' })
    vi.mocked(googleTokenFor).mockResolvedValueOnce({ ok: false, status: 502, error: 'REFRESH_FAILED' })
    expect(await api().access('x')).toEqual({ ok: false, error: 'UPSTREAM_ERROR' })
  })
})

describe('calls to Google', () => {
  it('creates an event with guests emailed, and reads back its id', async () => {
    fetchMock.mockResolvedValue(reply(200, { id: 'g1', htmlLink: 'https://cal/g1' }))
    expect(await api().create('t', event)).toEqual({ ok: true, googleEventId: 'g1', htmlLink: 'https://cal/g1' })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toContain('sendUpdates=all')
    expect(init.headers.Authorization).toBe('Bearer t')
    expect(JSON.parse(init.body)).toMatchObject({ summary: 'Dinner', attendees: [{ email: 'a@x.co' }] })
  })
  it('treats a success that names no event as a failure', async () => {
    fetchMock.mockResolvedValue(reply(200, {}))
    expect(await api().create('t', event)).toEqual({ ok: false, error: 'UPSTREAM_ERROR' })
  })
  it('names the failures', async () => {
    fetchMock.mockResolvedValueOnce(reply(403, { error: { message: 'Request had insufficient authentication scopes.', errors: [{ reason: 'insufficientPermissions' }] } }))
    expect(await api().create('t', event)).toEqual({ ok: false, error: 'INSUFFICIENT_SCOPE' })
    fetchMock.mockResolvedValueOnce(reply(500))
    expect(await api().patch('t', 'g1', event)).toEqual({ ok: false, error: 'UPSTREAM_ERROR' })
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    expect(await api().patch('t', 'g1', event)).toEqual({ ok: false, error: 'UPSTREAM_ERROR' })
  })
  it('counts an already-deleted event as deleted, but not other failures', async () => {
    fetchMock.mockResolvedValueOnce(reply(410))
    expect(await api().remove('t', 'g1')).toEqual({ ok: true })
    fetchMock.mockResolvedValueOnce(reply(500))
    expect(await api().remove('t', 'g1')).toEqual({ ok: false, error: 'UPSTREAM_ERROR' })
  })
})
