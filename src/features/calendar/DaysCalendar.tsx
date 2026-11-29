import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ExternalLink, MapPin, Pencil, Trash2, Users } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import type { CalendarEvent, Friend } from '../../supabase'
import { Button } from '../../components/ui/button'
import { Badge } from '../../components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogBody } from '../../components/ui/dialog'
import { cn, today } from '../../utils'
import { accountBadge, type GoogleAccount } from '../../lib/googleAccounts'
import { useDaysPan } from './useDaysPan'
import {
  buildDaysModel, clampIndex, dateRange, dayCount, daysShownOr, hourLabel, initialTopMinutes, rangeLabel, visualEnd, whenLabel,
  DAYS_SHOWN_OPTIONS, HOUR_PX, MINUTES_PER_DAY, type DaysDevice, type PlacedSegment,
} from './daysGrid'

// A calendar like Notion Calendar's: day columns side by side that scroll sideways, an hour grid
// down each that scrolls up and down. It reads the events the page already loaded (today onward),
// so it is always in step with the list and with whatever was just saved.

const GUTTER_PX = 44 // the hour labels down the left
const DESKTOP_QUERY = '(min-width: 768px)' // Tailwind's md: where the app switches to the sidebar layout
const MIN_DAYS = 90 // how far ahead there are columns (Google events are only kept ~90 days ahead)
const MAX_DAYS = 366
const MIN_FRAME_PX = 320
const ALL_DAY_COLLAPSED_COUNT = 2 // all-day events shown per day until the row is expanded
const ALL_DAY_ROW_PX = 20
const SETTLE_MS = 150 // how long after the last scroll the all-day row resizes to the days in view

type Props = {
  loading: boolean
  events: CalendarEvent[]
  accounts: Map<string, GoogleAccount>
  friendsForEvent: (eventId: string) => Friend[]
  onEdit: (event: CalendarEvent) => void
  onDelete: (event: CalendarEvent) => void
}

export default function DaysCalendar({ loading, events, accounts, friendsForEvent, onEdit, onDelete }: Props) {
  const [selected, setSelected] = useState<CalendarEvent | null>(null)

  if (loading) {
    return <div className="flex justify-center py-12"><div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>
  }

  return (
    <>
      <DaysGrid events={events} accounts={accounts} onSelect={setSelected} />
      <EventDetails
        event={selected}
        accounts={accounts}
        friends={selected ? friendsForEvent(selected.id) : []}
        onClose={() => setSelected(null)}
        onEdit={event => { setSelected(null); onEdit(event) }}
        onDelete={event => { setSelected(null); onDelete(event) }}
      />
    </>
  )
}

