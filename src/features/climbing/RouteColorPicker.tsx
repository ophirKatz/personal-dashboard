import { Check } from 'lucide-react'
import { cn } from '../../utils'
import { haptic } from '../../lib/haptics'
import { ROUTE_COLORS, findRouteColor } from './routeColors'

type PickerProps = {
  value: string | null
  onChange: (color: string | null) => void
  className?: string
}

// One row of swatches. Tapping the chosen one again clears it: a colour is always optional.
export default function RouteColorPicker({ value, onChange, className }: PickerProps) {
  return (
    <div role="group" aria-label="Route color" className={cn('flex justify-between', className)}>
      {ROUTE_COLORS.map(c => {
        const selected = c.key === value
        return (
          <button
            key={c.key}
            type="button"
            aria-label={c.label}
            aria-pressed={selected}
            onClick={() => { haptic('selection'); onChange(selected ? null : c.key) }}
            style={{ backgroundColor: c.hex, color: c.fg }}
            className={cn(
              'flex h-8 w-8 items-center justify-center rounded-full border border-black/20 transition-transform active:scale-90 dark:border-white/30',
              selected && 'ring-2 ring-foreground',
            )}
          >
            {selected && <Check className="h-4 w-4" strokeWidth={3} />}
          </button>
        )
      })}
    </div>
  )
}

// A climb's colour as a small dot. A stored name that is not in the palette is shown as text rather
// than dropped; no colour shows nothing.
export function RouteColorDot({ color, className }: { color: string | null; className?: string }) {
  if (!color) return null
  const found = findRouteColor(color)
  if (!found) return <span className="text-xs text-muted-foreground">{color}</span>
  return (
    <span
      role="img"
      aria-label={`${found.label} route`}
      title={found.label}
      style={{ backgroundColor: found.hex }}
      className={cn('inline-block h-4 w-4 shrink-0 rounded-full border border-black/20 dark:border-white/30', className)}
    />
  )
}
