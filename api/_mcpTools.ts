import type { SupabaseClient } from '@supabase/supabase-js'

// The tools the MCP server offers: add, list, change and delete tasks (the `todos` table) and events.
// Everything runs through the caller's own Supabase client, so row-level security keeps it to their rows;
// the user_id filters below are belt and braces.
//
// Events are the app's local ones. Events that come from Google Calendar are read-only here: changing
// the row would only be undone by the next sync, and the change would never reach Google.

export type ToolResult = { ok: true; data: unknown } | { ok: false; message: string }

type Args = Record<string, unknown>

export type ToolDef = {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean }
  run: (db: SupabaseClient, userId: string, args: Args) => Promise<ToolResult>
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PRIORITIES = ['low', 'medium', 'high']
const MAX_TITLE = 300
const MAX_NOTES = 5000
const DEFAULT_LIMIT = 50
const MAX_LIMIT = 200

const fail = (message: string): ToolResult => ({ ok: false, message })

export function isRealDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

type Field<T> = { ok: true; value: T | undefined } | { ok: false; message: string }

// Reads one optional argument. `nullable` lets the caller send null to clear it (used when changing a row).
function text(args: Args, key: string, max: number, nullable = false): Field<string | null> {
  const v = args[key]
  if (v === undefined) return { ok: true, value: undefined }
  if (v === null) return nullable ? { ok: true, value: null } : { ok: false, message: `${key} can't be null.` }
  if (typeof v !== 'string') return { ok: false, message: `${key} must be a string.` }
  const t = v.trim()
  if (t.length > max) return { ok: false, message: `${key} is too long (max ${max} characters).` }
  if (!t) return nullable ? { ok: true, value: null } : { ok: false, message: `${key} can't be empty.` }
  return { ok: true, value: t }
}

function date(args: Args, key: string, nullable = false): Field<string | null> {
  const v = args[key]
  if (v === undefined) return { ok: true, value: undefined }
  if (v === null) return nullable ? { ok: true, value: null } : { ok: false, message: `${key} can't be null.` }
  if (typeof v !== 'string' || !isRealDate(v)) return { ok: false, message: `${key} must be a real date as YYYY-MM-DD.` }
  return { ok: true, value: v }
}

function time(args: Args, key: string, nullable = false): Field<string | null> {
  const v = args[key]
  if (v === undefined) return { ok: true, value: undefined }
  if (v === null) return nullable ? { ok: true, value: null } : { ok: false, message: `${key} can't be null.` }
  if (typeof v !== 'string' || !TIME_RE.test(v)) return { ok: false, message: `${key} must be a 24-hour time as HH:MM.` }
  return { ok: true, value: v }
}

function id(args: Args): { ok: true; id: string } | { ok: false; message: string } {
  const v = args.id
  return typeof v === 'string' && UUID_RE.test(v) ? { ok: true, id: v } : { ok: false, message: 'id must be the id of an existing item, as returned by the list tools.' }
}

function limit(args: Args): number {
  const v = args.limit
  return typeof v === 'number' && Number.isInteger(v) && v > 0 ? Math.min(v, MAX_LIMIT) : DEFAULT_LIMIT
}

// Collects the fields a caller sent into one patch, or the first thing wrong with them.
function collect(fields: Record<string, Field<unknown>>): { ok: true; patch: Record<string, unknown> } | { ok: false; message: string } {
  const patch: Record<string, unknown> = {}
  for (const [column, f] of Object.entries(fields)) {
    if (!f.ok) return { ok: false, message: f.message }
    if (f.value !== undefined) patch[column] = f.value
  }
  return { ok: true, patch }
}

function priority(args: Args): Field<string> {
  const v = args.priority
  if (v === undefined) return { ok: true, value: undefined }
  return typeof v === 'string' && PRIORITIES.includes(v) ? { ok: true, value: v } : { ok: false, message: 'priority must be low, medium or high.' }
}

const TASK_COLUMNS = 'id, title, notes, due_date, due_time, priority, completed, completed_at, recurrence_interval, recurrence_unit, source'
const EVENT_COLUMNS = 'id, title, event_date, event_time, event_end_date, event_end_time, location, notes, source, google_event_id'

function dbError(what: string): ToolResult {
  return fail(`Could not ${what}.`)
}

// ---- tasks ----

