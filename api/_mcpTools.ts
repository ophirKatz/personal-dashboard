import type { SupabaseClient } from '@supabase/supabase-js'
import { addMinutesToWallClock, parseNewEvents, type NewEvent } from './_calendarEvents.js'
import { failureMessage, type GoogleApi } from './_mcpGoogle.js'

// The tools the MCP server offers: add, list, change and delete tasks (the `todos` table) and events.
// Everything runs through the caller's own Supabase client, so row-level security keeps it to their rows;
// the user_id filters below are belt and braces.
//
// Events follow the app's Google Calendar sync setting, as the app itself does: with it on, a new event is
// created on Google (guests are invited by email) and linked to its row, and a change or delete of an event
// that lives on Google is made there first. If Google refuses a change, nothing is saved here.

export type ToolResult = { ok: true; data: unknown } | { ok: false; message: string }

type Args = Record<string, unknown>

export type ToolDef = {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean }
  run: (ctx: ToolContext, args: Args) => Promise<ToolResult>
}

export type ToolContext = { db: SupabaseClient; userId: string; google: GoogleApi }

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
  async run({ db, userId, google }, args) {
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
  async run({ db, userId, google }, args) {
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
  async run({ db, userId, google }, args) {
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
  async run({ db, userId, google }, args) {
    const target = id(args)
    if (!target.ok) return fail(target.message)
    const { data, error } = await db.from('todos').delete().eq('id', target.id).eq('user_id', userId).select('id')
    if (error) return dbError('delete the task')
    return data && data.length > 0 ? { ok: true, data: { deleted: target.id } } : fail('No task with that id.')
  },
}

// ---- events ----

type EventRow = {
  id: string
  title: string
  event_date: string
  event_time: string | null
  event_end_date: string | null
  event_end_time: string | null
  location: string | null
  notes: string | null
  source: string
  google_event_id: string | null
  google_account_id: string | null
  attendees: Array<{ email: string | null; self?: boolean; name?: string | null; status?: string; organizer?: boolean }> | null
}

const EVENT_COLUMNS = 'id, title, event_date, event_time, event_end_date, event_end_time, location, notes, attendees, source, google_event_id, html_link'
const EVENT_ROW_COLUMNS = 'id, title, event_date, event_time, event_end_date, event_end_time, location, notes, attendees, source, google_event_id, google_account_id'
const DEFAULT_DURATION = 60

const eventFields = {
  title: { type: 'string', description: 'Event title.' },
  date: { type: 'string', description: 'Start date, YYYY-MM-DD.' },
  start_time: { type: 'string', description: 'Start time, 24-hour HH:MM. Leave out for an all-day event. Times are in the calendar\'s timezone.' },
  duration_minutes: { type: 'integer', description: `Length in minutes, 5 to 1440. Default ${DEFAULT_DURATION}. Only for events with a start_time.` },
  location: { type: 'string' },
  notes: { type: 'string', description: 'Description.' },
  attendees: { type: 'array', items: { type: 'string' }, description: 'Guests\' email addresses. With Google sync on, Google emails them an invitation (and later changes and cancellations).' },
}

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null)

// Minutes from the stored start to the stored end, or the default when there is no usable end.
function storedDuration(e: EventRow): number {
  const start = hhmm(e.event_time)
  const endTime = hhmm(e.event_end_time)
  if (!start || !endTime) return DEFAULT_DURATION
  const minutes = (new Date(`${e.event_end_date ?? e.event_date}T${endTime}:00Z`).getTime() - new Date(`${e.event_date}T${start}:00Z`).getTime()) / 60000
  return Number.isInteger(minutes) && minutes >= 5 && minutes <= 1440 ? minutes : DEFAULT_DURATION
}

// What the app keeps about the guests of an event on Google: the owner's own entry (if known) and
// the invited guests, keeping what is already known about each of them.
function storedAttendees(emails: string[], existing: EventRow['attendees']) {
  if (emails.length === 0) return null
  const known = new Map((existing ?? []).filter(a => a.email).map(a => [a.email!.toLowerCase(), a]))
  const own = (existing ?? []).filter(a => a.self)
  return [...own, ...emails.map(email => known.get(email) ?? { name: null, email, status: 'needsAction', self: false, organizer: false })]
}

const guestEmails = (e: EventRow) => (e.attendees ?? []).filter(a => a.email && !a.self).map(a => a.email!.toLowerCase())

// Validates through the same parser the app's Google endpoint uses, so anything it accepts, Google takes.
function toNewEvent(raw: Record<string, unknown>): { ok: true; event: NewEvent } | { ok: false; message: string } {
  const parsed = parseNewEvents({ events: [raw] })
  if (parsed.ok) return { ok: true, event: parsed.events[0] }
  const message = parsed.detail.replace(/^events\[0\]\./, '').replace('startTime', 'start_time').replace('durationMinutes', 'duration_minutes').replace('description', 'notes')
  return { ok: false, message: `Invalid ${message}.` }
}

// The columns that describe when an event is, derived from what the app and Google both agree on.
function whenColumns(e: NewEvent) {
  const end = e.startTime && e.durationMinutes ? addMinutesToWallClock(e.date, e.startTime, e.durationMinutes) : null
  return { event_date: e.date, event_time: e.startTime, event_end_date: end?.date ?? null, event_end_time: end?.time ?? null }
}

function eventColumns(e: NewEvent) {
  return { title: e.title, ...whenColumns(e), location: e.location ?? null, notes: e.description ?? null }
}

const listEvents: ToolDef = {
  name: 'list_events',
  title: 'List events',
  description: 'Lists calendar events in a date range, in time order, with their guests. Defaults to today onwards.',
  inputSchema: {
    type: 'object',
    properties: {
      from: { type: 'string', description: 'First date, YYYY-MM-DD. Default today.' },
      to: { type: 'string', description: 'Last date, YYYY-MM-DD. Default: no end.' },
      limit: { type: 'integer', description: `Most events to return. Default ${DEFAULT_LIMIT}, max ${MAX_LIMIT}.` },
    },
  },
  annotations: { readOnlyHint: true },
  async run({ db, userId }, args) {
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
  description: 'Adds a calendar event. With Google sync on it is created on Google Calendar too, and any attendees are emailed an invitation. Resolve relative dates to YYYY-MM-DD yourself. Only add attendees the user asked for.',
  inputSchema: { type: 'object', properties: eventFields, required: ['title', 'date'] },
  annotations: { destructiveHint: false },
  async run({ db, userId, google }, args) {
    const startTime = args.start_time ?? null
    if (args.duration_minutes !== undefined && startTime === null) return fail('duration_minutes needs a start_time.')
    const built = toNewEvent({
      title: args.title, date: args.date, startTime,
      durationMinutes: startTime === null ? null : args.duration_minutes ?? DEFAULT_DURATION,
      attendees: args.attendees ?? [], location: args.location, description: args.notes,
    })
    if (!built.ok) return fail(built.message)
    const event = built.event

    let link: { googleEventId: string; accountId: string; htmlLink: string | null } | null = null
    let google_note: string | null = null
    const sync = await google.syncOn()
    if (!sync && event.attendees.length > 0) return fail('Google sync is switched off in Settings › Modules, so guests cannot be invited. Add the event without attendees, or switch sync on.')
    if (sync) {
      const access = await google.access(null)
      const created = access.ok ? await google.create(access.token, event) : null
      if (access.ok && created?.ok) {
        link = { googleEventId: created.googleEventId, accountId: access.accountId, htmlLink: created.htmlLink }
      } else {
        const why = failureMessage(!access.ok ? access.error : created && !created.ok ? created.error : 'UPSTREAM_ERROR')
        // The invitations are the point: don't save an event that quietly invited nobody.
        if (event.attendees.length > 0) return fail(`${why} Nothing was saved, so no one was invited.`)
        google_note = `Saved in the app only: ${why}`
      }
    }

    const row = {
      user_id: userId, source: 'local', ...eventColumns(event),
      ...(link ? { google_event_id: link.googleEventId, google_account_id: link.accountId, html_link: link.htmlLink, attendees: storedAttendees(event.attendees, null) } : {}),
    }
    // Upsert when linked: the periodic Google sync may already have brought the event in as a cache row.
    const { data, error } = link
      ? await db.from('events').upsert(row, { onConflict: 'user_id,google_account_id,google_event_id' }).select(EVENT_COLUMNS).single()
      : await db.from('events').insert(row).select(EVENT_COLUMNS).single()
    if (error) return fail(`Could not save the event.${link ? ' It is on Google Calendar and will show up in the app after the next sync.' : ''}`)
    return { ok: true, data: { event: data, on_google: !!link, ...(google_note ? { note: google_note } : {}) } }
  },
}

async function findEvent(db: SupabaseClient, userId: string, eventId: string): Promise<{ ok: true; event: EventRow } | { ok: false; result: ToolResult }> {
  const { data, error } = await db.from('events').select(EVENT_ROW_COLUMNS).eq('id', eventId).eq('user_id', userId).maybeSingle()
  if (error) return { ok: false, result: dbError('read the event') }
  if (!data) return { ok: false, result: fail('No event with that id.') }
  return { ok: true, event: data as EventRow }
}

const updateEvent: ToolDef = {
  name: 'update_event',
  title: 'Update event',
  description: 'Changes a calendar event. Send only what changes; send null for start_time (makes it all-day), location or notes to clear them. attendees replaces the whole guest list. With Google sync on, the change is made on Google Calendar first and guests are emailed about it; if Google refuses, nothing changes.',
  inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Event id from list_events.' }, ...eventFields }, required: ['id'] },
  annotations: { destructiveHint: false, idempotentHint: true },
  async run({ db, userId, google }, args) {
    const target = id(args)
    if (!target.ok) return fail(target.message)
    const sent = ['title', 'date', 'start_time', 'duration_minutes', 'location', 'notes', 'attendees'].filter(k => args[k] !== undefined)
    if (sent.length === 0) return fail('Nothing to change: send at least one field besides id.')
    const found = await findEvent(db, userId, target.id)
    if (!found.ok) return found.result
    const e = found.event
    const has = (k: string) => args[k] !== undefined

    const startTime = has('start_time') ? args.start_time : hhmm(e.event_time)
    if (has('duration_minutes') && startTime === null) return fail('duration_minutes needs a start_time.')
    const built = toNewEvent({
      title: has('title') ? args.title : e.title,
      date: has('date') ? args.date : e.event_date,
      startTime,
      durationMinutes: startTime === null ? null : has('duration_minutes') ? args.duration_minutes : e.event_time ? storedDuration(e) : DEFAULT_DURATION,
      attendees: has('attendees') ? args.attendees ?? [] : guestEmails(e),
      location: has('location') ? args.location : e.location,
      description: has('notes') ? args.notes : e.notes,
    })
    if (!built.ok) return fail(built.message)
    const event = built.event

    const patch: Record<string, unknown> = eventColumns(event)
    const wantsInvites = has('attendees') && event.attendees.length > 0
    const linked = !!e.google_event_id
    let htmlLink: string | undefined
    let onGoogle = linked

    if (linked || wantsInvites) {
      if (!(await google.syncOn())) {
        return fail(linked
          ? 'This event is on Google Calendar and Google sync is switched off in Settings › Modules, so a change here would be undone by the next sync. Switch sync on, or change it in the app.'
          : 'Google sync is switched off in Settings › Modules, so guests cannot be invited.')
      }
      const access = await google.access(e.google_account_id)
      if (!access.ok) return fail(`${failureMessage(access.error)} Nothing was changed.`)
      if (linked) {
        const out = await google.patch(access.token, e.google_event_id!, event)
        if (!out.ok) return fail(`${failureMessage(out.error)} Nothing was changed.`)
        htmlLink = out.htmlLink ?? undefined
      } else {
        // A local-only event that now has guests has to exist on Google to invite them.
        const out = await google.create(access.token, event)
        if (!out.ok) return fail(`${failureMessage(out.error)} Nothing was changed, so no one was invited.`)
        Object.assign(patch, { google_event_id: out.googleEventId, google_account_id: access.accountId, html_link: out.htmlLink })
        onGoogle = true
      }
      patch.attendees = storedAttendees(event.attendees, e.attendees)
      if (htmlLink) patch.html_link = htmlLink
    } else if (has('attendees')) {
      patch.attendees = null // an empty guest list on an event that is not on Google
    }

    const { data, error } = await db.from('events').update(patch).eq('id', target.id).eq('user_id', userId).select(EVENT_COLUMNS).single()
    if (error) return fail(`Could not save the change here.${onGoogle ? ' It was made on Google Calendar and will show up in the app after the next sync.' : ''}`)
    return { ok: true, data: { event: data, on_google: onGoogle } }
  },
}

const deleteEvent: ToolDef = {
  name: 'delete_event',
  title: 'Delete event',
  description: 'Permanently deletes a calendar event. With Google sync on, it is deleted from Google Calendar too and guests are emailed a cancellation. This cannot be undone: confirm with the user first unless they clearly asked for it.',
  inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Event id from list_events.' } }, required: ['id'] },
  annotations: { destructiveHint: true, idempotentHint: true },
  async run({ db, userId, google }, args) {
    const target = id(args)
    if (!target.ok) return fail(target.message)
    const found = await findEvent(db, userId, target.id)
    if (!found.ok) return found.result
    const e = found.event

    if (e.google_event_id) {
      if (!(await google.syncOn())) return fail('This event is on Google Calendar and Google sync is switched off in Settings › Modules, so deleting it here would only bring it back at the next sync. Switch sync on, or delete it in the app.')
      const access = await google.access(e.google_account_id)
      if (!access.ok) return fail(`${failureMessage(access.error)} Nothing was deleted.`)
      const out = await google.remove(access.token, e.google_event_id)
      if (!out.ok) return fail(`${failureMessage(out.error)} Nothing was deleted.`)
    }
    const { data, error } = await db.from('events').delete().eq('id', target.id).eq('user_id', userId).select('id')
    if (error) return dbError('delete the event')
    return data && data.length > 0 ? { ok: true, data: { deleted: target.id, from_google: !!e.google_event_id } } : fail('No event with that id.')
  },
}

export const TOOLS: ToolDef[] = [listTasks, addTask, updateTask, deleteTask, listEvents, addEvent, updateEvent, deleteEvent]
