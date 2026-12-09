import { beforeEach, describe, expect, it, vi } from 'vitest'

const upsert = vi.fn()
const select = vi.fn()
vi.mock('../../../supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
    from: () => ({ upsert, select: () => ({ eq: select }) }),
  },
}))

import { fetchCompletedLevels, saveCompletedLevel } from './progress'

const memory = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => { memory.set(k, v) },
})

beforeEach(() => {
  memory.clear()
  upsert.mockReset()
  select.mockReset()
})

describe('offline game progress', () => {
  it('keeps a level completed offline and reads it back offline', async () => {
    upsert.mockResolvedValue({ error: { message: 'offline' } })
    select.mockRejectedValue(new Error('offline'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await saveCompletedLevel('petdoku', 3)
    expect([...(await fetchCompletedLevels('petdoku'))]).toEqual([3])
  })

  it('uploads queued levels once the server answers, and merges server levels', async () => {
    upsert.mockResolvedValueOnce({ error: { message: 'offline' } })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await saveCompletedLevel('pointers', 5)
    upsert.mockResolvedValue({ error: null })
    select.mockResolvedValue({ data: [{ level: 1 }], error: null })
    const done = await fetchCompletedLevels('pointers')
    expect([...done].sort()).toEqual([1, 5])
    await vi.waitFor(() => expect(upsert).toHaveBeenLastCalledWith(
      [{ user_id: 'u1', game_key: 'pointers', level: 5 }],
      expect.anything(),
    ))
  })
})