const taskFields = {
  title: { type: 'string', description: 'What needs doing.' },
  notes: { type: 'string', description: 'Extra detail.' },
  due_date: { type: 'string', description: 'Due date, YYYY-MM-DD.' },
  due_time: { type: 'string', description: 'Due time, 24-hour HH:MM. Needs a due date.' },
  priority: { type: 'string', enum: PRIORITIES, description: 'Defaults to medium.' },
}

const listTasks: ToolDef = {
  name: 'list_tasks',
  title: 'List tasks',
  description: 'Lists tasks, soonest due first. Open tasks only unless include_completed is true.',
  inputSchema: {
    type: 'object',
    properties: {
      include_completed: { type: 'boolean', description: 'Also list finished tasks. Default false.' },
      due_from: { type: 'string', description: 'Only tasks due on or after this date, YYYY-MM-DD.' },
      due_to: { type: 'string', description: 'Only tasks due on or before this date, YYYY-MM-DD.' },
      limit: { type: 'integer', description: `Most tasks to return. Default ${DEFAULT_LIMIT}, max ${MAX_LIMIT}.` },
    },
  },
  annotations: { readOnlyHint: true },
  async run(db, userId, args) {
    const from = date(args, 'due_from')
    const to = date(args, 'due_to')
    if (!from.ok) return fail(from.message)
    if (!to.ok) return fail(to.message)
    let q = db.from('todos').select(TASK_COLUMNS).eq('user_id', userId)
    if (args.include_completed !== true) q = q.eq('completed', false)
    if (from.value) q = q.gte('due_date', from.value)
    if (to.value) q = q.lte('due_date', to.value)
    const { data, error } = await q.order('due_date', { ascending: true, nullsFirst: false }).order('due_time', { ascending: true, nullsFirst: false }).limit(limit(args))
    return error ? dbError('list tasks') : { ok: true, data: { tasks: data } }
  },
}

const addTask: ToolDef = {
  name: 'add_task',
  title: 'Add task',
  description: 'Adds a task to the to-do list. Resolve relative dates ("tomorrow") to YYYY-MM-DD yourself.',
  inputSchema: { type: 'object', properties: taskFields, required: ['title'] },
  annotations: { destructiveHint: false },
  async run(db, userId, args) {
    const title = text(args, 'title', MAX_TITLE)
    if (!title.ok) return fail(title.message)
    if (!title.value) return fail('title is required.')
    const parsed = collect({ notes: text(args, 'notes', MAX_NOTES), due_date: date(args, 'due_date'), due_time: time(args, 'due_time'), priority: priority(args) })
    if (!parsed.ok) return fail(parsed.message)
    if (parsed.patch.due_time && !parsed.patch.due_date) return fail('due_time needs a due_date.')
    const { data, error } = await db.from('todos').insert({ user_id: userId, title: title.value, ...parsed.patch }).select(TASK_COLUMNS).single()
    return error ? dbError('add the task') : { ok: true, data: { task: data } }
  },
}

const updateTask: ToolDef = {
  name: 'update_task',
  title: 'Update task',
  description: 'Changes a task. Send only what changes; send null for notes, due_date or due_time to clear them. Set completed to true to tick it off. Recurring tasks must be completed in the app.',
  inputSchema: {
    type: 'object',
    properties: { id: { type: 'string', description: 'Task id from list_tasks.' }, ...taskFields, completed: { type: 'boolean' } },
    required: ['id'],
  },
  annotations: { destructiveHint: false, idempotentHint: true },
  async run(db, userId, args) {
    const target = id(args)
    if (!target.ok) return fail(target.message)
    const parsed = collect({
      title: text(args, 'title', MAX_TITLE),
      notes: text(args, 'notes', MAX_NOTES, true),
      due_date: date(args, 'due_date', true),
      due_time: time(args, 'due_time', true),
      priority: priority(args),
    })
    if (!parsed.ok) return fail(parsed.message)
    const patch = parsed.patch
    if (args.completed !== undefined) {
      if (typeof args.completed !== 'boolean') return fail('completed must be true or false.')
      patch.completed = args.completed
      patch.completed_at = args.completed ? new Date().toISOString() : null
    }
    if (Object.keys(patch).length === 0) return fail('Nothing to change: send at least one field besides id.')

    const { data: existing, error: readError } = await db.from('todos').select('id, source, due_date, due_time, recurrence_interval').eq('id', target.id).eq('user_id', userId).maybeSingle()
    if (readError) return dbError('read the task')
    if (!existing) return fail('No task with that id.')
    if (patch.completed === true && existing.recurrence_interval) return fail('This is a recurring task; complete it in the app so the next one is scheduled.')
    if (existing.source === 'google') return fail('This task comes from Google Tasks; change it there or in the app.')
    // A task keeps no time without a date.
    const finalDate = patch.due_date === undefined ? existing.due_date : patch.due_date
    if (!finalDate) {
      if (patch.due_time) return fail('due_time needs a due_date.')
      patch.due_time = null
    }
    // The stored reminder was for the old due time; it isn't carried over to a changed one.
    if (patch.due_date !== undefined || patch.due_time !== undefined) Object.assign(patch, { reminder_enabled: false, remind_at: null, notified_at: null })

    const { data, error } = await db.from('todos').update(patch).eq('id', target.id).eq('user_id', userId).select(TASK_COLUMNS).single()
    return error ? dbError('update the task') : { ok: true, data: { task: data } }
  },
}

