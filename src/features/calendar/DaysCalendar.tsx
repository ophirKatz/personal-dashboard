import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ChevronUp, MapPin, Pencil, Plus, Trash2, UserPlus, Users, X } from 'lucide-react'
import { addMonths, format, parseISO } from 'date-fns'
import type { CalendarEvent, Friend } from '../../supabase'
import { Button } from '../../components/ui/button'
import { Badge } from '../../components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogBody } from '../../components/ui/dialog'
import { cn, today } from '../../utils'
import { accountBadge, type GoogleAccount } from '../../lib/googleAccounts'
import { useModules } from '../modules/useModules'
import { useDaysPan } from './useDaysPan'
import {
  addDaysStr, buildDaysModel, clampIndex, dateRange, dayCount, dayIndex, daysShownOr, hourLabel, initialTopMinutes, moveSelection, newSelection,
  rangeLabel, resizeSelection, selectionDraft, visualEnd, whenLabel,
  DAYS_SHOWN_OPTIONS, HISTORY_DAYS, HOUR_PX, MINUTES_PER_DAY, type DaysDevice, type PlacedSegment, type TimeSelection,
} from './daysGrid'

// A calendar like Notion Calendar's: day columns side by side that move sideways, an hour grid down
// each that scrolls up and down. It shows the events the page loaded (HISTORY_DAYS back, and ahead),
// so it is always in step with the list and with whatever was just saved. How the days move is in
// useDaysPan.

const GUTTER_PX = 44 // the hour labels down the left
const DESKTOP_QUERY = '(min-width: 768px)' // Tailwind's md: where the app switches to the sidebar layout
const MIN_DAYS = 90 // how far ahead there are columns (Google events are only kept ~90 days ahead)
const MAX_DAYS = 366
const HEADER_BASE_PX = 37 // the day names, without any all-day events
const NO_EVENTS: CalendarEvent[] = []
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
  // Make a new event in a time frame picked on the grid.
  onCreate: (frame: { date: string; time: string; duration: number }) => void
  // The grid is about to show days from this date on: events from then should be loaded.
  onNeedEvents: (from: string) => void
}

