import { describe, expect, it } from 'vitest'
import type { CalendarEvent } from '../../supabase'
import {
  addDaysStr, allDaySpan, dayIndex, buildDaysModel, clampIndex, dateRange, dayCount, daysShownOr, DAYS_SHOWN_OPTIONS, dragVelocity, flingIndex, hourLabel, initialTopMinutes, lockedAxis, moveSelection, newSelection, placeSegments, rangeLabel, resizeSelection, rubberBand, selectionDraft, snapMinutes, timedSegment, whenLabel,
  MIN_BLOCK_MINUTES, type DaySegment,
} from './daysGrid'

let n = 0
function ev(date: string, time: string | null, endTime: string | null = null, over: Partial<CalendarEvent> = {}): CalendarEvent {
  n += 1
  return {
    id: `e${n}`, user_id: 'u', title: `Event ${n}`, event_date: date, event_time: time, event_end_date: endTime ? date : null,
    event_end_time: endTime, notes: null, location: null, room: null, created_at: '', source: 'local', google_event_id: null,
    google_account_id: null, html_link: null, attendees: null, ...over,
  }
}

const seg = (startMin: number, endMin: number): DaySegment => ({ event: ev('2026-12-01', null), startMin, endMin })

describe('dates', () => {
  it('counts forward across month and year ends', () => {
    expect(addDaysStr('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDaysStr('2026-12-01', -1)).toBe('2026-11-30')
    expect(dateRange('2026-11-29', 3)).toEqual(['2026-11-29', '2026-11-30', '2026-12-01'])
  })

  it('builds at least the minimum number of days, more for a later event, never more than the maximum', () => {
    const events = [{ event_date: '2026-11-30' }]
    expect(dayCount('2026-11-29', events, 90, 366)).toBe(90)
    expect(dayCount('2026-11-29', [{ event_date: '2027-03-10' }], 90, 366)).toBe(102)
    expect(dayCount('2026-11-29', [{ event_date: '2030-01-01' }], 90, 366)).toBe(366)
  })
})

describe('all-day events', () => {
  it('covers one day when there is no end date (events made in the app)', () => {
    expect(allDaySpan({ event_date: '2026-12-01', event_end_date: null })).toEqual({ first: '2026-12-01', last: '2026-12-01' })
  })

  it('treats the end date as the day after the last one (how Google stores all-day events)', () => {
    expect(allDaySpan({ event_date: '2026-12-01', event_end_date: '2026-12-02' })).toEqual({ first: '2026-12-01', last: '2026-12-01' })
    expect(allDaySpan({ event_date: '2026-12-01', event_end_date: '2026-12-04' })).toEqual({ first: '2026-12-01', last: '2026-12-03' })
  })

  it('never ends before it starts', () => {
    expect(allDaySpan({ event_date: '2026-12-01', event_end_date: '2026-12-01' })).toEqual({ first: '2026-12-01', last: '2026-12-01' })
  })
})

describe('timedSegment', () => {
  it('positions an event by its start and end, in minutes from midnight', () => {
    const s = timedSegment(ev('2026-12-01', '10:15:00', '11:30:00'), '2026-12-01')!
    expect([s.startMin, s.endMin]).toEqual([10 * 60 + 15, 11 * 60 + 30])
  })

  it('assumes an hour when there is no end, or the end is not after the start', () => {
    expect(timedSegment(ev('2026-12-01', '09:00:00'), '2026-12-01')).toMatchObject({ startMin: 540, endMin: 600 })
    expect(timedSegment(ev('2026-12-01', '09:00:00', '09:00:00'), '2026-12-01')).toMatchObject({ startMin: 540, endMin: 600 })
  })

  it('is not on days it does not cover, and is never an all-day event', () => {
    const e = ev('2026-12-01', '09:00:00', '10:00:00')
    expect(timedSegment(e, '2026-11-30')).toBeNull()
    expect(timedSegment(e, '2026-12-02')).toBeNull()
    expect(timedSegment(ev('2026-12-01', null), '2026-12-01')).toBeNull()
  })

  it('cuts an event that runs past midnight at the edge of each day', () => {
    const e = ev('2026-12-01', '23:00:00', '01:30:00', { event_end_date: '2026-12-02' })
    expect(timedSegment(e, '2026-12-01')).toMatchObject({ startMin: 23 * 60, endMin: 24 * 60 })
    expect(timedSegment(e, '2026-12-02')).toMatchObject({ startMin: 0, endMin: 90 })
  })

  it('leaves nothing on the next day for an event that ends exactly at midnight', () => {
    const e = ev('2026-12-01', '22:00:00', '00:00:00', { event_end_date: '2026-12-02' })
    expect(timedSegment(e, '2026-12-01')).toMatchObject({ startMin: 22 * 60, endMin: 24 * 60 })
    expect(timedSegment(e, '2026-12-02')).toBeNull()
  })
})

describe('placeSegments', () => {
  it('gives a lone event the whole width', () => {
    expect(placeSegments([seg(540, 600)])).toMatchObject([{ lane: 0, lanes: 1 }])
  })

  it('puts events that overlap side by side', () => {
    const placed = placeSegments([seg(540, 660), seg(570, 630)])
    expect(placed.map(p => [p.lane, p.lanes])).toEqual([[0, 2], [1, 2]])
  })

  it('does not narrow an event just because an earlier one in the day was crowded', () => {
    const placed = placeSegments([seg(540, 660), seg(570, 630), seg(720, 780)])
    expect(placed.map(p => p.lanes)).toEqual([2, 2, 1])
  })

  it('reuses a lane once its event is over, within one run of overlapping events', () => {
    // A 9-10, B 9:30-11, C 10:30-11:30: C fits under A, so two lanes are enough.
    const placed = placeSegments([seg(540, 600), seg(570, 660), seg(630, 690)])
    expect(placed.map(p => [p.lane, p.lanes])).toEqual([[0, 2], [1, 2], [0, 2]])
  })

  it('treats events that merely touch as separate', () => {
    const placed = placeSegments([seg(540, 600), seg(600, 660)])
    expect(placed.map(p => [p.lane, p.lanes])).toEqual([[0, 1], [0, 1]])
  })

  it('counts a short event as taking its minimum drawn height when deciding what overlaps', () => {
    // 9:00-9:05 is drawn 30 minutes tall, so something starting at 9:10 would be drawn on top of it.
    const placed = placeSegments([seg(540, 545), seg(550, 610)])
    expect(placed.map(p => p.lanes)).toEqual([2, 2])
    expect(MIN_BLOCK_MINUTES).toBeGreaterThan(10)
  })
})

describe('buildDaysModel', () => {
  const dates = dateRange('2026-12-01', 3)

  it('sorts events into all-day and timed, per day', () => {
    const allDay = ev('2026-12-01', null, null, { title: 'Holiday' })
    const meeting = ev('2026-12-02', '10:00:00', '11:00:00')
    const model = buildDaysModel([allDay, meeting], dates)
    expect(model.allDay.get('2026-12-01')).toEqual([allDay])
    expect(model.timed.get('2026-12-02')?.map(p => p.event)).toEqual([meeting])
    expect(model.timed.get('2026-12-01')).toBeUndefined()
  })

  it('lists a multi-day all-day event on every day it covers inside the window', () => {
    const trip = ev('2026-11-30', null, null, { event_end_date: '2026-12-03' }) // Nov 30 - Dec 2
    const model = buildDaysModel([trip], dates)
    expect(model.allDay.get('2026-12-01')).toEqual([trip])
    expect(model.allDay.get('2026-12-02')).toEqual([trip])
    expect(model.allDay.get('2026-12-03')).toBeUndefined()
    expect(model.allDay.get('2026-11-30')).toBeUndefined()
  })

  it('draws an overnight event on both days', () => {
    const night = ev('2026-12-01', '23:00:00', '01:00:00', { event_end_date: '2026-12-02' })
    const model = buildDaysModel([night], dates)
    expect(model.timed.get('2026-12-01')).toHaveLength(1)
    expect(model.timed.get('2026-12-02')).toHaveLength(1)
  })

  it('ignores events outside the window', () => {
    const model = buildDaysModel([ev('2026-12-20', '10:00:00', '11:00:00'), ev('2026-11-01', null)], dates)
    expect(model.timed.size).toBe(0)
    expect(model.allDay.size).toBe(0)
  })

  it('orders all-day events by title', () => {
    const b = ev('2026-12-01', null, null, { title: 'B' })
    const a = ev('2026-12-01', null, null, { title: 'A' })
    expect(buildDaysModel([b, a], dates).allDay.get('2026-12-01')).toEqual([a, b])
  })
})

describe('initialTopMinutes', () => {
  const dates = dateRange('2026-12-01', 3)

  it('opens an hour above the earliest event in the first days', () => {
    const model = buildDaysModel([ev('2026-12-01', '10:15:00', '11:00:00'), ev('2026-12-02', '07:30:00', '08:00:00')], dates)
    expect(initialTopMinutes(model, dates.slice(0, 2))).toBe(6 * 60)
  })

  it('ignores events on days it does not open on', () => {
    const model = buildDaysModel([ev('2026-12-01', '10:15:00', '11:00:00'), ev('2026-12-03', '07:30:00', '08:00:00')], dates)
    expect(initialTopMinutes(model, dates.slice(0, 2))).toBe(9 * 60)
  })

  it('never goes above midnight, and falls back to the morning when nothing is scheduled', () => {
    expect(initialTopMinutes(buildDaysModel([ev('2026-12-01', '00:20:00', '01:00:00')], dates), dates)).toBe(0)
    expect(initialTopMinutes(buildDaysModel([], dates), dates)).toBe(8 * 60)
  })
})

describe('labels', () => {
  it('spells the meridiem out only where the two ends differ', () => {
    expect(rangeLabel(10 * 60 + 15, 11 * 60 + 30)).toBe('10:15 – 11:30 AM')
    expect(rangeLabel(11 * 60 + 30, 13 * 60)).toBe('11:30 AM – 1:00 PM')
    expect(rangeLabel(14 * 60, 17 * 60)).toBe('2:00 – 5:00 PM')
  })

  it('reads midnight and noon as 12', () => {
    expect(rangeLabel(23 * 60, 24 * 60)).toBe('11:00 PM – 12:00 AM')
    expect(rangeLabel(11 * 60, 12 * 60)).toBe('11:00 AM – 12:00 PM')
  })

  it('labels the hours down the side', () => {
    expect([1, 9, 12, 13, 23].map(hourLabel)).toEqual(['1 AM', '9 AM', '12 PM', '1 PM', '11 PM'])
  })
})

describe('whenLabel', () => {
  it('names the day and the time range', () => {
    expect(whenLabel(ev('2026-12-01', '10:15:00', '11:30:00'))).toBe('Tue, Dec 1 · 10:15 – 11:30 AM')
  })

  it('shows only the start when there is no end', () => {
    expect(whenLabel(ev('2026-12-01', '09:00:00'))).toBe('Tue, Dec 1 · 9:00 AM')
  })

  it('says when an event runs into another day', () => {
    expect(whenLabel(ev('2026-12-01', '23:00:00', '01:30:00', { event_end_date: '2026-12-02' }))).toBe('Tue, Dec 1 · 11:00 PM – 1:30 AM (+1 day)')
    expect(whenLabel(ev('2026-12-01', '23:00:00', '01:30:00', { event_end_date: '2026-12-03' }))).toBe('Tue, Dec 1 · 11:00 PM – 1:30 AM (+2 days)')
  })

  it('reads all-day events, including a run of days', () => {
    expect(whenLabel(ev('2026-12-01', null))).toBe('Tue, Dec 1 · All day')
    expect(whenLabel(ev('2026-11-30', null, null, { event_end_date: '2026-12-03' }))).toBe('Mon, Nov 30 – Wed, Dec 2 · All day')
  })
})

describe('days shown at a time', () => {
  it('offers two choices on a phone and two on a desktop', () => {
    expect(DAYS_SHOWN_OPTIONS.mobile).toEqual([2, 3])
    expect(DAYS_SHOWN_OPTIONS.desktop).toEqual([5, 7])
  })

  it('keeps a stored choice that is valid for the device', () => {
    expect(daysShownOr(3, 'mobile')).toBe(3)
    expect(daysShownOr(7, 'desktop')).toBe(7)
  })

  it('falls back to the first choice for anything else, including the other device\'s choices', () => {
    expect(daysShownOr(null, 'mobile')).toBe(2)
    expect(daysShownOr(undefined, 'desktop')).toBe(5)
    expect(daysShownOr(5, 'mobile')).toBe(2)
    expect(daysShownOr(3, 'desktop')).toBe(5)
    expect(daysShownOr('3', 'mobile')).toBe(2)
    expect(daysShownOr(NaN, 'mobile')).toBe(2)
  })
})

describe('lockedAxis', () => {
  it('goes sideways once more than 45% of the movement is horizontal', () => {
    expect(lockedAxis(46, 54)).toBe('horizontal')
    expect(lockedAxis(50, 50)).toBe('horizontal')
    expect(lockedAxis(-80, 20)).toBe('horizontal')
    expect(lockedAxis(30, 0)).toBe('horizontal')
  })

  it('goes up and down at 45% or less', () => {
    expect(lockedAxis(45, 55)).toBe('vertical')
    expect(lockedAxis(40, -60)).toBe('vertical')
    expect(lockedAxis(0, 30)).toBe('vertical')
  })

  it('does not care which way the finger went', () => {
    expect(lockedAxis(-60, -40)).toBe('horizontal')
    expect(lockedAxis(-30, 70)).toBe('vertical')
  })

  it('has no direction for no movement', () => {
    expect(lockedAxis(0, 0)).toBe('vertical')
  })
})

describe('clampIndex', () => {
  it('keeps the first day in view to the days there are', () => {
    expect(clampIndex(5, 90, 2)).toBe(5)
    expect(clampIndex(-1, 90, 2)).toBe(0)
    expect(clampIndex(-0.4, 90, 2)).toBe(0)
    expect(clampIndex(200, 90, 2)).toBe(88)
    expect(clampIndex(88, 90, 3)).toBe(87)
  })

  it('rounds to a whole day', () => {
    expect(clampIndex(2.4, 90, 2)).toBe(2)
    expect(clampIndex(2.6, 90, 2)).toBe(3)
  })

  it('copes with fewer days than fit', () => {
    expect(clampIndex(3, 2, 5)).toBe(0)
  })
})

describe('dragVelocity', () => {
  const drag = (...points: [number, number][]) => points.map(([t, x]) => ({ t, x }))

  it('is how fast the content moved over the end of the drag, positive towards later days', () => {
    expect(dragVelocity(drag([0, 300], [50, 250], [100, 200]), 110)).toBeCloseTo(1)
    expect(dragVelocity(drag([0, 100], [50, 150], [100, 200]), 110)).toBeCloseTo(-1)
  })

  it('only counts the last 100ms', () => {
    // slow at first, fast at the end
    expect(dragVelocity(drag([0, 300], [200, 295], [250, 290], [300, 190]), 310)).toBeCloseTo(2)
  })

  it('is nothing for a finger that rested before it lifted', () => {
    expect(dragVelocity(drag([0, 300], [50, 250], [100, 200]), 200)).toBe(0)
  })

  it('is nothing without two samples, or with samples at the same instant', () => {
    expect(dragVelocity([], 10)).toBe(0)
    expect(dragVelocity(drag([5, 100]), 10)).toBe(0)
    expect(dragVelocity(drag([5, 100], [5, 50]), 10)).toBe(0)
  })

  it('is capped', () => {
    expect(dragVelocity(drag([0, 1000], [10, 0]), 12)).toBe(3)
    expect(dragVelocity(drag([0, 0], [10, 1000]), 12)).toBe(-3)
  })
})

describe('flingIndex', () => {
  it('settles on the nearest day when let go slowly', () => {
    expect(flingIndex(100, 0, 100, 90, 2)).toBe(1)
    expect(flingIndex(140, 0, 100, 90, 2)).toBe(1)
    expect(flingIndex(160, 0, 100, 90, 2)).toBe(2)
  })

  it('carries a flick on to later or earlier days', () => {
    expect(flingIndex(100, 1, 100, 90, 2)).toBe(4) // 100 + 250 = 350 -> day 3.5 -> 4
    expect(flingIndex(500, -1, 100, 90, 2)).toBe(3) // 500 - 250 = 250 -> 2.5 -> 3
  })

  it('stops at the first and last day', () => {
    expect(flingIndex(50, -3, 100, 90, 2)).toBe(0)
    expect(flingIndex(8700, 3, 100, 90, 2)).toBe(88)
  })
})

describe('rubberBand', () => {
  it('follows the finger exactly within the days there are', () => {
    expect(rubberBand(0, 1000)).toBe(0)
    expect(rubberBand(400, 1000)).toBe(400)
    expect(rubberBand(1000, 1000)).toBe(1000)
  })

  it('gives way past either end', () => {
    expect(rubberBand(-100, 1000)).toBeCloseTo(-35)
    expect(rubberBand(1100, 1000)).toBeCloseTo(1035)
  })

  it('never goes as far as the finger', () => {
    expect(Math.abs(rubberBand(-500, 1000))).toBeLessThan(500)
    expect(rubberBand(1500, 1000) - 1000).toBeLessThan(500)
  })
})

describe('picking a time frame', () => {
  const frame = (startMin: number, endMin: number) => ({ date: '2026-12-01', startMin, endMin })

  it('snaps to quarter hours', () => {
    expect([0, 6, 8, 22, 23, 38].map(snapMinutes)).toEqual([0, 0, 15, 15, 30, 45])
  })

  it('starts a tap off as half an hour from the quarter hour it fell in', () => {
    expect(newSelection('2026-12-01', 13 * 60 + 10)).toEqual(frame(13 * 60, 13 * 60 + 30))
    expect(newSelection('2026-12-01', 13 * 60 + 44)).toEqual(frame(13 * 60 + 30, 14 * 60))
  })

  it('keeps a frame started near midnight inside the day', () => {
    expect(newSelection('2026-12-01', 23 * 60 + 50)).toEqual(frame(23 * 60 + 30, 24 * 60))
    expect(newSelection('2026-12-01', 0)).toEqual(frame(0, 30))
  })

  it('moves a frame without changing how long it is', () => {
    expect(moveSelection(frame(600, 690), 721)).toEqual(frame(720, 810))
  })

  it('does not move a frame out of the day', () => {
    expect(moveSelection(frame(600, 690), -200)).toEqual(frame(0, 90))
    expect(moveSelection(frame(600, 690), 5000)).toEqual(frame(1350, 1440))
  })

  it('drags the top edge and leaves the bottom where it is', () => {
    expect(resizeSelection(frame(600, 660), 'top', 543)).toEqual(frame(540, 660))
  })

  it('drags the bottom edge and leaves the top where it is', () => {
    expect(resizeSelection(frame(600, 660), 'bottom', 777)).toEqual(frame(600, 780))
  })

  it('never makes a frame shorter than a quarter of an hour, or lets an edge cross the other', () => {
    expect(resizeSelection(frame(600, 660), 'top', 900)).toEqual(frame(645, 660))
    expect(resizeSelection(frame(600, 660), 'bottom', 100)).toEqual(frame(600, 615))
  })

  it('keeps stretched edges inside the day', () => {
    expect(resizeSelection(frame(600, 660), 'top', -50)).toEqual(frame(0, 660))
    expect(resizeSelection(frame(600, 660), 'bottom', 9999)).toEqual(frame(600, 1440))
  })

  it('is what the new-event form starts from', () => {
    expect(selectionDraft(frame(13 * 60 + 15, 14 * 60 + 45))).toEqual({ date: '2026-12-01', time: '13:15', duration: 90 })
    expect(selectionDraft(frame(0, 30))).toEqual({ date: '2026-12-01', time: '00:00', duration: 30 })
    expect(selectionDraft(frame(1425, 1440))).toEqual({ date: '2026-12-01', time: '23:45', duration: 15 })
  })
})

describe('dayIndex', () => {
  it('counts days between dates, either way', () => {
    expect(dayIndex('2026-12-01', '2026-12-01')).toBe(0)
    expect(dayIndex('2026-12-01', '2027-07-12')).toBe(223)
    expect(dayIndex('2026-12-01', '2026-11-01')).toBe(-30)
  })
})
