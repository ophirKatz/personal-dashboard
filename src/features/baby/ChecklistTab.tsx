import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { supabase } from '../../supabase'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { Input } from '../../components/ui/input'
import { haptic } from '../../lib/haptics'
import { cn } from '../../utils'
import {
  addChecklistItem,
  errorMessage,
  loadChecklist,
  removeChecklistItem,
  setChecklistItemDone,
  type ChecklistItem,
} from './babyApi'

/** One baby's checklist. Anyone in the family can tick, add and remove items. */
export default function ChecklistTab({ babyId }: { babyId: string }) {
  const [items, setItems] = useState<ChecklistItem[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [adding, setAdding] = useState(false)

  const load = useCallback(async () => {
    try {
      setItems(await loadChecklist(babyId))
      setLoadFailed(false)
    } catch {
      setLoadFailed(true)
    }
  }, [babyId])

  // Loads now, and again when another member changes the list or the app comes back.
  useEffect(() => {
    load()
    const again = () => {
      if (document.visibilityState === 'visible') load()
    }
    document.addEventListener('visibilitychange', again)
    window.addEventListener('online', again)
    const channel = supabase
      .channel(`baby-checklist-${babyId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'baby_checklist_items', filter: `baby_id=eq.${babyId}` }, () => load())
      .subscribe()
    return () => {
      document.removeEventListener('visibilitychange', again)
      window.removeEventListener('online', again)
      supabase.removeChannel(channel)
    }
  }, [babyId, load])

  /** Saves a change, then shows what the database holds. */
  async function change(save: () => Promise<void>): Promise<boolean> {
    setError(null)
    let ok = true
    try {
      await save()
    } catch (e) {
      ok = false
      setError(errorMessage(e))
    }
    await load()
    return ok
  }

  function toggle(item: ChecklistItem, done: boolean) {
    haptic('light')
    setItems(prev => prev?.map(i => (i.id === item.id ? { ...i, done_at: done ? new Date().toISOString() : null } : i)) ?? prev)
    change(() => setChecklistItemDone(item.id, done))
  }

  function remove(item: ChecklistItem) {
    if (!confirm(`Remove "${item.title}" from the checklist?`)) return
    haptic('warning')
    change(() => removeChecklistItem(item.id))
  }

  async function add(e: FormEvent) {
    e.preventDefault()
    const text = title.trim()
    if (!text || adding) return
    setAdding(true)
    const position = Math.max(0, ...(items ?? []).map(i => i.position)) + 1
    if (await change(() => addChecklistItem(babyId, text, position))) setTitle('')
    setAdding(false)
  }

  if (!items) {
    return loadFailed ? (
      <div className="mx-auto max-w-xs space-y-3 pt-10 text-center">
        <p className="font-medium">Couldn't load the checklist</p>
        <Button variant="outline" className="rounded-xl" onClick={load}>Try again</Button>
      </div>
    ) : (
      <div className="flex justify-center pt-10">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    )
  }

  const sections = [...new Set(items.map(i => i.section))]

  return (
    <div className="space-y-6">
      {items.length === 0 && (
        <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          Nothing on the checklist yet.
        </p>
      )}

      {sections.map(section => {
        const inSection = items.filter(i => i.section === section)
        return (
          <section key={section ?? ''} className="space-y-2">
            <div className="flex items-baseline justify-between gap-3 px-1">
              <h2 dir="auto" className="text-sm font-semibold">{section ?? (sections.length > 1 ? 'More' : 'To do')}</h2>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {inSection.filter(i => i.done_at).length}/{inSection.length}
              </span>
            </div>
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {inSection.map(item => (
                // The text decides the row's direction, so a Hebrew item has its box on the right.
                <li key={item.id} dir={/[\u0590-\u08FF]/.test(item.title) ? 'rtl' : 'ltr'} className="flex items-start gap-1 ps-3">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 py-3">
                    <Checkbox
                      className="mt-0.5"
                      checked={!!item.done_at}
                      onCheckedChange={v => toggle(item, v === true)}
                    />
                    <span className={cn('min-w-0 flex-1 break-words text-start', item.done_at && 'text-muted-foreground line-through')}>
                      <span dir="auto" className="block text-sm font-medium">{item.title}</span>
                      {item.details && <span dir="auto" className="mt-0.5 block text-sm text-muted-foreground">{item.details}</span>}
                    </span>
                  </label>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove ${item.title}`}
                    className="me-1 mt-1.5 shrink-0 text-muted-foreground"
                    onClick={() => remove(item)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )
      })}

      <form onSubmit={add} className="flex gap-2">
        <Input dir="auto" value={title} onChange={e => setTitle(e.target.value)} maxLength={200} placeholder="Add an item" aria-label="New checklist item" />
        <Button type="submit" disabled={!title.trim() || adding} className="shrink-0">
          <Plus className="h-4 w-4" /> Add
        </Button>
      </form>

      {loadFailed && <p role="status" className="text-sm text-muted-foreground">Can't reach the server. This may be out of date.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