const deleteTask: ToolDef = {
  name: 'delete_task',
  title: 'Delete task',
  description: 'Permanently deletes a task. This cannot be undone: confirm with the user first unless they clearly asked for it.',
  inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Task id from list_tasks.' } }, required: ['id'] },
  annotations: { destructiveHint: true, idempotentHint: true },
  async run(db, userId, args) {
    const target = id(args)
    if (!target.ok) return fail(target.message)
    const { data, error } = await db.from('todos').delete().eq('id', target.id).eq('user_id', userId).select('id')
    if (error) return dbError('delete the task')
    return data && data.length > 0 ? { ok: true, data: { deleted: target.id } } : fail('No task with that id.')
  },
}

// ---- events ----

const eventFields = {
  title: { type: 'string', description: 'Event title.' },
  date: { type: 'string', description: 'Start date, YYYY-MM-DD.' },
  start_time: { type: 'string', description: 'Start time, 24-hour HH:MM. Leave out for an all-day event.' },
  end_date: { type: 'string', description: 'End date, YYYY-MM-DD, for events spanning days.' },
  end_time: { type: 'string', description: 'End time, 24-hour HH:MM.' },
  location: { type: 'string' },
  notes: { type: 'string' },
}

const eventColumns = (args: Args, nullable: boolean) => ({
  title: text(args, 'title', MAX_TITLE),
  event_date: date(args, 'date'),
  event_time: time(args, 'start_time', nullable),
  event_end_date: date(args, 'end_date', nullable),
  event_end_time: time(args, 'end_time', nullable),
  location: text(args, 'location', MAX_TITLE, nullable),
  notes: text(args, 'notes', MAX_NOTES, nullable),
})

// An event can't end before it starts. Only checked when both ends are known.
function endsBeforeStart(d: string, t: string | null, ed: string | null, et: string | null): boolean {
  const endDate = ed ?? d
  if (endDate !== d) return endDate < d
  return !!(t && et && et < t)
}

const listEvents: ToolDef = {
  name: 'list_events',
  title: 'List events',
  description: 'Lists calendar events in a date range, in time order. Defaults to today onwards.',
  inputSchema: {
    type: 'object',
    properties: {
      from: { type: 'string', description: 'First date, YYYY-MM-DD. Default today.' },
      to: { type: 'string', description: 'Last date, YYYY-MM-DD. Default: no end.' },
      limit: { type: 'integer', description: `Most events to return. Default ${DEFAULT_LIMIT}, max ${MAX_LIMIT}.` },
    },
  },
  annotations: { readOnlyHint: true },
  async run(db, userId, args) {
    const from = date(args, 'from')
    const to = date(args, 'to')
    if (!from.ok) return fail(from.message)
    if (!to.ok) return fail(to.message)
    let q = db.from('events').select(EVENT_COLUMNS).eq('user_id', userId).gte('event_date', from.value ?? new Date().toISOString().slice(0, 10))
    if (to.value) q = q.lte('event_date', to.value)
    const { data, error } = await q.order('event_date', { ascending: true }).order('event_time', { ascending: true, nullsFirst: true }).limit(limit(args))
    return error ? dbError('list events') : { ok: true, data: { events: data } }
  },
}

