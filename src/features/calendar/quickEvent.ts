// The logic behind quick-adding calendar events: what to offer (learned titles, people, times),
// and turning what the user picked into a database row and a Google Calendar request.
// Pure on purpose (no Supabase, no React), so it is unit-tested; the I/O is in eventSync.ts.
import { addDays, format, parseISO } from 'date-fns'
import type { CalendarEvent, EventAttendee, EventPerson, EventTemplate, Friend, QuickEventPerson, QuickEventTitle, WeekPreset } from '../../supabase'
import { addMinutes, hhmm, isValidEmail } from '../planner/planner'

// ---------------------------------------------------------------- people

// Someone who can be put on an event. A friend is linked to the event in the app (which is what the
// friends tracker counts) and is invited by email when they have one; anyone else is just an email.
export type Person = { key: string; name: string; email: string | null; friendId: string | null }

const lower = (email: string | null | undefined) => email?.trim().toLowerCase() || null

export function friendPerson(f: Pick<Friend, 'id' | 'name' | 'email'>): Person {
  return { key: `f:${f.id}`, name: f.name, email: lower(f.email), friendId: f.id }
}

export function emailPerson(email: string, name?: string | null): Person {
  const e = email.trim().toLowerCase()
  return { key: `e:${e}`, name: name?.trim() || e, email: e, friendId: null }
}

// Who is a friend, so a stored email can be recognised as the same person.
export type Directory = { byFriendId: Map<string, Person>; byEmail: Map<string, Person> }

export function buildDirectory(friends: Pick<Friend, 'id' | 'name' | 'email'>[]): Directory {
  const byFriendId = new Map<string, Person>()
  const byEmail = new Map<string, Person>()
  for (const f of friends) {
    const person = friendPerson(f)
    byFriendId.set(f.id, person)
    if (person.email && !byEmail.has(person.email)) byEmail.set(person.email, person)
  }
  return { byFriendId, byEmail }
}

// The person a stored reference stands for now: the friend (if they still exist), else whoever has
// that email, else just the email. Null when nothing is left to go on (a deleted friend, no email).
export function resolvePerson(dir: Directory, ref: { friend_id?: string | null; email?: string | null; name?: string | null }): Person | null {
  const friend = ref.friend_id ? dir.byFriendId.get(ref.friend_id) : undefined
  if (friend) return friend
  const email = lower(ref.email)
  if (!email || !isValidEmail(email)) return null
  return dir.byEmail.get(email) ?? emailPerson(email, ref.name)
}

export function storedPerson(p: Person): EventPerson {
  return { friend_id: p.friendId, email: p.email, name: p.name }
}

export function samePerson(a: Person, b: Person): boolean {
  return a.key === b.key
}

// ---------------------------------------------------------------- learning

// A title used again and again should stay on top, one used a while ago should fade: each use adds 1
// to a score that halves every HALF_LIFE_DAYS, so the ranking follows what you do lately.
export const HALF_LIFE_DAYS = 30

const DAY_MS = 86_400_000

export function decayedScore(score: number, lastUsedAt: string | Date, now: Date): number {
  const days = Math.max(0, (now.getTime() - new Date(lastUsedAt).getTime()) / DAY_MS)
  return score * Math.pow(0.5, days / HALF_LIFE_DAYS)
}

// The score to store when a title is used now: what it is worth today, plus this use.
export function bumpedScore(previous: Pick<EventTemplate, 'score' | 'last_used_at'> | null | undefined, now: Date): number {
  return (previous ? decayedScore(previous.score, previous.last_used_at, now) : 0) + 1
}

export const titleKey = (title: string) => title.trim().toLowerCase()

export type Suggestion = {
  key: string
  title: string
  emoji: string | null
  score: number
  // What to fill in when it is picked. A null time means an all-day event.
  time: string | null
  duration: number | null
  people: Person[]
}

// A title the user has made presets for counts for more than one they merely have on the calendar;
// both only matter until the title has real use of its own.
const PRESET_SCORE = 1
const EVENT_SCORE_PER_REPEAT = 0.25
const EVENT_SCORE_CAP = 2

