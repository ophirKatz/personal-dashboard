import { addDays, format, parseISO } from 'date-fns'
import type { CalendarEvent } from '../../supabase'
import { hhmm } from '../planner/planner'

// Pure layout for the "Days" calendar view: several day columns side by side, an hour grid down
// each. Events are stored as wall-clock dates and times (no timezone), so everything here is
// wall-clock minutes too.

export const HOUR_PX = 56
// How many days before today the view can scroll back to. The Google Calendar sync keeps this many
// days of history (HISTORY_DAYS in supabase/functions/fetch-google-calendar); keep the two the same.
export const HISTORY_DAYS = 30
export const MINUTES_PER_DAY = 24 * 60
// What an event with a start but no end is assumed to take (same as the week planner).
export const DEFAULT_TIMED_MINUTES = 60
// Shorter events are drawn this tall so their title stays readable (and so they don't look as
// though they overlap whatever follows them).
export const MIN_BLOCK_MINUTES = 30
// Where the view opens vertically when nothing is scheduled in the days it opens on.
const DEFAULT_TOP_MINUTES = 8 * 60

// How many days the view shows at a time. Two choices, which differ between a phone and a desktop
// window; the first is what you get until you pick.
export const DAYS_SHOWN_OPTIONS = { mobile: [2, 3], desktop: [5, 7] } as const
export type DaysDevice = keyof typeof DAYS_SHOWN_OPTIONS

// `value` (say, read back from storage) if it is one of the choices for the device, else the default.
export function daysShownOr(value: unknown, device: DaysDevice): number {
  const options: readonly number[] = DAYS_SHOWN_OPTIONS[device]
  return typeof value === 'number' && options.includes(value) ? value : options[0]
}

export function addDaysStr(date: string, n: number): string {
  return format(addDays(parseISO(date), n), 'yyyy-MM-dd')
}

// How many days `date` is after `start` (negative when before).
export function dayIndex(start: string, date: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000)
}

export function dateRange(start: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addDaysStr(start, i))
}

// The number of day columns to build: `minDays` from `start`, or further if an event is later than
// that, up to `maxDays`.
export function dayCount(start: string, events: Pick<CalendarEvent, 'event_date'>[], minDays: number, maxDays: number): number {
  const startMs = Date.parse(`${start}T00:00:00Z`)
  let needed = minDays
  for (const e of events) {
    const days = Math.floor((Date.parse(`${e.event_date}T00:00:00Z`) - startMs) / 86_400_000) + 1
    if (days > needed) needed = days
  }
  return Math.min(needed, maxDays)
}

function minutesOf(date: string, time: string): number {
  return Date.parse(`${date}T${hhmm(time)}:00Z`) / 60_000
}

function dayStartMinutes(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / 60_000
}

// ---------------------------------------------------------------- all-day events

// The dates an all-day event covers, first to last. Google stores the day *after* the last one as
// the end of an all-day event; events made here have no end date at all.
export function allDaySpan(event: Pick<CalendarEvent, 'event_date' | 'event_end_date'>): { first: string; last: string } {
  const lastDay = event.event_end_date ? addDaysStr(event.event_end_date, -1) : event.event_date
  return { first: event.event_date, last: lastDay > event.event_date ? lastDay : event.event_date }
}

// ---------------------------------------------------------------- timed events

// The part of a timed event that falls on one day: minutes from that day's midnight.
export type DaySegment = { event: CalendarEvent; startMin: number; endMin: number }

export function timedSegment(event: CalendarEvent, date: string): DaySegment | null {
  if (!event.event_time) return null
  const start = minutesOf(event.event_date, event.event_time)
  let end = event.event_end_time ? minutesOf(event.event_end_date ?? event.event_date, event.event_end_time) : start
  if (end <= start) end = start + DEFAULT_TIMED_MINUTES
  const dayStart = dayStartMinutes(date)
  const startMin = Math.max(start, dayStart) - dayStart
  const endMin = Math.min(end, dayStart + MINUTES_PER_DAY) - dayStart
  return endMin > startMin ? { event, startMin, endMin } : null
}

// How far down a segment is drawn to, in minutes: never less than MIN_BLOCK_MINUTES tall.
export function visualEnd(segment: Pick<DaySegment, 'startMin' | 'endMin'>): number {
  return Math.max(segment.endMin, segment.startMin + MIN_BLOCK_MINUTES)
}

// `lane` of `lanes`: events that overlap share the day's width side by side.
export type PlacedSegment = DaySegment & { lane: number; lanes: number }

