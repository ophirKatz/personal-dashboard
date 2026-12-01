import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { CLIMB_RESULT_BADGE, CLIMB_RESULT_LABEL, type ClimbResult } from './climbResult'
import RouteColorPicker, { RouteColorDot } from './RouteColorPicker'

type Attempt = { grade: string; result: ClimbResult; color: string | null }

type Props = {
  attempts: Attempt[]
  onToggleResult: (index: number) => void
  onRemove: (index: number) => void
  // Lets a row's colour be set or cleared after the fact: tapping its dot opens the swatches.
  onSetColor: (index: number, color: string | null) => void
  // Reserve a fixed-height area (even when empty) so adding an attempt never
  // resizes a bottom-anchored sheet and shifts the controls above the list
  fixedHeight?: boolean
}

export default function AttemptsList({ attempts, onToggleResult, onRemove, onSetColor, fixedHeight = false }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const prevCount = useRef(attempts.length)
  // The row whose swatches are open. Rows are told apart by position, so adding or removing one closes it.
  const [colorOpen, setColorOpen] = useState<number | null>(null)

  // Keep the newest attempt in view once the list outgrows its fixed height
  useEffect(() => {
    const el = scrollRef.current
    if (el && attempts.length > prevCount.current) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    }
    prevCount.current = attempts.length
    setColorOpen(null)
  }, [attempts.length])

  // The swatches open below their row, which may sit at the bottom edge of the list: bring them into view
  useEffect(() => {
    if (colorOpen === null) return
    scrollRef.current?.querySelector('[data-colors-open]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [colorOpen])

  if (attempts.length === 0 && !fixedHeight) return null

  return (
    <div className={fixedHeight ? 'flex h-52 flex-col space-y-2' : 'space-y-2'}>
      <p className="text-sm font-medium">{attempts.length} attempt{attempts.length !== 1 ? 's' : ''}</p>
      {attempts.length === 0 ? (
        <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground">
          Tap a grade to log an attempt
        </div>
      ) : (
        <div
          ref={scrollRef}
          className={`space-y-1.5 overflow-y-auto ${fixedHeight ? 'min-h-0 flex-1 overscroll-contain' : 'max-h-48'}`}
        >
          {attempts.map((a, i) => (
            <div
              key={i}
              data-colors-open={colorOpen === i || undefined}
              className="px-3 py-2 bg-card border border-border rounded-lg animate-in fade-in-0 slide-in-from-top-1 duration-200"
            >
              <div className="flex items-center gap-3">
                <button
                  onClick={() => onToggleResult(i)}
                  className={`text-xs font-bold px-2 py-0.5 rounded-full ${CLIMB_RESULT_BADGE[a.result]}`}
                >
                  {CLIMB_RESULT_LABEL[a.result]}
                </button>
                <span className="font-medium text-sm">{a.grade}</span>
                <button
                  type="button"
                  onClick={() => setColorOpen(open => (open === i ? null : i))}
                  aria-label={a.color ? `Route color ${a.color}, change` : 'Add route color'}
                  aria-expanded={colorOpen === i}
                  className="flex h-6 min-w-6 items-center justify-center rounded-full"
                >
                  {a.color
                    ? <RouteColorDot color={a.color} className="h-5 w-5" />
                    : <span className="block h-5 w-5 rounded-full border border-dashed border-muted-foreground/60" />}
                </button>
                <button onClick={() => onRemove(i)} className="ml-auto text-muted-foreground hover:text-destructive">
                  <X className="h-4 w-4" />
                </button>
              </div>
              {colorOpen === i && (
                <RouteColorPicker
                  className="mt-2.5 mb-0.5"
                  value={a.color}
                  onChange={color => { onSetColor(i, color); setColorOpen(null) }}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
