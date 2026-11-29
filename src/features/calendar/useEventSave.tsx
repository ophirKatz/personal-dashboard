import { useState } from 'react'
import type { CalendarEvent } from '../../supabase'
import { Button } from '../../components/ui/button'
import { haptic } from '../../lib/haptics'
import { connectGoogle } from '../../lib/googleAuth'
import { saveEvent, saveLinks, type SaveResult } from './eventSync'
import { canSave, type EventDraft } from './quickEvent'

type Options = {
  userId: string
  // The event being edited; omitted for a new one.
  existing?: CalendarEvent
  syncToGoogle: boolean
  // An event that lives on Google (a synced one) can only have its friends and reminders changed here.
  linksOnly?: boolean
  // Called once the event is saved.
  onSaved: (result: SaveResult, draft: EventDraft) => void
}

type SaveProblem = { message: string; needsScope: boolean }

// What both event forms do when "Add"/"Save" is pressed: save, keep the form open with the reason
// when it did not work, and hand the result over when it did.
export function useEventSave({ userId, existing, syncToGoogle, linksOnly = false, onSaved }: Options) {
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<SaveProblem | null>(null)

  async function save(draft: EventDraft) {
    if (saving || !canSave(draft)) return
    setSaving(true)
    setProblem(null)
    let result: SaveResult
    try {
      result = linksOnly && existing
        ? {
          id: existing.id, google: { kind: 'off' }, invited: 0, googleEventId: existing.google_event_id,
          warnings: await saveLinks(existing.id, userId, draft.people, draft.reminders),
        }
        : await saveEvent({ draft, userId, existing, syncToGoogle })
    } catch (e) {
      console.error('Could not save the event', e)
      result = { id: null, google: { kind: 'off' }, invited: 0, warnings: [], googleEventId: null, error: 'Could not save the event.' }
    }
    setSaving(false)
    if (result.error) {
      haptic('warning')
      setProblem({ message: result.error, needsScope: result.google.kind === 'needs-scope' })
      return
    }
    haptic('success')
    onSaved(result, draft)
  }

  return { save, saving, problem }
}

export function SaveProblem({ problem }: { problem: SaveProblem | null }) {
  if (!problem) return null
  return (
    <div role="alert" className="space-y-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
      <p>{problem.message}</p>
      {problem.needsScope && (
        <div className="space-y-2 text-foreground">
          <p className="text-muted-foreground">You'll go to Google once to allow it, then come straight back.</p>
          <Button type="button" size="sm" onClick={() => connectGoogle()}>Allow access</Button>
        </div>
      )}
    </div>
  )
}
