import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Pencil, Trash2, ExternalLink, Link2, MapPin, Users, Check, X, HelpCircle, Clock, CalendarRange, CloudOff } from 'lucide-react'
import { supabase } from '../supabase'
import type { CalendarEvent, CalendarInvite, Friend, EventFriend, EventAttendee, EventTemplate, WeekPreset } from '../supabase'
import type { User } from '@supabase/supabase-js'
import { Button } from '../components/ui/button'
import { Badge } from '../components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs'
import { today, cn } from '../utils'
import { format, parseISO, isToday, isTomorrow } from 'date-fns'
import { refreshGoogleCalendarEvents } from '../features/calendar/googleCalendar'
import { connectGoogle, isGoogleConnected } from '../lib/googleAuth'
import { useModules } from '../features/modules/useModules'
import { withoutGoogleItems } from '../lib/modules'
import { listGoogleAccounts, accountBadge, primaryFirst, type GoogleAccount } from '../lib/googleAccounts'
import MonthCalendar from '../features/calendar/MonthCalendar'
import DaysCalendar from '../features/calendar/DaysCalendar'
import { addDaysStr, HISTORY_DAYS } from '../features/calendar/daysGrid'
import QuickEventDrawer from '../features/calendar/QuickEventDrawer'
import EventFormDialog from '../features/calendar/EventFormDialog'
import { deleteEvent, loadTemplates, respondToInvite, type InviteAnswer, type SaveResult } from '../features/calendar/eventSync'
import { scopeAsk } from '../features/calendar/googleResult'
import InvitesSection from '../features/calendar/InvitesSection'
import { loadQuickLists, NO_QUICK_LISTS, type QuickLists } from '../features/calendar/quickLists'
import { SavedNoticeBar, useSavedNotice } from '../features/calendar/SavedNotice'
import { useEventSuggestions } from '../features/calendar/useEventSuggestions'
import { emptyDraft, eventRow, type EventDraft } from '../features/calendar/quickEvent'
import type { SaveProblem } from '../features/calendar/useEventSave'
import { loadPresets } from '../features/planner/presets'
import { Link } from 'react-router-dom'
import { haptic } from '../lib/haptics'

// Which form is open: the quick drawer, or the detailed one (to edit `event`, or for a new event
// that starts from what the drawer had).
type FormState = { event?: CalendarEvent; initial?: EventDraft; problem?: SaveProblem }

// An event that is shown before it is saved. Keyed by what it came from (the draft, or the invite being
// accepted), which is handed back when that finishes.
type Pending = { key: object; event: CalendarEvent }

