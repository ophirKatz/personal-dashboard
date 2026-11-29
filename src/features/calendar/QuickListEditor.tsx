// Where the user chooses what the quick-add drawer offers: the event titles, and the people. Both are
// plain lists: add one, change one, remove one.
import { useState } from 'react'
import { Pencil, Plus, Trash2, X } from 'lucide-react'
import type { QuickEventPerson, QuickEventTitle } from '../../supabase'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { haptic } from '../../lib/haptics'
import { cn } from '../../utils'
import { initials } from '../friends/friends'
import { EMOJI_CHOICES } from '../planner/planner'
import PersonSearch from './PersonSearch'
import { resolvePerson, titleKey, type Directory, type Person } from './quickEvent'
import { addQuickPerson, addQuickTitle, deleteQuickPerson, deleteQuickTitle, updateQuickPerson, updateQuickTitle } from './quickLists'

const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.')

function IconButton({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-accent disabled:opacity-50',
        danger ? 'text-destructive' : 'text-muted-foreground',
      )}
    >
      {children}
    </button>
  )
}

function AddButton({ label, open, onClick, disabled }: { label: string; open: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onClick}
      disabled={disabled}
      className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-input text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
    >
      {open ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
      {open ? 'Cancel' : label}
    </button>
  )
}

function Shell({ hint, error, onDone, children }: { hint: string; error: string | null; onDone: () => void; children: React.ReactNode }) {
  return (
    <div className="space-y-4 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
      <p className="text-sm text-muted-foreground">{hint}</p>
      {children}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="button" size="lg" className="w-full" onClick={onDone}>Done</Button>
    </div>
  )
}

// ---------------------------------------------------------------- event titles

type TitlesProps = {
  userId: string
  titles: QuickEventTitle[]
  onChange: (titles: QuickEventTitle[]) => void
  onDone: () => void
}

