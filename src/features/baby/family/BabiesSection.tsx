import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, RotateCcw } from 'lucide-react'
import { Button } from '../../../components/ui/button'
import { haptic } from '../../../lib/haptics'
import { addBaby, errorMessage, loadRemovedBabies, setBabyRemoved, updateBaby } from '../babyApi'
import { ageLabel, type Baby } from '../babyEvents'
import type { BabyInput } from '../familyLogic'
import BabyForm from './BabyForm'
import Section from './Section'

type Props = {
  familyId: string
  babies: Baby[]
  isParent: boolean
  now: number
  /** A baby was added, changed, removed or brought back. */
  onChanged: () => void
}

/** The family's babies: each has its own log. Parents add, change, remove and bring them back. */
export default function BabiesSection({ familyId, babies, isParent, now, onChanged }: Props) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [removed, setRemoved] = useState<Baby[]>([])

  const reloadRemoved = useCallback(async () => {
    if (!isParent) return
    try {
      setRemoved(await loadRemovedBabies(familyId))
    } catch {
      // The list of removed babies is a convenience; the rest of the page still works without it.
    }
  }, [familyId, isParent])

  useEffect(() => {
    reloadRemoved()
  }, [reloadRemoved])

  async function handleAdd(input: BabyInput): Promise<string | null> {
    try {
      await addBaby(familyId, { name: input.name, birthDate: input.birthDate || null })
      haptic('success')
      setAdding(false)
      onChanged()
      return null
    } catch (e) {
      return errorMessage(e)
    }
  }

  async function handleSave(baby: Baby, input: BabyInput): Promise<string | null> {
    try {
      await updateBaby(baby.id, { name: input.name, birth_date: input.birthDate || null })
      haptic('success')
      setEditingId(null)
      onChanged()
      return null
    } catch (e) {
      return errorMessage(e)
    }
  }

  async function handleRemove(baby: Baby) {
    if (!confirm(`Remove ${baby.name}? Their log is kept, and you can bring them back from "Removed babies" below.`)) return
    haptic('warning')
    setError(null)
    try {
      await setBabyRemoved(baby.id, true)
      setEditingId(null)
      onChanged()
      reloadRemoved()
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  async function handleRestore(baby: Baby) {
    haptic('light')
    setError(null)
    try {
      await setBabyRemoved(baby.id, false)
      onChanged()
      reloadRemoved()
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  return (
    <Section title="Babies" hint={babies.length > 0 ? 'Each baby has their own log and history.' : undefined}>
      {babies.length === 0 && !adding && (
        <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          No babies yet.{isParent && ' Add one to start logging.'}
        </p>
      )}

      <div className="space-y-2">
        {babies.map(baby =>
          editingId === baby.id ? (
            <BabyForm
              key={baby.id}
              initial={{ name: baby.name, birthDate: baby.birth_date ?? '' }}
              submitLabel="Save"
              onSubmit={input => handleSave(baby, input)}
              onCancel={() => setEditingId(null)}
              extra={
                <Button type="button" variant="ghost" aria-label={`Remove ${baby.name}`} className="text-destructive" onClick={() => handleRemove(baby)}>
                  Remove
                </Button>
              }
            />
          ) : (
            <div key={baby.id} className="flex items-center gap-2 rounded-xl border border-border bg-card p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{baby.name}</p>
                <p className="truncate text-xs text-muted-foreground">{ageLabel(baby.birth_date, new Date(now)) ?? 'No birth date yet'}</p>
              </div>
              <Button asChild variant="outline" size="sm" className="shrink-0">
                <Link to={`/baby?baby=${baby.id}`} aria-label={`Open ${baby.name}'s log`}>Open log</Link>
              </Button>
              {isParent && (
                <Button variant="ghost" size="sm" aria-label={`Edit ${baby.name}`} className="shrink-0 text-muted-foreground" onClick={() => setEditingId(baby.id)}>
                  Edit
                </Button>
              )}
            </div>
          ),
        )}
      </div>

      {isParent &&
        (adding ? (
          <BabyForm initial={{ name: '', birthDate: '' }} submitLabel="Add baby" onSubmit={handleAdd} onCancel={() => setAdding(false)} />
        ) : (
          <Button variant="outline" className="w-full rounded-xl" onClick={() => { setEditingId(null); setAdding(true) }}>
            <Plus className="h-4 w-4" /> Add a baby
          </Button>
        ))}

      {removed.length > 0 && (
        <div className="space-y-2 pt-2">
          <h3 className="px-1 text-xs font-medium text-muted-foreground">Removed babies</h3>
          {removed.map(baby => (
            <div key={baby.id} className="flex items-center gap-2 rounded-xl border border-dashed border-border p-3">
              <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{baby.name}</p>
              <Button variant="ghost" size="sm" aria-label={`Bring back ${baby.name}`} className="shrink-0" onClick={() => handleRestore(baby)}>
                <RotateCcw className="h-3.5 w-3.5" /> Bring back
              </Button>
            </div>
          ))}
        </div>
      )}

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </Section>
  )
}
