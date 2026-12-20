import { describe, expect, it, vi } from 'vitest'
import { handleMessage } from './_mcp'
import { isRealDate } from './_mcpTools'
import type { GoogleApi } from './_mcpGoogle'

// A stand-in for the Supabase query builder: every chained call returns the builder, and awaiting it
// (or .single() / .maybeSingle()) gives the next queued result. Calls are recorded for assertions.
function fakeDb(results: Array<{ data?: unknown; error?: unknown }>) {
  const calls: Array<{ table: string; ops: Array<[string, unknown[]]> }> = []
  const db = {
    from(table: string) {
      const call = { table, ops: [] as Array<[string, unknown[]]> }
      calls.push(call)
      const next = () => results.shift() ?? { data: null, error: null }
      const b: Record<string, unknown> = {}
      for (const m of ['select', 'insert', 'upsert', 'update', 'delete', 'eq', 'gte', 'lte', 'order', 'limit']) {
        b[m] = (...a: unknown[]) => { call.ops.push([m, a]); return b }
      }
      b.single = () => Promise.resolve(next())
      b.maybeSingle = () => Promise.resolve(next())
      b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(next()).then(res, rej)
      return b
    },
  }
  return { db: db as never, calls }
}

// Google, with every call recorded. Override a method to make it fail.
function fakeGoogle(over: Partial<GoogleApi> = {}) {
  const calls: Array<[string, ...unknown[]]> = []
  const api: GoogleApi = {
    syncOn: async () => true,
    access: async (accountId) => { calls.push(['access', accountId]); return { ok: true, token: 'tok', accountId: accountId ?? 'acc-1' } },
    create: async (_t, e) => { calls.push(['create', e]); return { ok: true, googleEventId: 'g-new', htmlLink: 'https://cal/x' } },
    patch: async (_t, id, e) => { calls.push(['patch', id, e]); return { ok: true, htmlLink: null } },
    remove: async (_t, id) => { calls.push(['remove', id]); return { ok: true } },
    ...over,
  }
  return { api, calls }
}

const call = (name: string, args: Record<string, unknown>, db: never, google: GoogleApi = fakeGoogle().api) =>
  handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, { db, userId: 'u1', google })

const text = (r: unknown) => ((r as { result: { content: Array<{ text: string }> } }).result.content[0].text)
const isError = (r: unknown) => (r as { result: { isError?: boolean } }).result.isError === true
const ID = '11111111-1111-4111-8111-111111111111'

describe('protocol', () => {
  const { db } = fakeDb([])
  it('initializes, echoing a supported protocol version', async () => {
    const r = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, { db, userId: 'u', google: fakeGoogle().api })
    expect(r).toMatchObject({ id: 1, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} } } })
  })
  it('falls back to the newest version for an unknown one', async () => {
    const r = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, { db, userId: 'u', google: fakeGoogle().api })
    expect(r).toMatchObject({ result: { protocolVersion: '2025-06-18' } })
  })
  it('gives notifications no reply', async () => {
    expect(await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, { db, userId: 'u', google: fakeGoogle().api })).toBeNull()
  })
  it('lists all eight tools with schemas', async () => {
    const r = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { db, userId: 'u', google: fakeGoogle().api }) as { result: { tools: Array<{ name: string; inputSchema: unknown }> } }
    expect(r.result.tools.map(t => t.name)).toEqual(['list_tasks', 'add_task', 'update_task', 'delete_task', 'list_events', 'add_event', 'update_event', 'delete_event'])
    expect(r.result.tools.every(t => t.inputSchema)).toBe(true)
  })
  it('rejects unknown methods and tools, and malformed messages', async () => {
    expect(await handleMessage({ jsonrpc: '2.0', id: 3, method: 'nope' }, { db, userId: 'u', google: fakeGoogle().api })).toMatchObject({ error: { code: -32601 } })
    expect(await call('nope', {}, db)).toMatchObject({ error: { code: -32602 } })
    expect(await handleMessage('hi', { db, userId: 'u', google: fakeGoogle().api })).toMatchObject({ error: { code: -32600 } })
  })
  it('reports a thrown tool as a tool error, not a crash', async () => {
    const boom = { from: () => { throw new Error('x') } } as never
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(isError(await call('list_tasks', {}, boom))).toBe(true)
  })
})

describe('isRealDate', () => {
  it('accepts real dates only', () => {
    expect(isRealDate('2026-12-20')).toBe(true)
    expect(isRealDate('2026-02-30')).toBe(false)
    expect(isRealDate('2026-1-5')).toBe(false)
  })
})

