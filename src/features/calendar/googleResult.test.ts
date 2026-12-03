import { describe, expect, it } from 'vitest'
import { interpretChange, interpretCreate, savedNotice } from './googleResult'

describe('interpretCreate', () => {
  it('reads the new event\'s Google id, link and account', () => {
    expect(interpretCreate(200, { results: [{ index: 0, ok: true, id: 'g1', htmlLink: 'https://x/e' }], accountId: 'acc' })).toEqual({
      kind: 'ok', htmlLink: 'https://x/e', googleEventId: 'g1', accountId: 'acc',
    })
  })

  it('asks for permission when Google needs it, and says when there is no account', () => {
    expect(interpretCreate(403, { error: 'INSUFFICIENT_SCOPE', results: [] })).toEqual({ kind: 'needs-scope', email: null })
    expect(interpretCreate(404, { error: 'NOT_CONNECTED' })).toEqual({ kind: 'not-connected' })
  })

  it.each([
    ['rate limiting', 200, { results: [{ index: 0, ok: false, error: 'RATE_LIMITED' }] }, /limiting requests/],
    ['an upstream error', 200, { results: [{ index: 0, ok: false, error: 'UPSTREAM_ERROR' }] }, /could not be reached/],
    ['an unconfirmed event', 200, { results: [] }, /did not accept/],
    ['a saved login that stopped working', 502, { error: 'REFRESH_FAILED' }, /Reconnect Google/],
  ])('explains %s', (_label, status, body, message) => {
    const out = interpretCreate(status, body)
    expect(out).toMatchObject({ kind: 'failed' })
    expect((out as { message: string }).message).toMatch(message)
  })

  it('treats an expired session, a server error and a body that is not JSON as failures', () => {
    expect(interpretCreate(401, null)).toMatchObject({ kind: 'failed', message: expect.stringMatching(/session expired/) })
    expect(interpretCreate(500, undefined)).toMatchObject({ kind: 'failed' })
    expect(interpretCreate(200, 'oops')).toMatchObject({ kind: 'failed' })
  })
})

describe('interpretChange', () => {
  it('is ok for a success, whatever it carries', () => {
    expect(interpretChange(200, { ok: true, htmlLink: 'https://x/e' })).toMatchObject({ kind: 'ok', htmlLink: 'https://x/e' })
    expect(interpretChange(200, { ok: true })).toMatchObject({ kind: 'ok', htmlLink: null })
  })

  it('tells an event that is not on Google from other problems', () => {
    expect(interpretChange(404, { error: 'GONE' })).toEqual({ kind: 'gone' })
    expect(interpretChange(409, { error: 'NOT_LINKED' })).toEqual({ kind: 'gone' })
    expect(interpretChange(404, { error: 'NOT_FOUND' })).toMatchObject({ kind: 'failed' })
  })

  it('asks for permission, and reports the rest', () => {
    expect(interpretChange(403, { error: 'INSUFFICIENT_SCOPE' })).toEqual({ kind: 'needs-scope', email: null })
    // a refused write names the account that has to give permission
    expect(interpretChange(403, { error: 'INSUFFICIENT_SCOPE', email: 'work@example.com' })).toEqual({ kind: 'needs-scope', email: 'work@example.com' })
    expect(interpretChange(404, { error: 'NOT_CONNECTED' })).toEqual({ kind: 'not-connected' })
    expect(interpretChange(429, { error: 'RATE_LIMITED' })).toMatchObject({ kind: 'failed', message: expect.stringMatching(/limiting/) })
    expect(interpretChange(502, { error: 'UPSTREAM_ERROR' })).toMatchObject({ kind: 'failed' })
    expect(interpretChange(401, {})).toMatchObject({ kind: 'failed', message: expect.stringMatching(/session expired/) })
  })
})

describe('savedNotice', () => {
  const ok = { kind: 'ok' as const, htmlLink: null, googleEventId: 'g', accountId: 'a' }

  it('says it is on Google, and how many people were invited', () => {
    expect(savedNotice({ google: ok, invited: 0, warnings: [] }, true)).toEqual({ tone: 'success', message: 'Added to Google Calendar', needsScope: false })
    expect(savedNotice({ google: ok, invited: 1, warnings: [] }, true).message).toBe('Added to Google Calendar · invitation sent to 1 person')
    expect(savedNotice({ google: ok, invited: 3, warnings: [] }, false).message).toBe('Updated on Google Calendar · invitation sent to 3 people')
  })

  it('is plain when the user kept it off Google', () => {
    expect(savedNotice({ google: { kind: 'off' }, invited: 0, warnings: [] }, true)).toMatchObject({ tone: 'success', message: expect.stringMatching(/not sent to Google/) })
    expect(savedNotice({ google: { kind: 'off' }, invited: 0, warnings: [] }, false).message).toBe('Event saved')
  })

  it('warns that it is only in the app, and why', () => {
    expect(savedNotice({ google: { kind: 'needs-scope', email: 'work@example.com' }, invited: 0, warnings: [] }, true)).toMatchObject({ tone: 'warning', needsScope: true, scopeEmail: 'work@example.com' })
    expect(savedNotice({ google: { kind: 'not-connected' }, invited: 0, warnings: [] }, true).message).toMatch(/isn't connected/)
    const failed = savedNotice({ google: { kind: 'failed', message: 'Google is limiting requests, try again in a minute.' }, invited: 0, warnings: [] }, true)
    expect(failed).toMatchObject({ tone: 'warning', needsScope: false })
    expect(failed.message).toMatch(/only\. Google is limiting requests.*Edit the event to try again/)
  })

  it('adds what else did not work, and turns a success into a warning for it', () => {
    const notice = savedNotice({ google: ok, invited: 0, warnings: ['Could not save the reminders.'] }, true)
    expect(notice.tone).toBe('warning')
    expect(notice.message).toBe('Added to Google Calendar Could not save the reminders.')
  })
})
