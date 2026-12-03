import { describe, expect, it } from 'vitest'
import { inviteRows, staleInviteIds, type InviteSource } from '../../../supabase/functions/_shared/calendarInvites'

const ev = (id: string, self: Record<string, unknown> | null, extra: Partial<InviteSource> = {}): InviteSource => ({
  id,
  summary: id,
  htmlLink: `https://cal/${id}`,
  start: { dateTime: '2026-12-10T18:00:00+02:00' },
  end: { dateTime: '2026-12-10T19:00:00+02:00' },
  organizer: { email: 'boss@x.co', displayName: 'Boss' },
  attendees: [{ email: 'boss@x.co', organizer: true, responseStatus: 'accepted' }, ...(self ? [{ email: 'me@x.co', self: true, ...self }] : [])],
  ...extra,
})

const rows = (items: InviteSource[]) => inviteRows(items, 'u', 'acc', '2026-12-03')

describe('inviteRows', () => {
  it('keeps events the user has not answered, or answered "maybe"', () => {
    const got = rows([ev('a', { responseStatus: 'needsAction' }), ev('b', { responseStatus: 'tentative' })])
    expect(got.map(r => [r.google_event_id, r.response_status])).toEqual([['a', 'needsAction'], ['b', 'tentative']])
  })

  it('leaves out accepted and declined ones, which are not waiting for an answer', () => {
    expect(rows([ev('a', { responseStatus: 'accepted' }), ev('b', { responseStatus: 'declined' })])).toEqual([])
  })

  it('leaves out the user\'s own events (no guest list, or the organizer)', () => {
    expect(rows([ev('a', null, { attendees: undefined }), ev('b', { responseStatus: 'needsAction', organizer: true })])).toEqual([])
  })

  it('leaves out cancelled and past events', () => {
    const past = ev('p', { responseStatus: 'needsAction' }, { start: { dateTime: '2026-12-02T18:00:00+02:00' } })
    expect(rows([ev('c', { responseStatus: 'needsAction' }, { status: 'cancelled' }), past])).toEqual([])
  })

  it('describes the event, who asked, and when (wall-clock, as events are stored)', () => {
    const [row] = rows([ev('a', { responseStatus: 'needsAction' }, { location: 'Cafe' })])
    expect(row).toMatchObject({
      user_id: 'u', google_account_id: 'acc', title: 'a', event_date: '2026-12-10', event_time: '18:00:00',
      event_end_time: '19:00:00', location: 'Cafe', organizer_name: 'Boss', organizer_email: 'boss@x.co',
    })
    expect(row.attendees).toHaveLength(2)
  })

  it('handles an all-day invite', () => {
    const [row] = rows([ev('a', { responseStatus: 'needsAction' }, { start: { date: '2026-12-10' }, end: { date: '2026-12-11' } })])
    expect(row).toMatchObject({ event_date: '2026-12-10', event_time: null, event_end_date: '2026-12-11', event_end_time: null })
  })

  it('does not list meeting rooms as guests', () => {
    const e = ev('a', { responseStatus: 'needsAction' })
    e.attendees!.push({ email: 'room@x.co', resource: true, displayName: 'Room 4' })
    expect(rows([e])[0].attendees.map(a => a.email)).toEqual(['boss@x.co', 'me@x.co'])
  })
})

describe('staleInviteIds', () => {
  it('names the stored invites Google no longer returns as invites', () => {
    const current = rows([ev('a', { responseStatus: 'needsAction' })])
    expect(staleInviteIds(['a', 'b'], current)).toEqual(['b'])
  })
})
