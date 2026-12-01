import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { ClimbingRouteColor } from '../../supabase'
import { QUICK_LOG_GRADES } from '../../utils'
import { haptic } from '../../lib/haptics'
import RouteColorSelect, { ColorDot } from './RouteColorSelect'

type Props = {
  // The user's route colours. With none set up there is nothing to pick, and no colour control is shown.
  colors: ClimbingRouteColor[]
  // `colorId` is the route colour chosen for the attempt, or null when none is.
  onAdd: (grade: string, colorId: string | null) => void
}

export default function QuickAttempt({ colors, onAdd }: Props) {
  // Stays chosen between taps, so a run of routes of one colour is one tap each. "None" clears it.
  const [colorId, setColorId] = useState<string | null>(null)
  // A colour that no longer exists (deleted in Settings meanwhile) counts as none.
  const color = colors.find(c => c.id === colorId) ?? null

  function handleAdd(grade: string) {
    haptic('selection')
    onAdd(grade, color?.id ?? null)
  }

  return (
    <div className="bg-muted/50 rounded-2xl p-4 space-y-3">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <p className="text-sm font-medium text-muted-foreground">Quick add attempt</p>
        {colors.length > 0 && (
          <RouteColorSelect colors={colors} value={color?.id ?? null} onChange={setColorId}>
            <button
              type="button"
              aria-label={`Route color: ${color?.label ?? 'none'}`}
              className="inline-flex h-8 max-w-[11rem] items-center gap-1.5 rounded-full border border-input bg-background px-3 text-xs font-medium"
            >
              {color
                ? <ColorDot hex={color.hex} />
                : <span aria-hidden className="inline-block h-4 w-4 shrink-0 rounded-full border border-dashed border-muted-foreground/60" />}
              <span className="truncate">{color?.label ?? 'Route color'}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </button>
          </RouteColorSelect>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {QUICK_LOG_GRADES.map(grade => (
          <button
            key={grade}
            onClick={() => handleAdd(grade)}
            className="flex items-center justify-center h-14 rounded-xl bg-card border border-border font-semibold text-base active:scale-95 active:bg-accent transition-transform"
          >
            {grade}
          </button>
        ))}
      </div>
    </div>
  )
}
