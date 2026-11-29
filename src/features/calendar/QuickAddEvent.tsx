import { useEffect, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { supabase } from '../../supabase'
import type { CalendarEvent, EventTemplate, Friend, WeekPreset } from '../../supabase'
import { today } from '../../utils'
import { isGoogleConnected } from '../../lib/googleAuth'
import { loadPresets } from '../planner/presets'
import EventFormDialog from './EventFormDialog'
import QuickEventDrawer from './QuickEventDrawer'
import { loadTemplates, type SaveResult } from './eventSync'
import type { EventDraft } from './quickEvent'
import { useEventSuggestions } from './useEventSuggestions'

type Loaded = {
  friends: Friend[]
  events: CalendarEvent[]
  templates: EventTemplate[]
  presets: WeekPreset[]
  googleConnected: boolean
}

// One stable value for before loading finishes, so the suggestions are not rebuilt on every render.
const NOTHING_YET: Loaded = { friends: [], events: [], templates: [], presets: [], googleConnected: true }

// Everything the add-event forms offer. A part that cannot be loaded is simply left out: adding an
// event by typing it must keep working.
async function loadForForms(): Promise<Loaded> {
  const [friends, events, templates, presets, googleConnected] = await Promise.all([
    supabase.from('friends').select('*').order('name').then(r => r.data ?? [], () => []),
    supabase.from('events').select('*').gte('event_date', today()).order('event_date').order('event_time').then(r => r.data ?? [], () => []),
    loadTemplates().catch(() => []),
    loadPresets().catch(() => []),
    isGoogleConnected().catch(() => true),
  ])
  return { friends, events, templates, presets, googleConnected }
}

// "Add an event" for a page that is not the calendar: the quick drawer, and the detailed form behind
// its "More" button. Mount it when it should open (it loads what the drawer offers first, so it shows
// up once ready) and unmount it from `onClose`/`onSaved`.
export default function QuickAddEvent({ user, onClose, onSaved }: {
  user: User
  onClose: () => void
  onSaved: (result: SaveResult) => void
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  // Set once "More" is pressed: the detailed form starting from what the drawer had.
  const [moreFrom, setMoreFrom] = useState<EventDraft | null>(null)

  useEffect(() => {
    let cancelled = false
    loadForForms().then(l => { if (!cancelled) setLoaded(l) })
    return () => { cancelled = true }
  }, [])

  const data = loaded ?? NOTHING_YET
  const { directory, suggestions, people, times } = useEventSuggestions({
    friends: data.friends,
    templates: data.templates,
    presets: data.presets,
    events: data.events,
    selfEmail: user.email,
  })

  if (!loaded) return null

  if (moreFrom) {
    return (
      <EventFormDialog
        userId={user.id}
        today={today()}
        initial={moreFrom}
        linkedFriendIds={[]}
        directory={directory}
        people={people}
        googleConnected={loaded.googleConnected}
        onClose={onClose}
        onSaved={result => onSaved(result)}
      />
    )
  }

  return (
    <QuickEventDrawer
      userId={user.id}
      today={today()}
      suggestions={suggestions}
      people={people}
      times={times}
      googleConnected={loaded.googleConnected}
      onClose={onClose}
      onSaved={result => onSaved(result)}
      onMore={setMoreFrom}
    />
  )
}
