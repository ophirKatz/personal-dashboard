import { describe, expect, it } from 'vitest'
import type { CalendarEvent, EventTemplate } from '../../supabase'
import {
  applySuggestion, attendeesFor, buildDirectory, buildSuggestions, bumpedScore, canSave, dayChoices, dayLabel, decayedScore,
  describeWhen, draftFromEvent, emailPerson, emptyDraft, eventMinutes, eventRow, friendIds, friendPerson, googleEventBody, inviteEmails,
  displayNames, minutesUntil, quickPeople, quickPersonRow, quickSuggestions, quickTimes, rankPeople, resolvePerson, searchPeople, storedPerson,
  templateRow, titleKey, HALF_LIFE_DAYS,
} from './quickEvent'

const now = new Date('2026-11-29T12:00:00Z')
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString()

const sam = { id: 'f-sam', name: 'Sam Levi', email: 'Sam@x.com' }
const dana = { id: 'f-dana', name: 'Dana', email: null }
const friends = [sam, dana]
const directory = buildDirectory(friends)

function template(over: Partial<EventTemplate> & { title: string }): EventTemplate {
  return {
    id: over.title, user_id: 'u', title_key: titleKey(over.title), score: 1, last_used_at: now.toISOString(),
    last_time: null, last_duration_minutes: null, last_people: [], created_at: now.toISOString(), ...over,
  }
}

describe('learning', () => {
  it('halves a score every half-life, and not at all when it was just used', () => {
    expect(decayedScore(4, now.toISOString(), now)).toBe(4)
    expect(decayedScore(4, daysAgo(HALF_LIFE_DAYS), now)).toBeCloseTo(2)
    expect(decayedScore(4, daysAgo(HALF_LIFE_DAYS * 2), now)).toBeCloseTo(1)
  })

  it('does not boost a score for a last use that is in the future (clock skew)', () => {
    expect(decayedScore(3, new Date(now.getTime() + 3_600_000), now)).toBe(3)
  })

  it('adds one to what the title is worth today when it is used again', () => {
    expect(bumpedScore(null, now)).toBe(1)
    expect(bumpedScore({ score: 4, last_used_at: daysAgo(HALF_LIFE_DAYS) }, now)).toBeCloseTo(3)
    expect(bumpedScore({ score: 2, last_used_at: now.toISOString() }, now)).toBe(3)
  })

  it('makes a title used often now outrank one that was used more, long ago', () => {
    const old = decayedScore(bumpedScore({ score: 10, last_used_at: daysAgo(0) }, now), daysAgo(120), now)
    const recent = decayedScore(3, daysAgo(2), now)
    expect(recent).toBeGreaterThan(old)
  })

  it('treats titles that differ only by case or outer spaces as one', () => {
    expect(titleKey('  Climbing ')).toBe(titleKey('climbing'))
  })
})

