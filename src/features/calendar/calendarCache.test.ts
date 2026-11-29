import { describe, expect, it } from 'vitest'
import { planCalendarSync } from '../../../supabase/functions/_shared/calendarCache'

const row = (id: string, title = id) => ({ user_id: 'u', google_account_id: 'a', google_event_id: id, title, source: 'google' as const })

describe('planCalendarSync', () => {
  it('upserts events the app has not seen as cache rows', () => {
    const plan = planCalendarSync([row('g1'), row('g2')], [])
    expect(plan.cacheRows.map(r => r.google_event_id)).toEqual(['g1', 'g2'])
    expect(plan.ownRows).toEqual([])
    expect(plan.staleIds).toEqual([])
  })

  it('refreshes an event the app created without turning it into a cache row', () => {
    const plan = planCalendarSync([row('g1', 'From Google'), row('g2')], [{ google_event_id: 'g1', source: 'local' }])
    expect(plan.cacheRows.map(r => r.google_event_id)).toEqual(['g2'])
    expect(plan.ownRows).toHaveLength(1)
    expect(plan.ownRows[0]).toMatchObject({ google_event_id: 'g1', title: 'From Google' })
    // the point of it: no `source` to write, so the row stays the user's
    expect(plan.ownRows[0]).not.toHaveProperty('source')
  })

  it('deletes only cache rows that Google stopped returning', () => {
    const plan = planCalendarSync(
      [row('g2')],
      [
        { google_event_id: 'g1', source: 'google' },
        { google_event_id: 'g2', source: 'google' },
      ],
    )
    expect(plan.staleIds).toEqual(['g1'])
  })

  it('never deletes an event the app created, whether or not Google still returns it', () => {
    const plan = planCalendarSync([], [{ google_event_id: 'mine', source: 'local' }, { google_event_id: 'cached', source: 'google' }])
    expect(plan.staleIds).toEqual(['cached'])
  })

  it('ignores rows with no Google id (events that exist only in the app)', () => {
    const plan = planCalendarSync([row('g1')], [{ google_event_id: null, source: 'local' }, { google_event_id: null, source: 'google' }])
    expect(plan.cacheRows).toHaveLength(1)
    expect(plan.staleIds).toEqual([])
  })

  it('treats a cache row that is still returned as current, even when other rows are stale', () => {
    const plan = planCalendarSync([row('keep')], [{ google_event_id: 'keep', source: 'google' }, { google_event_id: 'gone', source: 'google' }])
    expect(plan.cacheRows.map(r => r.google_event_id)).toEqual(['keep'])
    expect(plan.staleIds).toEqual(['gone'])
  })
})
