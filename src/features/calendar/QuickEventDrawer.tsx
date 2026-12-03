import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarRange, Pencil, SlidersHorizontal } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerBody } from '../../components/ui/drawer'
import { haptic } from '../../lib/haptics'
import type { GoogleAccount } from '../../lib/googleAccounts'
import AccountPicker, { useNewEventAccount } from './AccountPicker'
import { Chip, ChipWrap, DayChips, DurationChips, FieldLabel, TimeChips } from './chips'
import PeoplePicker from './PeoplePicker'
import { QuickPeopleEditor, QuickTitlesEditor } from './QuickListEditor'
import { SaveProblem, useEventSave, type SaveProblem as Problem } from './useEventSave'
import type { SaveResult } from './eventSync'
import type { QuickLists } from './quickLists'
import { applySuggestion, canSave, describeWhen, emptyDraft, inviteEmails, titleKey, type Directory, type EventDraft, type Person, type Suggestion } from './quickEvent'

const NO_ACCOUNTS: GoogleAccount[] = []

type Props = {
  userId: string
  today: string
  // The event titles the user chose, in their order.
  suggestions: Suggestion[]
  // The people the user chose to have a one-tap chip, in their order.
  shortcuts: Person[]
  // Everyone who can be found by searching, most-used first.
  people: Person[]
  // What the titles and people are made from, so the user can change them here.
  quickLists: QuickLists
  onQuickListsChange: (lists: QuickLists) => void
  directory: Directory
  // Start times worth a tap.
  times: string[]
  googleConnected: boolean
  // The connected Google accounts, primary first: a new event can go to any of them.
  accounts?: GoogleAccount[]
  onClose: () => void
  onSaved: (result: SaveResult, draft: EventDraft) => void
  // Optimistic saving: when given, the drawer is expected to close as soon as Add is pressed and a failure comes back here.
  onStart?: (draft: EventDraft) => void
  onFailed?: (problem: Problem, draft: EventDraft) => void
  // The detailed form, starting from what is filled in so far.
  onMore: (draft: EventDraft) => void
}

// A field's label, with the way to change what its one-tap choices are.
function FieldHeader({ label, editLabel, onEdit }: { label: string; editLabel: string; onEdit: () => void }) {
  return (
    <div className="mb-1 flex items-center justify-between">
      <FieldLabel className="mb-0">{label}</FieldLabel>
      <button
        type="button"
        onClick={onEdit}
        aria-label={editLabel}
        className="-mr-2 flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        <Pencil className="h-3 w-3" />
        Edit
      </button>
    </div>
  )
}

