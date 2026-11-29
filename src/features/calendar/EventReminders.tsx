import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { Chip, ChipWrap } from './chips'

const PRESETS = [
  { days: 1, label: '1 day' },
  { days: 2, label: '2 days' },
  { days: 7, label: '1 week' },
]

const label = (days: number) => (days === 1 ? '1 day' : days === 7 ? '1 week' : `${days} days`)

// Reminders, as the number of days before the event. The usual ones toggle with a tap; any other
// number of days is added below and shows up as a chip of its own.
export default function EventReminders({ days, onChange, disabled = false }: {
  days: number[]
  onChange: (days: number[]) => void
  disabled?: boolean
}) {
  const [custom, setCustom] = useState('')
  const [error, setError] = useState('')

  const toggle = (d: number) => onChange(days.includes(d) ? days.filter(x => x !== d) : [...days, d].sort((a, b) => a - b))
  const extra = days.filter(d => !PRESETS.some(p => p.days === d))

  function addCustom() {
    const n = parseInt(custom, 10)
    if (!custom.trim() || isNaN(n) || n <= 0) return setError('Enter a number of days')
    if (n > 365) return setError('At most 365 days')
    if (!days.includes(n)) toggle(n)
    setCustom('')
    setError('')
  }

  return (
    <div className="space-y-2.5">
      <ChipWrap>
        {PRESETS.map(p => (
          <Chip key={p.days} selected={days.includes(p.days)} onClick={() => toggle(p.days)} disabled={disabled}>{p.label} before</Chip>
        ))}
        {extra.map(d => (
          <Chip key={d} selected onClick={() => toggle(d)} disabled={disabled} aria-label={`Remove the reminder ${label(d)} before`}>{label(d)} before ✕</Chip>
        ))}
      </ChipWrap>
      <div className="flex gap-2">
        <Input
          type="number"
          inputMode="numeric"
          min="1"
          max="365"
          placeholder="Other: days before"
          aria-label="Days before"
          value={custom}
          onChange={e => { setCustom(e.target.value); setError('') }}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addCustom() } }}
          disabled={disabled}
          className="h-10"
        />
        <Button type="button" variant="outline" onClick={addCustom} disabled={disabled || !custom.trim()} className="h-10" aria-label="Add reminder">
          <Plus className="h-4 w-4" />
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