describe('buildSuggestions', () => {
  const input = { templates: [], presets: [], events: [], directory, now }

  it('is empty when there is nothing to learn from', () => {
    expect(buildSuggestions(input)).toEqual([])
  })

  it('ranks learned titles by how much they were used lately', () => {
    const result = buildSuggestions({
      ...input,
      templates: [
        template({ title: 'Dinner', score: 2, last_used_at: daysAgo(1) }),
        template({ title: 'Climbing', score: 6, last_used_at: daysAgo(2) }),
        template({ title: 'Old habit', score: 8, last_used_at: daysAgo(200) }),
      ],
    })
    expect(result.map(s => s.title)).toEqual(['Climbing', 'Dinner', 'Old habit'])
  })

  it('offers what was done last time: the time, the length, and who came', () => {
    const [s] = buildSuggestions({
      ...input,
      templates: [template({
        title: 'Climbing', last_time: '18:30:00', last_duration_minutes: 90,
        last_people: [{ friend_id: sam.id, email: 'sam@x.com', name: 'Sam Levi' }, { friend_id: null, email: 'lee@y.com', name: 'Lee' }],
      })],
    })
    expect(s).toMatchObject({ title: 'Climbing', time: '18:30', duration: 90 })
    expect(s.people.map(p => p.key)).toEqual([`f:${sam.id}`, 'e:lee@y.com'])
  })

  it('remembers an all-day title as all-day', () => {
    const [s] = buildSuggestions({ ...input, templates: [template({ title: 'Day off', last_time: null, last_duration_minutes: null })] })
    expect(s).toMatchObject({ time: null, duration: null })
  })

  it('starts from the week planner presets, with their emoji, time, length and people', () => {
    const [s] = buildSuggestions({
      ...input,
      presets: [{ title: 'טיפוס', emoji: '🧗', default_time: '18:00:00', default_duration_minutes: 90, invitees: [{ email: 'sam@x.com', name: 'Sam' }] }],
    })
    expect(s).toMatchObject({ title: 'טיפוס', emoji: '🧗', time: '18:00', duration: 90 })
    // the email is recognised as the friend it belongs to
    expect(s.people.map(p => p.key)).toEqual([`f:${sam.id}`])
  })

  it('lets what the user did last time win over the preset, but keeps the preset emoji', () => {
    const [s] = buildSuggestions({
      ...input,
      presets: [{ title: 'Climbing', emoji: '🧗', default_time: '18:00:00', default_duration_minutes: 90, invitees: [] }],
      templates: [template({ title: 'climbing', last_time: '19:00:00', last_duration_minutes: 120 })],
    })
    expect(s).toMatchObject({ emoji: '🧗', time: '19:00', duration: 120, title: 'climbing' })
  })

  it('merges a title that is both a preset and learned into one entry, worth both', () => {
    const result = buildSuggestions({
      ...input,
      presets: [{ title: 'Climbing', emoji: '🧗', default_time: '18:00:00', default_duration_minutes: 90, invitees: [] }],
      templates: [template({ title: 'Climbing', score: 1 })],
    })
    expect(result).toHaveLength(1)
    expect(result[0].score).toBeCloseTo(2)
  })

  it('picks up titles that keep coming back on the calendar, but not one-offs', () => {
    const event = (title: string, event_date: string, event_time: string | null, end: string | null) =>
      ({ title, event_date, event_time, event_end_date: end ? event_date : null, event_end_time: end })
    const result = buildSuggestions({
      ...input,
      events: [
        event('Yoga', '2026-12-01', '07:00:00', '08:00:00'),
        event('Yoga', '2026-12-08', '07:30:00', '09:00:00'),
        event('Dentist', '2026-12-03', '10:00:00', '10:30:00'),
      ],
    })
    expect(result.map(s => s.title)).toEqual(['Yoga'])
    // time and length come from the latest one
    expect(result[0]).toMatchObject({ time: '07:30', duration: 90 })
  })

  it('shows only the top few', () => {
    const templates = Array.from({ length: 9 }, (_, i) => template({ title: `T${i}`, score: i + 1 }))
    expect(buildSuggestions({ ...input, templates }, 4).map(s => s.title)).toEqual(['T8', 'T7', 'T6', 'T5'])
  })

  it('drops people that no longer exist and have no email', () => {
    const [s] = buildSuggestions({ ...input, templates: [template({ title: 'x', last_people: [{ friend_id: 'gone', email: null, name: 'Ghost' }] })] })
    expect(s.people).toEqual([])
  })
})