export default function Calendar() {
  // What each switched-off feature would have shown is neither loaded nor offered.
  const { ready, featureOn } = useModules()
  const googleOn = featureOn('calendar.googleSync')
  const invitesOn = googleOn && featureOn('calendar.invites')
  const friendLinksOn = featureOn('calendar.friendLinks')
  const templatesOn = featureOn('calendar.templates')
  const plannerOn = featureOn('calendar.planner')
  const [user, setUser] = useState<User | null>(null)
  // From HISTORY_DAYS ago onward: what the Days view shows. The list and the suggestions only want what is coming up.
  const [loadedEvents, setLoadedEvents] = useState<CalendarEvent[]>([])
  // How far back events are loaded: HISTORY_DAYS, or further once the Days view was taken to an earlier month.
  const eventsFromRef = useRef(addDaysStr(today(), -HISTORY_DAYS))
  // Optimistic changes not yet confirmed: events being added or changed, and events being deleted.
  const [pending, setPending] = useState<Pending[]>([])
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set())
  const shownEvents = useMemo(() => {
    const changed = new Map(pending.map(p => [p.event.id, p.event]))
    const loadedIds = new Set(loadedEvents.map(e => e.id))
    return [
      ...loadedEvents.filter(e => !hiddenIds.has(e.id)).map(e => changed.get(e.id) ?? e),
      ...pending.map(p => p.event).filter(e => !loadedIds.has(e.id)),
    ].sort((a, b) => a.event_date.localeCompare(b.event_date) || (a.event_time ?? '').localeCompare(b.event_time ?? ''))
  }, [loadedEvents, pending, hiddenIds])
  const events = useMemo(() => shownEvents.filter(e => e.event_date >= today()), [shownEvents])
  const [invites, setInvites] = useState<CalendarInvite[]>([])
  const [friends, setFriends] = useState<Friend[]>([])
  const [eventFriends, setEventFriends] = useState<EventFriend[]>([])
  const [templates, setTemplates] = useState<EventTemplate[]>([])
  const [presets, setPresets] = useState<WeekPreset[]>([])
  const [quickLists, setQuickLists] = useState<QuickLists>(NO_QUICK_LISTS)
  const [accounts, setAccounts] = useState<Map<string, GoogleAccount>>(new Map())
  const [googleConnected, setGoogleConnected] = useState(true)
  // Where a new event can go, the primary account first.
  const writableAccounts = useMemo(() => primaryFirst([...accounts.values()], user?.email), [accounts, user])
  const [quickOpen, setQuickOpen] = useState(false)
  const [form, setForm] = useState<FormState | null>(null)
  const [loading, setLoading] = useState(true)
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null)
  const [view, setView] = useState('days')

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => setUser(user))
  }, [])

  // The Days view went somewhere earlier than what is loaded: add those events to the ones there are.
  async function loadEventsFrom(from: string) {
    const until = eventsFromRef.current
    if (from >= until) return
    eventsFromRef.current = from
    const { data } = await supabase.from('events').select('*').gte('event_date', from).lt('event_date', until).order('event_date').order('event_time')
    if (!data) { eventsFromRef.current = until; return }
    const earlier = withoutGoogleItems(data, googleOn)
    setLoadedEvents(prev => { const ids = new Set(prev.map(e => e.id)); return [...earlier.filter(e => !ids.has(e.id)), ...prev] })
  }

  async function load() {
    const [eventsRes, friendsRes, eventFriendsRes, connected, googleAccounts, learned, savedPresets, chosen, invitesRes] = await Promise.all([
      supabase.from('events').select('*').gte('event_date', eventsFromRef.current).order('event_date').order('event_time'),
      friendLinksOn ? supabase.from('friends').select('*').order('name') : Promise.resolve({ data: [] as Friend[] }),
      friendLinksOn ? supabase.from('event_friends').select('*') : Promise.resolve({ data: [] as EventFriend[] }),
      googleOn ? isGoogleConnected() : Promise.resolve(false),
      googleOn ? listGoogleAccounts() : Promise.resolve([] as GoogleAccount[]),
      loadTemplates(),
      plannerOn ? loadPresets().catch(() => [] as WeekPreset[]) : Promise.resolve([] as WeekPreset[]),
      templatesOn ? loadQuickLists().catch(() => NO_QUICK_LISTS) : Promise.resolve(NO_QUICK_LISTS),
      // Not loaded while the feature is off. A missing table (migration not applied yet) just means no invites.
      invitesOn
        ? supabase.from('calendar_invites').select('*').is('dismissed_at', null).gte('event_date', today()).order('event_date').order('event_time').then(r => (r.data ?? []) as CalendarInvite[], () => [] as CalendarInvite[])
        : Promise.resolve([] as CalendarInvite[]),
    ])
    setLoadedEvents(withoutGoogleItems(eventsRes.data ?? [], googleOn))
    setFriends(friendsRes.data ?? [])
    setEventFriends(eventFriendsRes.data ?? [])
    setGoogleConnected(connected)
    setAccounts(new Map(googleAccounts.map(a => [a.id, a])))
    setTemplates(learned)
    setPresets(savedPresets)
    setQuickLists(chosen)
    setInvites(invitesRes)
    setLoading(false)
  }

  const ATTENDEE_STATUS = {
    accepted: { icon: Check, label: 'Accepted', className: 'text-green-600 dark:text-green-400' },
    declined: { icon: X, label: 'Declined', className: 'text-red-500' },
    tentative: { icon: HelpCircle, label: 'Maybe', className: 'text-amber-500' },
    needsAction: { icon: Clock, label: 'No response', className: 'text-muted-foreground' },
  } as const

  function hasAttendees(event: CalendarEvent) {
    return (event.attendees?.length ?? 0) > 0
  }

  function sortedAttendees(event: CalendarEvent): EventAttendee[] {
    const order = ['accepted', 'tentative', 'needsAction', 'declined']
    return [...(event.attendees ?? [])].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status))
  }

  function friendsForEvent(eventId: string): Friend[] {
    const ids = new Set(eventFriends.filter(ef => ef.event_id === eventId).map(ef => ef.friend_id))
    return friends.filter(f => ids.has(f.id))
  }

  // Waits for the stored module settings, so what is switched off is never loaded.
  useEffect(() => {
    if (!ready) return
    load().then(() => {
      if (googleOn) refreshGoogleCalendarEvents().then(load)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  // What the add-event forms offer: the events and people the user chose, and the times, learned from past use.
  const { directory, suggestions, shortcuts, people, times } = useEventSuggestions({ friends, templates, presets, events, quickLists, selfEmail: user?.email })

  const { notice, setNotice, showSaved, undo: undoAdd } = useSavedNotice(() => { load() })

  // Pressing Add/Save: the form closes and the event is on the calendar right away; the save carries on
  // behind it. A synced Google event whose Google link is off only changes its friends and reminders,
  // which the calendar doesn't show, so there is nothing to put on screen for it.
  function handleStart(draft: EventDraft, existing?: CalendarEvent) {
    if (user) {
      const linksOnly = existing?.source === 'google' && !(googleConnected && googleOn)
      if (!linksOnly) {
        const row = eventRow(draft, user.id)
        const event: CalendarEvent = existing
          ? { ...existing, ...row }
          : {
            ...row, id: `pending-${crypto.randomUUID()}`, room: null, created_at: new Date().toISOString(), source: 'local',
            google_event_id: null, google_account_id: null, html_link: null, attendees: null,
          }
        setPending(p => [...p, { key: draft, event }])
      }
    }
    setQuickOpen(false)
    setForm(null)
    setNotice(null)
  }

  function handleSaved(result: SaveResult, draft: EventDraft, isNew: boolean) {
    setQuickOpen(false)
    setForm(null)
    showSaved(result, isNew)
    // keep the optimistic copy until the real one is loaded, so it never blinks out in between
    load().finally(() => setPending(p => p.filter(x => x.key !== draft)))
  }

  // The save did not go through: take the event off the calendar and give the form back with what was
  // typed and why, so nothing has to be entered again.
  function handleFailed(problem: SaveProblem, draft: EventDraft, existing?: CalendarEvent) {
    setPending(p => p.filter(x => x.key !== draft))
    setForm({ event: existing, initial: draft, problem })
    load()
  }

  // Accept, maybe or decline: the invite changes on screen at once (an accepted one shows up on the
  // calendar), and Google is told behind it. If Google refuses, everything goes back and says why.
  async function answerInvite(invite: CalendarInvite, answer: InviteAnswer) {
    setNotice(null)
    haptic('selection')
    setInvites(list => answer === 'tentative'
      ? list.map(i => (i.id === invite.id ? { ...i, response_status: 'tentative' } : i))
      : list.filter(i => i.id !== invite.id))
    if (answer === 'accepted') {
      setPending(p => [...p, {
        key: invite,
        event: {
          id: `pending-${invite.id}`, user_id: invite.user_id, title: invite.title, event_date: invite.event_date, event_time: invite.event_time,
          event_end_date: invite.event_end_date, event_end_time: invite.event_end_time, notes: null, location: invite.location, room: null,
          created_at: invite.updated_at, source: 'google', google_event_id: invite.google_event_id, google_account_id: invite.google_account_id,
          html_link: invite.html_link, attendees: invite.attendees?.map(a => (a.self ? { ...a, status: 'accepted' as const } : a)) ?? null,
        },
      }])
    }
    const res = await respondToInvite(invite.id, answer)
    if (!res.ok) {
      haptic('warning')
      setNotice({ tone: 'warning', message: res.message, ...scopeAsk(res.outcome) })
    } else if (answer === 'accepted') {
      // Google's side is done; the sync brings the accepted event in for real.
      await refreshGoogleCalendarEvents().catch(() => {})
    }
    await load()
    setPending(p => p.filter(x => x.key !== invite))
  }

  // Dismiss: hides the invite without answering it (Google is not told). The row stays, marked, so the
  // next sync does not bring it back.
  async function dismissInvite(invite: CalendarInvite) {
    setNotice(null)
    haptic('selection')
    setInvites(list => list.filter(i => i.id !== invite.id))
    const { error } = await supabase.from('calendar_invites').update({ dismissed_at: new Date().toISOString() }).eq('id', invite.id)
    if (error) {
      haptic('warning')
      setNotice({ tone: 'warning', message: 'Could not dismiss the invite. Try again.', needsScope: false })
      await load()
    }
  }

  async function removeEvent(event: CalendarEvent) {
    if (event.google_event_id && googleOn) {
      const guests = (event.attendees ?? []).filter(a => !a.self).length
      const extra = guests > 0 ? ` and its ${guests === 1 ? 'guest' : 'guests'} will be told` : ''
      if (!confirm(`Delete "${event.title}"? It will also be removed from Google Calendar${extra}.`)) return
    }
    // gone from the calendar at once; put back if it could not be deleted
    setHiddenIds(ids => new Set(ids).add(event.id))
    const res = await deleteEvent(event)
    if (!res.ok) setNotice({ tone: 'warning', message: res.message, ...scopeAsk(res.google) })
    await load()
    setHiddenIds(ids => { const next = new Set(ids); next.delete(event.id); return next })
  }

  function groupByDate(allEvents: CalendarEvent[]) {
    const groups: Record<string, CalendarEvent[]> = {}
    allEvents.forEach(e => {
      groups[e.event_date] = [...(groups[e.event_date] ?? []), e]
    })
    Object.values(groups).forEach(items =>
      items.sort((a, b) => (a.event_time ?? '99:99:99').localeCompare(b.event_time ?? '99:99:99'))
    )
    return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b))
  }

  function dateLabel(dateStr: string) {
    const d = parseISO(dateStr)
    if (isToday(d)) return 'Today'
    if (isTomorrow(d)) return 'Tomorrow'
    return format(d, 'EEEE, MMMM d')
  }

  function formatDuration(minutes: number) {
    const h = Math.floor(minutes / 60)
    const m = minutes % 60
    if (h === 0) return `${m}m`
    if (m === 0) return `${h}h`
    return `${h}h ${m}m`
  }

  function eventTimeInfo(event: CalendarEvent) {
    if (!event.event_time) return null
    const start = new Date(`2000-01-01T${event.event_time}`)
    if (!event.event_end_time) return { start: format(start, 'h:mm a'), end: null, duration: null }
    const dayOffset = event.event_end_date && event.event_end_date !== event.event_date ? 1 : 0
    const end = new Date(`2000-01-0${1 + dayOffset}T${event.event_end_time}`)
    const minutes = Math.round((end.getTime() - start.getTime()) / 60_000)
    return {
      start: format(start, 'h:mm a'),
      end: minutes > 0 ? format(end, 'h:mm a') : null,
      duration: minutes > 0 ? formatDuration(minutes) : null,
    }
  }

  return (
    // The days view wants the room for five or seven columns on a desktop; the others read better narrow.
    <div className={cn('p-4 mx-auto', view === 'days' ? 'max-w-5xl' : 'max-w-2xl')}>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">Calendar</h1>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" className="rounded-xl h-11 px-3.5">
            <Link to="/planner">
              <CalendarRange className="h-5 w-5" />
              Plan week
            </Link>
          </Button>
          <Button onClick={() => { setNotice(null); setQuickOpen(true) }} size="icon" className="rounded-xl h-11 w-11" aria-label="New event">
            <Plus className="h-5 w-5" />
          </Button>
        </div>
      </div>

      {notice && <SavedNoticeBar className="mb-4" notice={notice} onUndo={undoAdd} onDismiss={() => setNotice(null)} />}

      {!loading && <InvitesSection invites={invites} onRespond={answerInvite} onDismiss={dismissInvite} />}

      {!loading && googleOn && !googleConnected && (
        <button
          onClick={connectGoogle}
          className="w-full flex items-center justify-center gap-2 mb-6 p-3 rounded-xl border border-dashed border-border text-sm font-medium text-muted-foreground hover:bg-accent transition-colors"
        >
          <Link2 className="h-4 w-4" />
          Connect Google Calendar
        </button>
      )}

      {!loading && googleConnected && (
        <Link
          to="/settings/accounts"
          className="flex items-center gap-1.5 mb-6 px-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <Link2 className="h-3.5 w-3.5" />
          Manage connected Google accounts
        </Link>
      )}

      <Tabs value={view} onValueChange={setView}>
        <TabsList className="mb-6">
          <TabsTrigger value="list">List</TabsTrigger>
          <TabsTrigger value="days">Days</TabsTrigger>
          <TabsTrigger value="month">Month</TabsTrigger>
        </TabsList>

        <TabsContent value="list">
          {loading ? (
            <div className="flex justify-center py-12"><div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>
          ) : events.length === 0 ? (
            <div className="text-center py-16 text-muted-foreground">
              <div className="text-4xl mb-3">📅</div>
              <p className="font-medium">No upcoming events</p>
              <p className="text-sm mt-1">Tap + to add one</p>
            </div>
          ) : (
            <div className="space-y-6">
              {groupByDate(events).map(([date, dateEvents]) => (
                <div key={date}>
                  <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-2 px-1">
                    {dateLabel(date)}
                  </h2>
                  <div className="space-y-2">
                    {dateEvents.map(event => (
                      <div
                        key={event.id}
                        data-testid="event-row"
                        onClick={() => setExpandedEventId(id => id === event.id ? null : event.id)}
                        className="flex items-start gap-3 p-4 bg-card border border-border rounded-xl cursor-pointer"
                      >
                        {event.event_time && (() => {
                          const info = eventTimeInfo(event)!
                          return (
                            <div className="text-xs font-medium text-muted-foreground pt-0.5 w-16 shrink-0">
                              <div>{info.start}</div>
                              {info.end && <div className="text-[10px] font-normal text-muted-foreground/70 mt-0.5">– {info.end}</div>}
                              {info.duration && <div className="text-[10px] font-normal text-muted-foreground/70">{info.duration}</div>}
                            </div>
                          )
                        })()}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p dir="auto" className={cn('font-medium', expandedEventId === event.id ? 'break-words' : 'truncate')}>{event.title}</p>
                            {event.source === 'google' && (() => {
                              const badge = accountBadge(event.google_account_id, accounts)
                              return (
                                <span
                                  className="text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0 inline-flex items-center gap-1 max-w-[9rem]"
                                  style={{ backgroundColor: `${badge.color}1a`, color: badge.color }}
                                  title={badge.email}
                                >
                                  <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: badge.color }} />
                                  <span className="truncate">{accounts.size > 1 ? badge.email.split('@')[0] : 'Google'}</span>
                                </span>
                              )
                            })()}
                            {/* made here but not (or no longer) on Google: editing it and saving tries again */}
                            {googleConnected && event.source === 'local' && !event.google_event_id && (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400" title="This event is only in the app. Edit and save it to add it to Google Calendar.">
                                <CloudOff className="h-3 w-3" />
                                Not on Google
                              </span>
                            )}
                          </div>
                          {event.location && (
                            <p className="flex items-center gap-1 text-sm text-muted-foreground mt-0.5 truncate">
                              <MapPin className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate">{event.location}</span>
                            </p>
                          )}
                          {event.notes && <p className="text-sm text-muted-foreground mt-0.5 truncate">{event.notes}</p>}
                          {friendsForEvent(event.id).length > 0 && (
                            <div className="flex items-center gap-1 flex-wrap mt-1.5">
                              <Users className="h-3 w-3 text-muted-foreground shrink-0" />
                              {friendsForEvent(event.id).map(friend => (
                                <Badge key={friend.id} variant="secondary" className="px-1.5 py-0 text-[10px] font-medium">
                                  {friend.name}
                                </Badge>
                              ))}
                            </div>
                          )}
                          {expandedEventId === event.id && hasAttendees(event) && (
                            <ul className="mt-3 pt-3 border-t border-border space-y-1.5">
                              {sortedAttendees(event).map((a, i) => {
                                const s = ATTENDEE_STATUS[a.status] ?? ATTENDEE_STATUS.needsAction
                                const Icon = s.icon
                                return (
                                  <li key={a.email ?? i} className="flex items-center gap-2 text-sm">
                                    <Icon className={cn('h-4 w-4 shrink-0', s.className)} aria-label={s.label} />
                                    <span className="truncate">{a.name ?? a.email}{a.self && ' (you)'}</span>
                                    {a.organizer && <span className="text-[10px] text-muted-foreground shrink-0">organizer</span>}
                                    <span className="ml-auto text-xs text-muted-foreground shrink-0">{s.label}</span>
                                  </li>
                                )
                              })}
                            </ul>
                          )}
                        </div>
                        <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                          {event.source === 'local' ? (
                            <>
                              <button onClick={() => setForm({ event })} aria-label={`Edit ${event.title}`} className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground">
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button onClick={() => removeEvent(event)} aria-label={`Delete ${event.title}`} className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground hover:text-destructive">
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          ) : (
                            friendLinksOn && (
                              <button onClick={() => setForm({ event })} className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground" title="Link friends" aria-label={`Link friends to ${event.title}`}>
                                <Users className="h-4 w-4" />
                              </button>
                            )
                          )}
                          {event.html_link && (
                            <a href={event.html_link} target="_blank" rel="noreferrer" aria-label="Open in Google Calendar" className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground">
                              <ExternalLink className="h-4 w-4" />
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="days">
          <DaysCalendar
            loading={loading}
            events={shownEvents}
            onNeedEvents={loadEventsFrom}
            accounts={accounts}
            friendsForEvent={friendsForEvent}
            onEdit={event => setForm({ event })}
            onDelete={removeEvent}
            onCreate={({ date, time, duration }) => { setNotice(null); setForm({ initial: { ...emptyDraft(date), time, duration } }) }}
          />
        </TabsContent>

        <TabsContent value="month">
          <MonthCalendar />
        </TabsContent>
      </Tabs>

      {user && quickOpen && (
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
          googleConnected={googleConnected}
          accounts={writableAccounts}
          onClose={() => setQuickOpen(false)}
          onSaved={(result, draft) => handleSaved(result, draft, true)}
          onStart={draft => handleStart(draft)}
          onFailed={(problem, draft) => handleFailed(problem, draft)}
          onMore={draft => { setQuickOpen(false); setForm({ initial: draft }) }}
        />
      )}

      {user && form && (
        <EventFormDialog
          key={`${form.event?.id ?? 'new'}${form.problem ? '-retry' : ''}`}
          userId={user.id}
          today={today()}
          event={form.event}
          initial={form.initial}
          problem={form.problem}
          linkedFriendIds={form.event ? friendsForEvent(form.event.id).map(f => f.id) : []}
          directory={directory}
          shortcuts={shortcuts}
          people={people}
          googleConnected={googleConnected}
          accounts={writableAccounts}
          onClose={() => setForm(null)}
          onSaved={handleSaved}
          onStart={draft => handleStart(draft, form.event)}
          onFailed={(problem, draft) => handleFailed(problem, draft, form.event)}
        />
      )}
    </div>
  )
}