// Adding an event in a few taps: pick what it is (or type it), when, with whom, and add. The events and
// people offered are the ones the user chose (and can change from here); picking an event fills in how
// you usually do it, and everything stays changeable. Notes, a place and reminders are in "More".
export default function QuickEventDrawer({ userId, today, suggestions, shortcuts, people, quickLists, onQuickListsChange, directory, times, googleConnected, accounts = NO_ACCOUNTS, onClose, onSaved, onStart, onFailed, onMore }: Props) {
  const [draft, setDraft] = useState(() => emptyDraft(today))
  // Which list of choices is being changed, in place of the form (what has been filled in is kept).
  const [editing, setEditing] = useState<'titles' | 'people' | null>(null)
  const account = useNewEventAccount(accounts)
  const { save, saving, problem } = useEventSave({ userId, syncToGoogle: googleConnected, accountId: account.accountId, onSaved, onStart, onFailed })
  const patch = (changes: Partial<EventDraft>) => setDraft(d => ({ ...d, ...changes }))

  // While typing, the common events narrow to the ones that match, so they work as autocomplete too.
  const typed = titleKey(draft.title)
  const picked = suggestions.find(s => s.key === typed)
  const visible = typed && !picked ? suggestions.filter(s => s.key.includes(typed)) : suggestions

  function pick(s: Suggestion) {
    haptic('selection')
    // tapping the one that is already picked lets go of it
    if (picked?.key === s.key) patch({ title: '' })
    else setDraft(d => applySuggestion(d, s))
  }

  const invites = inviteEmails(draft.people).length
  const ready = canSave(draft)
  const names = draft.people.map(p => p.name).join(', ')

  return (
    <Drawer open onOpenChange={open => !open && onClose()}>
      {/* pb-0: the pinned footer below carries the bottom padding (and the home-indicator inset) itself, so nothing shows underneath it */}
      <DrawerContent aria-describedby={undefined} className="pb-0">
        <DrawerHeader>
          {/* one flexible child, so the title stays left while "Plan week" sits next to the close button */}
          <div className="flex flex-1 items-center justify-between gap-2">
            <DrawerTitle>{editing === 'titles' ? 'Quick events' : editing === 'people' ? 'Quick people' : 'New event'}</DrawerTitle>
            {!editing && (
              // the same way into the week planner as on the Calendar page; closes the drawer on the way out
              <Link
                to="/planner"
                onClick={onClose}
                className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <CalendarRange className="h-3.5 w-3.5" />
                Plan week
              </Link>
            )}
          </div>
        </DrawerHeader>
        {editing === 'titles' && (
          <QuickTitlesEditor userId={userId} titles={quickLists.titles} onChange={titles => onQuickListsChange({ ...quickLists, titles })} onDone={() => setEditing(null)} />
        )}
        {editing === 'people' && (
          <QuickPeopleEditor userId={userId} rows={quickLists.people} directory={directory} people={people} onChange={rows => onQuickListsChange({ ...quickLists, people: rows })} onDone={() => setEditing(null)} />
        )}
        {!editing && <form onSubmit={e => { e.preventDefault(); save(draft) }}>
          <DrawerBody className="space-y-4">
            <section>
              <FieldHeader label="Event" editLabel="Edit the quick events" onEdit={() => setEditing('titles')} />
              {visible.length > 0 && (
                <div className="mb-2">
                  <ChipWrap>
                    {visible.map(s => (
                      <Chip key={s.key} selected={picked?.key === s.key} onClick={() => pick(s)}>
                        {s.emoji && <span aria-hidden>{s.emoji}</span>}
                        <span dir="auto">{s.title}</span>
                      </Chip>
                    ))}
                  </ChipWrap>
                </div>
              )}
              <Input
                dir="auto"
                aria-label="Event title"
                value={draft.title}
                onChange={e => patch({ title: e.target.value })}
                placeholder={suggestions.length > 0 ? 'Or type a title' : 'What is it?'}
                enterKeyHint="done"
                // with nothing to tap, typing is the only way in; otherwise the keyboard would cover the choices
                autoFocus={suggestions.length === 0}
              />
            </section>

            <section>
              <FieldLabel>Day</FieldLabel>
              <DayChips value={draft.date} today={today} onChange={date => patch({ date })} />
            </section>

            <section>
              <FieldLabel>Time</FieldLabel>
              <TimeChips value={draft.time} times={times} onChange={time => patch({ time })} />
            </section>

            {draft.time && (
              <section>
                <FieldLabel>Length</FieldLabel>
                <DurationChips value={draft.duration} onChange={duration => patch({ duration })} />
              </section>
            )}

            <section>
              <FieldHeader label="With" editLabel="Edit the quick people" onEdit={() => setEditing('people')} />
              <PeoplePicker people={people} shortcuts={shortcuts} value={draft.people} onChange={next => patch({ people: next })} />
            </section>
          </DrawerBody>

          <div className="sticky bottom-0 border-t border-border bg-background px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
            {/* in the pinned footer, so a failure is seen where Add was pressed */}
            {problem && <div className="mb-3"><SaveProblem problem={problem} /></div>}
            <p className="mb-2 truncate text-sm text-muted-foreground" data-testid="quick-summary">
              {draft.title.trim()
                ? <><span dir="auto" className="font-medium text-foreground">{draft.title.trim()}</span> · {describeWhen(draft, today)}{names && ` · ${names}`}</>
                : suggestions.length > 0 ? 'Pick an event above, or type one' : 'Type what the event is'}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={() => onMore(draft)}
                aria-label="More options"
                title="Place, notes, reminders"
                className="px-4"
              >
                <SlidersHorizontal className="h-4 w-4" />
                More
              </Button>
              <Button type="submit" size="lg" className="flex-1" disabled={!ready || saving}>
                {saving ? 'Adding…' : invites > 0 ? `Add · invite ${invites}` : 'Add event'}
              </Button>
            </div>
            {googleConnected && accounts.length > 1 ? (
              <div className="mt-3 space-y-1.5">
                <p className="text-center text-xs text-muted-foreground">Adds to</p>
                <AccountPicker accounts={accounts} value={account.accountId} onChange={account.setAccountId} className="justify-center" />
              </div>
            ) : (
              <p className="mt-2 text-center text-xs text-muted-foreground">
                {googleConnected ? 'Adds to your Google Calendar' : "Google Calendar isn't connected: stays in this app"}
              </p>
            )}
          </div>
        </form>}
      </DrawerContent>
    </Drawer>
  )
}