describe('quickSuggestions (the event titles the user chose)', () => {
  const chosen = (title: string, position: number, emoji: string | null = null, created_at = '2026-11-01T00:00:00Z') => ({ title, emoji, position, created_at })
  const input = { titles: [], templates: [], presets: [], directory, now }

  it('offers exactly the chosen titles, in the chosen order, and nothing learned', () => {
    const result = quickSuggestions({
      ...input,
      titles: [chosen('Dinner', 1), chosen('Climbing', 0, '🧗')],
      // a hugely used title that was not chosen stays out
      templates: [template({ title: 'Standup', score: 99 })],
      presets: [{ title: 'Yoga', emoji: '🧘', default_time: '07:00:00', default_duration_minutes: 60, invitees: [] }],
    })
    expect(result.map(s => s.title)).toEqual(['Climbing', 'Dinner'])
    expect(result[0]).toMatchObject({ key: 'climbing', emoji: '🧗' })
  })

  it('breaks a tie in position by which was added first', () => {
    const result = quickSuggestions({ ...input, titles: [chosen('B', 0, null, '2026-11-02T00:00:00Z'), chosen('A', 0, null, '2026-11-01T00:00:00Z')] })
    expect(result.map(s => s.title)).toEqual(['A', 'B'])
  })

  it('fills in an unused title as an all-day event with nobody on it', () => {
    const [s] = quickSuggestions({ ...input, titles: [chosen('Date Night', 0)] })
    expect(s).toMatchObject({ time: null, duration: null, people: [] })
  })

  it('fills in how the title was last used, whatever its case', () => {
    const [s] = quickSuggestions({
      ...input,
      titles: [chosen('Date Night', 0, '🍷')],
      templates: [template({ title: 'date night', last_time: '20:00:00', last_duration_minutes: 150, last_people: [{ friend_id: sam.id, email: null, name: 'Sam' }] })],
    })
    expect(s).toMatchObject({ title: 'Date Night', emoji: '🍷', time: '20:00', duration: 150 })
    expect(s.people.map(p => p.key)).toEqual([`f:${sam.id}`])
  })

  it('falls back to the week planner preset of the same name for time and length, but not its emoji', () => {
    const [s] = quickSuggestions({
      ...input,
      titles: [chosen('טיפוס', 0)],
      presets: [{ title: 'טיפוס', emoji: '🧗', default_time: '18:00:00', default_duration_minutes: 90, invitees: [] }],
    })
    expect(s).toMatchObject({ time: '18:00', duration: 90, emoji: null })
  })

  it('is empty when nothing was chosen', () => {
    expect(quickSuggestions({ ...input, templates: [template({ title: 'x' })] })).toEqual([])
  })
})

describe('quickPeople (the people the user chose)', () => {
  const row = (over: Partial<{ friend_id: string | null; email: string | null; name: string | null; position: number; created_at: string }>) =>
    ({ friend_id: null, email: null, name: null, position: 0, created_at: '2026-11-01T00:00:00Z', ...over })

  it('lists the chosen people in the chosen order, following the friend rather than a stored name', () => {
    const people = quickPeople([row({ friend_id: dana.id, position: 1 }), row({ friend_id: sam.id, position: 0 })], directory)
    expect(people.map(p => p.name)).toEqual(['Sam Levi', 'Dana'])
  })

  it('knows a chosen address as the friend who has it', () => {
    expect(quickPeople([row({ email: 'sam@x.com' })], directory)[0]).toMatchObject({ friendId: sam.id })
  })

  it('keeps someone known only by an address, with the name given', () => {
    expect(quickPeople([row({ email: 'lee@y.com', name: 'Lee' })], directory)[0]).toMatchObject({ key: 'e:lee@y.com', name: 'Lee', friendId: null })
  })

  it('leaves out a friend who is gone, and does not show anyone twice', () => {
    const people = quickPeople([row({ friend_id: 'gone' }), row({ friend_id: sam.id, position: 1 }), row({ email: 'sam@x.com', position: 2 })], directory)
    expect(people.map(p => p.key)).toEqual([`f:${sam.id}`])
  })
})

describe('quickPersonRow', () => {
  it('stores a friend by reference only, so the chip follows the friend', () => {
    expect(quickPersonRow(friendPerson(sam))).toEqual({ friend_id: sam.id, email: null, name: null })
  })

  it('stores anyone else by address, with a name only when they have one', () => {
    expect(quickPersonRow(emailPerson('lee@y.com', 'Lee'))).toEqual({ friend_id: null, email: 'lee@y.com', name: 'Lee' })
    expect(quickPersonRow(emailPerson('lee@y.com'))).toEqual({ friend_id: null, email: 'lee@y.com', name: null })
  })

  it('round-trips through the directory', () => {
    for (const person of [friendPerson(sam), emailPerson('lee@y.com', 'Lee'), emailPerson('lee@y.com')]) {
      expect(resolvePerson(directory, quickPersonRow(person))?.key).toBe(person.key)
    }
  })
})

describe('eventMinutes', () => {
  it('is the length of a timed event, and null when it cannot be told', () => {
    expect(eventMinutes({ event_date: '2026-12-01', event_time: '18:00:00', event_end_date: '2026-12-01', event_end_time: '19:30:00' })).toBe(90)
    expect(eventMinutes({ event_date: '2026-12-01', event_time: '23:00:00', event_end_date: '2026-12-02', event_end_time: '01:00:00' })).toBe(120)
    expect(eventMinutes({ event_date: '2026-12-01', event_time: null, event_end_date: null, event_end_time: null })).toBeNull()
    expect(eventMinutes({ event_date: '2026-12-01', event_time: '18:00:00', event_end_date: null, event_end_time: null })).toBeNull()
    expect(eventMinutes({ event_date: '2026-12-01', event_time: '18:00:00', event_end_date: '2026-12-01', event_end_time: '17:00:00' })).toBeNull()
  })
})