export function placeSegments(segments: DaySegment[]): PlacedSegment[] {
  const sorted = [...segments].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin)
  const placed: PlacedSegment[] = []
  let group: PlacedSegment[] = []
  let laneEnds: number[] = []
  let groupEnd = -Infinity

  function closeGroup() {
    for (const p of group) p.lanes = laneEnds.length
    placed.push(...group)
    group = []
    laneEnds = []
    groupEnd = -Infinity
  }

  for (const segment of sorted) {
    // Nothing in the current run of overlapping events reaches this one: start a new run, so a
    // lone event keeps the full width however crowded the morning was.
    if (segment.startMin >= groupEnd) closeGroup()
    let lane = laneEnds.findIndex(end => end <= segment.startMin)
    if (lane === -1) lane = laneEnds.length
    laneEnds[lane] = visualEnd(segment)
    group.push({ ...segment, lane, lanes: 1 })
    groupEnd = Math.max(groupEnd, visualEnd(segment))
  }
  closeGroup()
  return placed
}

// ---------------------------------------------------------------- the whole window

export type DaysModel = {
  allDay: Map<string, CalendarEvent[]>
  timed: Map<string, PlacedSegment[]>
}

export function buildDaysModel(events: CalendarEvent[], dates: string[]): DaysModel {
  const inWindow = new Set(dates)
  const first = dates[0]
  const last = dates[dates.length - 1]
  const allDay = new Map<string, CalendarEvent[]>()
  const segments = new Map<string, DaySegment[]>()

  for (const event of events) {
    if (!event.event_time) {
      const span = allDaySpan(event)
      // A multi-day event is listed on each day it covers.
      for (let date = span.first < first ? first : span.first; date <= span.last && date <= last; date = addDaysStr(date, 1)) {
        if (inWindow.has(date)) allDay.set(date, [...(allDay.get(date) ?? []), event])
      }
      continue
    }
    // A timed event that runs past midnight is drawn on each day it covers, cut at the day's edges.
    const endDate = event.event_end_date ?? event.event_date
    for (let date = event.event_date < first ? first : event.event_date; date <= endDate && date <= last; date = addDaysStr(date, 1)) {
      const segment = inWindow.has(date) ? timedSegment(event, date) : null
      if (segment) segments.set(date, [...(segments.get(date) ?? []), segment])
    }
  }

  const timed = new Map<string, PlacedSegment[]>()
  for (const [date, list] of segments) timed.set(date, placeSegments(list))
  for (const list of allDay.values()) list.sort((a, b) => a.title.localeCompare(b.title))
  return { allDay, timed }
}

// Where the view opens vertically (minutes from midnight): an hour above the earliest event in the
// first `dates`, so the first thing you see is something on your calendar rather than the small hours.
export function initialTopMinutes(model: DaysModel, dates: string[]): number {
  let earliest = Infinity
  for (const date of dates) for (const s of model.timed.get(date) ?? []) earliest = Math.min(earliest, s.startMin)
  if (earliest === Infinity) return DEFAULT_TOP_MINUTES
  return Math.max(0, Math.floor(earliest / 60) * 60 - 60)
}

// ---------------------------------------------------------------- scrolling

// A swipe goes one way or the other, never diagonally: sideways when more than this share of the
// finger's movement is horizontal, otherwise up and down.
export const HORIZONTAL_SHARE = 0.45

export function lockedAxis(dx: number, dy: number): 'horizontal' | 'vertical' {
  const total = Math.abs(dx) + Math.abs(dy)
  return total > 0 && Math.abs(dx) / total > HORIZONTAL_SHARE ? 'horizontal' : 'vertical'
}

// The first day in view for a scroll position, kept to the days there are. Elastic scrolling at
// either end reports positions outside them (even negative ones), which must not become a day
// that doesn't exist.
export function clampIndex(index: number, count: number, visible: number): number {
  return Math.max(0, Math.min(Math.round(index), Math.max(0, count - visible)))
}

// How far a drag is allowed to go past the first or last day: it gives way, like iOS scrolling does,
// and springs back when let go. `max` is the furthest the days scroll without it.
const EDGE_RESISTANCE = 0.35

export function rubberBand(offset: number, max: number): number {
  if (offset < 0) return offset * EDGE_RESISTANCE
  if (offset > max) return max + (offset - max) * EDGE_RESISTANCE
  return offset
}

export type DragSample = { t: number; x: number }
const VELOCITY_WINDOW_MS = 100 // how much of the end of a drag says how fast it was
const RESTED_MS = 60 // a finger that waited this long before lifting is not flicking
const MAX_VELOCITY = 3 // px per ms
const FLING_MS = 250 // how far ahead a flick carries: this long at the speed it was released at

// How fast the content was being dragged when the finger lifted, in px per ms; positive is towards
// later days (the finger moving left).
export function dragVelocity(samples: DragSample[], releasedAt: number): number {
  const recent = samples.filter(s => releasedAt - s.t <= VELOCITY_WINDOW_MS)
  if (recent.length < 2) return 0
  const first = recent[0]
  const last = recent[recent.length - 1]
  if (releasedAt - last.t > RESTED_MS || last.t <= first.t) return 0
  const velocity = -(last.x - first.x) / (last.t - first.t)
  return Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, velocity))
}

