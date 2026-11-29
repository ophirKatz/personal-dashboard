import { useMemo } from 'react'
import type { CalendarEvent, EventTemplate, Friend, WeekPreset } from '../../supabase'
import { buildDirectory, quickPeople, quickSuggestions, quickTimes, rankPeople } from './quickEvent'
import type { QuickLists } from './quickLists'

type Input = {
  friends: Friend[]
  templates: EventTemplate[]
  presets: WeekPreset[]
  // Upcoming events: guests on them are people the search can find.
  events: CalendarEvent[]
  // The event titles and people the user chose to have as chips.
  quickLists: QuickLists
  selfEmail?: string | null
}

// What the add-event forms offer. The event titles and the "With" chips are the user's own choices
// (`suggestions`, `shortcuts`); `people` is everyone who can be found by searching, and `times` the
// start times, which are learned from past use. Shared by every place that can add an event.
export function useEventSuggestions({ friends, templates, presets, events, quickLists, selfEmail }: Input) {
  const directory = useMemo(() => buildDirectory(friends), [friends])
  const suggestions = useMemo(
    () => quickSuggestions({ titles: quickLists.titles, templates, presets, directory, now: new Date() }),
    [quickLists.titles, templates, presets, directory],
  )
  const shortcuts = useMemo(() => quickPeople(quickLists.people, directory), [quickLists.people, directory])
  const people = useMemo(
    () => rankPeople({ friends, templates, presets, attendees: events, selfEmail, now: new Date() }),
    [friends, templates, presets, events, selfEmail],
  )
  const times = useMemo(() => quickTimes(templates, new Date()), [templates])
  return { directory, suggestions, shortcuts, people, times }
}