describe('people', () => {
  it('knows a friend by their email too, whatever its case', () => {
    expect(resolvePerson(directory, { email: 'SAM@x.com' })).toMatchObject({ friendId: sam.id, name: 'Sam Levi' })
    expect(resolvePerson(directory, { friend_id: dana.id })).toMatchObject({ friendId: dana.id, email: null })
  })

  it('falls back to a bare email, and gives up on nothing to go on', () => {
    expect(resolvePerson(directory, { email: 'lee@y.com', name: 'Lee' })).toEqual({ key: 'e:lee@y.com', name: 'Lee', email: 'lee@y.com', friendId: null })
    expect(resolvePerson(directory, { friend_id: 'gone', email: null })).toBeNull()
    expect(resolvePerson(directory, { email: 'not an email' })).toBeNull()
  })

  it('ranks people by how much the titles they were on are used, friends with no use after', () => {
    const people = rankPeople({
      friends,
      templates: [
        template({ title: 'Climbing', score: 5, last_people: [{ friend_id: null, email: 'lee@y.com', name: 'Lee' }] }),
        template({ title: 'Dinner', score: 1, last_people: [{ friend_id: sam.id, email: 'sam@x.com', name: 'Sam' }] }),
      ],
      presets: [],
      attendees: [],
      now,
    })
    expect(people.map(p => p.name)).toEqual(['Lee', 'Sam Levi', 'Dana'])
  })

  it('counts preset invitees and guests on upcoming events, but never the user', () => {
    const people = rankPeople({
      friends: [],
      templates: [],
      presets: [{ invitees: [{ email: 'a@x.com', name: 'A' }] }],
      attendees: [{ attendees: [
        { name: 'Me', email: 'me@x.com', status: 'accepted', self: true, organizer: true },
        { name: 'B', email: 'b@x.com', status: 'accepted', self: false, organizer: false },
        { name: null, email: 'me@x.com', status: 'accepted', self: false, organizer: false },
      ] }],
      selfEmail: 'ME@x.com',
      now,
    })
    expect(people.map(p => p.email)).toEqual(['a@x.com', 'b@x.com'])
  })

  it('ranks a friend with no use above someone who is only a guest on upcoming events', () => {
    const people = rankPeople({
      friends: [dana],
      templates: [],
      presets: [],
      attendees: [{ attendees: [{ name: 'Colleague', email: 'col@work.com', status: 'accepted', self: false, organizer: false }] }],
      now,
    })
    expect(people.map(p => p.name)).toEqual(['Dana', 'Colleague'])
  })

  it('tells people with the same name apart by their email, but never a friend', () => {
    const names = displayNames([friendPerson(dana), emailPerson('dana@work.com', 'Dana'), emailPerson('amy@z.com', 'Amy')])
    expect(names.get(`f:${dana.id}`)).toBe('Dana')
    expect(names.get('e:dana@work.com')).toBe('Dana (dana@work.com)')
    expect(names.get('e:amy@z.com')).toBe('Amy')
  })

  it('does not list the same person as a friend and as an email', () => {
    const people = rankPeople({
      friends, templates: [template({ title: 'x', last_people: [{ friend_id: null, email: 'sam@x.com', name: 'S' }] })],
      presets: [], attendees: [], now,
    })
    expect(people.filter(p => p.name.startsWith('Sam'))).toHaveLength(1)
  })

  it('searches by the start of a name or email first, then anywhere', () => {
    const all = [friendPerson(sam), friendPerson(dana), emailPerson('amy@z.com'), emailPerson('lee@y.com', 'Samantha')]
    expect(searchPeople(all, 'sam').map(p => p.name)).toEqual(['Sam Levi', 'Samantha'])
    expect(searchPeople(all, 'levi').map(p => p.name)).toEqual(['Sam Levi'])
    expect(searchPeople(all, 'a', [all[0]]).map(p => p.name)).not.toContain('Sam Levi')
    expect(searchPeople(all, '').length).toBe(4)
  })

  it('lists the emails to invite and the friends to link, once each', () => {
    const people = [friendPerson(sam), friendPerson(dana), emailPerson('lee@y.com'), emailPerson('LEE@y.com')]
    expect(inviteEmails(people)).toEqual(['sam@x.com', 'lee@y.com'])
    expect(friendIds(people)).toEqual([sam.id, dana.id])
  })
})

