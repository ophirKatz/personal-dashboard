import type { ClimbingSection } from '../../supabase'
import { haptic } from '../../lib/haptics'
import { Chip, ChipWrap } from '../calendar/chips'

type Props = {
  sections: ClimbingSection[]
  value: string | null
  onChange: (sectionId: string | null) => void
}

// Optional: tags a session with one of the gym sections set up in Settings. Tapping the chosen one
// again clears it. Nothing to pick from (none set up yet) shows nothing at all.
export default function SectionPicker({ sections, value, onChange }: Props) {
  if (sections.length === 0) return null

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-muted-foreground">
        Gym section <span className="font-normal">(optional)</span>
      </p>
      <ChipWrap>
        {sections.map(s => (
          <Chip
            key={s.id}
            selected={s.id === value}
            onClick={() => { haptic('selection'); onChange(s.id === value ? null : s.id) }}
          >
            {s.label}
          </Chip>
        ))}
      </ChipWrap>
    </div>
  )
}