type SuggestionInput = {
  templates: EventTemplate[]
  presets: Pick<WeekPreset, 'title' | 'emoji' | 'default_time' | 'default_duration_minutes' | 'invitees'>[]
  // Events already on the calendar: a title that keeps coming back is a common one even before
  // anything has been created through the app.
  events: Pick<CalendarEvent, 'title' | 'event_date' | 'event_time' | 'event_end_date' | 'event_end_time'>[]
  directory: Directory
  now: Date
}

export function eventMinutes(e: Pick<CalendarEvent, 'event_date' | 'event_time' | 'event_end_date' | 'event_end_time'>): number | null {
  if (!e.event_time || !e.event_end_time) return null
  const start = Date.parse(`${e.event_date}T${hhmm(e.event_time)}:00Z`)
  const end = Date.parse(`${e.event_end_date ?? e.event_date}T${hhmm(e.event_end_time)}:00Z`)
  const minutes = Math.round((end - start) / 60_000)
  return minutes > 0 ? minutes : null
}

export function buildSuggestions(input: SuggestionInput, limit = 6): Suggestion[] {
  const { templates, presets, events, directory, now } = input
  const byKey = new Map<string, Suggestion & { fromTemplate: boolean; fromPreset: boolean }>()

  function entry(title: string) {
    const key = titleKey(title)
    let s = byKey.get(key)
    if (!s) {
      s = { key, title: title.trim(), emoji: null, score: 0, time: null, duration: null, people: [], fromTemplate: false, fromPreset: false }
      byKey.set(key, s)
    }
    return s
  }

  // Events on the calendar: a weak signal, and the lowest authority on time and length.
  const repeats = new Map<string, typeof events>()
  for (const e of events) {
    if (!e.title.trim()) continue
    repeats.set(titleKey(e.title), [...(repeats.get(titleKey(e.title)) ?? []), e])
  }
  for (const group of repeats.values()) {
    if (group.length < 2) continue
    const latest = [...group].sort((a, b) => b.event_date.localeCompare(a.event_date))[0]
    const s = entry(latest.title)
    s.score += Math.min(group.length * EVENT_SCORE_PER_REPEAT, EVENT_SCORE_CAP)
    s.time = latest.event_time ? hhmm(latest.event_time) : null
    s.duration = eventMinutes(latest)
  }

  for (const p of presets) {
    if (!p.title.trim()) continue
    const s = entry(p.title)
    s.score += PRESET_SCORE
    s.emoji = p.emoji
    s.time = hhmm(p.default_time)
    s.duration = p.default_duration_minutes
    s.people = p.invitees.map(i => resolvePerson(directory, i)).filter((x): x is Person => x !== null)
    s.fromPreset = true
  }

  // What the user did with the title last time beats everything else, when there is any.
  for (const t of templates) {
    const s = entry(t.title)
    s.score += decayedScore(t.score, t.last_used_at, now)
    s.title = t.title.trim()
    s.time = t.last_time ? hhmm(t.last_time) : null
    s.duration = t.last_duration_minutes
    s.people = (t.last_people ?? []).map(p => resolvePerson(directory, p)).filter((x): x is Person => x !== null)
    s.fromTemplate = true
  }

  return [...byKey.values()]
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }))
    .slice(0, limit)
    .map(({ fromTemplate: _t, fromPreset: _p, ...s }) => s)
}

const inOrder = (a: { position: number; created_at: string }, b: { position: number; created_at: string }) =>
  a.position - b.position || a.created_at.localeCompare(b.created_at)

// The chips the user chose for the event title, in the order they chose. The title and emoji are the
// user's; what tapping one fills in (time, length, people) is how that title was last used, or failing
// that the week-planner preset of the same name, or else nothing (an all-day event).
export function quickSuggestions(input: {
  titles: Pick<QuickEventTitle, 'title' | 'emoji' | 'position' | 'created_at'>[]
  templates: EventTemplate[]
  presets: SuggestionInput['presets']
  directory: Directory
  now: Date
}): Suggestion[] {
  const { titles, templates, presets, directory, now } = input
  const learned = new Map(buildSuggestions({ templates, presets, events: [], directory, now }, Infinity).map(s => [s.key, s]))
  return [...titles].sort(inOrder).map(t => {
    const key = titleKey(t.title)
    const usual = learned.get(key)
    return { key, title: t.title.trim(), emoji: t.emoji, score: 0, time: usual?.time ?? null, duration: usual?.duration ?? null, people: usual?.people ?? [] }
  })
}