const addEvent: ToolDef = {
  name: 'add_event',
  title: 'Add event',
  description: 'Adds an event to the app calendar. It is not sent to Google Calendar. Resolve relative dates to YYYY-MM-DD yourself.',
  inputSchema: { type: 'object', properties: eventFields, required: ['title', 'date'] },
  annotations: { destructiveHint: false },
  async run(db, userId, args) {
    const parsed = collect(eventColumns(args, false))
    if (!parsed.ok) return fail(parsed.message)
    const row = parsed.patch
    if (!row.title) return fail('title is required.')
    if (!row.event_date) return fail('date is required.')
    if (row.event_end_time && !row.event_time) return fail('end_time needs a start_time.')
    if (endsBeforeStart(row.event_date as string, (row.event_time as string) ?? null, (row.event_end_date as string) ?? null, (row.event_end_time as string) ?? null)) return fail('The event ends before it starts.')
    const { data, error } = await db.from('events').insert({ user_id: userId, source: 'local', ...row }).select(EVENT_COLUMNS).single()
    return error ? dbError('add the event') : { ok: true, data: { event: data } }
  },
}

async function localEvent(db: SupabaseClient, userId: string, eventId: string) {
  const { data, error } = await db.from('events').select('id, source, google_event_id, event_date, event_time, event_end_date, event_end_time').eq('id', eventId).eq('user_id', userId).maybeSingle()
  if (error) return { ok: false as const, result: dbError('read the event') }
  if (!data) return { ok: false as const, result: fail('No event with that id.') }
  if (data.source !== 'local' || data.google_event_id) return { ok: false as const, result: fail('This event is synced from Google Calendar; change it there.') }
  return { ok: true as const, event: data }
}

const updateEvent: ToolDef = {
  name: 'update_event',
  title: 'Update event',
  description: 'Changes an app calendar event. Send only what changes; send null for start_time, end_date, end_time, location or notes to clear them. Events synced from Google Calendar cannot be changed.',
  inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Event id from list_events.' }, ...eventFields }, required: ['id'] },
  annotations: { destructiveHint: false, idempotentHint: true },
  async run(db, userId, args) {
    const target = id(args)
    if (!target.ok) return fail(target.message)
    const parsed = collect(eventColumns(args, true))
    if (!parsed.ok) return fail(parsed.message)
    const patch = parsed.patch
    if (Object.keys(patch).length === 0) return fail('Nothing to change: send at least one field besides id.')
    const found = await localEvent(db, userId, target.id)
    if (!found.ok) return found.result
    const e = found.event
    const pick = (k: string, current: unknown) => (patch[k] === undefined ? current : patch[k]) as string | null
    const d = pick('event_date', e.event_date) as string
    const t = pick('event_time', e.event_time)
    const ed = pick('event_end_date', e.event_end_date)
    let et = pick('event_end_time', e.event_end_time)
    // An all-day event has no end time.
    if (!t && et) {
      if (patch.event_end_time) return fail('end_time needs a start_time.')
      patch.event_end_time = et = null
    }
    if (endsBeforeStart(d, t, ed, et)) return fail('The event ends before it starts.')
    const { data, error } = await db.from('events').update(patch).eq('id', target.id).eq('user_id', userId).select(EVENT_COLUMNS).single()
    return error ? dbError('update the event') : { ok: true, data: { event: data } }
  },
}

const deleteEvent: ToolDef = {
  name: 'delete_event',
  title: 'Delete event',
  description: 'Permanently deletes an app calendar event. This cannot be undone: confirm with the user first unless they clearly asked for it. Events synced from Google Calendar cannot be deleted.',
  inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Event id from list_events.' } }, required: ['id'] },
  annotations: { destructiveHint: true, idempotentHint: true },
  async run(db, userId, args) {
    const target = id(args)
    if (!target.ok) return fail(target.message)
    const found = await localEvent(db, userId, target.id)
    if (!found.ok) return found.result
    const { data, error } = await db.from('events').delete().eq('id', target.id).eq('user_id', userId).select('id')
    if (error) return dbError('delete the event')
    return data && data.length > 0 ? { ok: true, data: { deleted: target.id } } : fail('No event with that id.')
  },
}

export const TOOLS: ToolDef[] = [listTasks, addTask, updateTask, deleteTask, listEvents, addEvent, updateEvent, deleteEvent]