export function QuickTitlesEditor({ userId, titles, onChange, onDone }: TitlesProps) {
  // The row being changed, or 'new' for one being added.
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [text, setText] = useState('')
  const [emoji, setEmoji] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function open(row: QuickEventTitle | null) {
    setEditing(row?.id ?? 'new')
    setText(row?.title ?? '')
    setEmoji(row?.emoji ?? null)
    setError(null)
  }

  async function save() {
    const title = text.trim()
    if (!title || !editing || busy) return
    if (titles.some(t => t.id !== editing && t.title_key === titleKey(title))) {
      setError('That event is already in the list.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      if (editing === 'new') {
        const row = await addQuickTitle(userId, title, emoji, titles)
        onChange([...titles, row])
      } else {
        const row = await updateQuickTitle(editing, title, emoji)
        onChange(titles.map(t => (t.id === row.id ? row : t)))
      }
      haptic('success')
      setEditing(null)
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }

  async function remove(row: QuickEventTitle) {
    if (!confirm(`Remove "${row.title}" from the quick choices? Events already on your calendar stay.`)) return
    setBusy(true)
    setError(null)
    try {
      await deleteQuickTitle(row.id)
      haptic('warning')
      onChange(titles.filter(t => t.id !== row.id))
      if (editing === row.id) setEditing(null)
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }

  const choices = emoji && !EMOJI_CHOICES.includes(emoji) ? [emoji, ...EMOJI_CHOICES] : EMOJI_CHOICES

  const form = (
    <form onSubmit={e => { e.preventDefault(); save() }} className="space-y-3 rounded-xl border border-border p-3">
      <Input
        dir="auto"
        aria-label="Event title"
        value={text}
        onChange={e => setText(e.target.value)}
        maxLength={200}
        placeholder="e.g. Date night"
        enterKeyHint="done"
        autoFocus
      />
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Emoji (optional)">
        {choices.map(c => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={emoji === c}
            aria-label={c}
            // tapping the chosen one again takes it off
            onClick={() => setEmoji(emoji === c ? null : c)}
            className={cn('flex h-9 w-9 items-center justify-center rounded-lg border text-lg transition-colors', emoji === c ? 'border-primary bg-primary/10' : 'border-border hover:bg-accent')}
          >
            {c}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <Button type="button" variant="outline" onClick={() => setEditing(null)} disabled={busy}>Cancel</Button>
        <Button type="submit" className="flex-1" disabled={!text.trim() || busy}>{busy ? 'Saving…' : editing === 'new' ? 'Add' : 'Save'}</Button>
      </div>
    </form>
  )

  return (
    <Shell hint="These are the events you can add with one tap." error={error} onDone={onDone}>
      {titles.length === 0 && editing !== 'new' && <p className="text-sm text-muted-foreground">Nothing here yet. Add the events you create most.</p>}
      <ul className="divide-y divide-border">
        {titles.map(row => (
          <li key={row.id} className={cn(editing === row.id ? 'py-2' : 'flex items-center gap-1 py-1')}>
            {editing === row.id ? form : (
              <>
                <span className="flex min-w-0 flex-1 items-center gap-2 text-base">
                  <span aria-hidden className="w-6 shrink-0 text-center">{row.emoji}</span>
                  <span dir="auto" className="truncate">{row.title}</span>
                </span>
                <IconButton label={`Edit ${row.title}`} onClick={() => open(row)} disabled={busy}><Pencil className="h-4 w-4" /></IconButton>
                <IconButton label={`Remove ${row.title}`} onClick={() => remove(row)} disabled={busy} danger><Trash2 className="h-4 w-4" /></IconButton>
              </>
            )}
          </li>
        ))}
      </ul>
      {editing === 'new' ? form : <AddButton label="Add an event" open={false} onClick={() => open(null)} disabled={busy} />}
    </Shell>
  )
}

// ---------------------------------------------------------------- people

type PeopleProps = {
  userId: string
  rows: QuickEventPerson[]
  directory: Directory
  // Everyone who can be found by searching.
  people: Person[]
  onChange: (rows: QuickEventPerson[]) => void
  onDone: () => void
}

export function QuickPeopleEditor({ userId, rows, directory, people, onChange, onDone }: PeopleProps) {
  // The row whose person is being swapped, or 'new' for one being added.
  const [searching, setSearching] = useState<string | 'new' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const resolved = rows.map(row => ({ row, person: resolvePerson(directory, row) }))
  const taken = resolved.flatMap(r => (r.person ? [r.person] : []))

  async function pick(person: Person) {
    if (!searching || busy) return
    setBusy(true)
    setError(null)
    try {
      if (searching === 'new') {
        const row = await addQuickPerson(userId, person, rows)
        onChange([...rows, row])
      } else {
        const row = await updateQuickPerson(searching, person)
        onChange(rows.map(r => (r.id === row.id ? row : r)))
      }
      haptic('success')
      setSearching(null)
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }

  async function remove(row: QuickEventPerson, name: string) {
    if (!confirm(`Remove ${name} from the quick choices?`)) return
    setBusy(true)
    setError(null)
    try {
      await deleteQuickPerson(row.id)
      haptic('warning')
      onChange(rows.filter(r => r.id !== row.id))
      if (searching === row.id) setSearching(null)
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }

  const search = <PersonSearch people={people} exclude={taken} onPick={pick} onClose={() => setSearching(null)} />

  return (
    <Shell hint="These are the people you can add to an event with one tap. Anyone else is still one search away." error={error} onDone={onDone}>
      {rows.length === 0 && searching !== 'new' && <p className="text-sm text-muted-foreground">No one here yet. Add the people you invite most.</p>}
      <ul className="divide-y divide-border">
        {resolved.map(({ row, person }) => {
          const name = person?.name ?? row.name ?? row.email ?? 'Unknown'
          return (
            <li key={row.id} className="py-1">
              <div className="flex items-center gap-2">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">{initials(name)}</span>
                <span className="min-w-0 flex-1">
                  <span dir="auto" className="block truncate text-base">{name}</span>
                  {/* someone known only by an address is named by it already */}
                  {(!person || person.email !== name) && (
                    <span className="block truncate text-xs text-muted-foreground">{person ? (person.email ?? 'No email, so no invitation') : 'Not available any more'}</span>
                  )}
                </span>
                <IconButton label={`Change ${name}`} onClick={() => setSearching(s => (s === row.id ? null : row.id))} disabled={busy}><Pencil className="h-4 w-4" /></IconButton>
                <IconButton label={`Remove ${name}`} onClick={() => remove(row, name)} disabled={busy} danger><Trash2 className="h-4 w-4" /></IconButton>
              </div>
              {searching === row.id && <div className="pb-2">{search}</div>}
            </li>
          )
        })}
      </ul>
      <div>
        <AddButton label="Add a person" open={searching === 'new'} onClick={() => setSearching(s => (s === 'new' ? null : 'new'))} disabled={busy} />
        {searching === 'new' && search}
      </div>
    </Shell>
  )
}
