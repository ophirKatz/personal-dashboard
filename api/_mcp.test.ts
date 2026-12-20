import { describe, expect, it, vi } from 'vitest'
import { handleMessage } from './_mcp'
import { isRealDate } from './_mcpTools'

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
      for (const m of ['select', 'insert', 'update', 'delete', 'eq', 'gte', 'lte', 'order', 'limit']) {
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

const call = (name: string, args: Record<string, unknown>, db: never) =>
  handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, { db, userId: 'u1' })

const text = (r: unknown) => ((r as { result: { content: Array<{ text: string }> } }).result.content[0].text)
const isError = (r: unknown) => (r as { result: { isError?: boolean } }).result.isError === true
const ID = '11111111-1111-4111-8111-111111111111'

describe('protocol', () => {
  const { db } = fakeDb([])
  it('initializes, echoing a supported protocol version', async () => {
    const r = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, { db, userId: 'u' })
    expect(r).toMatchObject({ id: 1, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} } } })
  })
  it('falls back to the newest version for an unknown one', async () => {
    const r = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, { db, userId: 'u' })
    expect(r).toMatchObject({ result: { protocolVersion: '2025-06-18' } })
  })
  it('gives notifications no reply', async () => {
    expect(await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, { db, userId: 'u' })).toBeNull()
  })
  it('lists all eight tools with schemas', async () => {
    const r = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { db, userId: 'u' }) as { result: { tools: Array<{ name: string; inputSchema: unknown }> } }
    expect(r.result.tools.map(t => t.name)).toEqual(['list_tasks', 'add_task', 'update_task', 'delete_task', 'list_events', 'add_event', 'update_event', 'delete_event'])
    expect(r.result.tools.every(t => t.inputSchema)).toBe(true)
  })
  it('rejects unknown methods and tools, and malformed messages', async () => {
    expect(await handleMessage({ jsonrpc: '2.0', id: 3, method: 'nope' }, { db, userId: 'u' })).toMatchObject({ error: { code: -32601 } })
    expect(await call('nope', {}, db)).toMatchObject({ error: { code: -32602 } })
    expect(await handleMessage('hi', { db, userId: 'u' })).toMatchObject({ error: { code: -32600 } })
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
  it('adds a local event', async () => {
    const { db, calls } = fakeDb([{ data: { id: ID } }])
    expect(isError(await call('add_event', { title: 'Dinner', date: '2026-12-24', start_time: '19:00', end_time: '21:00', location: 'Home' }, db))).toBe(false)
    expect(calls[0].ops[0][1][0]).toEqual({ user_id: 'u1', source: 'local', title: 'Dinner', event_date: '2026-12-24', event_time: '19:00', event_end_time: '21:00', location: 'Home' })
  })
  it('rejects an event that ends before it starts, or an end time without a start', async () => {
    const { db, calls } = fakeDb([])
    expect(text(await call('add_event', { title: 'x', date: '2026-12-24', start_time: '19:00', end_time: '18:00' }, db))).toMatch(/before it starts/)
    expect(text(await call('add_event', { title: 'x', date: '2026-12-24', end_date: '2026-12-23' }, db))).toMatch(/before it starts/)
    expect(text(await call('add_event', { title: 'x', date: '2026-12-24', end_time: '18:00' }, db))).toMatch(/start_time/)
    expect(calls).toHaveLength(0)
  })
  it('lists from today by default', async () => {
    const { db, calls } = fakeDb([{ data: [] }])
    await call('list_events', {}, db)
    const gte = calls[0].ops.find(o => o[0] === 'gte')!
    expect(gte[1][1]).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
  it('refuses to change or delete a Google event', async () => {
    const g = { data: { id: ID, source: 'google', google_event_id: 'g1' } }
    expect(text(await call('update_event', { id: ID, title: 'x' }, fakeDb([g]).db))).toMatch(/Google Calendar/)
    expect(text(await call('delete_event', { id: ID }, fakeDb([g]).db))).toMatch(/Google Calendar/)
  })
  it('updates a local event, checking the end against the stored start', async () => {
    const stored = { data: { id: ID, source: 'local', google_event_id: null, event_date: '2026-12-24', event_time: '19:00', event_end_date: null, event_end_time: null } }
    expect(text(await call('update_event', { id: ID, end_time: '18:00' }, fakeDb([stored]).db))).toMatch(/before it starts/)
    const ok = fakeDb([stored, { data: { id: ID } }])
    expect(isError(await call('update_event', { id: ID, location: null }, ok.db))).toBe(false)
    expect(ok.calls[1].ops.find(o => o[0] === 'update')![1][0]).toEqual({ location: null })
  })
  it('deletes a local event', async () => {
    const { db } = fakeDb([{ data: { id: ID, source: 'local', google_event_id: null } }, { data: [{ id: ID }] }])
    expect(isError(await call('delete_event', { id: ID }, db))).toBe(false)
  })
})