// The day a drag comes to rest on: where it was let go of, carried on a little by its speed.
export function flingIndex(scrollLeft: number, velocity: number, columnPx: number, count: number, visible: number): number {
  return clampIndex((scrollLeft + velocity * FLING_MS) / columnPx, count, visible)
}

// ---------------------------------------------------------------- picking a time frame

// Tapping an empty slot of the grid picks a time frame to make an event in: it starts short, and
// can be moved and stretched from either end, in steps of a quarter of an hour.
export const SELECTION_STEP_MIN = 15
export const DEFAULT_SELECTION_MINUTES = 30

export type TimeSelection = { date: string; startMin: number; endMin: number }

export function snapMinutes(minutes: number): number {
  return Math.round(minutes / SELECTION_STEP_MIN) * SELECTION_STEP_MIN
}

// The frame a tap at `tappedMin` (minutes from midnight) starts with: it begins at the quarter hour
// the tap fell in, and is kept inside the day.
export function newSelection(date: string, tappedMin: number): TimeSelection {
  const start = Math.max(0, Math.min(Math.floor(tappedMin / SELECTION_STEP_MIN) * SELECTION_STEP_MIN, MINUTES_PER_DAY - DEFAULT_SELECTION_MINUTES))
  return { date, startMin: start, endMin: start + DEFAULT_SELECTION_MINUTES }
}

// The frame moved to start at `startMin`, as long as it was.
export function moveSelection(selection: TimeSelection, startMin: number): TimeSelection {
  const length = selection.endMin - selection.startMin
  const start = Math.max(0, Math.min(snapMinutes(startMin), MINUTES_PER_DAY - length))
  return { ...selection, startMin: start, endMin: start + length }
}

// One edge of the frame dragged to `minutes`. The other edge stays where it is, and the frame
// never gets shorter than one step.
export function resizeSelection(selection: TimeSelection, edge: 'top' | 'bottom', minutes: number): TimeSelection {
  const snapped = snapMinutes(minutes)
  if (edge === 'top') return { ...selection, startMin: Math.max(0, Math.min(snapped, selection.endMin - SELECTION_STEP_MIN)) }
  return { ...selection, endMin: Math.min(MINUTES_PER_DAY, Math.max(snapped, selection.startMin + SELECTION_STEP_MIN)) }
}

// What the new-event form starts from.
export function selectionDraft(selection: TimeSelection): { date: string; time: string; duration: number } {
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    date: selection.date,
    time: `${pad(Math.floor(selection.startMin / 60))}:${pad(selection.startMin % 60)}`,
    duration: selection.endMin - selection.startMin,
  }
}

// ---------------------------------------------------------------- labels

function clock(minutes: number): { h: number; m: number; meridiem: 'AM' | 'PM' } {
  const total = ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
  const h24 = Math.floor(total / 60)
  return { h: h24 % 12 === 0 ? 12 : h24 % 12, m: total % 60, meridiem: h24 < 12 ? 'AM' : 'PM' }
}

function clockText(minutes: number, withMeridiem: boolean): string {
  const { h, m, meridiem } = clock(minutes)
  return `${h}:${String(m).padStart(2, '0')}${withMeridiem ? ` ${meridiem}` : ''}`
}

// "10:15 – 11:30 AM", "11:30 AM – 1:00 PM": the meridiem is spelled out only where it differs.
export function rangeLabel(startMin: number, endMin: number): string {
  const sameMeridiem = clock(startMin).meridiem === clock(endMin).meridiem
  return `${clockText(startMin, !sameMeridiem)} – ${clockText(endMin, true)}`
}

// The left-hand hour labels: "12 AM", "9 AM", "12 PM", "5 PM".
export function hourLabel(hour: number): string {
  const { h, meridiem } = clock(hour * 60)
  return `${h} ${meridiem}`
}

// "Tue, Dec 1 · 10:15 – 11:30 AM", "Tue, Dec 1 · 11:00 PM – 1:30 AM (+1 day)", "Mon, Nov 30 – Wed, Dec 2 · All day".
export function whenLabel(event: Pick<CalendarEvent, 'event_date' | 'event_time' | 'event_end_date' | 'event_end_time'>): string {
  const day = (date: string) => format(parseISO(date), 'EEE, MMM d')
  if (!event.event_time) {
    const { first, last } = allDaySpan(event)
    return `${first === last ? day(first) : `${day(first)} – ${day(last)}`} · All day`
  }
  const start = minutesOf(event.event_date, event.event_time)
  if (!event.event_end_time) return `${day(event.event_date)} · ${clockText(start % MINUTES_PER_DAY, true)}`
  const endDate = event.event_end_date ?? event.event_date
  const end = minutesOf(endDate, event.event_end_time)
  const daysLater = Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${event.event_date}T00:00:00Z`)) / 86_400_000)
  const later = daysLater > 0 ? ` (+${daysLater} ${daysLater === 1 ? 'day' : 'days'})` : ''
  return `${day(event.event_date)} · ${rangeLabel(start % MINUTES_PER_DAY, end % MINUTES_PER_DAY)}${later}`
}
