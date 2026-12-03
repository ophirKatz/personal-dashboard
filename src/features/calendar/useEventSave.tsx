import { useState } from 'react'
import type { CalendarEvent } from '../../supabase'
import AllowAccessButton from './AllowAccessButton'
import { scopeAsk } from './googleResult'
import { haptic } from '../../lib/haptics'
import { saveEvent, saveLinks, type SaveResult } from './eventSync'
import { canSave, type EventDraft } from './quickEvent'

type Options = {
  userId: string
  // The event being edited; omitted for a new one.
  existing?: CalendarEvent
  syncToGoogle: boolean
  // The Google account a new event goes to; the primary one when not given.
  accountId?: string | null
  // An event that lives on Google (a synced one) can only have its friends and reminders changed here.
  linksOnly?: boolean
  // Called once the event is saved.
  onSaved: (result: SaveResult, draft: EventDraft) => void
  // Optimistic mode: when given, it runs the moment Add/Save is pressed, before anything is sent, and
  // the form is expected to go away. A failure is then reported through `onFailed` instead of in the form.
  onStart?: (draft: EventDraft) => void
  onFailed?: (problem: SaveProblem, draft: EventDraft) => void
  // A problem to show straight away (a save that failed after the form had closed, now reopened).
  initialProblem?: SaveProblem | null
}

export type SaveProblem = { message: string; needsScope: boolean; scopeEmail?: string | null }

// What both event forms do when "Add"/"Save" is pressed: save, keep the form open with the reason
// when it did not work, and hand the result over when it did.
export function useEventSave({ userId, existing, syncToGoogle, accountId, linksOnly = false, onSaved, onStart, onFailed, initialProblem = null }: Options) {
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<SaveProblem | null>(initialProblem)

  async function save(draft: EventDraft) {
    if (saving || !canSave(draft)) return
    if (onStart) {
      haptic('success')
      onStart(draft)
    } else {
      setSaving(true)
      setProblem(null)
    }
    let result: SaveResult
    try {
      result = linksOnly && existing
        ? {
          id: existing.id, google: { kind: 'off' }, invited: 0, googleEventId: existing.google_event_id,
          warnings: await saveLinks(existing.id, userId, draft.people, draft.reminders),
        }
        : await saveEvent({ draft, userId, existing, syncToGoogle, accountId })
    } catch (e) {
      console.error('Could not save the event', e)
      result = { id: null, google: { kind: 'off' }, invited: 0, warnings: [], googleEventId: null, error: 'Could not save the event.' }
    }
    if (!onStart) setSaving(false)
    if (result.error) {
      haptic('warning')
      const found = { message: result.error, ...scopeAsk(result.google) }
      if (onStart) onFailed?.(found, draft)
      else setProblem(found)
      return
    }
    if (!onStart) haptic('success')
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
          <AllowAccessButton email={problem.scopeEmail} />
        </div>
      )}
    </div>
  )
}
