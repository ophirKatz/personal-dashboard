import { useEffect, useRef, useState } from 'react'
import { Heart, Lightbulb, Undo2, ZoomIn, ZoomOut } from 'lucide-react'
import { cn } from '../../../utils'
import { haptic } from '../../../lib/haptics'
import { Button } from '../../../components/ui/button'
import {
  canExit,
  DIR_STEP,
  nextExitable,
  rayCells,
  type PointerArrow,
  type PointersLevel,
} from '../puzzles/pointers'

const S = 40
const COLORS = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316']
const LIVES = 3
const MAX_ZOOM = 6
const DRAG_PX = 6

type View = { s: number; tx: number; ty: number }
type Pt = [number, number]

/** Part of a polyline between two arc-length offsets from its start. */
function slicePath(pts: Pt[], from: number, to: number): Pt[] {
  const out: Pt[] = []
  let at = 0
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = pts[i]
    const [x2, y2] = pts[i + 1]
    const len = Math.hypot(x2 - x1, y2 - y1)
    const a = Math.max(from, at)
    const b = Math.min(to, at + len)
    if (b >= a && len > 0) {
      const f = (d: number): Pt => [x1 + ((x2 - x1) * (d - at)) / len, y1 + ((y2 - y1) * (d - at)) / len]
      if (out.length === 0) out.push(f(a))
      out.push(f(b))
    }
    at += len
  }
  return out
}

function distToSegment(px: number, py: number, [x1, y1]: Pt, [x2, y2]: Pt): number {
  const dx = x2 - x1
  const dy = y2 - y1
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2))
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}

function flyDistance(level: PointersLevel, a: PointerArrow): number {
  return (rayCells(level, a).length + a.cells.length + 1) * S
}
function flyMs(level: PointersLevel, a: PointerArrow): number {
  return Math.min(1100, 300 + (flyDistance(level, a) / S) * 22)
}