// The "With" chips the user chose, in the order they chose. A friend who is gone, or an address that
// is no longer valid, is left out rather than shown as a chip that cannot be used.
export function quickPeople(rows: Pick<QuickEventPerson, 'friend_id' | 'email' | 'name' | 'position' | 'created_at'>[], directory: Directory): Person[] {
  const seen = new Set<string>()
  const people: Person[] = []
  for (const row of [...rows].sort(inOrder)) {
    const person = resolvePerson(directory, row)
    if (!person || seen.has(person.key)) continue
    seen.add(person.key)
    people.push(person)
  }
  return people
}

// How a person is stored as a quick choice: a friend by reference (so the chip follows the friend's
// name and email), anyone else by address.
export function quickPersonRow(person: Person): Pick<QuickEventPerson, 'friend_id' | 'email' | 'name'> {
  return person.friendId
    ? { friend_id: person.friendId, email: null, name: null }
    : { friend_id: null, email: person.email, name: person.name === person.email ? null : person.name }
}

// Every known person, most-used first: friends, plus anyone only known by email from past events.
// How much someone is used is how much the titles they were last on are used, plus a little for
// presets. Turning up as a guest on an upcoming event only breaks ties: a colleague on a synced
// meeting must not outrank a friend.
export function rankPeople(input: {
  friends: Pick<Friend, 'id' | 'name' | 'email'>[]
  templates: EventTemplate[]
  presets: Pick<WeekPreset, 'invitees'>[]
  attendees: Pick<CalendarEvent, 'attendees'>[]
  selfEmail?: string | null
  now: Date
}): Person[] {
  const directory = buildDirectory(input.friends)
  const self = lower(input.selfEmail)
  const people = new Map<string, Person>()
  const scores = new Map<string, number>()
  const seenAsGuest = new Map<string, number>()

  for (const person of directory.byFriendId.values()) people.set(person.key, person)

  function credit(ref: { friend_id?: string | null; email?: string | null; name?: string | null }, amount: number, into: Map<string, number>) {
    if (lower(ref.email) === self && !ref.friend_id) return
    const person = resolvePerson(directory, ref)
    if (!person) return
    if (!people.has(person.key)) people.set(person.key, person)
    into.set(person.key, (into.get(person.key) ?? 0) + amount)
  }

  for (const t of input.templates) {
    const weight = decayedScore(t.score, t.last_used_at, input.now)
    for (const p of t.last_people ?? []) credit(p, weight, scores)
  }
  for (const p of input.presets) for (const i of p.invitees) credit(i, 0.5, scores)
  for (const e of input.attendees) for (const a of e.attendees ?? []) if (!a.self && a.email) credit({ email: a.email, name: a.name }, 1, seenAsGuest)

  const score = (p: Person) => scores.get(p.key) ?? 0
  return [...people.values()].sort(
    (a, b) => score(b) - score(a)
      || Number(b.friendId !== null) - Number(a.friendId !== null)
      || (seenAsGuest.get(b.key) ?? 0) - (seenAsGuest.get(a.key) ?? 0)
      || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
  )
}

// What to call a person when several people on screen share a name: the email tells them apart.
export function displayNames(people: Person[]): Map<string, string> {
  const count = new Map<string, number>()
  for (const p of people) count.set(p.name.toLowerCase(), (count.get(p.name.toLowerCase()) ?? 0) + 1)
  return new Map(people.map(p => [p.key, (count.get(p.name.toLowerCase()) ?? 0) > 1 && p.friendId === null && p.email ? `${p.name} (${p.email})` : p.name]))
}