describe('tasks', () => {
  it('adds a task for the caller, defaulting nothing it was not given', async () => {
    const { db, calls } = fakeDb([{ data: { id: ID, title: 'Call dentist' } }])
    const r = await call('add_task', { title: '  Call dentist ', due_date: '2026-12-21', priority: 'high' }, db)
    expect(isError(r)).toBe(false)
    expect(calls[0].ops[0]).toEqual(['insert', [{ user_id: 'u1', title: 'Call dentist', due_date: '2026-12-21', priority: 'high' }]])
  })
  it('refuses bad input before touching the database', async () => {
    const { db, calls } = fakeDb([])
    expect(text(await call('add_task', {}, db))).toMatch(/title/)
    expect(text(await call('add_task', { title: 'x', due_date: '2026-13-01' }, db))).toMatch(/due_date/)
    expect(text(await call('add_task', { title: 'x', priority: 'urgent' }, db))).toMatch(/priority/)
    expect(text(await call('add_task', { title: 'x', due_time: '9am', due_date: '2026-12-21' }, db))).toMatch(/due_time/)
    expect(text(await call('add_task', { title: 'x', due_time: '09:00' }, db))).toMatch(/needs a due_date/)
    expect(calls).toHaveLength(0)
  })
  it('lists open tasks by default', async () => {
    const { db, calls } = fakeDb([{ data: [] }])
    await call('list_tasks', {}, db)
    expect(calls[0].ops).toContainEqual(['eq', ['completed', false]])
    expect(calls[0].ops).toContainEqual(['eq', ['user_id', 'u1']])
  })
  it('completes a task and stamps completed_at', async () => {
    const { db, calls } = fakeDb([{ data: { id: ID, source: 'local', due_date: null } }, { data: { id: ID, completed: true } }])
    expect(isError(await call('update_task', { id: ID, completed: true }, db))).toBe(false)
    const patch = calls[1].ops.find(o => o[0] === 'update')![1][0] as Record<string, unknown>
    expect(patch.completed).toBe(true)
    expect(typeof patch.completed_at).toBe('string')
  })
  it('clears the old reminder when the due date changes', async () => {
    const { db, calls } = fakeDb([{ data: { id: ID, source: 'local', due_date: '2026-12-20' } }, { data: { id: ID } }])
    await call('update_task', { id: ID, due_date: '2026-12-25' }, db)
    const patch = calls[1].ops.find(o => o[0] === 'update')![1][0] as Record<string, unknown>
    expect(patch).toMatchObject({ due_date: '2026-12-25', reminder_enabled: false, remind_at: null })
  })
  it('drops the time when the date is cleared', async () => {
    const { db, calls } = fakeDb([{ data: { id: ID, source: 'local', due_date: '2026-12-20' } }, { data: { id: ID } }])
    await call('update_task', { id: ID, due_date: null }, db)
    expect(calls[1].ops.find(o => o[0] === 'update')![1][0]).toMatchObject({ due_date: null, due_time: null })
  })
  it('will not complete a recurring task or touch a Google one', async () => {
    const rec = fakeDb([{ data: { id: ID, source: 'local', recurrence_interval: 1 } }])
    expect(text(await call('update_task', { id: ID, completed: true }, rec.db))).toMatch(/recurring/)
    const g = fakeDb([{ data: { id: ID, source: 'google' } }])
    expect(text(await call('update_task', { id: ID, title: 'x' }, g.db))).toMatch(/Google/)
  })
  it('needs a real id and something to change', async () => {
    const { db } = fakeDb([])
    expect(isError(await call('update_task', { id: 'abc', title: 'x' }, db))).toBe(true)
    expect(text(await call('update_task', { id: ID }, db))).toMatch(/Nothing to change/)
  })
  it('deletes only when a row went', async () => {
    const hit = fakeDb([{ data: [{ id: ID }] }])
    expect(isError(await call('delete_task', { id: ID }, hit.db))).toBe(false)
    const miss = fakeDb([{ data: [] }])
    expect(text(await call('delete_task', { id: ID }, miss.db))).toMatch(/No task/)
  })
})

