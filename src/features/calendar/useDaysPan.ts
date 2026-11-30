import { useEffect, useRef, type RefObject } from 'react'
import { clampIndex, dragVelocity, flingIndex, lockedAxis, rubberBand, type DragSample } from './daysGrid'

// Sideways movement for the Days grid.
//
// The days are not a scroller: they sit in a track that is moved with a transform (the way carousels
// such as Swiper and Embla do it, which is what holds up on iOS), while the hours scroll natively up
// and down in a plain vertical scroller. A swipe is decided on its first movement (see lockedAxis):
// sideways, and we take it over and follow the finger, never scrolling up or down while we do; any
// other, and we leave it alone, so the browser scrolls the hours and ignores the sideways part.
// Releasing carries a flick on a little and settles on a whole day.
//
// `offset` is how far the track has moved to the left, in px: day `i` is the first in view at i * columnPx.

const AXIS_SLOP_PX = 6 // how far a finger moves before the direction of the swipe is decided
const WHEEL_SETTLE_MS = 140 // how long after the last trackpad movement the grid settles on a day
const LINE_PX = 16 // what one "line" of a mouse wheel is worth

type Geometry = { columnPx: number; count: number; visible: number }

type Gesture = {
  startX: number
  startY: number
  mode: 'pending' | 'horizontal' | 'vertical'
  // The finger landed on days that were still coasting to a stop, and stopped them wherever they were.
  caught: boolean
  // Where the sideways drag is measured from: where the finger was when it was decided to be one.
  originX: number
  originOffset: number
  samples: DragSample[]
}

