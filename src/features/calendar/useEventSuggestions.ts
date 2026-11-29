import { useMemo } from 'react'
import type { CalendarEvent, EventTemplate, Friend, WeekPreset } from '../../supabase'
import { buildDirectory, buildSuggestions, quickTimes, rankPeople } from './quickEvent'

type Input = {
  friends: Friend[]
  templates: EventTemplate[]
  presets: WeekPreset[]
  // Upcoming events: titles that keep coming back are common ones, and guests on them are known people.
  events: CalendarEvent[]
  selfEmail?: string | null
}

// What the add-event forms offer (the common events, the people, and the times), learned from past use.
// Shared by every place that can add an event.
export function useEventSuggestions({ friends, templates, presets, events, selfEmail }: Input) {
  const directory = useMemo(() => buildDirectory(friends), [friends])
  const suggestions = useMemo(
    () => buildSuggestions({ templates, presets, events, directory, now: new Date() }, 20),
    [templates, presets, events, directory],
  )
  const people = useMemo(
    () => rankPeople({ friends, templates, presets, attendees: events, selfEmail, now: new Date() }),
    [friends, templates, presets, events, selfEmail],
  )
  const times = useMemo(() => quickTimes(templates, new Date()), [templates])
  return { directory, suggestions, people, times }
}
