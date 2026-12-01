import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, MapPin, Users } from 'lucide-react'
import { startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval, format, isSameMonth, isToday, addMonths, parseISO } from 'date-fns'
import { supabase } from '../../supabase'
import type { CalendarEvent, Friend, EventFriend } from '../../supabase'
import { Button } from '../../components/ui/button'
import { Badge } from '../../components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogBody } from '../../components/ui/dialog'
import { cn, formatTime } from '../../utils'
import { listGoogleAccounts, accountBadge, type GoogleAccount } from '../../lib/googleAccounts'
import { useModules } from '../modules/useModules'
import { withoutGoogleItems } from '../../lib/modules'

const WEEKDAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

export default function MonthCalendar() {
  const [month, setMonth] = useState(() => startOfMonth(new Date()))
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [friends, setFriends] = useState<Friend[]>([])
  const [eventFriends, setEventFriends] = useState<EventFriend[]>([])
  const [accounts, setAccounts] = useState<Map<string, GoogleAccount>>(new Map())
  const [selectedDate, setSelectedDate] = useState<string | null>(null)

  const { featureOn } = useModules()
  const googleOn = featureOn('calendar.googleSync')
  const friendLinksOn = featureOn('calendar.friendLinks')

  useEffect(() => {
    if (googleOn) listGoogleAccounts().then(googleAccounts => setAccounts(new Map(googleAccounts.map(a => [a.id, a]))))
    if (friendLinksOn) {
      supabase.from('friends').select('*').order('name').then(({ data }) => setFriends(data ?? []))
      supabase.from('event_friends').select('*').then(({ data }) => setEventFriends(data ?? []))
    }
  }, [googleOn, friendLinksOn])

  useEffect(() => {
    const start = format(month, 'yyyy-MM-dd')
    const end = format(endOfMonth(month), 'yyyy-MM-dd')
    supabase.from('events').select('*').gte('event_date', start).lte('event_date', end)
      .then(({ data }) => setEvents(withoutGoogleItems(data ?? [], googleOn)))
  }, [month, googleOn])

  function friendsForEvent(eventId: string): Friend[] {
    const ids = new Set(eventFriends.filter(ef => ef.event_id === eventId).map(ef => ef.friend_id))
    return friends.filter(f => ids.has(f.id))
  }

  const eventsByDate = useMemo(() => {
    const map: Record<string, CalendarEvent[]> = {}
    events.forEach(event => {
      map[event.event_date] = [...(map[event.event_date] ?? []), event]
    })
    Object.values(map).forEach(items =>
      items.sort((a, b) => (a.event_time ?? '99:99:99').localeCompare(b.event_time ?? '99:99:99'))
    )
    return map
  }, [events])

  const days = useMemo(() => {
    const gridStart = startOfWeek(startOfMonth(month))
    const gridEnd = endOfWeek(endOfMonth(month))
    return eachDayOfInterval({ start: gridStart, end: gridEnd })
  }, [month])

  const selectedEvents = selectedDate ? eventsByDate[selectedDate] ?? [] : []

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <Button variant="ghost" size="icon" onClick={() => setMonth(m => addMonths(m, -1))}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <h2 className="text-sm font-semibold">{format(month, 'MMMM yyyy')}</h2>
        <Button variant="ghost" size="icon" onClick={() => setMonth(m => addMonths(m, 1))}>
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>

      <div className="grid grid-cols-7 gap-1 mb-1">
        {WEEKDAY_LABELS.map((d, i) => (
          <div key={i} className="text-center text-[11px] font-medium text-muted-foreground py-1">{d}</div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {days.map(day => {
          const dateStr = format(day, 'yyyy-MM-dd')
          const dayEvents = eventsByDate[dateStr] ?? []
          const inMonth = isSameMonth(day, month)
          const isCurrentDay = isToday(day)
          return (
            <button
              key={dateStr}
              onClick={() => setSelectedDate(dateStr)}
              className={cn(
                'aspect-square flex flex-col items-center justify-center gap-1 rounded-xl text-sm transition-colors hover:bg-accent',
                !inMonth && 'text-muted-foreground/40',
              )}
            >
              <span className={cn('flex items-center justify-center h-7 w-7 rounded-full', isCurrentDay && 'bg-primary text-primary-foreground font-semibold')}>
                {format(day, 'd')}
              </span>
              <span className="flex gap-0.5 h-1.5">
                {dayEvents.slice(0, 3).map((e, i) => (
                  <span
                    key={i}
                    className={cn('h-1.5 w-1.5 rounded-full', e.source !== 'google' && 'bg-primary')}
                    style={e.source === 'google' ? { backgroundColor: accountBadge(e.google_account_id, accounts).color } : undefined}
                  />
                ))}
              </span>
            </button>
          )
        })}
      </div>

      <Dialog open={!!selectedDate} onOpenChange={open => !open && setSelectedDate(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{selectedDate && format(parseISO(selectedDate), 'EEEE, MMMM d, yyyy')}</DialogTitle>
          </DialogHeader>
          <DialogBody className="space-y-2">
            {selectedEvents.length === 0 ? (
              <p className="text-sm text-muted-foreground">No events on this day.</p>
            ) : (
              selectedEvents.map(event => (
                <div key={event.id} className="p-3 rounded-xl border border-border bg-card">
                  <div className="flex items-center gap-1.5">
                    <p className="font-medium">{event.title}</p>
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
                  </div>
                  {event.event_time && (
                    <p className="text-xs text-muted-foreground mt-0.5">{formatTime(event.event_time)}</p>
                  )}
                  {event.location && (
                    <p className="flex items-center gap-1 text-sm text-muted-foreground mt-1">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      <span>{event.location}</span>
                    </p>
                  )}
                  {event.notes && <p className="text-sm text-muted-foreground mt-1">{event.notes}</p>}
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
                  {event.source === 'google' && event.html_link && (
                    <a href={event.html_link} target="_blank" rel="noreferrer" className="text-xs text-primary mt-1 inline-block hover:underline">
                      Open in Google Calendar
                    </a>
                  )}
                </div>
              ))
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  )
}
