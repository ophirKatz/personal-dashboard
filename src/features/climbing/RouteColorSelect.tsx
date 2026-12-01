import { useState, type ReactNode } from 'react'
import type { ClimbingRouteColor } from '../../supabase'
import { cn } from '../../utils'
import { haptic } from '../../lib/haptics'
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover'
import { Chip } from '../calendar/chips'

// A route colour as a small dot. Give it a `label` where the dot is all that says which colour it is.
export function ColorDot({ hex, label, className }: { hex: string; label?: string; className?: string }) {
  return (
    <span
      {...(label ? { role: 'img', 'aria-label': label, title: label } : { 'aria-hidden': true })}
      style={{ backgroundColor: hex }}
      className={cn('inline-block h-4 w-4 shrink-0 rounded-full border border-black/20 dark:border-white/30', className)}
    />
  )
}

type Props = {
  colors: ClimbingRouteColor[]
  value: string | null
  onChange: (colorId: string | null) => void
  // What is tapped to open the selector: a button, which is given to the popover as its trigger.
  children: ReactNode
  align?: 'start' | 'center' | 'end'
}

// Picks one of the user's route colours, or none. Opens from its trigger rather than taking space of
// its own, and closes on choosing. What colours exist is set up in Settings, not here.
export default function RouteColorSelect({ colors, value, onChange, children, align = 'end' }: Props) {
  const [open, setOpen] = useState(false)

  function choose(id: string | null) {
    haptic('selection')
    onChange(id)
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      {/* However many colours there are, never taller than the room on screen (or 18rem): it scrolls instead */}
      <PopoverContent
        align={align}
        collisionPadding={12}
        className="w-72 max-h-[min(var(--radix-popover-content-available-height),18rem)] overflow-y-auto overscroll-contain p-2.5"
      >
        <div role="group" aria-label="Route color" className="flex flex-wrap gap-1.5">
          <Chip selected={value === null} onClick={() => choose(null)} className="h-9 px-3">None</Chip>
          {colors.map(c => (
            <Chip key={c.id} selected={c.id === value} onClick={() => choose(c.id)} className="h-9 px-3">
              <ColorDot hex={c.hex} />
              {c.label}
            </Chip>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
