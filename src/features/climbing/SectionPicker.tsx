import type { ClimbingSection } from '../../supabase'
import { haptic } from '../../lib/haptics'
import { Chip, ChipWrap } from '../calendar/chips'

type Props = {
  sections: ClimbingSection[]
  // The chosen sections: any number, none included.
  value: string[]
  onChange: (sectionIds: string[]) => void
}

// Optional: tags a session with the gym sections it was in, picked from those set up in Settings.
// Each tap turns one on or off, so several can be chosen. Nothing to pick from (none set up yet)
// shows nothing at all.
export default function SectionPicker({ sections, value, onChange }: Props) {
  if (sections.length === 0) return null

  function toggle(id: string) {
    haptic('selection')
    onChange(value.includes(id) ? value.filter(v => v !== id) : [...value, id])
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-muted-foreground">
        Gym sections <span className="font-normal">(optional, pick any)</span>
      </p>
      <ChipWrap>
        {sections.map(s => (
          <Chip key={s.id} selected={value.includes(s.id)} onClick={() => toggle(s.id)}>
            {s.label}
          </Chip>
        ))}
      </ChipWrap>
    </div>
  )
}
