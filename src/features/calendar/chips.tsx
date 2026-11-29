// The one-tap choices shared by the quick-add drawer and the detailed event form: days, start times
// and lengths, as chips. Each tap sets the value; "Pick" chips hand over to the phone's own picker.
import { useRef } from 'react'
import { CalendarDays, Clock, Timer } from 'lucide-react'
import { cn } from '../../utils'
import { durationOptions, formatDuration } from '../planner/planner'
import { DURATION_CHOICES, dayChoices, dayLabel } from './quickEvent'

export const chipClass = (selected: boolean) => cn(
  'inline-flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm font-medium transition-colors active:scale-95',
  selected ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background text-foreground hover:bg-accent',
)

type ChipProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & { selected?: boolean; onClick: () => void }

export function Chip({ selected = false, onClick, className, children, ...rest }: ChipProps) {
  return (
    <button type="button" aria-pressed={selected} onClick={onClick} className={cn(chipClass(selected), className)} {...rest}>
      {children}
    </button>
  )
}

export function FieldLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground', className)}>{children}</div>
}

// One line that scrolls sideways instead of wrapping, on a phone. `bleed` lets it run to the edge of a
// padded container. Where there is room (sm and up) it wraps like the other chips, so none is cut off.
export function ChipRow({ children, bleed = '-mx-5 px-5' }: { children: React.ReactNode; bleed?: string }) {
  return <div className={cn('flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0', bleed)}>{children}</div>
}

export function ChipWrap({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap gap-2">{children}</div>
}

// A chip that is really a date or time input laid invisibly over it, so one tap opens the native picker.
function PickChip({ type, value, onPick, selected, label, ariaLabel, icon }: {
  type: 'date' | 'time'
  value: string
  onPick: (value: string) => void
  selected: boolean
  label: string
  ariaLabel: string
  icon: React.ReactNode
}) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <span className={cn(chipClass(selected), 'relative cursor-pointer overflow-hidden')}>
      {icon}
      {label}
      <input
        ref={ref}
        type={type}
        value={value}
        aria-label={ariaLabel}
        onChange={e => e.target.value && onPick(e.target.value)}
        onClick={() => { try { ref.current?.showPicker?.() } catch { /* not allowed right now: the input still works */ } }}
        // 16px: smaller and iOS zooms the page in when the picker opens
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0 text-base"
      />
    </span>
  )
}

export function DayChips({ value, today, onChange, bleed }: { value: string; today: string; onChange: (date: string) => void; bleed?: string }) {
  const days = dayChoices(today)
  const inWeek = days.some(d => d.date === value)
  return (
    <ChipRow bleed={bleed}>
      {days.map(d => <Chip key={d.date} selected={d.date === value} onClick={() => onChange(d.date)}>{d.label}</Chip>)}
      <PickChip
        type="date"
        value={value}
        onPick={onChange}
        selected={!inWeek}
        label={inWeek ? 'Pick date' : dayLabel(value, today)}
        ariaLabel="Pick a date"
        icon={<CalendarDays className="h-4 w-4" />}
      />
    </ChipRow>
  )
}

export function TimeChips({ value, times, onChange }: { value: string | null; times: string[]; onChange: (time: string | null) => void }) {
  // a time that is set but not in the list (picked by hand, or learned from an old event) still gets its chip
  const listed = value === null || times.includes(value)
  return (
    <ChipWrap>
      <Chip selected={value === null} onClick={() => onChange(null)}>All day</Chip>
      {times.map(t => <Chip key={t} selected={t === value} onClick={() => onChange(t)} className="tabular-nums">{t}</Chip>)}
      <PickChip
        type="time"
        value={value ?? '12:00'}
        onPick={onChange}
        selected={!listed}
        label={listed ? 'Other' : value!}
        ariaLabel="Pick a start time"
        icon={<Clock className="h-4 w-4" />}
      />
    </ChipWrap>
  )
}

export function DurationChips({ value, onChange }: { value: number; onChange: (minutes: number) => void }) {
  const listed = DURATION_CHOICES.includes(value)
  return (
    <ChipWrap>
      {DURATION_CHOICES.map(m => <Chip key={m} selected={m === value} onClick={() => onChange(m)}>{formatDuration(m)}</Chip>)}
      {/* "Other": a select laid invisibly over the chip, like PickChip, so one tap opens the native list */}
      <span className={cn(chipClass(!listed), 'relative cursor-pointer overflow-hidden')}>
        <Timer className="h-4 w-4" />
        {listed ? 'Other' : formatDuration(value)}
        <select
          aria-label="Pick a length"
          value={value}
          onChange={e => onChange(Number(e.target.value))}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0 text-base"
        >
          {durationOptions([value]).map(m => <option key={m} value={m}>{formatDuration(m)}</option>)}
        </select>
      </span>
    </ChipWrap>
  )
}
