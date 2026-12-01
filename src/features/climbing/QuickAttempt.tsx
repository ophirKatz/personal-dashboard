import { useState } from 'react'
import { QUICK_LOG_GRADES } from '../../utils'
import { haptic } from '../../lib/haptics'
import RouteColorPicker from './RouteColorPicker'

type Props = {
  // `color` is the route colour picked above the grades, or null when none is.
  onAdd: (grade: string, color: string | null) => void
}

export default function QuickAttempt({ onAdd }: Props) {
  // Stays picked between taps, so a run of routes of one colour is one tap each. Tap it again to clear.
  const [color, setColor] = useState<string | null>(null)

  function handleAdd(grade: string) {
    haptic('selection')
    onAdd(grade, color)
  }

  return (
    <div className="bg-muted/50 rounded-2xl p-4 space-y-3">
      <p className="text-sm font-medium text-muted-foreground">Quick add attempt</p>
      <div className="space-y-1.5">
        <p className="text-xs text-muted-foreground">Route color (optional)</p>
        <RouteColorPicker value={color} onChange={setColor} />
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
