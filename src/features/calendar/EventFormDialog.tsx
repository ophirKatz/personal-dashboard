import { useEffect, useState } from 'react'
import { Bell, CalendarDays, ExternalLink, MapPin, NotebookPen, Plus } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { supabase } from '../../supabase'
import { featureOn } from '../modules/moduleStore'
import type { CalendarEvent } from '../../supabase'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { Textarea } from '../../components/ui/textarea'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog'
import { cn, formatTime } from '../../utils'
import type { GoogleAccount } from '../../lib/googleAccounts'
import AccountPicker, { useNewEventAccount } from './AccountPicker'
import { DurationChips, FieldLabel } from './chips'
import EventReminders from './EventReminders'
import PeoplePicker from './PeoplePicker'
import { SaveProblem, useEventSave, type SaveProblem as Problem } from './useEventSave'
import type { SaveResult } from './eventSync'
import { canSave, draftEnd, draftFromEvent, emptyDraft, minutesUntil, type Directory, type EventDraft, type Person } from './quickEvent'

type Props = {
  userId: string
  today: string
  // The event being edited; omitted for a new one.
  event?: CalendarEvent
  // A new event that starts from what the quick drawer had.
  initial?: EventDraft
  // Friends already linked to the event being edited.
  linkedFriendIds: string[]
  directory: Directory
  // The people the user chose to have a one-tap chip.
  shortcuts: Person[]
  // Everyone who can be found by searching, most-used first.
  people: Person[]
  googleConnected: boolean
  // The connected Google accounts, primary first: a new event can go to any of them.
  accounts?: GoogleAccount[]
  onClose: () => void
  onSaved: (result: SaveResult, draft: EventDraft, isNew: boolean) => void
  // Optimistic saving: when given, the form is expected to close as soon as Save is pressed, and a
  // failure comes back through `onFailed` (the page can reopen the form with `problem`).
  onStart?: (draft: EventDraft) => void
  onFailed?: (problem: Problem, draft: EventDraft) => void
  problem?: Problem | null
}

// The time a timed event gets when "All day" is turned off.
const DEFAULT_START = '18:00'
const NO_ACCOUNTS: GoogleAccount[] = []

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn('relative h-7 w-12 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', checked ? 'bg-primary' : 'bg-muted')}
    >
      <span className={cn('absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-background shadow transition-transform', checked && 'translate-x-5')} />
    </button>
  )
}

// A row that stays out of the way until it is needed.
function AddRow({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex h-11 w-full items-center gap-2.5 rounded-xl border border-dashed border-input px-3 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
      {icon}
      <span className="flex-1 text-left">{label}</span>
      <Plus className="h-4 w-4" />
    </button>
  )
}