describe('quickTimes', () => {
  it('offers the usual times when nothing has been learned, in the order of the day', () => {
    expect(quickTimes([], now)).toEqual(['09:00', '10:00', '12:00', '15:00', '18:00', '20:00'])
  })

  it('puts the times you use first, then fills up with the usual ones', () => {
    const t = (last_time: string, score: number) => ({ last_time, score, last_used_at: now.toISOString() })
    const times = quickTimes([t('18:30:00', 5), t('18:30:00', 2), t('07:15:00', 3), t('21:00:00', 1), t('06:00:00', 0.1)], now)
    expect(times).toHaveLength(6)
    expect(times).toEqual(expect.arrayContaining(['18:30', '07:15', '21:00']))
    expect(times).toEqual([...times].sort())
    expect(times).not.toContain('06:00')
  })

  it('ignores all-day titles', () => {
    expect(quickTimes([{ last_time: null, score: 9, last_used_at: now.toISOString() }], now)).toEqual(quickTimes([], now))
  })
})

describe('days', () => {
  it('lists today, tomorrow, then the weekdays', () => {
    const days = dayChoices('2026-11-29')
    expect(days.map(d => d.label)).toEqual(['Today', 'Tomorrow', 'Tue 1', 'Wed 2', 'Thu 3', 'Fri 4', 'Sat 5'])
    expect(days[2].date).toBe('2026-12-01')
  })

  it('names a day close by like its chip, and one further away by its date', () => {
    expect(dayLabel('2026-11-30', '2026-11-29')).toBe('Tomorrow')
    expect(dayLabel('2026-12-14', '2026-11-29')).toBe('Mon 14 Dec')
    expect(dayLabel('2027-01-05', '2026-11-29')).toBe('Tue 5 Jan 2027')
  })
})

