import { useEffect, useRef, useState } from 'react'
import { Mail, Plus, Search, X } from 'lucide-react'
import { cn } from '../../utils'
import { isValidEmail } from '../planner/planner'
import { initials } from '../friends/friends'
import { Chip, ChipWrap, chipClass } from './chips'
import { displayNames, emailPerson, searchPeople, type Person } from './quickEvent'

type Props = {
  // Everyone who can be picked, most-used first (see rankPeople).
  people: Person[]
  value: Person[]
  onChange: (value: Person[]) => void
  // Whether someone who is not in the list can be invited by typing their email address.
  allowEmail?: boolean
  // How many of the most-used people get a chip of their own.
  chips?: number
}

// Who is on the event. The people you use most are one tap each; "Someone else" opens a search for the
// rest, or an email address.
export default function PeoplePicker({ people, value, onChange, allowEmail = true, chips = 6 }: Props) {
  const [searching, setSearching] = useState(false)
  const [text, setText] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const searchRef = useRef<HTMLDivElement>(null)
  // Everyone who has been on the event while this was open keeps their chip, so tapping one off does not make it vanish.
  const seen = useRef(new Map<string, Person>())

  value.forEach(p => seen.current.set(p.key, p))
  const top = people.slice(0, chips)
  const shown = [...top, ...[...seen.current.values()].filter(p => !top.some(t => t.key === p.key))]
  const selected = new Set(value.map(p => p.key))
  const names = displayNames(shown)

  const query = text.trim().toLowerCase()
  const matches = searchPeople(people, query, shown)
  const rawEmail = allowEmail && isValidEmail(query) && !selected.has(`e:${query}`) && !people.some(p => p.email === query) ? query : null

  // The search and its results open at the bottom of a sheet that has the Add button pinned over its
  // lower edge (and often the keyboard below that): scroll them clear of it instead of leaving them underneath.
  useEffect(() => {
    if (searching) searchRef.current?.scrollIntoView({ block: 'nearest' })
  }, [searching, matches.length, rawEmail])

  function toggle(person: Person) {
    onChange(selected.has(person.key) ? value.filter(p => p.key !== person.key) : [...value, person])
  }

  function add(person: Person) {
    if (!selected.has(person.key)) onChange([...value, person])
    setText('')
    setSearching(false)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault() // not the form's submit
      if (matches[0] && query) add(matches[0])
      else if (rawEmail) add(emailPerson(rawEmail))
    } else if (e.key === 'Escape' && searching) {
      e.preventDefault()
      e.stopPropagation() // the sheet around this closes on Escape; close the search first
      setSearching(false)
      setText('')
    }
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
            onClick={() => { setSearching(s => !s); setTimeout(() => inputRef.current?.focus(), 0) }}
            className={cn(chipClass(false), 'border-dashed text-muted-foreground')}
          >
            {searching ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            Someone else
          </button>
        )}
      </ChipWrap>

      {searching && (
        // scroll-mb: room for the pinned Add button (about 140px) when scrolled into view
        <div ref={searchRef} className="mt-2 scroll-mb-44">
          <div className="flex h-11 items-center gap-2 rounded-xl border border-input bg-background px-3 focus-within:ring-2 focus-within:ring-ring">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              ref={inputRef}
              value={text}
              onChange={e => setText(e.target.value)}
              onKeyDown={onKeyDown}
              type="text"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder={allowEmail ? 'Name or email address' : 'Name'}
              aria-label="Find a person"
              className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
            />
          </div>
          {(matches.length > 0 || rawEmail) && (
            // in the flow of the sheet, not floating: with the keyboard up a popup would be clipped or cover the field
            <ul role="listbox" aria-label="People" className="mt-1.5 overflow-hidden rounded-xl border border-border bg-background shadow-sm">
              {matches.map(person => (
                <li key={person.key} role="option" aria-selected={false}>
                  <button type="button" onClick={() => add(person)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-accent">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">{initials(person.name)}</span>
                    <span className="min-w-0">
                      <span dir="auto" className="block truncate text-sm font-medium">{person.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{person.email ?? 'No email, so no invitation'}</span>
                    </span>
                  </button>
                </li>
              ))}
              {rawEmail && (
                <li role="option" aria-selected={false}>
                  <button type="button" onClick={() => add(emailPerson(rawEmail))} className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-accent">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><Mail className="h-4 w-4" /></span>
                    <span className="block truncate text-sm font-medium">Invite {rawEmail}</span>
                  </button>
                </li>
              )}
            </ul>
          )}
          {query && matches.length === 0 && !rawEmail && (
            <p className="mt-1.5 px-1 text-xs text-muted-foreground">{allowEmail ? 'No one by that name. Type a full email address to invite them.' : 'No friend by that name.'}</p>
          )}
        </div>
      )}

      {withoutEmail.length > 0 && allowEmail && (
        <p className="mt-2 text-xs text-muted-foreground">
          {withoutEmail.map(p => p.name).join(', ')} {withoutEmail.length === 1 ? 'has' : 'have'} no email, so they won't get an invitation.
        </p>
      )}
    </div>
  )
}