// People matching what has been typed: names or emails starting with it first, then containing it.
export function searchPeople(people: Person[], query: string, exclude: Person[] = [], limit = 6): Person[] {
  const q = query.trim().toLowerCase()
  const taken = new Set(exclude.map(p => p.key))
  const hits: { person: Person; rank: number }[] = []
  for (const person of people) {
    if (taken.has(person.key)) continue
    if (!q) { hits.push({ person, rank: 0 }); continue }
    const name = person.name.toLowerCase()
    const email = person.email ?? ''
    if (email.startsWith(q) || name.split(/\s+/).some(w => w.startsWith(q))) hits.push({ person, rank: 0 })
    else if (email.includes(q) || name.includes(q)) hits.push({ person, rank: 1 })
  }
  return hits.sort((a, b) => a.rank - b.rank).slice(0, limit).map(h => h.person)
}

// ---------------------------------------------------------------- when

// Starting times worth a tap. The times you have used most come first, filled out with the usual ones;
// shown in the order of the day.
const USUAL_TIMES = ['18:00', '09:00', '12:00', '20:00', '15:00', '10:00', '13:00', '19:00', '17:00']

export function quickTimes(templates: Pick<EventTemplate, 'last_time' | 'score' | 'last_used_at'>[], now: Date, limit = 6): string[] {
  const weight = new Map<string, number>()
  for (const t of templates) {
    if (!t.last_time) continue
    const time = hhmm(t.last_time)
    weight.set(time, (weight.get(time) ?? 0) + decayedScore(t.score, t.last_used_at, now))
  }
  const learned = [...weight.entries()].sort((a, b) => b[1] - a[1]).map(([time]) => time).slice(0, Math.floor(limit / 2))
  const times = [...learned]
  for (const time of USUAL_TIMES) {
    if (times.length >= limit) break
    if (!times.includes(time)) times.push(time)
  }
  return times.sort()
}

export const DURATION_CHOICES = [30, 60, 90, 120, 180]

export type DayChoice = { date: string; label: string }

// The next week, as "Today", "Tomorrow", "Wed 2", ...
export function dayChoices(today: string, count = 7): DayChoice[] {
  const start = parseISO(today)
  return Array.from({ length: count }, (_, i) => {
    const d = addDays(start, i)
    return { date: format(d, 'yyyy-MM-dd'), label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : format(d, 'EEE d') }
  })
}

// "Today", "Tomorrow", "Wed 2" within the next week; further out the date in full ("Mon 14 Dec").
export function dayLabel(date: string, today: string): string {
  const near = dayChoices(today).find(d => d.date === date)
  if (near) return near.label
  const d = parseISO(date)
  return format(d, d.getFullYear() === parseISO(today).getFullYear() ? 'EEE d MMM' : 'EEE d MMM yyyy')
}

// ---------------------------------------------------------------- the draft

// What the user is filling in, shared by the quick drawer and the detailed form.
export type EventDraft = {
  title: string
  date: string // YYYY-MM-DD
  time: string | null // HH:MM; null is an all-day event
  duration: number // minutes; unused when time is null
  location: string
  notes: string
  people: Person[]
  reminders: number[] // days before
}

export const DEFAULT_DURATION = 60

export function emptyDraft(date: string): EventDraft {
  return { title: '', date, time: null, duration: DEFAULT_DURATION, location: '', notes: '', people: [], reminders: [] }
}

// Applies a learned or preset event to a draft: its title and the way it is usually done, but not the day.
export function applySuggestion(draft: EventDraft, s: Suggestion): EventDraft {
  return {
    ...draft,
    title: s.title,
    time: s.time,
    duration: s.duration ?? DEFAULT_DURATION,
    people: s.people,
  }
}

export function draftEnd(draft: Pick<EventDraft, 'date' | 'time' | 'duration'>): { date: string; time: string } | null {
  return draft.time ? addMinutes(draft.date, draft.time, draft.duration) : null
}

// "Tomorrow · 18:00–19:30", "Mon 14 Dec · All day".
export function describeWhen(draft: Pick<EventDraft, 'date' | 'time' | 'duration'>, today: string): string {
  const day = dayLabel(draft.date, today)
  const end = draftEnd(draft)
  if (!draft.time || !end) return `${day} · All day`
  return `${day} · ${draft.time}–${end.time}${end.date !== draft.date ? ' (+1 day)' : ''}`
}

