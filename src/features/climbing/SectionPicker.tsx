import { useEffect, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { supabase } from '../../supabase'
import type { ClimbingSection } from '../../supabase'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { haptic } from '../../lib/haptics'
import { Chip, ChipWrap } from '../calendar/chips'

type Props = {
  value: string | null
  onChange: (sectionId: string | null) => void
}

const byLabel = (a: ClimbingSection, b: ClimbingSection) => a.label.localeCompare(b.label)

// Optional: the gym section a session was in, picked from the labels the user has made, or made on the
// spot. Tapping the chosen one again clears it.
export default function SectionPicker({ value, onChange }: Props) {
  const [sections, setSections] = useState<ClimbingSection[]>([])
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Reads as "no sections yet" if the table is missing or the read fails, so logging a session still works.
  useEffect(() => {
    let cancelled = false
    supabase.from('climbing_sections').select('*').then(({ data, error }) => {
      if (!cancelled && !error) setSections(((data ?? []) as ClimbingSection[]).sort(byLabel))
    })
    return () => { cancelled = true }
  }, [])

  function pick(id: string) {
    haptic('selection')
    onChange(id === value ? null : id)
  }

  function closeAdd() {
    setAdding(false)
    setDraft('')
    setError(null)
  }

  async function create() {
    const label = draft.trim()
    if (!label) return closeAdd()

    // Typing a label that already exists picks it, rather than failing on the unique rule.
    const existing = sections.find(s => s.label.trim().toLowerCase() === label.toLowerCase())
    if (existing) {
      onChange(existing.id)
      return closeAdd()
    }

    setSaving(true)
    setError(null)
    const { data, error: insertError } = await supabase.from('climbing_sections').insert({ label }).select('*').single()
    setSaving(false)
    if (insertError || !data) {
      setError(insertError?.code === '23505' ? 'That section already exists.' : "Couldn't add the section. Try again.")
      return
    }
    haptic('success')
    setSections(prev => [...prev, data as ClimbingSection].sort(byLabel))
    onChange((data as ClimbingSection).id)
    closeAdd()
  }

  async function remove(section: ClimbingSection) {
    if (!confirm(`Delete "${section.label}"? Sessions in it are kept, just without a section.`)) return
    haptic('warning')
    const { error: deleteError } = await supabase.from('climbing_sections').delete().eq('id', section.id)
    if (deleteError) {
      setError("Couldn't delete the section. Try again.")
      return
    }
    setError(null)
    setSections(prev => prev.filter(s => s.id !== section.id))
    if (value === section.id) onChange(null)
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-muted-foreground">
          Gym section <span className="font-normal">(optional)</span>
        </p>
        {sections.length > 0 && (
          <button
            type="button"
            onClick={() => setRemoving(r => !r)}
            className="text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            {removing ? 'Done' : 'Edit'}
          </button>
        )}
      </div>

      <ChipWrap>
        {sections.map(s => (
          <Chip
            key={s.id}
            selected={!removing && s.id === value}
            onClick={() => (removing ? remove(s) : pick(s.id))}
            aria-label={removing ? `Delete ${s.label}` : undefined}
          >
            {s.label}
            {removing && <X className="h-3.5 w-3.5 text-destructive" />}
          </Chip>
        ))}

        {!removing && (adding ? (
          <form
            onSubmit={e => { e.preventDefault(); void create() }}
            className="flex items-center gap-2"
          >
            <Input
              autoFocus
              value={draft}
              onChange={e => setDraft(e.target.value)}
              maxLength={60}
              placeholder="Section name"
              aria-label="New section name"
              className="h-10 w-44 rounded-full px-3.5"
            />
            <Button type="submit" size="sm" disabled={saving || !draft.trim()} className="h-10 rounded-full px-4">
              {saving ? 'Adding…' : 'Add'}
            </Button>
            <button type="button" onClick={closeAdd} aria-label="Cancel" className="rounded-full p-1.5 text-muted-foreground hover:bg-accent">
              <X className="h-4 w-4" />
            </button>
          </form>
        ) : (
          <Chip selected={false} onClick={() => setAdding(true)} className="border-dashed text-muted-foreground">
            <Plus className="h-4 w-4" />
            New
          </Chip>
        ))}
      </ChipWrap>

      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