export function useDaysPan(
  // The element that takes the swipes: everything that moves, and the hours around it.
  surfaceRef: RefObject<HTMLElement>,
  // The elements that are moved (the day names and the hours move together).
  trackRefs: RefObject<HTMLElement>[],
  geometry: Geometry,
  // Told the offset each time it changes (also while it is being animated).
  onOffset: (offset: number) => void,
) {
  // Read by the listeners below, which are made once; they only ever use refs, never stale values.
  const latest = useRef({ geometry, trackRefs, onOffset })
  latest.current = { geometry, trackRefs, onOffset }
  const offsetRef = useRef(0)
  const frameRef = useRef<number>()

  function maxOffset() {
    const { columnPx, count, visible } = latest.current.geometry
    return Math.max(0, (count - visible) * columnPx)
  }

  // Moves the days. May be outside 0..maxOffset while a drag is being rubber-banded.
  function show(offset: number) {
    offsetRef.current = offset
    const transform = `translate3d(${-offset}px, 0, 0)`
    for (const ref of latest.current.trackRefs) if (ref.current) ref.current.style.transform = transform
    latest.current.onOffset(offset)
  }

  function stopAnimation() {
    if (frameRef.current !== undefined) cancelAnimationFrame(frameRef.current)
    frameRef.current = undefined
  }

  function animateTo(target: number, ms: number) {
    stopAnimation()
    const from = offsetRef.current
    if (Math.abs(target - from) < 0.5) {
      show(target)
      return
    }
    const started = performance.now()
    const step = (now: number) => {
      const progress = Math.max(0, Math.min(1, (now - started) / ms))
      show(from + (target - from) * (1 - (1 - progress) ** 3))
      frameRef.current = progress < 1 ? requestAnimationFrame(step) : undefined
    }
    frameRef.current = requestAnimationFrame(step)
  }

  // Scrolls so that day `index` is the first in view.
  function goToIndex(index: number) {
    const { columnPx, count, visible } = latest.current.geometry
    const target = clampIndex(index, count, visible) * columnPx
    animateTo(target, 180 + Math.min(Math.abs(target - offsetRef.current) / columnPx, 4) * 40)
  }

  // Puts the days at `offset` at once (kept to the days there are).
  function setOffsetNow(offset: number) {
    stopAnimation()
    show(Math.max(0, Math.min(offset, maxOffset())))
  }

  useEffect(() => {
    const surface = surfaceRef.current
    if (!surface) return
    let gesture: Gesture | null = null
    let wheelTimer: number | undefined

    function settleOnADay(velocity: number) {
      const { columnPx, count, visible } = latest.current.geometry
      goToIndex(flingIndex(offsetRef.current, velocity, columnPx, count, visible))
    }

    function onTouchStart(e: TouchEvent) {
      if (e.touches.length !== 1) { gesture = null; return } // pinching and the like: the browser's
      // Something on the grid that is dragged on its own (the frame picked to make an event in).
      if ((e.target as Element | null)?.closest('[data-no-pan]')) { gesture = null; return }
      const caught = frameRef.current !== undefined
      stopAnimation() // a finger landing on a grid that is still coasting catches it
      const touch = e.touches[0]
      gesture = {
        startX: touch.clientX, startY: touch.clientY, mode: 'pending', caught,
        originX: touch.clientX, originOffset: offsetRef.current, samples: [{ t: e.timeStamp, x: touch.clientX }],
      }
    }

    function onTouchMove(e: TouchEvent) {
      const g = gesture
      if (!g || e.touches.length !== 1) return
      const touch = e.touches[0]
      if (g.mode === 'pending') {
        const dx = touch.clientX - g.startX
        const dy = touch.clientY - g.startY
        if (Math.abs(dx) + Math.abs(dy) < AXIS_SLOP_PX) return
        g.mode = lockedAxis(dx, dy)
        g.originX = touch.clientX
        g.originOffset = offsetRef.current
        if (g.mode === 'vertical' && g.caught) {
          // Not going to be dragged sideways after all: don't leave the days stopped between two days.
          g.caught = false
          settleOnADay(0)
        }
      }
      if (g.mode !== 'horizontal') return // the browser scrolls the hours; it ignores the sideways part
      if (e.cancelable) e.preventDefault() // and does not scroll them at all while we have the swipe
      show(rubberBand(g.originOffset - (touch.clientX - g.originX), maxOffset()))
      g.samples.push({ t: e.timeStamp, x: touch.clientX })
      if (g.samples.length > 24) g.samples.shift()
    }

    function onTouchEnd(e: TouchEvent) {
      const g = gesture
      gesture = null
      if (!g) return
      if (g.mode !== 'horizontal') {
        if (g.caught) settleOnADay(0) // a tap that only stopped the days
        return
      }
      settleOnADay(e.type === 'touchcancel' ? 0 : dragVelocity(g.samples, e.timeStamp))
    }

    // A trackpad or a shift-wheel moves the days sideways; a plain wheel scrolls the hours.
    function onWheel(e: WheelEvent) {
      const unit = e.deltaMode === 1 ? LINE_PX : 1
      const dx = e.deltaX * unit
      if (e.ctrlKey || Math.abs(dx) <= Math.abs(e.deltaY * unit)) return
      e.preventDefault() // also keeps the browser from taking a sideways swipe as "back"
      stopAnimation()
      show(Math.max(0, Math.min(offsetRef.current + dx, maxOffset())))
      window.clearTimeout(wheelTimer)
      wheelTimer = window.setTimeout(() => settleOnADay(0), WHEEL_SETTLE_MS)
    }

    surface.addEventListener('touchstart', onTouchStart, { passive: true })
    surface.addEventListener('touchmove', onTouchMove, { passive: false })
    surface.addEventListener('touchend', onTouchEnd)
    surface.addEventListener('touchcancel', onTouchEnd)
    surface.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      surface.removeEventListener('touchstart', onTouchStart)
      surface.removeEventListener('touchmove', onTouchMove)
      surface.removeEventListener('touchend', onTouchEnd)
      surface.removeEventListener('touchcancel', onTouchEnd)
      surface.removeEventListener('wheel', onWheel)
      window.clearTimeout(wheelTimer)
      stopAnimation()
    }
  }, [])

  return { goToIndex, setOffsetNow }
}
