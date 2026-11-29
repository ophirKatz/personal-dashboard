import { useEffect, useRef, type PointerEvent, type RefObject } from 'react'
import { clampIndex, dragVelocity, flingIndex, lockedAxis, type DragSample } from './daysGrid'

// Sideways scrolling for the Days grid on a touch screen.
//
// The grid scrolls natively up and down only (`touch-action: pan-y`), so a swipe the browser takes
// goes up and down and its sideways part is ignored. A swipe the browser leaves to us is a sideways
// one (see lockedAxis); we follow the finger with it, and on lifting carry it on a little and settle
// on a whole day. Mice and trackpads scroll natively in both directions, and snap to days with CSS.

const AXIS_SLOP_PX = 12 // how far a finger moves before the direction of the swipe is decided

type Drag = {
  id: number
  startX: number
  startY: number
  // Where the sideways drag is measured from: where the finger was when it was decided to be one.
  originX: number
  originLeft: number
  mode: 'pending' | 'horizontal' | 'vertical'
  samples: DragSample[]
}

export function useDaysPan(
  scrollRef: RefObject<HTMLElement>,
  { columnPx, count, visible }: { columnPx: number; count: number; visible: number },
) {
  // Read when a swipe ends or an animation starts, not when the handlers were made.
  const latest = useRef({ columnPx, count, visible })
  latest.current = { columnPx, count, visible }
  const dragRef = useRef<Drag | null>(null)
  const frameRef = useRef<number>()

  // CSS snapping fights a scroll position that is being set from script (it pulls it to the nearest
  // day at once), so it is switched off while we move the grid and back on once it is at rest on a day.
  function setSnap(on: boolean) {
    const el = scrollRef.current
    if (el) el.style.scrollSnapType = on ? '' : 'none'
  }

  function stop() {
    if (frameRef.current !== undefined) cancelAnimationFrame(frameRef.current)
    frameRef.current = undefined
  }

  useEffect(() => stop, [])

  // Scrolls so that day `index` is the first in view.
  function goToIndex(index: number) {
    const el = scrollRef.current
    if (!el) return
    const { columnPx, count, visible } = latest.current
    const target = clampIndex(index, count, visible) * columnPx
    const from = el.scrollLeft
    const distance = Math.abs(target - from)
    stop()
    if (distance < 1) {
      el.scrollLeft = target
      setSnap(true)
      return
    }
    const ms = 180 + Math.min(distance / columnPx, 4) * 40
    const started = performance.now()
    setSnap(false)
    const step = (now: number) => {
      const progress = Math.min(1, (now - started) / ms)
      el.scrollLeft = from + (target - from) * (1 - (1 - progress) ** 3)
      if (progress < 1) {
        frameRef.current = requestAnimationFrame(step)
      } else {
        frameRef.current = undefined
        setSnap(true)
      }
    }
    frameRef.current = requestAnimationFrame(step)
  }

  function onPointerDown(e: PointerEvent) {
    const el = scrollRef.current
    if (!el || e.pointerType === 'mouse' || !e.isPrimary) return
    stop() // a finger landing on a grid that is still coasting catches it
    dragRef.current = {
      id: e.pointerId, startX: e.clientX, startY: e.clientY, originX: e.clientX, originLeft: el.scrollLeft,
      mode: 'pending', samples: [{ t: e.timeStamp, x: e.clientX }],
    }
  }

  function onPointerMove(e: PointerEvent) {
    const el = scrollRef.current
    const drag = dragRef.current
    if (!el || !drag || e.pointerId !== drag.id) return
    if (drag.mode === 'pending') {
      const dx = e.clientX - drag.startX
      const dy = e.clientY - drag.startY
      if (Math.abs(dx) + Math.abs(dy) < AXIS_SLOP_PX) return
      if (lockedAxis(dx, dy) === 'vertical') {
        drag.mode = 'vertical' // the browser scrolls it up and down
        return
      }
      drag.mode = 'horizontal'
      drag.originX = e.clientX
      drag.originLeft = el.scrollLeft
      setSnap(false)
    }
    if (drag.mode !== 'horizontal') return
    el.scrollLeft = drag.originLeft - (e.clientX - drag.originX)
    drag.samples.push({ t: e.timeStamp, x: e.clientX })
    if (drag.samples.length > 24) drag.samples.shift()
  }

  function endDrag(e: PointerEvent, cancelled: boolean) {
    const el = scrollRef.current
    const drag = dragRef.current
    if (!el || !drag || e.pointerId !== drag.id) return
    dragRef.current = null
    const { columnPx, count, visible } = latest.current
    if (drag.mode === 'horizontal') {
      const velocity = cancelled ? 0 : dragVelocity(drag.samples, e.timeStamp)
      goToIndex(flingIndex(el.scrollLeft, velocity, columnPx, count, visible))
    } else if (el.style.scrollSnapType === 'none') {
      // Caught the grid mid-animation without dragging it: finish the job.
      goToIndex(clampIndex(el.scrollLeft / columnPx, count, visible))
    }
  }

  return {
    goToIndex,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: (e: PointerEvent) => endDrag(e, false),
      onPointerCancel: (e: PointerEvent) => endDrag(e, true),
    },
  }
}