// Who gets an email invitation: everyone on the event who has an address.
export function inviteEmails(people: Person[]): string[] {
  return [...new Set(people.map(p => p.email).filter((e): e is string => !!e))]
}

export function friendIds(people: Person[]): string[] {
  return [...new Set(people.map(p => p.friendId).filter((id): id is string => !!id))]
}

export function canSave(draft: Pick<EventDraft, 'title' | 'time' | 'duration'>): boolean {
  if (!draft.title.trim() || draft.title.trim().length > 200) return false
  return draft.time === null || (/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time) && draft.duration >= 5 && draft.duration <= 1440)
}

// The row to store in the events table (without ids from Google, which eventSync adds).
export function eventRow(draft: EventDraft, userId: string) {
  const end = draftEnd(draft)
  return {
    title: draft.title.trim(),
    event_date: draft.date,
    event_time: draft.time,
    event_end_date: end?.date ?? null,
    event_end_time: end?.time ?? null,
    location: draft.location.trim() || null,
    notes: draft.notes.trim() || null,
    user_id: userId,
  }
}

// One event in the body of /api/google-calendar-events (the same shape the week planner sends).
export function googleEventBody(draft: EventDraft) {
  return {
    title: draft.title.trim(),
    date: draft.date,
    startTime: draft.time,
    durationMinutes: draft.time ? draft.duration : null,
    attendees: inviteEmails(draft.people),
    ...(draft.location.trim() ? { location: draft.location.trim() } : {}),
    ...(draft.notes.trim() ? { description: draft.notes.trim() } : {}),
  }
}

// What to remember about a use of the title, for next time.
export function templateRow(draft: EventDraft, userId: string, score: number, now: Date) {
  return {
    user_id: userId,
    title: draft.title.trim(),
    score,
    last_used_at: now.toISOString(),
    last_time: draft.time,
    last_duration_minutes: draft.time ? draft.duration : null,
    last_people: draft.people.map(storedPerson),
  }
}

// The guests as the events table keeps them: replies Google already reported are kept, new guests
// start as "no response yet", and the owner's own entry stays.
export function attendeesFor(people: Person[], existing: EventAttendee[] | null | undefined): EventAttendee[] | null {
  const emails = inviteEmails(people)
  if (emails.length === 0) return null
  const known = new Map((existing ?? []).filter(a => a.email).map(a => [a.email!.toLowerCase(), a]))
  const own = (existing ?? []).filter(a => a.self)
  const guests = people
    .filter(p => p.email)
    .filter((p, i, all) => all.findIndex(o => o.email === p.email) === i)
    .map<EventAttendee>(p => known.get(p.email!) ?? { name: p.name === p.email ? null : p.name, email: p.email, status: 'needsAction', self: false, organizer: false })
  return [...own, ...guests]
}

// ---------------------------------------------------------------- editing what exists

// The draft for editing an existing event: its fields, and the people on it (friends linked in the
// app, and guests invited on Google).
export function draftFromEvent(event: CalendarEvent, linkedFriendIds: string[], directory: Directory): EventDraft {
  const time = event.event_time ? hhmm(event.event_time) : null
  const people = new Map<string, Person>()
  for (const id of linkedFriendIds) {
    const friend = directory.byFriendId.get(id)
    if (friend) people.set(friend.key, friend)
  }
  for (const a of event.attendees ?? []) {
    if (a.self || !a.email) continue
    const person = resolvePerson(directory, { email: a.email, name: a.name })
    if (person && !people.has(person.key)) people.set(person.key, person)
  }
  return {
    title: event.title,
    date: event.event_date,
    time,
    duration: (time && eventMinutes(event)) || DEFAULT_DURATION,
    location: event.location ?? '',
    notes: event.notes ?? '',
    people: [...people.values()],
    reminders: [],
  }
}

// Minutes from the start to an end time on the same clock; an end at or before the start means the
// next day (an event running past midnight). Null when the two are the same time.
export function minutesUntil(start: string, end: string): number | null {
  const [sh, sm] = start.split(':').map(Number)
  const [eh, em] = end.split(':').map(Number)
  const diff = ((eh * 60 + em) - (sh * 60 + sm) + 1440) % 1440
  return diff === 0 ? null : diff
}
