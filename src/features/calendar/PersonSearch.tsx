import { useEffect, useRef, useState } from 'react'
import { Mail, Search } from 'lucide-react'
import { isValidEmail } from '../planner/planner'
import { initials } from '../friends/friends'
import { emailPerson, searchPeople, type Person } from './quickEvent'

type Props = {
  // Everyone who can be found, most-used first.
  people: Person[]
  // Who is already taken, so they are not offered again.
  exclude: Person[]
  // Whether someone who is not in the list can be picked by typing their email address.
  allowEmail?: boolean
  onPick: (person: Person) => void
  // Escape: close the search.
  onClose: () => void
}

// Find a person by name or email address (or type a new address). In the flow of the sheet it sits in,
// not floating, so the keyboard can never cover the results.
export default function PersonSearch({ people, exclude, allowEmail = true, onPick, onClose }: Props) {
  const [text, setText] = useState('')
  const ref = useRef<HTMLDivElement>(null)

  const query = text.trim().toLowerCase()
  const matches = searchPeople(people, query, exclude)
  const rawEmail = allowEmail && isValidEmail(query) && !exclude.some(p => p.key === `e:${query}`) && !people.some(p => p.email === query) ? query : null

  // The search and its results open at the bottom of a sheet that has the Add button pinned over its
  // lower edge (and often the keyboard below that): scroll them clear of it instead of leaving them underneath.
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest' })
  }, [matches.length, rawEmail])

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault() // not the form's submit
      if (matches[0] && query) onPick(matches[0])
      else if (rawEmail) onPick(emailPerson(rawEmail))
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation() // the sheet around this closes on Escape; close the search first
      onClose()
    }
  }

  return (
    // scroll-mb: room for the pinned Add button (about 140px) when scrolled into view
    <div ref={ref} className="mt-2 scroll-mb-44">
      <div className="flex h-11 items-center gap-2 rounded-xl border border-input bg-background px-3 focus-within:ring-2 focus-within:ring-ring">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          autoFocus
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
        <ul role="listbox" aria-label="People" className="mt-1.5 overflow-hidden rounded-xl border border-border bg-background shadow-sm">
          {matches.map(person => (
            <li key={person.key} role="option" aria-selected={false}>
              <button type="button" onClick={() => onPick(person)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-accent">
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
              <button type="button" onClick={() => onPick(emailPerson(rawEmail))} className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-accent">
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
  )
}