export default function DaysCalendar({ loading, events, accounts, friendsForEvent, onEdit, onDelete, onCreate, onNeedEvents }: Props) {
  const [selected, setSelected] = useState<CalendarEvent | null>(null)

  if (loading) {
    return <div className="flex justify-center py-12"><div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>
  }

  return (
    <>
      <DaysGrid events={events} accounts={accounts} onSelect={setSelected} onCreate={onCreate} onNeedEvents={onNeedEvents} />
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

function DaysGrid({ events, accounts, onSelect, onCreate, onNeedEvents }: { events: CalendarEvent[]; accounts: Map<string, GoogleAccount>; onSelect: (event: CalendarEvent) => void; onCreate: Props['onCreate']; onNeedEvents: Props['onNeedEvents'] }) {
  const frameRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const headerTrackRef = useRef<HTMLDivElement>(null)
  const bodyTrackRef = useRef<HTMLDivElement>(null)
  const didOpenAtRef = useRef(false)
  const [width, setWidth] = useState(0)
  const [height, setHeight] = useState(480)
  const settleTimerRef = useRef<number>()
  const todayStr = today()
  // The days run from HISTORY_DAYS before today; today is where it opens.
  const [firstIndex, setFirstIndex] = useState(HISTORY_DAYS)
  // Like firstIndex, but only once the days have stopped moving: it decides how tall the all-day row is.
  const [settledIndex, setSettledIndex] = useState(HISTORY_DAYS)
  const [allDayOpen, setAllDayOpen] = useState(false)
  const firstIndexRef = useRef(HISTORY_DAYS)
  const device = useDevice()
  const [visible, setDaysShown] = useDaysShown(device)
  // The time frame picked on the grid, and whether a finger is on it right now (the button to make
  // an event waits until it lets go).
  const [selection, setSelection] = useState<TimeSelection | null>(null)
  const [adjusting, setAdjusting] = useState(false)

  // The first day with a column. It starts HISTORY_DAYS before today and moves when a jump (by a
  // month, or back to today) lands outside the days there are, so any date can be reached.
  const [windowStart, setWindowStart] = useState(() => addDaysStr(todayStr, -HISTORY_DAYS))
  const count = useMemo(() => dayCount(windowStart, events, MIN_DAYS + HISTORY_DAYS, MAX_DAYS + HISTORY_DAYS), [windowStart, events])
  const dates = useMemo(() => dateRange(windowStart, count), [windowStart, count])
  const model = useMemo(() => buildDaysModel(events, dates), [events, dates])

  // The chosen number of days split the width exactly.
  const columnPx = width > 0 ? (width - GUTTER_PX) / visible : 0

  function onOffset(offset: number) {
    if (columnPx <= 0) return
    // Clamped: dragging past either end moves the days outside the ones there are.
    const index = clampIndex(offset / columnPx, count, visible)
    firstIndexRef.current = index
    setFirstIndex(index)
    window.clearTimeout(settleTimerRef.current)
    settleTimerRef.current = window.setTimeout(() => setSettledIndex(index), SETTLE_MS)
  }
  const pan = useDaysPan(frameRef, [headerTrackRef, bodyTrackRef], { columnPx, count, visible }, onOffset)
  const scrollToDay = pan.goToIndex
  // Brings `date` to the first column: scrolls if it has one, otherwise the days start over from there.
  function jumpToDate(date: string) {
    const index = dayIndex(windowStart, date)
    if (index >= 0 && index <= count - visible) { scrollToDay(index); return }
    const start = addDaysStr(date, -HISTORY_DAYS)
    firstIndexRef.current = HISTORY_DAYS
    setFirstIndex(HISTORY_DAYS)
    setSettledIndex(HISTORY_DAYS)
    setWindowStart(start)
    onNeedEvents(start)
  }
  const todayIndex = dayIndex(windowStart, todayStr)
  const openAllDay = useCallback(() => setAllDayOpen(true), [])
  const pickTime = useCallback((date: string, minutes: number) => setSelection(newSelection(date, minutes)), [])
  const changeSelection = useCallback((next: TimeSelection) => setSelection(next), [])

  useEffect(() => {
    if (!selection) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSelection(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selection !== null])

  function createEvent() {
    if (!selection) return
    onCreate(selectionDraft(selection))
    setSelection(null)
  }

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
    scroller.scrollTop = (initialTopMinutes(model, dates.slice(HISTORY_DAYS, HISTORY_DAYS + visible)) / 60) * HOUR_PX
  }, [width, model, dates, visible])

  // Where the days are: on opening, today; after that, fewer or more days across (or a resized
  // window) changes how wide a day is, and the same first day stays in view.
  useLayoutEffect(() => {
    if (columnPx > 0) pan.setOffsetNow(firstIndexRef.current * columnPx)
  }, [columnPx, windowStart])

  useEffect(() => () => window.clearTimeout(settleTimerRef.current), [])

  // The all-day row is only as tall as the days in view need (the days settle on whole ones), so a
  // stretch of days with nothing all-day doesn't leave a gap under the day names.
  const allDayCount = (date: string) => model.allDay.get(date)?.length ?? 0
  const inView = dates.slice(settledIndex, settledIndex + visible)
  const allDayRows = Math.max(0, ...inView.map(date => {
    const n = allDayCount(date)
    return allDayOpen ? n : Math.min(n, ALL_DAY_COLLAPSED_COUNT) + (n > ALL_DAY_COLLAPSED_COUNT ? 1 : 0)
  }))
  const canToggleAllDay = allDayOpen || inView.some(date => allDayCount(date) > ALL_DAY_COLLAPSED_COUNT)
  const headerPx = HEADER_BASE_PX + (allDayRows > 0 ? allDayRows * ALL_DAY_ROW_PX - 2 : 0)
  const trackWidth = count * columnPx
  const firstDay = parseISO(dates[clampIndex(firstIndex, count, 1)])

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-2 px-1">
        <div className="flex min-w-0 items-center">
          <Button variant="ghost" size="icon" className="h-8 w-7 shrink-0" aria-label="Previous month" onClick={() => jumpToDate(format(addMonths(firstDay, -1), 'yyyy-MM-dd'))}>
            <ChevronsLeft className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-7 shrink-0" aria-label="Earlier days" disabled={firstIndex <= 0} onClick={() => scrollToDay(firstIndex - visible)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          {/* "Nov 2026" on a narrow phone, where the full name would push the buttons off the row */}
          <h2 className="min-w-[4rem] truncate text-center text-sm font-semibold min-[400px]:min-w-[6.5rem]" data-testid="days-month">
            <span className="min-[400px]:hidden">{format(firstDay, 'MMM yyyy')}</span>
            <span className="hidden min-[400px]:inline">{format(firstDay, 'MMMM yyyy')}</span>
          </h2>
          <Button variant="ghost" size="icon" className="h-8 w-7 shrink-0" aria-label="Later days" disabled={firstIndex + visible >= count} onClick={() => scrollToDay(firstIndex + visible)}>
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-7 shrink-0" aria-label="Next month" onClick={() => jumpToDate(format(addMonths(firstDay, 1), 'yyyy-MM-dd'))}>
            <ChevronsRight className="h-4 w-4" />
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
          <Button variant="outline" size="sm" disabled={firstIndex === todayIndex} onClick={() => jumpToDate(todayStr)}>Today</Button>
        </div>
      </div>

      {/* Full width: the days run to the screen's edges as in Notion Calendar. The frame takes the
          swipes. overflow-clip (with hidden for older browsers) rather than a scroller, so nothing
          can scroll the days out of place by itself, e.g. by focusing something in them. */}
      <div ref={frameRef} data-testid="days-frame" className="relative -mx-4 flex flex-col overflow-hidden overflow-clip border-y border-border bg-background" style={{ height }}>
        {width > 0 && (
          <>
            {/* Day names, with the all-day events under them. Not part of what scrolls up and down, so
                it needs no sticky positioning; it moves sideways with the hours (see useDaysPan). */}
            <div className="flex shrink-0 touch-none border-b border-border bg-background transition-[height] duration-150" style={{ height: headerPx }}>
              <div className="flex shrink-0 items-start justify-center pt-1" style={{ width: GUTTER_PX }}>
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
              <div className="min-w-0 flex-1 overflow-hidden overflow-clip">
                <div ref={headerTrackRef} className="flex h-full" style={{ width: trackWidth }}>
                  {dates.map(date => (
                    <DayHeader
                      key={date}
                      date={date}
                      width={columnPx}
                      allDay={model.allDay.get(date) ?? NO_EVENTS}
                      allDayOpen={allDayOpen}
                      rows={allDayRows}
                      isToday={date === todayStr}
                      accounts={accounts}
                      onSelect={onSelect}
                      onShowAll={openAllDay}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* The hours: the only thing that scrolls natively, and only up and down. */}
            <div ref={scrollRef} data-testid="days-scroll" className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
              <div className="flex" style={{ height: 24 * HOUR_PX }}>
                <div className="relative shrink-0 bg-background" style={{ width: GUTTER_PX }}>
                  {Array.from({ length: 23 }, (_, i) => i + 1).map(hour => (
                    <span key={hour} className="absolute right-1.5 -translate-y-1/2 text-[10px] text-muted-foreground" style={{ top: hour * HOUR_PX }}>
                      {hourLabel(hour)}
                    </span>
                  ))}
                </div>
                <div className="min-w-0 flex-1 overflow-hidden overflow-clip">
                  <div ref={bodyTrackRef} className="relative flex" style={{ width: trackWidth, height: 24 * HOUR_PX }}>
                    <div className="pointer-events-none absolute inset-0">
                      {Array.from({ length: 24 }, (_, hour) => (
                        <div key={hour} className="absolute inset-x-0 border-t border-border/60" style={{ top: hour * HOUR_PX }} />
                      ))}
                    </div>
                    {dates.map(date => (
                      <DayColumn
                        key={date}
                        date={date}
                        width={columnPx}
                        segments={model.timed.get(date)}
                        isToday={date === todayStr}
                        accounts={accounts}
                        onSelect={onSelect}
                        selection={selection?.date === date ? selection : undefined}
                        scrollRef={scrollRef}
                        onPick={pickTime}
                        onChangeSelection={changeSelection}
                        onAdjusting={setAdjusting}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Once the frame is let go of: the way on to making an event in it. */}
            {selection && !adjusting && (
              <div data-no-pan className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex justify-center px-3">
                <div className="pointer-events-auto flex items-center rounded-full bg-primary pl-1 text-primary-foreground shadow-lg">
                  <button onClick={createEvent} data-testid="days-create" className="flex h-10 items-center gap-1.5 rounded-full pl-3 pr-2 text-sm font-semibold">
                    <Plus className="h-4 w-4" />
                    New event
                  </button>
                  <button onClick={() => setSelection(null)} aria-label="Cancel" className="mr-0.5 flex h-9 w-9 items-center justify-center rounded-full hover:bg-primary-foreground/15">
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

// One day's name and its all-day events. Memoised, so that moving the days (which changes what is
// in view, not what any one day looks like) doesn't redraw every one of them.
const DayHeader = memo(function DayHeader({ date, width, allDay, allDayOpen, rows, isToday, accounts, onSelect, onShowAll }: {
  date: string
  width: number
  allDay: CalendarEvent[]
  allDayOpen: boolean
  rows: number
  isToday: boolean
  accounts: Map<string, GoogleAccount>
  onSelect: (event: CalendarEvent) => void
  onShowAll: () => void
}) {
  const day = parseISO(date)
  const shown = allDayOpen ? allDay : allDay.slice(0, ALL_DAY_COLLAPSED_COUNT)
  return (
    <div data-testid="days-header" data-date={date} className="shrink-0 overflow-hidden border-l border-border px-1 pb-1" style={{ width }}>
      <div className="flex items-center gap-1.5 py-1 pl-0.5">
        <span className="text-[11px] font-medium uppercase text-muted-foreground">{format(day, 'EEE')}</span>
        <span className={cn('flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-sm font-semibold', isToday && 'bg-primary text-primary-foreground')}>
          {day.getDate()}
        </span>
        {day.getDate() === 1 && <span className="text-[11px] text-muted-foreground">{format(day, 'MMM')}</span>}
      </div>
      <div className="space-y-0.5 overflow-hidden transition-[height] duration-150" style={{ height: rows > 0 ? rows * ALL_DAY_ROW_PX - 2 : 0 }}>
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
          <button onClick={onShowAll} className="block w-full rounded px-1.5 py-px text-start text-[11px] leading-4 text-muted-foreground hover:bg-accent">
            +{allDay.length - shown.length} more
          </button>
        )}
      </div>
    </div>
  )
})

// One day's hours: its timed events, the current time if it is today, and the frame picked on it.
// Tapping an empty part of it picks a time frame there.
const DayColumn = memo(function DayColumn({ date, width, segments, isToday, accounts, onSelect, selection, scrollRef, onPick, onChangeSelection, onAdjusting }: {
  date: string
  width: number
  segments: PlacedSegment[] | undefined
  isToday: boolean
  accounts: Map<string, GoogleAccount>
  onSelect: (event: CalendarEvent) => void
  selection: TimeSelection | undefined
  scrollRef: RefObject<HTMLElement>
  onPick: (date: string, minutes: number) => void
  onChangeSelection: (selection: TimeSelection) => void
  onAdjusting: (adjusting: boolean) => void
}) {
  return (
    <div
      data-testid="days-column"
      data-date={date}
      className="relative shrink-0 border-l border-border"
      style={{ width }}
      onClick={e => {
        if ((e.target as HTMLElement).closest('button')) return // an event, not an empty slot
        onPick(date, ((e.clientY - e.currentTarget.getBoundingClientRect().top) / HOUR_PX) * 60)
      }}
    >
      {segments?.map(segment => (
        <TimedBlock key={segment.event.id} segment={segment} accounts={accounts} onSelect={onSelect} />
      ))}
      {isToday && <NowLine />}
      {selection && <SelectionBlock selection={selection} scrollRef={scrollRef} onChange={onChangeSelection} onAdjusting={onAdjusting} />}
    </div>
  )
})

const AUTOSCROLL_ZONE_PX = 56 // how close to the top or bottom of the hours a drag has to be to scroll them
const AUTOSCROLL_MAX_PX = 10 // per frame, at the very edge; it eases in towards it

type Drag = { mode: 'move' | 'top' | 'bottom'; pointerId: number; grab: number; from: TimeSelection; lastY: number }

// The frame picked to make an event in: drag it to move it, drag the knob on either edge to
// stretch or shrink it. It scrolls the hours when dragged to the top or bottom of them.
function SelectionBlock({ selection, scrollRef, onChange, onAdjusting }: {
  selection: TimeSelection
  scrollRef: RefObject<HTMLElement>
  onChange: (selection: TimeSelection) => void
  onAdjusting: (adjusting: boolean) => void
}) {
  const blockRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<Drag | null>(null)
  const frameRef = useRef<number>()
  const latest = useRef({ selection, onChange, onAdjusting })
  latest.current = { selection, onChange, onAdjusting }

  const top = (selection.startMin / 60) * HOUR_PX
  const height = ((selection.endMin - selection.startMin) / 60) * HOUR_PX - 1
  const label = rangeLabel(selection.startMin, selection.endMin)

  // Minutes from midnight under a finger at `clientY`: measured from the day's column, so it holds
  // while the hours scroll underneath.
  function minutesAt(clientY: number): number {
    const column = blockRef.current?.parentElement
    return column ? ((clientY - column.getBoundingClientRect().top) / HOUR_PX) * 60 : 0
  }

  function follow(clientY: number) {
    const drag = dragRef.current
    if (!drag) return
    // Where the grabbed part would be: the finger's position less how far into the frame (or onto the
    // knob) it took hold, so the frame follows the finger instead of jumping to it.
    const minutes = minutesAt(clientY) - drag.grab
    latest.current.onChange(drag.mode === 'move' ? moveSelection(drag.from, minutes) : resizeSelection(drag.from, drag.mode, minutes))
  }

  function autoscroll() {
    const drag = dragRef.current
    const scroller = scrollRef.current
    if (!drag || !scroller) return
    const rect = scroller.getBoundingClientRect()
    const intoTop = rect.top + AUTOSCROLL_ZONE_PX - drag.lastY
    const intoBottom = drag.lastY - (rect.bottom - AUTOSCROLL_ZONE_PX)
    const depth = intoTop > 0 ? -Math.min(1, intoTop / AUTOSCROLL_ZONE_PX) : intoBottom > 0 ? Math.min(1, intoBottom / AUTOSCROLL_ZONE_PX) : 0
    if (depth !== 0) {
      scroller.scrollTop += Math.sign(depth) * depth * depth * AUTOSCROLL_MAX_PX
      follow(drag.lastY) // the hours moved under the finger
    }
    frameRef.current = requestAnimationFrame(autoscroll)
  }

  function stopAutoscroll() {
    if (frameRef.current !== undefined) cancelAnimationFrame(frameRef.current)
    frameRef.current = undefined
  }

  useEffect(() => stopAutoscroll, [])

  function startDrag(mode: Drag['mode']) {
    return (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.stopPropagation() // a knob is part of the frame: only the knob's drag starts
      e.currentTarget.setPointerCapture(e.pointerId)
      const from = latest.current.selection
      const grabbed = mode === 'bottom' ? from.endMin : from.startMin // the edge or corner that is held
      dragRef.current = { mode, pointerId: e.pointerId, grab: minutesAt(e.clientY) - grabbed, from, lastY: e.clientY }
      latest.current.onAdjusting(true)
      autoscroll()
    }
  }

  function moveDrag(e: ReactPointerEvent<HTMLElement>) {
    const drag = dragRef.current
    if (!drag || e.pointerId !== drag.pointerId) return
    drag.lastY = e.clientY
    follow(e.clientY)
  }

  function endDrag(e: ReactPointerEvent<HTMLElement>) {
    const drag = dragRef.current
    if (!drag || e.pointerId !== drag.pointerId) return
    dragRef.current = null
    stopAutoscroll()
    latest.current.onAdjusting(false)
  }

  const handlers = { onPointerMove: moveDrag, onPointerUp: endDrag, onPointerCancel: endDrag }
  return (
    <div
      ref={blockRef}
      data-no-pan
      data-testid="days-selection"
      role="group"
      aria-label={`New event, ${label}`}
      // touch-none: a finger on the frame drags it, it does not scroll the hours or move the days
      className="absolute inset-x-px z-10 cursor-grab touch-none select-none rounded-md border-2 border-primary px-1.5 py-px text-[11px] font-semibold leading-snug text-primary active:cursor-grabbing"
      style={{
        top,
        height,
        backgroundColor: 'hsl(var(--background))',
        backgroundImage: 'linear-gradient(hsl(var(--primary) / 0.18), hsl(var(--primary) / 0.18))',
        WebkitTouchCallout: 'none',
      }}
      onPointerDown={startDrag('move')}
      onClick={e => e.stopPropagation()}
      onContextMenu={e => e.preventDefault()}
      {...handlers}
    >
      <span className="block truncate">{label}</span>
      {/* The knobs: big enough for a finger, drawn as a small dot on the edge. */}
      <span
        data-testid="days-selection-top"
        aria-label="Change the start"
        className="absolute -top-[22px] right-2 h-6 w-12 cursor-ns-resize touch-none"
        onPointerDown={startDrag('top')}
        {...handlers}
      >
        <span className="absolute left-1/2 top-[14px] h-3 w-3 -translate-x-1/2 rounded-full border-2 border-primary bg-background" />
      </span>
      <span
        data-testid="days-selection-bottom"
        aria-label="Change the end"
        className="absolute -bottom-[22px] left-2 h-6 w-12 cursor-ns-resize touch-none"
        onPointerDown={startDrag('bottom')}
        {...handlers}
      >
        <span className="absolute bottom-[14px] left-1/2 h-3 w-3 -translate-x-1/2 rounded-full border-2 border-primary bg-background" />
      </span>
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
  const friendLinksOn = useModules().featureOn('calendar.friendLinks')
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
                <Button size="sm" onClick={() => onEdit(event)}><Pencil className="h-3.5 w-3.5" />Edit</Button>
                {friendLinksOn && (
                  <Button variant="outline" size="sm" onClick={() => onEdit(event)}><UserPlus className="h-3.5 w-3.5" />Invite</Button>
                )}
                <Button variant="ghost" size="sm" className="ml-auto text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onDelete(event)}><Trash2 className="h-3.5 w-3.5" />Delete</Button>
              </div>
            </DialogBody>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
