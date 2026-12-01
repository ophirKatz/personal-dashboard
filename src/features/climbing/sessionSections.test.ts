import { beforeEach, describe, expect, it, vi } from 'vitest'

// Stands in for the database: records what is written, and can be made to fail.
const db = vi.hoisted(() => ({ calls: [] as unknown[][], error: null as unknown }))
vi.mock('../../supabase', () => ({
  supabase: {
    from: (table: string) => ({
      delete: () => ({
        eq: (column: string, value: string) => ({
          in: (inColumn: string, values: string[]) => {
            db.calls.push(['delete', table, column, value, inColumn, values])
            return Promise.resolve({ error: db.error })
          },
        }),
      }),
      insert: (rows: unknown) => {
        db.calls.push(['insert', table, rows])
        return Promise.resolve({ error: db.error })
      },
    }),
  },
}))

const { diffSectionIds, saveSessionSections } = await import('./sessionSections')

describe('diffSectionIds', () => {
  it('adds all of them for a new session', () => {
    expect(diffSectionIds([], ['a', 'b'])).toEqual({ add: ['a', 'b'], remove: [] })
  })

  it('changes nothing when nothing changed, whatever the order', () => {
    expect(diffSectionIds(['a', 'b'], ['b', 'a'])).toEqual({ add: [], remove: [] })
    expect(diffSectionIds([], [])).toEqual({ add: [], remove: [] })
  })

  it('adds the new ones, removes the dropped ones, and leaves the kept ones alone', () => {
    expect(diffSectionIds(['a', 'b'], ['b', 'c'])).toEqual({ add: ['c'], remove: ['a'] })
  })

  it('removes them all when none is wanted', () => {
    expect(diffSectionIds(['a', 'b'], [])).toEqual({ add: [], remove: ['a', 'b'] })
  })

  it('does not add a section twice, or one that is already there', () => {
    expect(diffSectionIds(['a'], ['a', 'b', 'b'])).toEqual({ add: ['b'], remove: [] })
  })
})

describe('saveSessionSections', () => {
  beforeEach(() => {
    db.calls = []
    db.error = null
  })

  it('links a new session to each chosen section in one insert, and removes nothing', async () => {
    await saveSessionSections('s1', 'u1', [], ['a', 'b'])
    expect(db.calls).toEqual([
      ['insert', 'climbing_session_sections', [
        { session_id: 's1', section_id: 'a', user_id: 'u1' },
        { session_id: 's1', section_id: 'b', user_id: 'u1' },
      ]],
    ])
  })

  it('writes nothing for a session in no section, or when nothing changed', async () => {
    await saveSessionSections('s1', 'u1', [], [])
    await saveSessionSections('s1', 'u1', ['a', 'b'], ['b', 'a'])
    expect(db.calls).toEqual([])
  })

  it('removes only the sections taken off and adds only the new ones, for that session', async () => {
    await saveSessionSections('s1', 'u1', ['a', 'b'], ['b', 'c'])
    expect(db.calls).toEqual([
      ['delete', 'climbing_session_sections', 'session_id', 's1', 'section_id', ['a']],
      ['insert', 'climbing_session_sections', [{ session_id: 's1', section_id: 'c', user_id: 'u1' }]],
    ])
  })

  it('removes every link in one delete when all are cleared', async () => {
    await saveSessionSections('s1', 'u1', ['a', 'b'], [])
    expect(db.calls).toEqual([['delete', 'climbing_session_sections', 'session_id', 's1', 'section_id', ['a', 'b']]])
  })

  it('logs a failed write instead of throwing, so the saved session is not reported as failed', async () => {
    db.error = { code: '42P01', message: 'relation does not exist' }
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(saveSessionSections('s1', 'u1', ['a'], ['b'])).resolves.toBeUndefined()
    expect(log).toHaveBeenCalledTimes(2)
    log.mockRestore()
  })
})
