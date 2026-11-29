import { useEffect, useMemo, useState } from 'react'
import { Plus, Pencil, Trash2, ExternalLink, Link2, MapPin, Users, Check, X, HelpCircle, Clock, CalendarRange, CloudOff } from 'lucide-react'
import { supabase } from '../supabase'
import type { CalendarEvent, Friend, EventFriend, EventAttendee, EventTemplate, WeekPreset } from '../supabase'
import type { User } from '@supabase/supabase-js'
import { Button } from '../components/ui/button'
import { Badge } from '../components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs'
import { today, cn } from '../utils'
import { format, parseISO, isToday, isTomorrow } from 'date-fns'
import { refreshGoogleCalendarEvents } from '../features/calendar/googleCalendar'
import { connectGoogle, isGoogleConnected } from '../lib/googleAuth'
import { listGoogleAccounts, accountBadge, type GoogleAccount } from '../lib/googleAccounts'
import MonthCalendar from '../features/calendar/MonthCalendar'
import QuickEventDrawer from '../features/calendar/QuickEventDrawer'
import EventFormDialog from '../features/calendar/EventFormDialog'
import { deleteEvent, loadTemplates, type SaveResult } from '../features/calendar/eventSync'
import { savedNotice, type SavedNotice } from '../features/calendar/googleResult'
import { buildDirectory, buildSuggestions, quickTimes, rankPeople, type EventDraft } from '../features/calendar/quickEvent'
import { loadPresets } from '../features/planner/presets'
import { Link } from 'react-router-dom'

// What is shown after adding, changing or deleting an event.
type Notice = SavedNotice & { undo?: { id: string; googleEventId: string | null } }

// Which form is open: the quick drawer, or the detailed one (to edit `event`, or for a new event
// that starts from what the drawer had).
type FormState = { event?: CalendarEvent; initial?: EventDraft }