// Phone or desktop, by the same breakpoint the app's layout uses.
function useDevice(): DaysDevice {
  const [desktop, setDesktop] = useState(() => window.matchMedia(DESKTOP_QUERY).matches)
  useEffect(() => {
    const query = window.matchMedia(DESKTOP_QUERY)
    const onChange = () => setDesktop(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return desktop ? 'desktop' : 'mobile'
}

// The number of days to show at a time is remembered per device kind, since the choices differ.
const daysShownKey = (device: DaysDevice) => `calendar-days-shown-${device}`

function readDaysShown(device: DaysDevice): number {
  try { return daysShownOr(Number(localStorage.getItem(daysShownKey(device))), device) } catch { return daysShownOr(null, device) }
}

function useDaysShown(device: DaysDevice): [number, (days: number) => void] {
  const [chosen, setChosen] = useState({ mobile: readDaysShown('mobile'), desktop: readDaysShown('desktop') })
  function choose(days: number) {
    setChosen(c => ({ ...c, [device]: days }))
    try { localStorage.setItem(daysShownKey(device), String(days)) } catch { /* storage unavailable: it just isn't remembered */ }
  }
  return [chosen[device], choose]
}

// How an event is coloured: the account it came from, or the app's blue for events made here. The
// tint sits on top of the page background (rather than being see-through) so the hour lines don't
// show through the block.
function eventStyle(event: CalendarEvent, accounts: Map<string, GoogleAccount>): CSSProperties {
  const tinted = (tint: string, edge: string): CSSProperties => ({
    backgroundColor: 'hsl(var(--background))',
    backgroundImage: `linear-gradient(${tint}, ${tint})`,
    borderColor: edge,
  })
  if (event.source === 'google') {
    const { color } = accountBadge(event.google_account_id, accounts)
    return tinted(`${color}33`, color)
  }
  return tinted('hsl(var(--primary) / 0.2)', 'hsl(var(--primary))')
}

// The space the grid has: everything from where it starts down to the bottom nav. It scrolls inside
// that box (rather than the page scrolling) so the day names and hour labels can stay in view.
function fitHeight(frame: HTMLElement): number {
  const scroller = frame.closest('main')
  const bottom = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight
  const top = frame.getBoundingClientRect().top
  const tabBar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tabbar-height')) || 0
  return Math.max(MIN_FRAME_PX, Math.floor(bottom - tabBar - top - 8))
}

function DaysGrid({ events, accounts, onSelect }: { events: CalendarEvent[]; accounts: Map<string, GoogleAccount>; onSelect: (event: CalendarEvent) => void }) {
  const frameRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const didOpenAtRef = useRef(false)
  const [width, setWidth] = useState(0)
  const [height, setHeight] = useState(480)
  const settleTimerRef = useRef<number>()
  const [firstIndex, setFirstIndex] = useState(0)
  // Like firstIndex, but only once scrolling has stopped: it decides how tall the all-day row is.
  const [settledIndex, setSettledIndex] = useState(0)
  const [allDayOpen, setAllDayOpen] = useState(false)
  const firstIndexRef = useRef(0)
  const device = useDevice()
  const [visible, setDaysShown] = useDaysShown(device)

  const start = today()
  const count = useMemo(() => dayCount(start, events, MIN_DAYS, MAX_DAYS), [start, events])
  const dates = useMemo(() => dateRange(start, count), [start, count])
  const model = useMemo(() => buildDaysModel(events, dates), [events, dates])

  // The chosen number of days split the width exactly.
  const columnPx = width > 0 ? (width - GUTTER_PX) / visible : 0
  const pan = useDaysPan(scrollRef, { columnPx, count, visible })

  // The frame's height depends on what is above it (which changes as the page loads), so it is
  // re-measured after every render as well as when the window changes. Setting the same value is a no-op.
  useLayoutEffect(() => {
    const frame = frameRef.current
    if (frame) setHeight(fitHeight(frame))
  })
  useEffect(() => {
    const frame = frameRef.current
    if (!frame) return
    const onResize = () => { setWidth(frame.clientWidth); setHeight(fitHeight(frame)) }
    onResize()
    const observer = new ResizeObserver(onResize)
    observer.observe(frame)
    window.addEventListener('resize', onResize)
    return () => { observer.disconnect(); window.removeEventListener('resize', onResize) }
  }, [])

  // Open on the part of the day that has something in it, not on the small hours.
  useLayoutEffect(() => {
    const scroller = scrollRef.current
    if (!scroller || didOpenAtRef.current || width === 0) return
    didOpenAtRef.current = true
    scroller.scrollTop = (initialTopMinutes(model, dates.slice(0, visible)) / 60) * HOUR_PX
  }, [width, model, dates, visible])

  // Fewer or more days across (or a resized window) changes how wide a day is: stay on the same first day.
  useLayoutEffect(() => {
    const scroller = scrollRef.current
    if (scroller && columnPx > 0) scroller.scrollLeft = firstIndexRef.current * columnPx
  }, [columnPx])

  useEffect(() => () => window.clearTimeout(settleTimerRef.current), [])

  function onScroll() {
    const scroller = scrollRef.current
    if (!scroller || columnPx <= 0) return
    // Clamped: bouncing past either end reports positions outside the days (the left one negative).
    const index = clampIndex(scroller.scrollLeft / columnPx, count, visible)
    firstIndexRef.current = index
    setFirstIndex(index)
    window.clearTimeout(settleTimerRef.current)
    settleTimerRef.current = window.setTimeout(() => setSettledIndex(index), SETTLE_MS)
  }

  const scrollToDay = pan.goToIndex

  // The all-day row is only as tall as the days in view need (the columns snap, so the days in view
  // are whole), so a stretch of days with nothing all-day doesn't leave a gap under the day names.
  const allDayCount = (date: string) => model.allDay.get(date)?.length ?? 0
  const inView = dates.slice(settledIndex, settledIndex + visible)
  const allDayRows = Math.max(0, ...inView.map(date => {
    const n = allDayCount(date)
    return allDayOpen ? n : Math.min(n, ALL_DAY_COLLAPSED_COUNT) + (n > ALL_DAY_COLLAPSED_COUNT ? 1 : 0)
  }))
  const canToggleAllDay = allDayOpen || inView.some(date => allDayCount(date) > ALL_DAY_COLLAPSED_COUNT)
  const contentWidth = GUTTER_PX + count * columnPx
  const firstDay = parseISO(dates[clampIndex(firstIndex, count, 1)])

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-2 px-1">
        <div className="flex min-w-0 items-center gap-1">
          <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label="Earlier days" disabled={firstIndex <= 0} onClick={() => scrollToDay(firstIndex - visible)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          {/* "Nov 2026" on a narrow phone, where the full name would push the buttons off the row */}
          <h2 className="min-w-[4.25rem] truncate text-center text-sm font-semibold min-[400px]:min-w-[7.5rem]" data-testid="days-month">
            <span className="min-[400px]:hidden">{format(firstDay, 'MMM yyyy')}</span>
            <span className="hidden min-[400px]:inline">{format(firstDay, 'MMMM yyyy')}</span>
          </h2>
          <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label="Later days" disabled={firstIndex + visible >= count} onClick={() => scrollToDay(firstIndex + visible)}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div role="radiogroup" aria-label="Days shown at a time" className="inline-flex items-center rounded-lg bg-muted p-0.5 text-muted-foreground">
            {DAYS_SHOWN_OPTIONS[device].map(days => (
              <button
                key={days}
                role="radio"
                aria-checked={days === visible}
                aria-label={`${days} days`}
                title={`${days} days`}
                onClick={() => setDaysShown(days)}
                className={cn(
                  'h-7 min-w-8 rounded-md px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  days === visible && 'bg-background text-foreground shadow-sm dark:bg-white/10',
                )}
              >
                {days}d
              </button>
            ))}
          </div>
          <Button variant="outline" size="sm" disabled={firstIndex === 0} onClick={() => scrollToDay(0)}>Today</Button>
        </div>
      </div>

      {/* Full width: the days run to the screen's edges as in Notion Calendar. */}
      <div ref={frameRef} className="-mx-4 border-y border-border" style={{ height }}>
        {width > 0 && (
          <div
            ref={scrollRef}
            onScroll={onScroll}
            {...pan.handlers}
            data-testid="days-scroll"
            // touch-pan-y: a swipe scrolls up and down natively, never diagonally; sideways is done in useDaysPan
            className="h-full overflow-auto overscroll-contain snap-x snap-mandatory scroll-pl-[44px] touch-pan-y touch-pinch-zoom bg-background"
          >
            <div style={{ width: contentWidth }}>
              {/* Day names, with the all-day events under them; stays at the top while the hours scroll. */}
              <div className="sticky top-0 z-20 flex bg-background border-b border-border">
                <div className="sticky left-0 z-30 shrink-0 bg-background flex items-start justify-center pt-1" style={{ width: GUTTER_PX }}>
                  {canToggleAllDay && (
                    <button
                      onClick={() => setAllDayOpen(open => !open)}
                      aria-label={allDayOpen ? 'Show fewer all-day events' : 'Show all all-day events'}
                      className="p-1 rounded-md text-muted-foreground hover:bg-accent"
                    >
                      {allDayOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </button>
                  )}
                </div>
                {dates.map(date => {
                  const day = parseISO(date)
                  const allDay = model.allDay.get(date) ?? []
                  const shown = allDayOpen ? allDay : allDay.slice(0, ALL_DAY_COLLAPSED_COUNT)
                  const isCurrent = date === start
                  return (
                    <div key={date} data-testid="days-header" data-date={date} className="shrink-0 border-l border-border px-1 pb-1" style={{ width: columnPx }}>
                      <div className="flex items-center gap-1.5 py-1 pl-0.5">
                        <span className="text-[11px] font-medium uppercase text-muted-foreground">{format(day, 'EEE')}</span>
                        <span className={cn('flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-sm font-semibold', isCurrent && 'bg-primary text-primary-foreground')}>
                          {day.getDate()}
                        </span>
                        {day.getDate() === 1 && <span className="text-[11px] text-muted-foreground">{format(day, 'MMM')}</span>}
                      </div>
                      <div className="space-y-0.5 overflow-hidden transition-[height] duration-150" style={{ height: allDayRows > 0 ? allDayRows * ALL_DAY_ROW_PX - 2 : 0 }}>
                        {shown.map(event => (
                          <button
                            key={event.id}
                            onClick={() => onSelect(event)}
                            data-testid="days-all-day"
                            aria-label={`${event.title}, all day`}
                            className="block w-full truncate rounded border-l-[3px] px-1.5 py-px text-start text-[11px] font-medium leading-4"
                            style={eventStyle(event, accounts)}
                            dir="auto"
                          >
                            {event.title}
                          </button>
                        ))}
                        {!allDayOpen && allDay.length > shown.length && (
                          <button onClick={() => setAllDayOpen(true)} className="block w-full rounded px-1.5 py-px text-start text-[11px] leading-4 text-muted-foreground hover:bg-accent">
                            +{allDay.length - shown.length} more
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* The hours. */}
              <div className="relative flex" style={{ height: 24 * HOUR_PX }}>
                <div className="pointer-events-none absolute inset-y-0 right-0" style={{ left: GUTTER_PX }}>
                  {Array.from({ length: 24 }, (_, hour) => (
                    <div key={hour} className="absolute inset-x-0 border-t border-border/60" style={{ top: hour * HOUR_PX }} />
                  ))}
                </div>
                <div className="sticky left-0 z-10 shrink-0 bg-background" style={{ width: GUTTER_PX }}>
                  {Array.from({ length: 23 }, (_, i) => i + 1).map(hour => (
                    <span key={hour} className="absolute right-1.5 -translate-y-1/2 text-[10px] text-muted-foreground" style={{ top: hour * HOUR_PX }}>
                      {hourLabel(hour)}
                    </span>
                  ))}
                </div>
                {dates.map(date => (
                  <div key={date} data-testid="days-column" data-date={date} className="relative shrink-0 snap-start border-l border-border" style={{ width: columnPx }}>
                    {(model.timed.get(date) ?? []).map(segment => (
                      <TimedBlock key={segment.event.id} segment={segment} accounts={accounts} onSelect={onSelect} />
                    ))}
                    {date === start && <NowLine />}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function TimedBlock({ segment, accounts, onSelect }: { segment: PlacedSegment; accounts: Map<string, GoogleAccount>; onSelect: (event: CalendarEvent) => void }) {
  const { event, startMin, endMin, lane, lanes } = segment
  const top = (startMin / 60) * HOUR_PX
  const blockHeight = ((visualEnd(segment) - startMin) / 60) * HOUR_PX - 1
  const time = rangeLabel(startMin, endMin)
  return (
    <button
      onClick={() => onSelect(event)}
      data-testid="days-event"
      aria-label={`${event.title}, ${time}`}
      className="absolute overflow-hidden rounded-md border-l-[3px] px-1.5 py-0.5 text-start text-xs leading-snug transition-[filter] hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={{
        ...eventStyle(event, accounts),
        top,
        height: blockHeight,
        left: `calc(${(lane / lanes) * 100}% + 1px)`,
        width: `calc(${100 / lanes}% - 2px)`,
      }}
    >
      <span dir="auto" className={cn('block font-medium', blockHeight >= 84 ? 'line-clamp-2' : 'truncate')}>{event.title}</span>
      {blockHeight >= 46 && <span className="block truncate text-[11px] opacity-70">{time}</span>}
      {blockHeight >= 84 && event.location && <span dir="auto" className="block truncate text-[11px] opacity-70">{event.location}</span>}
    </button>
  )
}

// The current time in today's column. Keeps its own clock so the grid doesn't redraw every minute.
function NowLine() {
  const [minutes, setMinutes] = useState(nowMinutes)
  useEffect(() => {
    const timer = setInterval(() => setMinutes(nowMinutes()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return (
    <div data-testid="days-now" className="pointer-events-none absolute inset-x-0 z-[5] flex items-center" style={{ top: (minutes / 60) * HOUR_PX }}>
      <span className="-ml-1 h-2 w-2 shrink-0 rounded-full bg-red-500" />
      <span className="h-px flex-1 bg-red-500" />
    </div>
  )
}

function nowMinutes(): number {
  const now = new Date()
  return Math.min(MINUTES_PER_DAY, now.getHours() * 60 + now.getMinutes())
}

function EventDetails({ event, accounts, friends, onClose, onEdit, onDelete }: {
  event: CalendarEvent | null
  accounts: Map<string, GoogleAccount>
  friends: Friend[]
  onClose: () => void
  onEdit: (event: CalendarEvent) => void
  onDelete: (event: CalendarEvent) => void
}) {
  return (
    <Dialog open={!!event} onOpenChange={open => !open && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        // relative: so the close button sits in this card's corner, not the screen's
        className="relative"
      >
        {event && (
          <>
            <DialogHeader>
              <DialogTitle dir="auto" className="pr-8 break-words">{event.title}</DialogTitle>
            </DialogHeader>
            <DialogBody className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <span>{whenLabel(event)}</span>
                {event.source === 'google' && (() => {
                  const badge = accountBadge(event.google_account_id, accounts)
                  return (
                    <span
                      className="inline-flex max-w-[12rem] shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                      style={{ backgroundColor: `${badge.color}1a`, color: badge.color }}
                      title={badge.email}
                    >
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: badge.color }} />
                      <span className="truncate">{accounts.size > 1 ? badge.email.split('@')[0] : 'Google'}</span>
                    </span>
                  )
                })()}
              </div>
              {event.location && (
                <p className="flex items-start gap-1.5 text-sm">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span dir="auto" className="break-words">{event.location}</span>
                </p>
              )}
              {event.notes && <p dir="auto" className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{event.notes}</p>}
              {friends.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  <Users className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  {friends.map(friend => (
                    <Badge key={friend.id} variant="secondary" className="px-1.5 py-0 text-[10px] font-medium">{friend.name}</Badge>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {event.source === 'local' ? (
                  <>
                    <Button variant="outline" size="sm" onClick={() => onEdit(event)}><Pencil className="h-3.5 w-3.5" />Edit</Button>
                    <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={() => onDelete(event)}><Trash2 className="h-3.5 w-3.5" />Delete</Button>
                  </>
                ) : (
                  <Button variant="outline" size="sm" onClick={() => onEdit(event)}><Users className="h-3.5 w-3.5" />Link friends</Button>
                )}
                {event.html_link && (
                  <Button asChild variant="ghost" size="sm">
                    <a href={event.html_link} target="_blank" rel="noreferrer"><ExternalLink className="h-3.5 w-3.5" />Open in Google Calendar</a>
                  </Button>
                )}
              </div>
            </DialogBody>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
