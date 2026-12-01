import { useState } from 'react'
import { Archive, Check, RotateCcw, Star, Users } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { Drawer, DrawerBody, DrawerContent, DrawerHeader, DrawerTitle } from '../../components/ui/drawer'
import { haptic } from '../../lib/haptics'
import { cn } from '../../utils'
import type { MyFamily } from '../family/familyTypes'
import { createList, renameList, setDefaultListId, setListArchived, shareList } from './shoppingApi'
import { MAX_LIST_NAME_LENGTH, isFamilyList, validateListName, type ShoppingList } from './shoppingLists'

type Props = {
  open: boolean
  onClose: () => void
  userId: string
  /** The families the person is in; empty while family lists are switched off. */
  families: MyFamily[]
  /** Every list, for the position of a new one and the archived ones to bring back. */
  lists: ShoppingList[]
  /** The list being changed; null to make a new one. */
  list: ShoppingList | null
  isDefault: boolean
  /** Something changed; `openId` is a list to open (a new or restored one). */
  onChanged: (openId?: string) => void
}

const ERROR = "Couldn't save that change. Check your connection and try again."

/** Makes a new list, or changes one: its name, whether it is the default, sharing it with the family, archiving it. */
export default function ListDrawer({ open, onClose, userId, families, lists, list, isDefault, onChanged }: Props) {
  const [name, setName] = useState(list?.name ?? '')
  // null: the person's own list; otherwise the family it is for.
  const [familyId, setFamilyId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const familyName = (id: string | null) => families.find(f => f.family.id === id)?.family.name
  const archived = lists.filter(l => l.archived_at)

  async function run(change: () => Promise<string | void>, close = true) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const openId = await change()
      haptic('success')
      onChanged(openId ?? undefined)
      if (close) onClose()
    } catch {
      setError(ERROR)
    }
    setBusy(false)
  }

  function submitName(e: React.FormEvent) {
    e.preventDefault()
    const problem = validateListName(name)
    if (problem) {
      setError(problem)
      return
    }
    if (list) {
      if (name.trim() === list.name) return onClose()
      run(() => renameList(list.id, name.trim()))
    } else {
      const position = Math.max(0, ...lists.map(l => l.position)) + 1
      run(async () => (await createList({ name: name.trim(), ownerId: userId, familyId, position })).id)
    }
  }

  function share(target: MyFamily) {
    if (!list) return
    const question = `Share "${list.name}" with ${target.family.name}? Everyone in it will see and change this list, and it stays the family's.`
    if (!confirm(question)) return
    run(() => shareList(list.id, target.family.id))
  }

  function archive() {
    if (!list) return
    const who = isFamilyList(list) ? ` for everyone in ${familyName(list.family_id) ?? 'the family'}` : ''
    if (!confirm(`Archive "${list.name}"${who}? Its items are kept, and you can bring it back.`)) return
    haptic('warning')
    run(() => setListArchived(list.id, true))
  }

  return (
    <Drawer open={open} onOpenChange={v => !v && onClose()}>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>{list ? 'List options' : 'New list'}</DrawerTitle>
        </DrawerHeader>
        <DrawerBody className="space-y-5">
          <form onSubmit={submitName} className="space-y-3">
            <Input
              aria-label="List name"
              value={name}
              maxLength={MAX_LIST_NAME_LENGTH}
              placeholder="e.g. Groceries, Pharmacy"
              onChange={e => setName(e.target.value)}
              autoFocus={!list}
              className="h-12 rounded-xl text-base"
            />

            {!list && families.length > 0 && (
              <div className="space-y-1.5">
                <p className="px-1 text-xs font-medium text-muted-foreground">Who is it for</p>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Who is it for">
                  {[null, ...families.map(f => f.family.id)].map(id => (
                    <button
                      key={id ?? 'me'}
                      type="button"
                      aria-pressed={familyId === id}
                      onClick={() => setFamilyId(id)}
                      className={cn(
                        'min-h-9 rounded-full border px-4 text-sm',
                        familyId === id ? 'border-primary bg-primary/10 font-semibold' : 'border-border text-muted-foreground',
                      )}
                    >
                      {id ? familyName(id) : 'Just me'}
                    </button>
                  ))}
                </div>
                {familyId && (
                  <p className="px-1 text-xs text-muted-foreground">Everyone in {familyName(familyId)} sees it, adds to it and ticks it off.</p>
                )}
              </div>
            )}

            <Button
              type="submit"
              disabled={busy || !name.trim() || (list !== null && name.trim() === list.name)}
              className="h-12 w-full rounded-xl text-base font-semibold"
            >
              {list ? 'Save name' : 'Create list'}
            </Button>
          </form>

          {list && (
            <div className="space-y-2">
              <Button
                variant="outline"
                className="h-11 w-full justify-start rounded-xl"
                disabled={busy || isDefault}
                onClick={() => run(() => setDefaultListId(userId, list.id))}
              >
                {isDefault ? <Check className="h-4 w-4" /> : <Star className="h-4 w-4" />}
                {isDefault ? 'Default list' : 'Make default'}
              </Button>
              <p className="px-1 text-xs text-muted-foreground">
                The default list is where the home screen's quick add and Siri put items.
              </p>

              {!isFamilyList(list) &&
                families.map(f => (
                  <Button key={f.family.id} variant="outline" className="h-11 w-full justify-start rounded-xl" disabled={busy} onClick={() => share(f)}>
                    <Users className="h-4 w-4" /> Share with {f.family.name}
                  </Button>
                ))}

              <Button variant="ghost" className="h-11 w-full justify-start rounded-xl text-destructive" disabled={busy} onClick={archive}>
                <Archive className="h-4 w-4" /> Archive list
              </Button>
            </div>
          )}

          {!list && archived.length > 0 && (
            <div className="space-y-2">
              <h3 className="px-1 text-xs font-medium text-muted-foreground">Archived lists</h3>
              {archived.map(l => (
                <div key={l.id} className="flex items-center gap-2 rounded-xl border border-dashed border-border p-3">
                  <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                    {l.name}
                    {isFamilyList(l) && familyName(l.family_id) && ` · ${familyName(l.family_id)}`}
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="shrink-0"
                    aria-label={`Bring back ${l.name}`}
                    disabled={busy}
                    onClick={() => run(async () => {
                      await setListArchived(l.id, false)
                      return l.id
                    })}
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Bring back
                  </Button>
                </div>
              ))}
            </div>
          )}

          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  )
}
