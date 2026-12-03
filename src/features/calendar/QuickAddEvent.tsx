import { useEffect, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { supabase } from '../../supabase'
import type { CalendarEvent, EventTemplate, Friend, WeekPreset } from '../../supabase'
import { today } from '../../utils'
import { isGoogleConnected } from '../../lib/googleAuth'
import { listGoogleAccounts, primaryFirst, type GoogleAccount } from '../../lib/googleAccounts'
import { loadPresets } from '../planner/presets'
import EventFormDialog from './EventFormDialog'
import QuickEventDrawer from './QuickEventDrawer'
import { loadTemplates, type SaveResult } from './eventSync'
import { loadQuickLists, NO_QUICK_LISTS, type QuickLists } from './quickLists'
import type { EventDraft } from './quickEvent'
import { useEventSuggestions } from './useEventSuggestions'
import { featureOn } from '../modules/moduleStore'
import { withoutGoogleItems } from '../../lib/modules'

type Loaded = {
  friends: Friend[]
  events: CalendarEvent[]
  templates: EventTemplate[]
  presets: WeekPreset[]
  quickLists: QuickLists
  googleConnected: boolean
  accounts: GoogleAccount[]
}

// One stable value for before loading finishes, so the suggestions are not rebuilt on every render.
const NOTHING_YET: Loaded = { friends: [], events: [], templates: [], presets: [], quickLists: NO_QUICK_LISTS, googleConnected: true, accounts: [] }

// Everything the add-event forms offer. A part that cannot be loaded is simply left out: adding an
// event by typing it must keep working.
async function loadForForms(loginEmail: string | undefined): Promise<Loaded> {
  // What a switched-off feature would offer isn't loaded.
  const googleOn = featureOn('calendar.googleSync')
  const [friends, events, templates, presets, quickLists, googleConnected, accounts] = await Promise.all([
    featureOn('calendar.friendLinks') ? supabase.from('friends').select('*').order('name').then(r => r.data ?? [], () => []) : Promise.resolve([]),
    supabase.from('events').select('*').gte('event_date', today()).order('event_date').order('event_time').then(r => withoutGoogleItems(r.data ?? [], googleOn), () => []),
    loadTemplates().catch(() => []),
    featureOn('calendar.planner') ? loadPresets().catch(() => []) : Promise.resolve([]),
    featureOn('calendar.templates') ? loadQuickLists().catch(() => NO_QUICK_LISTS) : Promise.resolve(NO_QUICK_LISTS),
    googleOn ? isGoogleConnected().catch(() => true) : Promise.resolve(false),
    googleOn ? listGoogleAccounts().catch(() => [] as GoogleAccount[]) : Promise.resolve([] as GoogleAccount[]),
  ])
  return { friends, events, templates, presets, quickLists, googleConnected, accounts: primaryFirst(accounts, loginEmail) }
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
  // What the user chose to have as chips: changed from the drawer, so kept here, not just as loaded.
  const [quickLists, setQuickLists] = useState<QuickLists>(NO_QUICK_LISTS)

  useEffect(() => {
    let cancelled = false
    loadForForms(user.email).then(l => { if (!cancelled) { setLoaded(l); setQuickLists(l.quickLists) } })
    return () => { cancelled = true }
  }, [])

  const data = loaded ?? NOTHING_YET
  const { directory, suggestions, shortcuts, people, times } = useEventSuggestions({
    friends: data.friends,
    templates: data.templates,
    presets: data.presets,
    events: data.events,
    quickLists,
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
        shortcuts={shortcuts}
        people={people}
        googleConnected={loaded.googleConnected}
        accounts={loaded.accounts}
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
      shortcuts={shortcuts}
      people={people}
      quickLists={quickLists}
      onQuickListsChange={setQuickLists}
      directory={directory}
      times={times}
      googleConnected={loaded.googleConnected}
      accounts={loaded.accounts}
      onClose={onClose}
      onSaved={result => onSaved(result)}
      onMore={setMoreFrom}
    />
  )
}