describe('the draft', () => {
  const draft = { ...emptyDraft('2026-11-30'), title: '  Climbing ', time: '18:00', duration: 90, location: ' Hall ', notes: '  ', people: [friendPerson(sam), emailPerson('lee@y.com', 'Lee')] }

  it('starts as an all-day event today with nothing else', () => {
    expect(emptyDraft('2026-11-29')).toMatchObject({ title: '', date: '2026-11-29', time: null, people: [], reminders: [] })
    expect(canSave(emptyDraft('2026-11-29'))).toBe(false)
  })

  it('takes a suggestion\'s title, time, length and people but keeps the day', () => {
    const next = applySuggestion(emptyDraft('2026-12-03'), { key: 'k', title: 'Climbing', emoji: null, score: 1, time: '18:00', duration: null, people: [friendPerson(dana)] })
    expect(next).toMatchObject({ title: 'Climbing', date: '2026-12-03', time: '18:00', duration: 60 })
    expect(next.people).toHaveLength(1)
  })

  it('describes when it is', () => {
    expect(describeWhen(draft, '2026-11-29')).toBe('Tomorrow · 18:00–19:30')
    expect(describeWhen({ ...draft, time: null }, '2026-11-29')).toBe('Tomorrow · All day')
    expect(describeWhen({ ...draft, time: '23:00', duration: 120 }, '2026-11-29')).toBe('Tomorrow · 23:00–01:00 (+1 day)')
  })

  it('can be saved with a title, and a time that makes sense', () => {
    expect(canSave(draft)).toBe(true)
    expect(canSave({ ...draft, title: '   ' })).toBe(false)
    expect(canSave({ ...draft, title: 'x'.repeat(201) })).toBe(false)
    expect(canSave({ ...draft, time: '25:00' })).toBe(false)
    expect(canSave({ ...draft, duration: 4 })).toBe(false)
    expect(canSave({ ...draft, time: null, duration: 0 })).toBe(true)
  })

  it('makes the events row, with an end that can pass midnight', () => {
    expect(eventRow(draft, 'u1')).toEqual({
      title: 'Climbing', event_date: '2026-11-30', event_time: '18:00', event_end_date: '2026-11-30', event_end_time: '19:30',
      location: 'Hall', notes: null, user_id: 'u1',
    })
    expect(eventRow({ ...draft, time: '23:30', duration: 60 }, 'u1')).toMatchObject({ event_end_date: '2026-12-01', event_end_time: '00:30' })
    expect(eventRow({ ...draft, time: null }, 'u1')).toMatchObject({ event_time: null, event_end_date: null, event_end_time: null })
  })

  it('makes the Google request, inviting everyone who has an email', () => {
    expect(googleEventBody(draft)).toEqual({
      title: 'Climbing', date: '2026-11-30', startTime: '18:00', durationMinutes: 90, attendees: ['sam@x.com', 'lee@y.com'], location: 'Hall',
    })
    expect(googleEventBody({ ...draft, time: null, location: '', notes: 'Bring it' })).toEqual({
      title: 'Climbing', date: '2026-11-30', startTime: null, durationMinutes: null, attendees: ['sam@x.com', 'lee@y.com'], description: 'Bring it',
    })
  })

  it('remembers how the title was used', () => {
    expect(templateRow(draft, 'u1', 2.5, now)).toEqual({
      user_id: 'u1', title: 'Climbing', score: 2.5, last_used_at: now.toISOString(), last_time: '18:00', last_duration_minutes: 90,
      last_people: [storedPerson(friendPerson(sam)), storedPerson(emailPerson('lee@y.com', 'Lee'))],
    })
    expect(templateRow({ ...draft, time: null }, 'u1', 1, now)).toMatchObject({ last_time: null, last_duration_minutes: null })
  })

  it('keeps guests\' replies, adds new guests as waiting, and keeps the owner', () => {
    const existing = [
      { name: 'Me', email: 'me@x.com', status: 'accepted' as const, self: true, organizer: true },
      { name: 'Sam', email: 'sam@x.com', status: 'accepted' as const, self: false, organizer: false },
      { name: 'Gone', email: 'gone@x.com', status: 'declined' as const, self: false, organizer: false },
    ]
    const result = attendeesFor([friendPerson(sam), emailPerson('lee@y.com')], existing)!
    expect(result.map(a => [a.email, a.status])).toEqual([['me@x.com', 'accepted'], ['sam@x.com', 'accepted'], ['lee@y.com', 'needsAction']])
    expect(attendeesFor([friendPerson(dana)], existing)).toBeNull()
    expect(attendeesFor([], null)).toBeNull()
  })
})

describe('draftFromEvent', () => {
  const event = {
    id: 'e1', title: 'Dinner', event_date: '2026-12-02', event_time: '20:00:00', event_end_date: '2026-12-02', event_end_time: '22:00:00',
    location: 'Home', notes: 'Wine', source: 'local',
    attendees: [
      { name: 'Me', email: 'me@x.com', status: 'accepted', self: true, organizer: true },
      { name: 'Sam', email: 'sam@x.com', status: 'accepted', self: false, organizer: false },
      { name: null, email: 'lee@y.com', status: 'needsAction', self: false, organizer: false },
    ],
  } as unknown as CalendarEvent

  it('reads the fields, the length, and everyone on it once', () => {
    const draft = draftFromEvent(event, [sam.id, dana.id], directory)
    expect(draft).toMatchObject({ title: 'Dinner', date: '2026-12-02', time: '20:00', duration: 120, location: 'Home', notes: 'Wine' })
    // Sam is both linked and invited: one person, and the owner is not a guest
    expect(draft.people.map(p => p.key)).toEqual([`f:${sam.id}`, `f:${dana.id}`, 'e:lee@y.com'])
  })

  it('reads an all-day event as one, and falls back to an hour when the length is unknown', () => {
    expect(draftFromEvent({ ...event, event_time: null, event_end_time: null, event_end_date: null }, [], directory)).toMatchObject({ time: null, duration: 60 })
    expect(draftFromEvent({ ...event, event_end_time: null, event_end_date: null }, [], directory)).toMatchObject({ time: '20:00', duration: 60 })
  })
})

describe('minutesUntil', () => {
  it('is the length from a start to an end time, running into the next day when the end is earlier', () => {
    expect(minutesUntil('18:00', '19:30')).toBe(90)
    expect(minutesUntil('23:00', '01:00')).toBe(120)
    expect(minutesUntil('18:00', '18:00')).toBeNull()
  })
})