describe('events', () => {
  const stored = (over: Record<string, unknown> = {}) => ({ data: { id: ID, title: 'Dinner', event_date: '2026-12-24', event_time: '19:00:00', event_end_date: '2026-12-24', event_end_time: '20:30:00', location: null, notes: null, attendees: null, source: 'local', google_event_id: null, google_account_id: null, ...over } })
  const linked = { source: 'google', google_event_id: 'g1', google_account_id: 'acc-2', attendees: [{ email: 'me@x.co', self: true }, { email: 'a@x.co', self: false }] }

  it('creates the event on Google and links the row to it', async () => {
    const g = fakeGoogle()
    const { db, calls } = fakeDb([{ data: { id: ID } }])
    const r = await call('add_event', { title: 'Dinner', date: '2026-12-24', start_time: '19:00', duration_minutes: 90, attendees: ['Bob@X.com'] }, db, g.api)
    expect(isError(r)).toBe(false)
    expect(g.calls[1]).toEqual(['create', { title: 'Dinner', date: '2026-12-24', startTime: '19:00', durationMinutes: 90, attendees: ['bob@x.com'] }])
    const row = calls[0].ops.find(o => o[0] === 'upsert')![1][0] as Record<string, unknown>
    expect(row).toMatchObject({ user_id: 'u1', source: 'local', event_time: '19:00', event_end_time: '20:30', google_event_id: 'g-new', google_account_id: 'acc-1' })
    expect((row.attendees as Array<{ email: string }>).map(a => a.email)).toEqual(['bob@x.com'])
  })
  it('defaults to an hour, and all-day events have no end', async () => {
    const g = fakeGoogle()
    await call('add_event', { title: 'A', date: '2026-12-24', start_time: '19:00' }, fakeDb([{ data: {} }]).db, g.api)
    expect(g.calls[1][1]).toMatchObject({ durationMinutes: 60 })
    const d = fakeDb([{ data: {} }])
    await call('add_event', { title: 'Holiday', date: '2026-12-25' }, d.db, fakeGoogle().api)
    expect(d.calls[0].ops.find(o => o[0] === 'upsert')![1][0]).toMatchObject({ event_time: null, event_end_date: null, event_end_time: null })
  })
  it('rejects bad input before any call', async () => {
    const g = fakeGoogle()
    const { db, calls } = fakeDb([])
    expect(text(await call('add_event', { title: '', date: '2026-12-24' }, db, g.api))).toMatch(/title/)
    expect(text(await call('add_event', { title: 'x', date: '2026-12-24', duration_minutes: 30 }, db, g.api))).toMatch(/start_time/)
    expect(text(await call('add_event', { title: 'x', date: '2026-12-24', start_time: '9am' }, db, g.api))).toMatch(/start_time/)
    expect(text(await call('add_event', { title: 'x', date: '2026-12-24', attendees: ['nope'] }, db, g.api))).toMatch(/attendees/)
    expect(calls).toHaveLength(0)
    expect(g.calls).toHaveLength(0)
  })
  it('saves locally with a note when Google fails and nobody was to be invited', async () => {
    const g = fakeGoogle({ create: async () => ({ ok: false, error: 'UPSTREAM_ERROR' }) })
    const { db, calls } = fakeDb([{ data: { id: ID } }])
    const r = await call('add_event', { title: 'x', date: '2026-12-24' }, db, g.api) as { result: { structuredContent: { on_google: boolean; note: string } } }
    expect(r.result.structuredContent).toMatchObject({ on_google: false })
    expect(r.result.structuredContent.note).toMatch(/app only/)
    expect(calls[0].ops.find(o => o[0] === 'insert')).toBeTruthy()
  })
  it('saves nothing when guests cannot be invited', async () => {
    const down = fakeGoogle({ create: async () => ({ ok: false, error: 'INSUFFICIENT_SCOPE' }) })
    const a = fakeDb([])
    expect(text(await call('add_event', { title: 'x', date: '2026-12-24', attendees: ['a@x.co'] }, a.db, down.api))).toMatch(/no one was invited/)
    expect(a.calls).toHaveLength(0)
    const off = fakeGoogle({ syncOn: async () => false })
    expect(text(await call('add_event', { title: 'x', date: '2026-12-24', attendees: ['a@x.co'] }, fakeDb([]).db, off.api))).toMatch(/switched off/)
  })
  it('stays local when Google sync is switched off', async () => {
    const g = fakeGoogle({ syncOn: async () => false })
    const { db, calls } = fakeDb([{ data: { id: ID } }])
    await call('add_event', { title: 'x', date: '2026-12-24' }, db, g.api)
    expect(g.calls).toHaveLength(0)
    expect(calls[0].ops.find(o => o[0] === 'insert')![1][0]).toMatchObject({ source: 'local' })
  })
  it('lists from today by default', async () => {
    const { db, calls } = fakeDb([{ data: [] }])
    await call('list_events', {}, db)
    expect(calls[0].ops.find(o => o[0] === 'gte')![1][1]).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('changes a Google event on Google first, keeping the guests and length it already has', async () => {
    const g = fakeGoogle()
    const { db, calls } = fakeDb([stored(linked), { data: { id: ID } }])
    expect(isError(await call('update_event', { id: ID, location: 'Home' }, db, g.api))).toBe(false)
    expect(g.calls[0]).toEqual(['access', 'acc-2'])
    expect(g.calls[1]).toEqual(['patch', 'g1', { title: 'Dinner', date: '2026-12-24', startTime: '19:00', durationMinutes: 90, attendees: ['a@x.co'], location: 'Home' }])
    expect(calls[1].ops.find(o => o[0] === 'update')![1][0]).toMatchObject({ location: 'Home', event_end_time: '20:30' })
  })
  it('replaces the guest list, and clears it with an empty one', async () => {
    const g = fakeGoogle()
    await call('update_event', { id: ID, attendees: ['b@x.co'] }, fakeDb([stored(linked), { data: {} }]).db, g.api)
    expect(g.calls[1][2]).toMatchObject({ attendees: ['b@x.co'] })
    const h = fakeGoogle()
    await call('update_event', { id: ID, attendees: [] }, fakeDb([stored(linked), { data: {} }]).db, h.api)
    expect(h.calls[1][2]).toMatchObject({ attendees: [] })
  })
  it('changes nothing when Google refuses', async () => {
    const g = fakeGoogle({ patch: async () => ({ ok: false, error: 'UPSTREAM_ERROR' }) })
    const { db, calls } = fakeDb([stored(linked)])
    expect(text(await call('update_event', { id: ID, title: 'x' }, db, g.api))).toMatch(/Nothing was changed/)
    expect(calls).toHaveLength(1)
  })
  it('will not change a Google event while sync is off', async () => {
    const g = fakeGoogle({ syncOn: async () => false })
    expect(text(await call('update_event', { id: ID, title: 'x' }, fakeDb([stored(linked)]).db, g.api))).toMatch(/switched off/)
  })
  it('changes a local event without touching Google, and puts a new guest on Google', async () => {
    const g = fakeGoogle()
    const { db, calls } = fakeDb([stored(), { data: {} }])
    await call('update_event', { id: ID, title: 'Supper' }, db, g.api)
    expect(g.calls).toHaveLength(0)
    expect(calls[1].ops.find(o => o[0] === 'update')![1][0]).toMatchObject({ title: 'Supper' })

    const h = fakeGoogle()
    const w = fakeDb([stored(), { data: {} }])
    await call('update_event', { id: ID, attendees: ['a@x.co'] }, w.db, h.api)
    expect(h.calls[1][0]).toBe('create')
    expect(w.calls[1].ops.find(o => o[0] === 'update')![1][0]).toMatchObject({ google_event_id: 'g-new', google_account_id: 'acc-1' })
  })
  it('turns a timed event all-day with a null start_time, and checks a changed length', async () => {
    const g = fakeGoogle()
    const { db, calls } = fakeDb([stored(), { data: {} }])
    await call('update_event', { id: ID, start_time: null }, db, g.api)
    expect(calls[1].ops.find(o => o[0] === 'update')![1][0]).toMatchObject({ event_time: null, event_end_time: null })
    expect(text(await call('update_event', { id: ID, start_time: null, duration_minutes: 30 }, fakeDb([stored()]).db, g.api))).toMatch(/start_time/)
    expect(text(await call('update_event', { id: ID, duration_minutes: 2 }, fakeDb([stored()]).db, g.api))).toMatch(/duration_minutes/)
  })
  it('needs something to change', async () => {
    expect(text(await call('update_event', { id: ID }, fakeDb([]).db))).toMatch(/Nothing to change/)
  })

  it('deletes from Google first, then here', async () => {
    const g = fakeGoogle()
    const { db, calls } = fakeDb([stored(linked), { data: [{ id: ID }] }])
    expect(isError(await call('delete_event', { id: ID }, db, g.api))).toBe(false)
    expect(g.calls).toEqual([['access', 'acc-2'], ['remove', 'g1']])
    expect(calls[1].ops.some(o => o[0] === 'delete')).toBe(true)
  })
  it('keeps the row when Google will not delete', async () => {
    const g = fakeGoogle({ remove: async () => ({ ok: false, error: 'RATE_LIMITED' }) })
    const { db, calls } = fakeDb([stored(linked)])
    expect(text(await call('delete_event', { id: ID }, db, g.api))).toMatch(/Nothing was deleted/)
    expect(calls).toHaveLength(1)
  })
  it('deletes a local event without Google', async () => {
    const g = fakeGoogle()
    expect(isError(await call('delete_event', { id: ID }, fakeDb([stored(), { data: [{ id: ID }] }]).db, g.api))).toBe(false)
    expect(g.calls).toHaveLength(0)
  })
})