/** An arrow sliding off the board: every point of its body follows the path the head takes. */
function FlyingArrow({ arrow, level, color, k }: { arrow: PointerArrow; level: PointersLevel; color: string; k: number }) {
  const [d, setD] = useState(0)
  const [dr, dc] = DIR_STEP[arrow.dir]
  const dist = flyDistance(level, arrow)
  const ms = flyMs(level, arrow)
  useEffect(() => {
    const start = performance.now()
    let raf = requestAnimationFrame(function step(now) {
      const t = Math.min(1, (now - start) / ms)
      setD(dist * t * t)
      if (t < 1) raf = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(raf)
  }, [dist, ms])

  const pts: Pt[] = arrow.cells.map(([r, c]) => [c * S + S / 2, r * S + S / 2])
  const [hx, hy] = pts[pts.length - 1]
  pts.push([hx + dc * dist, hy + dr * dist])
  const bodyLen = (arrow.cells.length - 1) * S
  const body = slicePath(pts, d, d + bodyLen).map(p => p.join(',')).join(' ')
  return (
    <g pointerEvents="none">
      {body && <polyline points={body} fill="none" stroke={color} strokeWidth={9 * k} strokeLinecap="round" strokeLinejoin="round" />}
      <polygon points={headShape(arrow, k)} transform={`translate(${dc * d} ${dr * d})`} fill={color} stroke={color} strokeWidth={2 * k} strokeLinejoin="round" />
    </g>
  )
}

function headShape(arrow: PointerArrow, k: number): string {
  const [r, c] = arrow.cells[arrow.cells.length - 1]
  const cx = c * S + S / 2
  const cy = r * S + S / 2
  const [dr, dc] = DIR_STEP[arrow.dir]
  const len = 15 * k
  const half = 11 * k
  // Tip ahead of the head cell's centre, base behind it.
  const tip: [number, number] = [cx + dc * len, cy + dr * len]
  const base: [number, number] = [cx - dc * 3, cy - dr * 3]
  const px = -dr
  const py = dc
  return `${tip[0]},${tip[1]} ${base[0] + px * half},${base[1] + py * half} ${base[0] - px * half},${base[1] - py * half}`
}

export default function PointersBoard({ level, onWin, onRestart }: { level: PointersLevel; onWin: () => void; onRestart: () => void }) {
  const [present, setPresent] = useState<Set<number>>(() => new Set(level.arrows.map((_, i) => i)))
  const [leaving, setLeaving] = useState<Set<number>>(new Set())
  const [history, setHistory] = useState<number[]>([])
  const [shake, setShake] = useState<number | null>(null)
  const [hint, setHint] = useState<number | null>(null)
  const [lives, setLives] = useState(LIVES)
  const timers = useRef<number[]>([])

  // Pinch / wheel to zoom, drag to pan. The view is a scale and offset in board units.
  const W = level.cols * S
  const H = level.rows * S
  const [view, setView] = useState<View>({ s: 1, tx: 0, ty: 0 })
  const svgRef = useRef<SVGSVGElement>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ dist: number } | null>(null)
  const dragged = useRef(false)
  const travel = useRef(0)

  function clampView(v: View): View {
    const s = Math.min(MAX_ZOOM, Math.max(1, v.s))
    return { s, tx: Math.min(0, Math.max(W - W * s, v.tx)), ty: Math.min(0, Math.max(H - H * s, v.ty)) }
  }
  /** Client pixels to board units (before zoom), plus the units-per-pixel ratio. */
  function metrics() {
    const r = svgRef.current!.getBoundingClientRect()
    const scale = Math.min(r.width / W, r.height / H)
    return { r, scale, offX: (r.width - W * scale) / 2, offY: (r.height - H * scale) / 2 }
  }
  function toBoard(clientX: number, clientY: number) {
    const { r, scale, offX, offY } = metrics()
    return { x: (clientX - r.left - offX) / scale, y: (clientY - r.top - offY) / scale }
  }
  function zoomAt(x: number, y: number, factor: number) {
    setView(v => {
      const s = Math.min(MAX_ZOOM, Math.max(1, v.s * factor))
      const wx = (x - v.tx) / v.s
      const wy = (y - v.ty) / v.s
      return clampView({ s, tx: x - wx * s, ty: y - wy * s })
    })
  }
  function zoomCentre(factor: number) {
    zoomAt(W / 2, H / 2, factor)
  }

  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    function onWheel(e: WheelEvent) {
      e.preventDefault()
      const p = toBoard(e.clientX, e.clientY)
      zoomAt(p.x, p.y, e.deltaY < 0 ? 1.15 : 1 / 1.15)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function onPointerDown(e: React.PointerEvent) {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 1) {
      dragged.current = false
      travel.current = 0
    } else {
      dragged.current = true
      const [a, b] = [...pointers.current.values()]
      gesture.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) }
    }
  }
  function onPointerMove(e: React.PointerEvent) {
    const prev = pointers.current.get(e.pointerId)
    if (!prev) return
    const next = { x: e.clientX, y: e.clientY }
    pointers.current.set(e.pointerId, next)
    const { scale } = metrics()
    if (pointers.current.size >= 2 && gesture.current) {
      const [a, b] = [...pointers.current.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      const mid = toBoard((a.x + b.x) / 2, (a.y + b.y) / 2)
      const factor = dist / gesture.current.dist
      gesture.current.dist = dist
      // Pan with the fingers' midpoint, then zoom around it.
      setView(v => clampView({ ...v, tx: v.tx + (e.clientX - prev.x) / 2 / scale, ty: v.ty + (e.clientY - prev.y) / 2 / scale }))
      zoomAt(mid.x, mid.y, factor)
      return
    }
    travel.current += Math.hypot(next.x - prev.x, next.y - prev.y)
    if (travel.current < DRAG_PX) return
    if (!dragged.current) {
      dragged.current = true
      svgRef.current?.setPointerCapture(e.pointerId)
    }
    setView(v => (v.s > 1 ? clampView({ ...v, tx: v.tx + (next.x - prev.x) / scale, ty: v.ty + (next.y - prev.y) / scale }) : v))
  }
  function onPointerEnd(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) gesture.current = null
  }
  const won = present.size === 0
  const over = lives === 0
  // Big boards get thinner lines so they stay readable.
  const k = level.cols > 18 ? 0.4 : level.cols > 12 ? 0.5 : level.cols > 8 ? 0.7 : 1

  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  useEffect(() => {
    if (!won) return
    const t = window.setTimeout(onWin, 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [won])

  function later(fn: () => void, ms: number) {
    timers.current.push(window.setTimeout(fn, ms))
  }

  /** Tap anywhere: the arrow whose line is nearest the finger wins, so crowded boards don't steal taps. */
  function onBoardClick(e: React.MouseEvent) {
    if (dragged.current) { dragged.current = false; return }
    const p = toBoard(e.clientX, e.clientY)
    const x = (p.x - view.tx) / view.s
    const y = (p.y - view.ty) / view.s
    let best = -1
    let bestD = S * 0.8
    for (const i of present) {
      const pts = level.arrows[i].cells.map(([r, c]): Pt => [c * S + S / 2, r * S + S / 2])
      const [hx, hy] = pts[pts.length - 1]
      const [dr, dc] = DIR_STEP[level.arrows[i].dir]
      pts.push([hx + dc * S * 0.5, hy + dr * S * 0.5])
      for (let j = 0; j < pts.length - 1; j++) {
        const d = distToSegment(x, y, pts[j], pts[j + 1])
        if (d < bestD) { bestD = d; best = i }
      }
    }
    if (best >= 0) tap(best)
  }

  function tap(index: number) {
    if (!present.has(index) || over || won) return
    setHint(null)
    if (!canExit(level, present, index)) {
      haptic('warning')
      setLives(l => l - 1)
      setShake(index)
      later(() => setShake(null), 320)
      return
    }
    haptic('medium')
    const next = new Set(present)
    next.delete(index)
    setPresent(next)
    setHistory(h => [...h, index])
    setLeaving(l => new Set(l).add(index))
    later(() => setLeaving(l => { const n = new Set(l); n.delete(index); return n }), flyMs(level, level.arrows[index]))
  }

  function undo() {
    if (history.length === 0) return
    const last = history[history.length - 1]
    setHistory(history.slice(0, -1))
    setLeaving(l => { const n = new Set(l); n.delete(last); return n })
    setPresent(p => new Set(p).add(last))
    setHint(null)
  }

  function showHint() {
    const i = nextExitable(level, present)
    if (i === null) return
    setHint(i)
    later(() => setHint(null), 1600)
  }

  const visible = level.arrows.map((a, i) => ({ a, i })).filter(({ i }) => present.has(i) || leaving.has(i))

  return (
    <div>
      <div className="flex items-center justify-center gap-1 mb-2" aria-label={`${lives} lives left`}>
        {Array.from({ length: LIVES }, (_, i) => (
          <Heart key={i} className={cn('h-5 w-5', i < lives ? 'fill-red-500 text-red-500' : 'text-muted-foreground/40')} />
        ))}
      </div>
      <p className="text-center text-xs text-muted-foreground mb-3">
        Tap an arrow to send it off the board. A blocked arrow costs a life. Pinch to zoom. {present.size} left.
      </p>
      <svg
        ref={svgRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClick={onBoardClick}
        viewBox={`0 0 ${level.cols * S} ${level.rows * S}`}
        className="w-full rounded-2xl bg-sky-100 dark:bg-slate-800 touch-none"
        style={{ maxHeight: '70vh' }}
      >
        <g transform={`translate(${view.tx} ${view.ty}) scale(${view.s})`}>
        {level.cols <= 10 && Array.from({ length: level.rows * level.cols }, (_, i) => (
          <circle key={i} cx={(i % level.cols) * S + S / 2} cy={Math.floor(i / level.cols) * S + S / 2} r={1.6} fill="currentColor" className="text-slate-400/50" />
        ))}
        {visible.map(({ a, i }) => {
          const color = COLORS[i % COLORS.length]
          const exiting = leaving.has(i) && !present.has(i)
          if (exiting) return <FlyingArrow key={i} arrow={a} level={level} color={color} k={k} />
          const points = a.cells.map(([r, c]) => `${c * S + S / 2},${r * S + S / 2}`).join(' ')
          return (
            <g key={i} className={shake === i ? 'game-shake' : undefined} pointerEvents="none">
              {hint === i && (
                <polyline points={points} fill="none" stroke="#facc15" strokeWidth={17 * k} strokeLinecap="round" strokeLinejoin="round" opacity={0.8}>
                  <animate attributeName="opacity" values="0.3;0.9;0.3" dur="0.8s" repeatCount="indefinite" />
                </polyline>
              )}
              <polyline points={points} fill="none" stroke={color} strokeWidth={9 * k} strokeLinecap="round" strokeLinejoin="round" />
              <polygon points={headShape(a, k)} fill={color} stroke={color} strokeWidth={2 * k} strokeLinejoin="round" />
            </g>
          )
        })}
        </g>
      </svg>

      <div className="flex justify-between mt-6">
        <Button variant="outline" onClick={undo} disabled={history.length === 0 || won || over}>
          <Undo2 className="h-4 w-4" /> Undo
        </Button>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Zoom out" onClick={() => zoomCentre(1 / 1.5)} disabled={view.s <= 1}>
            <ZoomOut className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="icon" aria-label="Zoom in" onClick={() => zoomCentre(1.5)} disabled={view.s >= MAX_ZOOM}>
            <ZoomIn className="h-4 w-4" />
          </Button>
        </div>
        <Button variant="outline" onClick={showHint} disabled={won || over}>
          <Lightbulb className="h-4 w-4 text-yellow-500" /> Hint
        </Button>
      </div>

      {over && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-6">
          <div className="bg-background rounded-2xl p-6 w-full max-w-xs text-center shadow-lg">
            <h2 className="text-xl font-bold">Out of lives</h2>
            <p className="text-sm text-muted-foreground mt-1">Three blocked arrows. Give it another go.</p>
            <Button className="mt-5 w-full" onClick={onRestart}>Try again</Button>
          </div>
        </div>
      )}
    </div>
  )
}