// The whole event, for when the quick drawer is not enough: exact times, a place, notes, reminders.
// Also how an existing event is edited. An event that lives on Google (a synced one) is read-only
// here except for the friends on it and its reminders.
export default function EventFormDialog({ userId, today, event, initial, linkedFriendIds, directory, shortcuts, people, googleConnected, accounts = NO_ACCOUNTS, onClose, onSaved, onStart, onFailed, problem: startProblem }: Props) {
  // A synced Google event is edited like any other while Google is connected (the change goes to Google
  // first); otherwise only its friends and reminders can change here.
  const isGoogleEvent = event?.source === 'google' && !(googleConnected && featureOn('calendar.googleSync'))
  const linked = !!event?.google_event_id
  const [draft, setDraft] = useState<EventDraft>(() => {
    if (initial) return initial
    if (!event) return emptyDraft(today)
    const fromEvent = draftFromEvent(event, linkedFriendIds, directory)
    return isGoogleEvent ? { ...fromEvent, people: fromEvent.people.filter(p => p.friendId) } : fromEvent
  })
  const [sync, setSync] = useState(true)
  const [notesOpen, setNotesOpen] = useState(false)
  const [remindersOpen, setRemindersOpen] = useState(false)
  const [loadingReminders, setLoadingReminders] = useState(!!event)
  const patch = (changes: Partial<EventDraft>) => setDraft(d => ({ ...d, ...changes }))

  // An event on Google is always kept in step with it; a new or app-only one goes there when asked.
  const syncToGoogle = googleConnected && (linked || sync)
  const account = useNewEventAccount(accounts)
  const { save, saving, problem } = useEventSave({
    userId, existing: event, syncToGoogle, accountId: account.accountId, linksOnly: isGoogleEvent,
    onSaved: (result, saved) => onSaved(result, saved, !event),
    onStart, onFailed, initialProblem: startProblem,
  })

  useEffect(() => {
    if (!event) return
    let current = true
    supabase.from('event_reminders').select('reminder_days_before').eq('event_id', event.id).then(({ data }) => {
      if (!current) return
      const days = (data ?? []).map(r => r.reminder_days_before as number).sort((a, b) => a - b)
      setDraft(d => ({ ...d, reminders: days }))
      setLoadingReminders(false)
    })
    return () => { current = false }
  }, [event])

  const end = draftEnd(draft)
  const showNotes = notesOpen || draft.notes.length > 0
  const showReminders = remindersOpen || draft.reminders.length > 0
  const ready = canSave(draft)

  function changeEnd(value: string) {
    const minutes = draft.time ? minutesUntil(draft.time, value) : null
    if (minutes) patch({ duration: minutes })
  }

  const title = isGoogleEvent ? event!.title : event ? 'Edit event' : 'New event'

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        // relative: so the close button sits in this card's corner, not the screen's
        className="relative flex max-h-[90dvh] flex-col overflow-hidden"
        // Only a blank new event starts in the title. Opened to change something, or carrying what the
        // quick drawer had, focusing it would select the text and bring the keyboard up over the form.
        onOpenAutoFocus={e => { if (event || initial?.title) e.preventDefault() }}
      >
        <DialogHeader className="px-5 pb-3 pr-12 pt-5">
          <DialogTitle dir="auto">{title}</DialogTitle>
        </DialogHeader>

        <form onSubmit={e => { e.preventDefault(); save(draft) }} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pb-5 pt-1">
            {isGoogleEvent ? (
              <div className="space-y-1.5 rounded-xl bg-muted/50 p-3 text-sm text-muted-foreground">
                <p className="flex items-center gap-1.5"><CalendarDays className="h-4 w-4 shrink-0" />{format(parseISO(event!.event_date), 'EEEE, MMMM d, yyyy')}{event!.event_time ? ` · ${formatTime(event!.event_time)}` : ''}</p>
                {event!.location && <p className="flex items-center gap-1.5"><MapPin className="h-4 w-4 shrink-0" /><span>{event!.location}</span></p>}
                {event!.notes && <p>{event!.notes}</p>}
                <p className="text-xs">This event lives on Google Calendar. Change it there; you can link friends to it here.</p>
                {event!.html_link && (
                  <a href={event!.html_link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open in Google Calendar
                  </a>
                )}
              </div>
            ) : (
              <>
                <section>
                  <Input
                    dir="auto"
                    aria-label="Event title"
                    value={draft.title}
                    onChange={e => patch({ title: e.target.value })}
                    placeholder="Event title"
                    className="h-12 rounded-xl text-base font-medium"
                  />
                </section>

                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <FieldLabel className="mb-0">When</FieldLabel>
                    <label className="flex items-center gap-2 text-sm">
                      All day
                      <Switch checked={draft.time === null} label="All day" onChange={allDay => patch({ time: allDay ? null : DEFAULT_START })} />
                    </label>
                  </div>
                  <Input type="date" aria-label="Date" value={draft.date} onChange={e => e.target.value && patch({ date: e.target.value })} className="h-11 rounded-xl" />
                  {draft.time !== null && (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="min-w-0 space-y-1.5">
                          <span className="text-xs text-muted-foreground">Starts</span>
                          <Input type="time" aria-label="Start time" value={draft.time} onChange={e => e.target.value && patch({ time: e.target.value })} className="h-11 rounded-xl" />
                        </label>
                        <label className="min-w-0 space-y-1.5">
                          <span className="text-xs text-muted-foreground">Ends{end && end.date !== draft.date ? ' (next day)' : ''}</span>
                          <Input type="time" aria-label="End time" value={end?.time ?? ''} onChange={e => e.target.value && changeEnd(e.target.value)} className="h-11 rounded-xl" />
                        </label>
                      </div>
                      <DurationChips value={draft.duration} onChange={duration => patch({ duration })} />
                    </>
                  )}
                </section>

                <section>
                  <FieldLabel>Where</FieldLabel>
                  <div className="relative">
                    <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input dir="auto" aria-label="Location" value={draft.location} onChange={e => patch({ location: e.target.value })} placeholder="Add a place" className="h-11 rounded-xl pl-10" />
                  </div>
                </section>
              </>
            )}

            <section>
              <FieldLabel>With</FieldLabel>
              <PeoplePicker
                people={isGoogleEvent ? people.filter(p => p.friendId) : people}
                shortcuts={isGoogleEvent ? shortcuts.filter(p => p.friendId) : shortcuts}
                value={draft.people}
                onChange={next => patch({ people: next })}
                allowEmail={!isGoogleEvent}
              />
            </section>

            {!isGoogleEvent && (showNotes ? (
              <section>
                <FieldLabel>Notes</FieldLabel>
                <Textarea aria-label="Notes" dir="auto" value={draft.notes} onChange={e => patch({ notes: e.target.value })} placeholder="Anything to remember" rows={3} className="rounded-xl" autoFocus={notesOpen && draft.notes === ''} />
              </section>
            ) : (
              <AddRow icon={<NotebookPen className="h-4 w-4" />} label="Add notes" onClick={() => setNotesOpen(true)} />
            ))}

            {showReminders ? (
              <section>
                <FieldLabel>Remind me</FieldLabel>
                <EventReminders days={draft.reminders} onChange={reminders => patch({ reminders })} disabled={loadingReminders} />
              </section>
            ) : (
              <AddRow icon={<Bell className="h-4 w-4" />} label="Add a reminder" onClick={() => setRemindersOpen(true)} />
            )}

            {!isGoogleEvent && (
              <section className="rounded-xl bg-muted/50 p-3">
                {linked ? (
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span>On Google Calendar. Changes are sent there.</span>
                    {event?.html_link && (
                      <a href={event.html_link} target="_blank" rel="noreferrer" aria-label="Open in Google Calendar" className="shrink-0 rounded-lg p-1.5 text-muted-foreground hover:bg-accent">
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    )}
                  </div>
                ) : googleConnected ? (
                  <>
                    <label className="flex items-center justify-between gap-3 text-sm">
                      <span>
                        Add to Google Calendar
                        <span className="block text-xs text-muted-foreground">Guests get an email invitation</span>
                      </span>
                      <Switch checked={sync} onChange={setSync} label="Add to Google Calendar" />
                    </label>
                    {sync && accounts.length > 1 && (
                      <div className="mt-3 space-y-1.5">
                        <p className="text-xs text-muted-foreground">Which Google account</p>
                        <AccountPicker accounts={accounts} value={account.accountId} onChange={account.setAccountId} />
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">Google Calendar isn't connected, so this stays in the app.</p>
                )}
              </section>
            )}

          </div>

          {/* pinned with the buttons, not at the end of the scrolling form: a failure has to be seen where Save was pressed */}
          <div className="space-y-3 border-t border-border px-5 py-3">
            <SaveProblem problem={problem} />
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="lg" onClick={onClose}>Cancel</Button>
              <Button type="submit" size="lg" className="flex-1" disabled={!ready || saving || loadingReminders}>
                {saving ? 'Saving…' : event ? 'Save' : 'Add event'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
