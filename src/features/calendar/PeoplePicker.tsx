import { useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { cn } from '../../utils'
import { Chip, ChipWrap, chipClass } from './chips'
import PersonSearch from './PersonSearch'
import { displayNames, type Person } from './quickEvent'

type Props = {
  // Everyone who can be found by searching, most-used first (see rankPeople).
  people: Person[]
  // The people the user chose to have a one-tap chip.
  shortcuts: Person[]
  value: Person[]
  onChange: (value: Person[]) => void
  // Whether someone who is not in the list can be invited by typing their email address.
  allowEmail?: boolean
}

// Who is on the event. The people the user chose are one tap each; "Someone else" opens a search for the
// rest, or an email address.
export default function PeoplePicker({ people, shortcuts, value, onChange, allowEmail = true }: Props) {
  const [searching, setSearching] = useState(false)
  // Everyone who has been on the event while this was open keeps their chip, so tapping one off does not make it vanish.
  const seen = useRef(new Map<string, Person>())

  value.forEach(p => seen.current.set(p.key, p))
  const shown = [...shortcuts, ...[...seen.current.values()].filter(p => !shortcuts.some(t => t.key === p.key))]
  const selected = new Set(value.map(p => p.key))
  const names = displayNames(shown)

  function toggle(person: Person) {
    onChange(selected.has(person.key) ? value.filter(p => p.key !== person.key) : [...value, person])
  }

  function add(person: Person) {
    if (!selected.has(person.key)) onChange([...value, person])
    setSearching(false)
  }

  const withoutEmail = value.filter(p => !p.email)

  return (
    <div>
      <ChipWrap>
        {shown.map(person => (
          <Chip key={person.key} selected={selected.has(person.key)} onClick={() => toggle(person)} title={person.email ?? 'No email address'}>
            <span dir="auto">{names.get(person.key) ?? person.name}</span>
          </Chip>
        ))}
        {(allowEmail || people.length > shown.length) && (
          <button
            type="button"
            aria-expanded={searching}
            onClick={() => setSearching(s => !s)}
            className={cn(chipClass(false), 'border-dashed text-muted-foreground')}
          >
            {searching ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            Someone else
          </button>
        )}
      </ChipWrap>

      {searching && <PersonSearch people={people} exclude={shown} allowEmail={allowEmail} onPick={add} onClose={() => setSearching(false)} />}

      {withoutEmail.length > 0 && allowEmail && (
        <p className="mt-2 text-xs text-muted-foreground">
          {withoutEmail.map(p => p.name).join(', ')} {withoutEmail.length === 1 ? 'has' : 'have'} no email, so they won't get an invitation.
        </p>
      )}
    </div>
  )
}