export default function Calendar() {
  const [user, setUser] = useState<User | null>(null)
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [friends, setFriends] = useState<Friend[]>([])
  const [eventFriends, setEventFriends] = useState<EventFriend[]>([])
  const [templates, setTemplates] = useState<EventTemplate[]>([])
  const [presets, setPresets] = useState<WeekPreset[]>([])
  const [accounts, setAccounts] = useState<Map<string, GoogleAccount>>(new Map())
  const [googleConnected, setGoogleConnected] = useState(true)
  const [quickOpen, setQuickOpen] = useState(false)
  const [form, setForm] = useState<FormState | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [loading, setLoading] = useState(true)
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null)

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => setUser(user))
  }, [])

  async function load() {
    const [eventsRes, friendsRes, eventFriendsRes, connected, googleAccounts, learned, savedPresets] = await Promise.all([
      supabase.from('events').select('*').gte('event_date', today()).order('event_date').order('event_time'),
      supabase.from('friends').select('*').order('name'),
      supabase.from('event_friends').select('*'),
      isGoogleConnected(),
      listGoogleAccounts(),
      loadTemplates(),
      loadPresets().catch(() => [] as WeekPreset[]),
    ])
    setEvents(eventsRes.data ?? [])
    setFriends(friendsRes.data ?? [])
    setEventFriends(eventFriendsRes.data ?? [])
    setGoogleConnected(connected)
    setAccounts(new Map(googleAccounts.map(a => [a.id, a])))
    setTemplates(learned)
    setPresets(savedPresets)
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

  useEffect(() => {
    load().then(() => {
      refreshGoogleCalendarEvents().then(load)
    })
  }, [])

  // What the add-event forms offer: the common events, the people, and the times, learned from past use.
  const directory = useMemo(() => buildDirectory(friends), [friends])
  const suggestions = useMemo(
    () => buildSuggestions({ templates, presets, events, directory, now: new Date() }, 20),
    [templates, presets, events, directory],
  )
  const people = useMemo(
    () => rankPeople({ friends, templates, presets, attendees: events, selfEmail: user?.email, now: new Date() }),
    [friends, templates, presets, events, user],
  )
  const times = useMemo(() => quickTimes(templates, new Date()), [templates])

  // A good result goes away by itself; one that needs attention stays until it is dismissed.
  useEffect(() => {
    if (notice?.tone !== 'success') return
    const timer = setTimeout(() => setNotice(null), 8000)
    return () => clearTimeout(timer)
  }, [notice])

  function handleSaved(result: SaveResult, _draft: EventDraft, isNew: boolean) {
    setQuickOpen(false)
    setForm(null)
    const shown = savedNotice(result, isNew)
    setNotice({
      ...shown,
      // Undo is for a clean add. When something needs attention that is the thing to offer, and the
      // trash button is still there.
      undo: isNew && result.id && shown.tone === 'success' ? { id: result.id, googleEventId: result.googleEventId } : undefined,
    })
    load()
  }

  async function undoAdd() {
    if (!notice?.undo) return
    const res = await deleteEvent({ id: notice.undo.id, google_event_id: notice.undo.googleEventId })
    setNotice(res.ok
      ? { tone: 'success', message: 'Event removed', needsScope: false }
      : { tone: 'warning', message: res.message, needsScope: res.google?.kind === 'needs-scope' })
    load()
  }

  async function removeEvent(event: CalendarEvent) {
    if (event.google_event_id) {
      const guests = (event.attendees ?? []).filter(a => !a.self).length
      const extra = guests > 0 ? ` and its ${guests === 1 ? 'guest' : 'guests'} will be told` : ''
      if (!confirm(`Delete "${event.title}"? It will also be removed from Google Calendar${extra}.`)) return
    }
    const res = await deleteEvent(event)
    if (!res.ok) setNotice({ tone: 'warning', message: res.message, needsScope: res.google?.kind === 'needs-scope' })
    load()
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
    <div className="p-4 max-w-2xl mx-auto">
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

      {notice && (
        <div
          role={notice.tone === 'warning' ? 'alert' : 'status'}
          className={cn(
            'mb-4 flex items-start gap-3 rounded-xl border p-3 text-sm',
            notice.tone === 'success' ? 'border-green-500/40 bg-green-500/10' : 'border-amber-500/40 bg-amber-500/10',
          )}
        >
          <div className="min-w-0 flex-1 space-y-2">
            <p className="font-medium">{notice.tone === 'success' && '✓ '}{notice.message}</p>
            {notice.needsScope && (
              <Button size="sm" onClick={() => connectGoogle()}>Allow access</Button>
            )}
          </div>
          {notice.undo && (
            <button onClick={undoAdd} className="shrink-0 rounded-lg px-2 py-1 font-semibold text-primary hover:bg-accent">Undo</button>
          )}
          <button onClick={() => setNotice(null)} aria-label="Dismiss" className="shrink-0 rounded-lg p-1 text-muted-foreground hover:bg-accent">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {!loading && !googleConnected && (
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
          to="/settings"
          className="flex items-center gap-1.5 mb-6 px-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <Link2 className="h-3.5 w-3.5" />
          Manage connected Google accounts
        </Link>
      )}

      <Tabs defaultValue="list">
        <TabsList className="mb-6">
          <TabsTrigger value="list">List</TabsTrigger>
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
                            <button onClick={() => setForm({ event })} className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground" title="Link friends" aria-label={`Link friends to ${event.title}`}>
                              <Users className="h-4 w-4" />
                            </button>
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

        <TabsContent value="month">
          <MonthCalendar />
        </TabsContent>
      </Tabs>

      {user && quickOpen && (
        <QuickEventDrawer
          userId={user.id}
          today={today()}
          suggestions={suggestions}
          people={people}
          times={times}
          googleConnected={googleConnected}
          onClose={() => setQuickOpen(false)}
          onSaved={(result, draft) => handleSaved(result, draft, true)}
          onMore={draft => { setQuickOpen(false); setForm({ initial: draft }) }}
        />
      )}

      {user && form && (
        <EventFormDialog
          key={form.event?.id ?? 'new'}
          userId={user.id}
          today={today()}
          event={form.event}
          initial={form.initial}
          linkedFriendIds={form.event ? friendsForEvent(form.event.id).map(f => f.id) : []}
          directory={directory}
          people={people}
          googleConnected={googleConnected}
          onClose={() => setForm(null)}
          onSaved={handleSaved}
        />
      )}
    </div>
  )
}
