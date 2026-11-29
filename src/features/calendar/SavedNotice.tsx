import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { connectGoogle } from '../../lib/googleAuth'
import { cn } from '../../utils'
import { deleteEvent, type SaveResult } from './eventSync'
import { savedNotice, type SavedNotice } from './googleResult'

// What is shown after adding, changing or deleting an event.
export type Notice = SavedNotice & { undo?: { id: string; googleEventId: string | null } }

// The notice for the last thing done to an event, shared by the pages that can add one. A good result
// goes away by itself; one that needs attention stays until it is dismissed. `onChanged` runs after an
// undo, so the page can reload what it shows.
export function useSavedNotice(onChanged: () => void) {
  const [notice, setNotice] = useState<Notice | null>(null)

  useEffect(() => {
    if (notice?.tone !== 'success') return
    const timer = setTimeout(() => setNotice(null), 8000)
    return () => clearTimeout(timer)
  }, [notice])

  function showSaved(result: SaveResult, isNew: boolean) {
    const shown = savedNotice(result, isNew)
    setNotice({
      ...shown,
      // Undo is for a clean add. When something needs attention that is the thing to offer, and the
      // event can still be removed from where it is listed.
      undo: isNew && result.id && shown.tone === 'success' ? { id: result.id, googleEventId: result.googleEventId } : undefined,
    })
  }

  async function undo() {
    if (!notice?.undo) return
    const res = await deleteEvent({ id: notice.undo.id, google_event_id: notice.undo.googleEventId })
    setNotice(res.ok
      ? { tone: 'success', message: 'Event removed', needsScope: false }
      : { tone: 'warning', message: res.message, needsScope: res.google?.kind === 'needs-scope' })
    onChanged()
  }

  return { notice, setNotice, showSaved, undo }
}

export function SavedNoticeBar({ notice, onUndo, onDismiss, className }: {
  notice: Notice
  onUndo: () => void
  onDismiss: () => void
  className?: string
}) {
  return (
    <div
      role={notice.tone === 'warning' ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-3 rounded-xl border p-3 text-sm',
        notice.tone === 'success' ? 'border-green-500/40 bg-green-500/10' : 'border-amber-500/40 bg-amber-500/10',
        className,
      )}
    >
      <div className="min-w-0 flex-1 space-y-2">
        <p className="font-medium">{notice.tone === 'success' && '✓ '}{notice.message}</p>
        {notice.needsScope && (
          <Button size="sm" onClick={() => connectGoogle()}>Allow access</Button>
        )}
      </div>
      {notice.undo && (
        <button onClick={onUndo} className="shrink-0 rounded-lg px-2 py-1 font-semibold text-primary hover:bg-accent">Undo</button>
      )}
      <button onClick={onDismiss} aria-label="Dismiss" className="shrink-0 rounded-lg p-1 text-muted-foreground hover:bg-accent">
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}
